const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_unlock_text_box] Anchor not found: ${label}`);
}

function patchMainElectron(filePath, isHostRole) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Add isHostRole + overlayClientId inside annotateOverlayWindow
  c = replaceOrThrow(
    c,
    `  let activeEditor = null;
  let lastLocalMutationAt = 0;`,
    `  let activeEditor = null;
  let lastLocalMutationAt = 0;
  const IS_HOST_OVERLAY = ${isHostRole ? 'true' : 'false'};
  const OVERLAY_OWNER_ID = IS_HOST_OVERLAY ? 'host' : ('student_' + Math.random().toString(36).slice(2, 8));`,
    `${filePath} overlay role/owner constants`
  );

  // 1b. Update lockBtn inside openInlineTextEditor to check IS_HOST_OVERLAY || ownerId and emit upsert + full_sync + toggle resize/del visibility
  c = replaceOrThrow(
    c,
    `    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'rich-mini-btn' + (item.locked ? ' active' : '');
    lockBtn.title = item.locked ? 'Desbloquear texto' : 'Bloquear texto';
    lockBtn.textContent = item.locked ? '🔒' : '🔓';
    lockBtn.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      item.locked = !item.locked;
      lockBtn.textContent = item.locked ? '🔒' : '🔓';
      lockBtn.classList.toggle('active', Boolean(item.locked));
      ed.contentEditable = item.locked ? 'false' : 'true';
      sendSync('upsert', { item });
    });
    miniBar.appendChild(lockBtn);`,
    `    const canToggleLock = IS_HOST_OVERLAY || !item.ownerId || item.ownerId === OVERLAY_OWNER_ID;
    const lockBtn = document.createElement('button');
    lockBtn.type = 'button';
    lockBtn.className = 'rich-mini-btn' + (item.locked ? ' active' : '');
    lockBtn.title = canToggleLock
      ? (item.locked ? 'Desbloquear texto' : 'Bloquear texto')
      : 'Solo el profesor o el autor puede desbloquear';
    lockBtn.textContent = item.locked ? '🔒' : '🔓';
    lockBtn.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!canToggleLock) return;
      item.locked = !item.locked;
      lockBtn.textContent = item.locked ? '🔒' : '🔓';
      lockBtn.title = item.locked ? 'Desbloquear texto' : 'Bloquear texto';
      lockBtn.classList.toggle('active', Boolean(item.locked));
      ed.contentEditable = item.locked ? 'false' : 'true';
      ed.style.cursor = item.locked ? 'default' : 'text';
      delBtn.style.display = item.locked ? 'none' : '';
      handle.style.display = item.locked ? 'none' : '';
      sendSync('upsert', { item });
      sendSync('full_sync', { items });
      if (!item.locked) {
        setTimeout(() => { try { ed.focus(); } catch (e) {} }, 10);
      }
    });
    miniBar.appendChild(lockBtn);`,
    `${filePath} lockBtn unlock + full_sync`
  );

  // Hide delBtn and handle initially when item.locked is true
  c = replaceOrThrow(
    c,
    `    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'rich-mini-btn';
    delBtn.title = 'Eliminar texto';
    delBtn.textContent = '🗑️';`,
    `    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'rich-mini-btn';
    delBtn.title = 'Eliminar texto';
    delBtn.textContent = '🗑️';
    if (item.locked) delBtn.style.display = 'none';`,
    `${filePath} hide delBtn if locked`
  );

  c = replaceOrThrow(
    c,
    `    const handle = document.createElement('div');
    handle.className = 'rich-resize-handle';
    handle.title = 'Arrastrar para cambiar tamaño de fuente';`,
    `    const handle = document.createElement('div');
    handle.className = 'rich-resize-handle';
    handle.title = 'Arrastrar para cambiar tamaño de fuente';
    if (item.locked) handle.style.display = 'none';`,
    `${filePath} hide resize handle if locked`
  );

  // 1c. Allow select/move tool to select a locked text item (showing border + 🔒 mini-bar without dragging or editing!)
  c = replaceOrThrow(
    c,
    `    if (tool === 'select' || tool === 'move') {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit && !hit.locked) {
        pushHist();
        isDragging = true;
        activeItem = hit;
        dragStart = pt;
        dragOrig = hit.type === 'stroke'
          ? { points: hit.points.map(p => ({ nx: p.nx, ny: p.ny })) }
          : { nx: hit.nx || 0, ny: hit.ny || 0 };
      }
      return;
    }
    if (tool === 'eraser') {
      pushHist();
      isErasing = true;
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit) {
        items = items.filter(x => x.id !== hit.id);
        renderAll();
        sendSync('delete', { id: hit.id });
      }
      return;
    }`,
    `    if (tool === 'select' || tool === 'move') {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit) {
        if (hit.locked) {
          if (hit.type === 'text') {
            openInlineTextEditor(hit, false);
          }
          return;
        }
        pushHist();
        isDragging = true;
        activeItem = hit;
        dragStart = pt;
        dragOrig = hit.type === 'stroke'
          ? { points: hit.points.map(p => ({ nx: p.nx, ny: p.ny })) }
          : { nx: hit.nx || 0, ny: hit.ny || 0 };
      }
      return;
    }
    if (tool === 'eraser') {
      pushHist();
      isErasing = true;
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit && !hit.locked) {
        items = items.filter(x => x.id !== hit.id);
        renderAll();
        sendSync('delete', { id: hit.id });
      }
      return;
    }`,
    `${filePath} select locked text shows lock mini-bar + eraser skips locked`
  );

  // Also stamp ownerId on newText creation + protect eraser during mousemove
  c = replaceOrThrow(
    c,
    `      const newText = {
        id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: 'text',
        nx: pt.nx,
        ny: Math.max(0, pt.ny - fsNorm / 2),
        fontSizeNorm: fsNorm,
        color,
        text: ''
      };`,
    `      const newText = {
        id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: 'text',
        ownerId: OVERLAY_OWNER_ID,
        nx: pt.nx,
        ny: Math.max(0, pt.ny - fsNorm / 2),
        fontSizeNorm: fsNorm,
        color,
        text: ''
      };`,
    `${filePath} stamp ownerId on newText`
  );

  c = replaceOrThrow(
    c,
    `    } else if (isErasing) {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit) {
        items = items.filter(x => x.id !== hit.id);
        renderAll();
        sendSync('delete', { id: hit.id });
      }`,
    `    } else if (isErasing) {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit && !hit.locked) {
        items = items.filter(x => x.id !== hit.id);
        renderAll();
        sendSync('delete', { id: hit.id });
      }`,
    `${filePath} eraser mousemove skips locked`
  );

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
  console.log(`[${filePath}] Locked text select/unlock installed & overlay <script> validated (${js.length} bytes, 0 errors).`);
}

function patchRendererHtml(filePath, isHostFile) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 2a. Update lockBtn in renderScreenAnnotateObjects to check Host / ownerId + highlight active lock + emit upsert & full_sync
  c = replaceOrThrow(
    c,
    `            const lockBtn = document.createElement('button');
            lockBtn.type = 'button';
            lockBtn.textContent = item.locked ? '🔒' : '🔓';
            lockBtn.title = item.locked ? 'Desbloquear texto' : 'Bloquear texto';
            lockBtn.className = 'text-[11px] px-1 py-0.5 rounded hover:bg-white/15 cursor-pointer';
            lockBtn.addEventListener('mousedown', (e) => {
              e.preventDefault();
              e.stopPropagation();
              pushSaHistory();
              item.locked = !item.locked;
              if (item.locked && saEditingTextId === item.id) saEditingTextId = null;
              renderScreenAnnotateAll();
              broadcastScreenAnnotateState('upsert', { item });
            });
            miniBar.appendChild(lockBtn);`,
    `            const canToggleLock = ${isHostFile ? 'true' : '(!item.ownerId || item.ownerId === saClientId)'};
            const lockBtn = document.createElement('button');
            lockBtn.type = 'button';
            lockBtn.textContent = item.locked ? '🔒' : '🔓';
            lockBtn.title = canToggleLock
              ? (item.locked ? 'Desbloquear texto' : 'Bloquear texto')
              : 'Solo el profesor o el autor puede desbloquear';
            lockBtn.className = 'text-[11px] px-1 py-0.5 rounded transition cursor-pointer ' + (item.locked ? 'bg-amber-500/40 ring-1 ring-amber-400 text-white' : 'hover:bg-white/15');
            lockBtn.addEventListener('mousedown', (e) => {
              e.preventDefault();
              e.stopPropagation();
              if (!canToggleLock) return;
              pushSaHistory();
              item.locked = !item.locked;
              if (item.locked && saEditingTextId === item.id) saEditingTextId = null;
              renderScreenAnnotateAll();
              broadcastScreenAnnotateState('upsert', { item });
              broadcastScreenAnnotateState('full_sync', { items: saItems });
            });
            miniBar.appendChild(lockBtn);`,
    `${filePath} lockBtn owner check + full_sync`
  );

  // 2b. In stage mousedown: allow select tool to select locked text without dragging, and skip locked items in eraser
  c = replaceOrThrow(
    c,
    `            if (hit) {
              saSelectedId = hit.id;
              pushSaHistory();
              saIsDraggingItem = true;
              saActiveItem = hit;
              saDragStartNorm = pt;
              if (hit.type === 'stroke') {
                saDragOrigNorm = { points: hit.points.map(p => ({ nx: p.nx, ny: p.ny })) };
              } else {
                saDragOrigNorm = { nx: hit.nx || 0, ny: hit.ny || 0 };
              }
            } else {
              saSelectedId = null;
            }`,
    `            if (hit) {
              saSelectedId = hit.id;
              if (!hit.locked) {
                pushSaHistory();
                saIsDraggingItem = true;
                saActiveItem = hit;
                saDragStartNorm = pt;
                if (hit.type === 'stroke') {
                  saDragOrigNorm = { points: hit.points.map(p => ({ nx: p.nx, ny: p.ny })) };
                } else {
                  saDragOrigNorm = { nx: hit.nx || 0, ny: hit.ny || 0 };
                }
              }
            } else {
              saSelectedId = null;
            }`,
    `${filePath} select tool selects locked item without dragging`
  );

  c = replaceOrThrow(
    c,
    `            for (let i = saItems.length - 1; i >= 0; i--) {
              if (isPointNearSaItem(saItems[i], pt.nx, pt.ny)) {
                deleteSaItemById(saItems[i].id, true);
              }
            }`,
    `            for (let i = saItems.length - 1; i >= 0; i--) {
              if (!saItems[i].locked && isPointNearSaItem(saItems[i], pt.nx, pt.ny)) {
                deleteSaItemById(saItems[i].id, true);
              }
            }`,
    `${filePath} eraser mousedown skips locked`
  );

  c = replaceOrThrow(
    c,
    `        if (saIsErasing) {
          for (let i = saItems.length - 1; i >= 0; i--) {
            if (isPointNearSaItem(saItems[i], pt.nx, pt.ny)) {
              deleteSaItemById(saItems[i].id, true);
            }
          }
          return;
        }`,
    `        if (saIsErasing) {
          for (let i = saItems.length - 1; i >= 0; i--) {
            if (!saItems[i].locked && isPointNearSaItem(saItems[i], pt.nx, pt.ny)) {
              deleteSaItemById(saItems[i].id, true);
            }
          }
          return;
        }`,
    `${filePath} eraser mousemove skips locked`
  );

  // Stamp ownerId on newText
  c = replaceOrThrow(
    c,
    `            const newText = {
              id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
              type: 'text',
              nx: pt.nx,`,
    `            const newText = {
              id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
              type: 'text',
              ownerId: saClientId,
              nx: pt.nx,`,
    `${filePath} stamp ownerId on newText`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Locked text select & unlock applied cleanly.`);
}

patchMainElectron('main-host.js', true);
patchMainElectron('main-student.js', false);
patchRendererHtml('host.html', true);
patchRendererHtml('student.html', false);
console.log('FIX UNLOCK TEXT BOX COMPLETE.');
