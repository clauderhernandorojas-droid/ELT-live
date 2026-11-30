const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_text_sync_overwrite] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Track lastLocalMutationAt in annotateOverlayWindow so 280ms sync ticks NEVER wipe newly created/edited text
  c = replaceOrThrow(
    c,
    `  let activeEditor = null;`,
    `  let activeEditor = null;
  let lastLocalMutationAt = 0;`,
    `${filePath} lastLocalMutationAt var`
  );

  c = replaceOrThrow(
    c,
    `  function sendSync(action, payload) {
    try {
      window.electronAPI?.sendFloatingBarAction?.(Object.assign({ type: 'sa-overlay-sync', action }, payload || {}));
    } catch (e) {}
  }`,
    `  function sendSync(action, payload) {
    lastLocalMutationAt = Date.now();
    try {
      window.electronAPI?.sendFloatingBarAction?.(Object.assign({ type: 'sa-overlay-sync', action }, payload || {}));
    } catch (e) {}
  }`,
    `${filePath} sendSync updates lastLocalMutationAt`
  );

  // 1b. In commit(): guarantee item is still inside `items` before renderAll() and sendSync()
  c = replaceOrThrow(
    c,
    `      if (rawText) {
        item.text = rawText;
      }
      renderAll();
      sendSync('upsert', { item });
      sendSync('full_sync', { items });`,
    `      if (rawText) {
        item.text = rawText;
      }
      const existingIdx = items.findIndex(x => x.id === item.id);
      if (existingIdx >= 0) {
        items[existingIdx] = item;
      } else {
        items.push(item);
      }
      lastLocalMutationAt = Date.now();
      renderAll();
      sendSync('upsert', { item });
      sendSync('full_sync', { items });`,
    `${filePath} commit guarantees item in items array`
  );

  // 1c. Guard onFloatingShareStateUpdate so it NEVER overwrites `items` while activeEditor is open or within 1500ms of a local mutation
  c = replaceOrThrow(
    c,
    `  window.electronAPI?.onFloatingShareStateUpdate?.((st) => {
    if (st && Array.isArray(st.saItems) && !isDrawing && !isDragging) {
      items = st.saItems;
      renderAll();
    }
  });`,
    `  window.electronAPI?.onFloatingShareStateUpdate?.((st) => {
    if (!st || !Array.isArray(st.saItems)) return;
    if (activeEditor || isDrawing || isDragging || isErasing) return;
    if (Date.now() - lastLocalMutationAt < 1500) return;
    items = st.saItems;
    renderAll();
  });`,
    `${filePath} guard onFloatingShareStateUpdate against activeEditor & recent local mutations`
  );

  // 1d. Keep floatingShareState.saItems synchronized immediately in main process on sa-overlay-sync
  c = replaceOrThrow(
    c,
    `    if (action && typeof action === 'object' && action.type === 'sa-overlay-sync') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }`,
    `    if (action && typeof action === 'object' && action.type === 'sa-overlay-sync') {
      if (!Array.isArray(floatingShareState.saItems)) floatingShareState.saItems = [];
      if (action.action === 'upsert' && action.item && action.item.id) {
        const idx = floatingShareState.saItems.findIndex(x => x.id === action.item.id);
        if (idx >= 0) floatingShareState.saItems[idx] = action.item;
        else floatingShareState.saItems.push(action.item);
      } else if (action.action === 'delete' && action.id) {
        floatingShareState.saItems = floatingShareState.saItems.filter(x => x.id !== action.id);
      } else if (action.action === 'clear') {
        floatingShareState.saItems = [];
      } else if (action.action === 'full_sync' && Array.isArray(action.items)) {
        floatingShareState.saItems = action.items;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }`,
    `${filePath} update floatingShareState.saItems on sa-overlay-sync`
  );

  // 1e. Prevent update-floating-share-state from clobbering newer saItems if overlay has unsynced items?
  // Already safe because overlay guards 1500ms and host.html receives sa-overlay-sync immediately before next 280ms tick.

  fs.writeFileSync(filePath, c, 'utf8');

  // Validate embedded overlayHtml <script>
  const bt = String.fromCharCode(96);
  const start = c.indexOf('const overlayHtml = ' + bt + '<!DOCTYPE html>');
  const end = c.indexOf('</html>' + bt + ';', start);
  const tpl = c.slice(start + 'const overlayHtml = '.length, end + '</html>'.length + 1);
  const html = new Function('return ' + tpl)();
  const sOpen = html.indexOf('<script>');
  const sClose = html.lastIndexOf('</script>');
  const js = html.slice(sOpen + 8, sClose);
  new Function(js);
  console.log(`[${filePath}] Fixed 280ms sync overwrite race & validated overlay <script> (${js.length} bytes, 0 errors).`);
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // Ensure sa-overlay-sync also calls syncElectronFloatingShareState() so main process + host stay aligned
  c = replaceOrThrow(
    c,
    `          } else if (action.action === 'full_sync' && Array.isArray(action.items)) {
            saItems = action.items;
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('full_sync', { items: saItems });
          }`,
    `          } else if (action.action === 'full_sync' && Array.isArray(action.items)) {
            saItems = action.items;
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('full_sync', { items: saItems });
          }
          try { syncElectronFloatingShareState(); } catch (e) {}`,
    `${filePath} syncElectronFloatingShareState after sa-overlay-sync`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched cleanly.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('TEXT SYNC OVERWRITE FIX COMPLETE.');
