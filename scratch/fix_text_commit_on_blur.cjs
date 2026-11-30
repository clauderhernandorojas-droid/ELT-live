const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_text_commit_on_blur] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Upgrade commit() inside openInlineTextEditor with isCommitting guard + read innerText/textContent + replace NBSP BEFORE wrap.remove()
  c = replaceOrThrow(
    c,
    `    let committed = false;
    const commit = () => {
      if (committed || resizing) return;
      committed = true;
      const val = String(ed.innerText || '').split(String.fromCharCode(13)).join('').trim();
      wrap.remove();
      if (activeEditor && activeEditor.el === wrap) activeEditor = null;
      if (!val && isNew) {
        items = items.filter(x => x.id !== item.id);
        renderAll();
        sendSync('delete', { id: item.id });
        return;
      }
      if (val) {
        item.text = val;
      }
      renderAll();
      sendSync('upsert', { item });
      sendSync('full_sync', { items });
    };`,
    `    let isCommitting = false;
    let committed = false;
    const commit = () => {
      if (isCommitting || committed || resizing) return;
      isCommitting = true;
      committed = true;
      // Leer texto ANTES de desmontar el editor
      const rawText = (ed.innerText || ed.textContent || '')
        .split(String.fromCharCode(160)).join(' ')
        .split(String.fromCharCode(13)).join('')
        .trim();
      if (activeEditor && activeEditor.el === wrap) activeEditor = null;
      try { wrap.remove(); } catch (e) {}
      if (!rawText && isNew) {
        items = items.filter(x => x.id !== item.id);
        renderAll();
        sendSync('delete', { id: item.id });
        sendSync('full_sync', { items });
        return;
      }
      if (rawText) {
        item.text = rawText;
      }
      renderAll();
      sendSync('upsert', { item });
      sendSync('full_sync', { items });
    };`,
    `${filePath} commitActiveTextEditor with isCommitting guard`
  );

  // 1b. Add commitActiveTextEditor() helper and hook canvas mousedown + pointerdown to commit and return immediately
  c = replaceOrThrow(
    c,
    `  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (activeEditor && typeof activeEditor.commit === 'function') {
      activeEditor.commit();
      return;
    }`,
    `  function commitActiveTextEditor() {
    if (activeEditor && typeof activeEditor.commit === 'function') {
      activeEditor.commit();
      return true;
    }
    return false;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (activeEditor && e.target === canvas) {
      e.preventDefault();
      e.stopPropagation();
      commitActiveTextEditor();
    }
  }, true);

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (commitActiveTextEditor()) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }`,
    `${filePath} canvas pointerdown/mousedown commitActiveTextEditor + return`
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
  console.log(`[${filePath}] commitActiveTextEditor hardened & overlay <script> validated (${js.length} bytes, 0 errors).`);
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 2a. Add commitActiveTextEditor() helper with isCommitting guard right after saEditingTextId declaration
  c = replaceOrThrow(
    c,
    `    let saEditingTextId = null;`,
    `    let saEditingTextId = null;
    let saIsCommittingText = false;

    function commitActiveTextEditor() {
      if (!saEditingTextId || saIsCommittingText) return false;
      saIsCommittingText = true;
      try {
        const targetId = saEditingTextId;
        const activeEd = document.querySelector(\`#screenAnnotateObjectsLayer [data-sa-id="\${targetId}"] .sa-text-editable\`);
        const edItem = saItems.find(x => x.id === targetId);
        // Leer el texto ANTES de desmontar o re-renderizar el editor
        const rawText = activeEd
          ? (activeEd.innerText || activeEd.textContent || '').replace(/\\u00A0/g, ' ').trim()
          : '';
        saEditingTextId = null;
        if (edItem) {
          if (rawText) {
            edItem.text = rawText;
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('upsert', { item: edItem });
            broadcastScreenAnnotateState('full_sync', { items: saItems });
          } else if (!edItem.text || !edItem.text.trim()) {
            deleteSaItemById(edItem.id, true);
            broadcastScreenAnnotateState('full_sync', { items: saItems });
          } else {
            renderScreenAnnotateAll();
          }
        } else {
          renderScreenAnnotateAll();
        }
        return true;
      } finally {
        saIsCommittingText = false;
      }
    }`,
    `${filePath} commitActiveTextEditor helper`
  );

  // 2b. Use commitActiveTextEditor() on Enter and blur inside renderScreenAnnotateObjects
  c = replaceOrThrow(
    c,
    `          textEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              textEl.blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              textEl.blur();
            }
          });

          textEl.addEventListener('input', () => {
            item.text = textEl.innerText;
            broadcastScreenAnnotateState('upsert', { item });
          });

          textEl.addEventListener('blur', () => {
            const val = String(textEl.innerText || '').trim();
            if (val) item.text = val;
            if (saEditingTextId === item.id) saEditingTextId = null;
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('upsert', { item });
            broadcastScreenAnnotateState('full_sync', { items: saItems });
          });`,
    `          textEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              commitActiveTextEditor();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              commitActiveTextEditor();
            }
          });

          textEl.addEventListener('input', () => {
            const liveVal = (textEl.innerText || textEl.textContent || '').replace(/\\u00A0/g, ' ');
            item.text = liveVal;
            broadcastScreenAnnotateState('upsert', { item });
          });

          textEl.addEventListener('blur', () => {
            if (saEditingTextId === item.id) {
              commitActiveTextEditor();
            }
          });`,
    `${filePath} textEl Enter/blur commitActiveTextEditor`
  );

  // 2c. On stage pointerdown & mousedown: if saEditingTextId is open and click is outside editor, commitActiveTextEditor() and RETURN immediately (do not open a new empty box!)
  c = replaceOrThrow(
    c,
    `        stage.addEventListener('mousedown', (e) => {
          if (e.button !== 0 || !saToolbarOpen || saTool === 'cursor') return;
          const pt = clientToSaNormalized(e.clientX, e.clientY);
          const { w } = getSaStagePixelSize();

          if (saEditingTextId) {
            const activeEd = document.querySelector(\`#screenAnnotateObjectsLayer [data-sa-id="\${saEditingTextId}"] .sa-text-editable\`);
            const edItem = saItems.find(x => x.id === saEditingTextId);
            if (activeEd && edItem) {
              const txt = String(activeEd.innerText || '').trim();
              if (txt) edItem.text = txt;
              broadcastScreenAnnotateState('upsert', { item: edItem });
              broadcastScreenAnnotateState('full_sync', { items: saItems });
            }
            saEditingTextId = null;
            renderScreenAnnotateAll();
          }`,
    `        stage.addEventListener('pointerdown', (e) => {
          if (saEditingTextId && !(e.target && e.target.closest && e.target.closest('[data-sa-id="' + saEditingTextId + '"]'))) {
            e.preventDefault();
            e.stopPropagation();
            commitActiveTextEditor();
          }
        }, true);

        stage.addEventListener('mousedown', (e) => {
          if (e.button !== 0 || !saToolbarOpen || saTool === 'cursor') return;
          if (saEditingTextId) {
            if (!(e.target && e.target.closest && e.target.closest('[data-sa-id="' + saEditingTextId + '"]'))) {
              e.preventDefault();
              e.stopPropagation();
              commitActiveTextEditor();
            }
            return;
          }
          const pt = clientToSaNormalized(e.clientX, e.clientY);
          const { w } = getSaStagePixelSize();`,
    `${filePath} stage pointerdown/mousedown commitActiveTextEditor + return`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] commitActiveTextEditor on blur/mousedown/pointerdown applied.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('FIX TEXT COMMIT ON BLUR COMPLETE.');
