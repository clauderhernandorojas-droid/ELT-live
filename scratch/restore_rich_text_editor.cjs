const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[restore_rich_text_editor] Anchor not found: ${label}`);
}

// ============================================================================
// 1. Upgrade annotateOverlayWindow in main-host.js and main-student.js
// ============================================================================
function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');
  if (c.includes('rich-text-wrap')) {
    c = c.replace(/\.replace\(\/\\r\/g,\s*''\)/g, ".split(String.fromCharCode(13)).join('')");
    fs.writeFileSync(filePath, c, 'utf8');
    const bt = String.fromCharCode(96);
    const start = c.indexOf('const overlayHtml = ' + bt + '<!DOCTYPE html>');
    const end = c.indexOf('</html>' + bt + ';', start);
    const tpl = c.slice(start + 'const overlayHtml = '.length, end + '</html>'.length + 1);
    const html = new Function('return ' + tpl)();
    const sOpen = html.indexOf('<script>');
    const sClose = html.lastIndexOf('</script>');
    const js = html.slice(sOpen + 8, sClose);
    new Function(js);
    console.log(`[${filePath}] Fixed CR regex & validated overlay <script> (${js.length} bytes, 0 errors).`);
    return;
  }

  // 1a. Replace .inline-editor dark textarea CSS with compact transparent auto-sizing editor + mini-bar + resize handle CSS
  c = replaceOrThrow(
    c,
    `  .inline-editor {
    position: fixed; z-index: 100000; min-width: 120px; min-height: 32px;
    background: rgba(15, 23, 42, 0.88); border: 2px solid #38bdf8; border-radius: 8px;
    padding: 4px 8px; outline: none; font-weight: 700; line-height: 1.25;
    resize: both; overflow: hidden; box-shadow: 0 8px 20px rgba(0,0,0,0.45);
    user-select: text;
  }`,
    `  .rich-text-wrap {
    position: fixed; z-index: 100000; display: inline-flex; flex-direction: column;
    background: transparent; border: 1.5px dashed rgba(56, 189, 248, 0.9);
    border-radius: 6px; padding: 2px 6px; min-width: 28px;
  }
  .rich-text-editable {
    background: transparent; border: none; outline: none; display: inline-block;
    min-width: 20px; white-space: pre; font-weight: 700; line-height: 1.25;
    text-shadow: 0 1px 4px rgba(0,0,0,0.85); user-select: text; cursor: text;
  }
  .rich-mini-bar {
    position: absolute; top: -32px; left: 0; display: inline-flex; align-items: center; gap: 3px;
    background: rgba(15, 23, 42, 0.94); border: 1px solid rgba(148,163,184,0.35);
    border-radius: 999px; padding: 2px 6px; box-shadow: 0 6px 16px rgba(0,0,0,0.45);
    white-space: nowrap;
  }
  .rich-mini-btn {
    border: none; background: transparent; color: #e2e8f0; font-size: 12px;
    cursor: pointer; padding: 2px 4px; border-radius: 6px; line-height: 1;
  }
  .rich-mini-btn:hover { background: rgba(255,255,255,0.14); }
  .rich-mini-btn.active { background: rgba(14,114,237,0.55); color: #fff; }
  .rich-resize-handle {
    position: absolute; right: -7px; bottom: -7px; width: 14px; height: 14px;
    border-radius: 999px; background: #38bdf8; border: 2px solid #0f172a;
    cursor: nwse-resize; box-shadow: 0 2px 6px rgba(0,0,0,0.5);
  }`,
    `${filePath} rich-text CSS`
  );

  // 1b. Render reaction badge and lock indicator on canvas text items
  c = replaceOrThrow(
    c,
    `      } else if (it.type === 'text') {
        const fsPx = Math.max(14, Math.round((it.fontSizeNorm || 0.038) * h));
        ctx.save();
        ctx.font = '700 ' + fsPx + 'px system-ui, -apple-system, sans-serif';
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 4;
        ctx.fillStyle = it.color || '#ffffff';
        const lines = String(it.text || 'Texto').split(String.fromCharCode(10));
        lines.forEach((ln, idx) => {
          ctx.fillText(ln, (it.nx || 0) * w, (it.ny || 0) * h + idx * fsPx * 1.25);
        });
        ctx.restore();
      }`,
    `      } else if (it.type === 'text') {
        if (activeEditor && activeEditor.itemId === it.id) continue;
        const fsPx = Math.max(14, Math.round((it.fontSizeNorm || 0.038) * h));
        ctx.save();
        ctx.font = '700 ' + fsPx + 'px system-ui, -apple-system, sans-serif';
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 4;
        ctx.fillStyle = it.color || '#ffffff';
        const lines = String(it.text || '').split(String.fromCharCode(10));
        const tx = (it.nx || 0) * w;
        const ty = (it.ny || 0) * h;
        lines.forEach((ln, idx) => {
          ctx.fillText(ln, tx, ty + idx * fsPx * 1.25);
        });
        if (it.reaction || it.locked) {
          ctx.font = '700 13px system-ui, -apple-system, sans-serif';
          const tag = (it.locked ? '🔒 ' : '') + (it.reaction || '');
          ctx.fillText(tag.trim(), tx, Math.max(2, ty - 18));
        }
        ctx.restore();
      }`,
    `${filePath} canvas text render with reaction/lock`
  );

  // 1c. Replace openInlineTextEditor with compact transparent contentEditable + mini-bar (lock, reactions, delete) + resize handle
  c = replaceOrThrow(
    c,
    `  function openInlineTextEditor(item, isNew) {
    if (activeEditor) {
      try { activeEditor.blur(); } catch (e) {}
    }
    const ta = document.createElement('textarea');
    ta.className = 'inline-editor';
    const fsPx = Math.max(14, Math.round((item.fontSizeNorm || 0.038) * canvas.height));
    ta.style.left = Math.round((item.nx || 0) * canvas.width) + 'px';
    ta.style.top = Math.round((item.ny || 0) * canvas.height) + 'px';
    ta.style.fontSize = fsPx + 'px';
    ta.style.color = item.color || '#ffffff';
    ta.value = item.text || '';
    document.body.appendChild(ta);
    activeEditor = ta;

    let committed = false;
    const commit = () => {
      if (committed) return;
      committed = true;
      const val = ta.value.trim();
      ta.remove();
      if (activeEditor === ta) activeEditor = null;
      if (!val && isNew) {
        items = items.filter(x => x.id !== item.id);
        renderAll();
        sendSync('delete', { id: item.id });
        return;
      }
      if (val) {
        item.text = val;
        renderAll();
        sendSync('upsert', { item });
        sendSync('full_sync', { items });
      }
    };

    ta.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        commit();
      }
    });
    ta.addEventListener('blur', commit);
    setTimeout(() => { ta.focus(); ta.select(); }, 15);
  }`,
    `  function openInlineTextEditor(item, isNew) {
    if (activeEditor && typeof activeEditor.commit === 'function') {
      activeEditor.commit();
    }
    const wrap = document.createElement('div');
    wrap.className = 'rich-text-wrap';
    wrap.style.left = Math.round((item.nx || 0) * canvas.width) + 'px';
    wrap.style.top = Math.round((item.ny || 0) * canvas.height) + 'px';

    const miniBar = document.createElement('div');
    miniBar.className = 'rich-mini-bar';

    const lockBtn = document.createElement('button');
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
    miniBar.appendChild(lockBtn);

    ['👍', '❤️', '✅', '❓'].forEach((emoji) => {
      const rb = document.createElement('button');
      rb.type = 'button';
      rb.className = 'rich-mini-btn' + (item.reaction === emoji ? ' active' : '');
      rb.title = 'Reacción ' + emoji;
      rb.textContent = emoji;
      rb.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        item.reaction = item.reaction === emoji ? '' : emoji;
        miniBar.querySelectorAll('[data-react]').forEach(b => b.classList.toggle('active', b.dataset.react === item.reaction));
        sendSync('upsert', { item });
      });
      rb.dataset.react = emoji;
      miniBar.appendChild(rb);
    });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'rich-mini-btn';
    delBtn.title = 'Eliminar texto';
    delBtn.textContent = '🗑️';
    delBtn.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (item.locked) return;
      committed = true;
      wrap.remove();
      if (activeEditor && activeEditor.el === wrap) activeEditor = null;
      items = items.filter(x => x.id !== item.id);
      renderAll();
      sendSync('delete', { id: item.id });
    });
    miniBar.appendChild(delBtn);
    wrap.appendChild(miniBar);

    const ed = document.createElement('div');
    ed.className = 'rich-text-editable';
    ed.contentEditable = item.locked ? 'false' : 'true';
    const fsPx = Math.max(14, Math.round((item.fontSizeNorm || 0.038) * canvas.height));
    ed.style.fontSize = fsPx + 'px';
    ed.style.color = item.color || '#ffffff';
    ed.innerText = item.text || '';
    wrap.appendChild(ed);

    const handle = document.createElement('div');
    handle.className = 'rich-resize-handle';
    handle.title = 'Arrastrar para cambiar tamaño de fuente';
    let resizing = false;
    handle.addEventListener('mousedown', (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (item.locked) return;
      resizing = true;
      const startX = ev.clientX;
      const startY = ev.clientY;
      const origNorm = item.fontSizeNorm || 0.038;
      const onMove = (me) => {
        if (!resizing) return;
        const delta = ((me.clientX - startX) + (me.clientY - startY)) / Math.max(1, canvas.height);
        const nextNorm = Math.max(0.018, Math.min(0.18, origNorm + delta * 0.45));
        item.fontSizeNorm = Math.round(nextNorm * 10000) / 10000;
        ed.style.fontSize = Math.max(14, Math.round(item.fontSizeNorm * canvas.height)) + 'px';
      };
      const onUp = () => {
        resizing = false;
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp, true);
        sendSync('upsert', { item });
        ed.focus();
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp, true);
    });
    wrap.appendChild(handle);

    document.body.appendChild(wrap);

    let committed = false;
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
    };

    activeEditor = { el: wrap, itemId: item.id, commit };
    renderAll();

    ed.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        commit();
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        commit();
      }
    });
    ed.addEventListener('blur', () => {
      setTimeout(() => {
        if (!resizing && (!document.activeElement || !wrap.contains(document.activeElement))) {
          commit();
        }
      }, 20);
    });
    setTimeout(() => {
      ed.focus();
      try {
        const range = document.createRange();
        range.selectNodeContents(ed);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) {}
    }, 15);
  }`,
    `${filePath} openInlineTextEditor rich compact`
  );

  // 1d. On canvas mousedown: if activeEditor is open, commit it first! Also respect item.locked on dblclick and drag
  c = replaceOrThrow(
    c,
    `    if (hitText) {
      e.stopPropagation();
      e.preventDefault();
      pushHist();
      openInlineTextEditor(hitText, false);
    }`,
    `    if (hitText && !hitText.locked) {
      e.stopPropagation();
      e.preventDefault();
      pushHist();
      openInlineTextEditor(hitText, false);
    }`,
    `${filePath} dblclick respect locked`
  );

  c = replaceOrThrow(
    c,
    `  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || activeEditor) return;`,
    `  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (activeEditor && typeof activeEditor.commit === 'function') {
      activeEditor.commit();
      return;
    }`,
    `${filePath} mousedown commits activeEditor before starting new action`
  );

  c = replaceOrThrow(
    c,
    `    if (tool === 'select' || tool === 'move') {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit) {`,
    `    if (tool === 'select' || tool === 'move') {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit && !hit.locked) {`,
    `${filePath} select/move respect locked`
  );

  c = replaceOrThrow(
    c,
    `    if (tool === 'text') {
      const existing = hitTestItem(pt.nx, pt.ny);
      if (existing && existing.type === 'text') {
        pushHist();
        openInlineTextEditor(existing, false);
        return;
      }`,
    `    if (tool === 'text') {
      const existing = hitTestItem(pt.nx, pt.ny);
      if (existing && existing.type === 'text') {
        if (!existing.locked) {
          pushHist();
          openInlineTextEditor(existing, false);
        }
        return;
      }`,
    `${filePath} text tool click respect locked`
  );

  // Fix any accidental literal \r inside regex in overlayHtml
  c = c.replace(/\.replace\(\/\\r\/g/g, '.replace(/\\r/g');

  fs.writeFileSync(filePath, c, 'utf8');

  // Validate embedded overlayHtml <script> syntax!
  const bt = String.fromCharCode(96);
  const start = c.indexOf('const overlayHtml = ' + bt + '<!DOCTYPE html>');
  const end = c.indexOf('</html>' + bt + ';', start);
  const tpl = c.slice(start + 'const overlayHtml = '.length, end + '</html>'.length + 1);
  const html = new Function('return ' + tpl)();
  const sOpen = html.indexOf('<script>');
  const sClose = html.lastIndexOf('</script>');
  const js = html.slice(sOpen + 8, sClose);
  new Function(js);
  console.log(`[${filePath}] Rich compact text editor installed & overlay <script> validated (${js.length} bytes, 0 errors).`);
}

// ============================================================================
// 2. Upgrade host.html & student.html rich text editor & dblclick handler
// ============================================================================
function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 2a. Upgrade renderScreenAnnotateObjects text block with transparent compact box, lock 🔒, reactions 👍 ❤️ ✅ ❓, resize handle, and Enter/blur save + full_sync
  c = replaceOrThrow(
    c,
    `        if (item.type === 'text') {
          const isEditing = saEditingTextId === item.id;
          const wrap = document.createElement('div');
          wrap.dataset.saId = item.id;
          wrap.style.position = 'absolute';
          wrap.style.left = \`\${Math.round((item.nx || 0) * w)}px\`;
          wrap.style.top = \`\${Math.round((item.ny || 0) * h)}px\`;
          wrap.style.pointerEvents = (saToolbarOpen && saTool !== 'cursor') ? 'auto' : 'none';
          wrap.style.zIndex = isEditing ? '40' : (isSelected ? '35' : '25');
          wrap.className = isSelected
            ? 'rounded-lg outline outline-2 outline-cyan-400 bg-slate-950/35 backdrop-blur-[1px]'
            : 'rounded-lg hover:outline hover:outline-1 hover:outline-cyan-400/60';

          const fontPx = Math.max(12, Math.round((item.fontSizeNorm || 0.038) * h));
          const textEl = document.createElement('div');
          textEl.className = 'sa-text-editable outline-none whitespace-pre-wrap break-words px-2 py-1 min-w-[64px] min-h-[28px]';
          textEl.style.color = item.color || '#ffffff';
          textEl.style.fontSize = \`\${fontPx}px\`;
          textEl.style.fontWeight = '700';
          textEl.style.lineHeight = '1.25';
          textEl.style.textShadow = '0 1px 4px rgba(0,0,0,0.85)';
          textEl.style.cursor = isEditing ? 'text' : 'move';
          textEl.contentEditable = isEditing ? 'true' : 'false';
          textEl.innerText = (isEditing && activeTextVal !== null) ? activeTextVal : (item.text || 'Texto');

          textEl.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            pushSaHistory();
            saSelectedId = item.id;
            saEditingTextId = item.id;
            renderScreenAnnotateAll();
            setTimeout(() => {
              const el = layer.querySelector(\`[data-sa-id="\${item.id}"] .sa-text-editable\`);
              if (el) el.focus();
            }, 15);
          });

          textEl.addEventListener('input', () => {
            item.text = textEl.innerText;
            broadcastScreenAnnotateState('upsert', { item });
          });

          textEl.addEventListener('blur', () => {
            item.text = textEl.innerText;
            if (saEditingTextId === item.id) saEditingTextId = null;
            broadcastScreenAnnotateState('upsert', { item });
          });

          wrap.appendChild(textEl);

          wrap.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (saEditingTextId === item.id) return;
            e.stopPropagation();

            if (saTool === 'eraser') {
              pushSaHistory();
              deleteSaItemById(item.id, true);
              return;
            }

            saSelectedId = item.id;
            saEditingTextId = null;
            pushSaHistory();
            saIsDraggingItem = true;
            saActiveItem = item;
            saDragStartNorm = clientToSaNormalized(e.clientX, e.clientY);
            saDragOrigNorm = { nx: item.nx || 0, ny: item.ny || 0 };
            renderScreenAnnotateAll();
          });

          if (isSelected) {
            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.textContent = '✕';
            delBtn.title = 'Eliminar texto';
            delBtn.className = 'absolute -top-6 right-0 w-5 h-5 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow pointer-events-auto cursor-pointer';
            delBtn.addEventListener('mousedown', (e) => {
              e.stopPropagation();
              pushSaHistory();
              deleteSaItemById(item.id, true);
            });
            wrap.appendChild(delBtn);

            const resizeHandle = document.createElement('div');
            resizeHandle.title = 'Arrastrar para redimensionar tamaño de texto';
            resizeHandle.className = 'absolute -bottom-2 -right-2 w-4 h-4 rounded-full bg-cyan-400 border-2 border-slate-950 cursor-nwse-resize shadow pointer-events-auto';
            resizeHandle.addEventListener('mousedown', (e) => {
              e.stopPropagation();
              pushSaHistory();
              saIsResizingItem = true;
              saActiveItem = item;
              saDragStartNorm = clientToSaNormalized(e.clientX, e.clientY);
              saDragOrigNorm = { fontSizeNorm: item.fontSizeNorm || 0.038 };
            });
            wrap.appendChild(resizeHandle);
          }

          layer.appendChild(wrap);
        }`,
    `        if (item.type === 'text') {
          const isEditing = saEditingTextId === item.id && !item.locked;
          const wrap = document.createElement('div');
          wrap.dataset.saId = item.id;
          wrap.style.position = 'absolute';
          wrap.style.left = \`\${Math.round((item.nx || 0) * w)}px\`;
          wrap.style.top = \`\${Math.round((item.ny || 0) * h)}px\`;
          wrap.style.pointerEvents = (saToolbarOpen && saTool !== 'cursor') ? 'auto' : 'none';
          wrap.style.zIndex = isEditing ? '40' : (isSelected ? '35' : '25');
          wrap.style.background = 'transparent';
          wrap.style.border = isEditing
            ? '1.5px dashed rgba(56, 189, 248, 0.9)'
            : (isSelected ? '1px dashed rgba(56, 189, 248, 0.65)' : '1px solid transparent');
          wrap.style.borderRadius = '6px';
          wrap.style.display = 'inline-block';

          if (item.reaction || item.locked) {
            const reactBadge = document.createElement('div');
            reactBadge.className = 'absolute -top-5 left-0 text-xs font-bold pointer-events-none select-none';
            reactBadge.style.textShadow = '0 1px 3px rgba(0,0,0,0.85)';
            reactBadge.textContent = ((item.locked ? '🔒 ' : '') + (item.reaction || '')).trim();
            wrap.appendChild(reactBadge);
          }

          const fontPx = Math.max(12, Math.round((item.fontSizeNorm || 0.038) * h));
          const textEl = document.createElement('div');
          textEl.className = 'sa-text-editable outline-none px-1.5 py-0.5';
          textEl.style.background = 'transparent';
          textEl.style.display = 'inline-block';
          textEl.style.minWidth = '20px';
          textEl.style.whiteSpace = 'pre';
          textEl.style.color = item.color || '#ffffff';
          textEl.style.fontSize = \`\${fontPx}px\`;
          textEl.style.fontWeight = '700';
          textEl.style.lineHeight = '1.25';
          textEl.style.textShadow = '0 1px 4px rgba(0,0,0,0.85)';
          textEl.style.cursor = item.locked ? 'default' : (isEditing ? 'text' : 'move');
          textEl.contentEditable = isEditing ? 'true' : 'false';
          textEl.innerText = (isEditing && activeTextVal !== null) ? activeTextVal : (item.text || 'Texto');

          textEl.addEventListener('dblclick', (e) => {
            if (item.locked) return;
            e.stopPropagation();
            pushSaHistory();
            saSelectedId = item.id;
            saEditingTextId = item.id;
            renderScreenAnnotateAll();
            setTimeout(() => {
              const el = layer.querySelector(\`[data-sa-id="\${item.id}"] .sa-text-editable\`);
              if (el) {
                el.focus();
                try {
                  const range = document.createRange();
                  range.selectNodeContents(el);
                  const sel = window.getSelection();
                  sel.removeAllRanges();
                  sel.addRange(range);
                } catch (err) {}
              }
            }, 15);
          });

          textEl.addEventListener('keydown', (e) => {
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
          });

          wrap.appendChild(textEl);

          wrap.addEventListener('mousedown', (e) => {
            if (e.button !== 0) return;
            if (saEditingTextId === item.id) return;
            e.stopPropagation();

            if (saTool === 'eraser') {
              if (item.locked) return;
              pushSaHistory();
              deleteSaItemById(item.id, true);
              return;
            }

            saSelectedId = item.id;
            saEditingTextId = null;
            if (!item.locked) {
              pushSaHistory();
              saIsDraggingItem = true;
              saActiveItem = item;
              saDragStartNorm = clientToSaNormalized(e.clientX, e.clientY);
              saDragOrigNorm = { nx: item.nx || 0, ny: item.ny || 0 };
            }
            renderScreenAnnotateAll();
          });

          if (isSelected || isEditing) {
            const miniBar = document.createElement('div');
            miniBar.className = 'absolute -top-8 left-0 flex items-center gap-1 bg-slate-900/95 border border-slate-600/70 rounded-full px-1.5 py-0.5 shadow-xl pointer-events-auto whitespace-nowrap';

            const lockBtn = document.createElement('button');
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
            miniBar.appendChild(lockBtn);

            ['👍', '❤️', '✅', '❓'].forEach((emoji) => {
              const rb = document.createElement('button');
              rb.type = 'button';
              rb.textContent = emoji;
              rb.title = 'Reacción ' + emoji;
              rb.className = 'text-[11px] px-1 py-0.5 rounded hover:bg-white/15 cursor-pointer' + (item.reaction === emoji ? ' bg-[#0e72ed]/60' : '');
              rb.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                pushSaHistory();
                item.reaction = item.reaction === emoji ? '' : emoji;
                renderScreenAnnotateAll();
                broadcastScreenAnnotateState('upsert', { item });
              });
              miniBar.appendChild(rb);
            });

            if (!item.locked) {
              const delBtn = document.createElement('button');
              delBtn.type = 'button';
              delBtn.textContent = '✕';
              delBtn.title = 'Eliminar texto';
              delBtn.className = 'w-4 h-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center cursor-pointer ml-0.5';
              delBtn.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                pushSaHistory();
                deleteSaItemById(item.id, true);
              });
              miniBar.appendChild(delBtn);
            }
            wrap.appendChild(miniBar);

            if (!item.locked) {
              const resizeHandle = document.createElement('div');
              resizeHandle.title = 'Arrastrar para redimensionar tamaño de texto';
              resizeHandle.className = 'absolute -bottom-2 -right-2 w-3.5 h-3.5 rounded-full bg-cyan-400 border-2 border-slate-950 cursor-nwse-resize shadow pointer-events-auto';
              resizeHandle.addEventListener('mousedown', (e) => {
                e.preventDefault();
                e.stopPropagation();
                pushSaHistory();
                saIsResizingItem = true;
                saActiveItem = item;
                saDragStartNorm = clientToSaNormalized(e.clientX, e.clientY);
                saDragOrigNorm = { fontSizeNorm: item.fontSizeNorm || 0.038 };
              });
              wrap.appendChild(resizeHandle);
            }
          }

          layer.appendChild(wrap);
        }`,
    `${filePath} rich compact text renderer`
  );

  // 2b. Replace the dark <textarea> inside stage capture-phase dblclick with the native compact inline editor (respecting !hitText.locked)
  c = replaceOrThrow(
    c,
    `          if (!hitText) return;
          e.stopPropagation();
          e.preventDefault();
          pushSaHistory();
          const { h: stageH } = getSaStagePixelSize();
          const fsPx = Math.max(12, Math.round((hitText.fontSizeNorm || 0.038) * stageH));
          const ta = document.createElement('textarea');
          ta.value = hitText.text || '';
          ta.style.position = 'fixed';
          ta.style.left = Math.round(rect.left + (hitText.nx || 0) * rect.width) + 'px';
          ta.style.top = Math.round(rect.top + (hitText.ny || 0) * rect.height) + 'px';
          ta.style.minWidth = '110px';
          ta.style.minHeight = '32px';
          ta.style.fontSize = fsPx + 'px';
          ta.style.fontWeight = '700';
          ta.style.color = hitText.color || '#ffffff';
          ta.style.background = 'rgba(15, 23, 42, 0.9)';
          ta.style.border = '2px solid #38bdf8';
          ta.style.borderRadius = '8px';
          ta.style.padding = '4px 8px';
          ta.style.zIndex = '100001';
          ta.style.outline = 'none';
          document.body.appendChild(ta);

          let done = false;
          const commitEdit = () => {
            if (done) return;
            done = true;
            const nextText = ta.value;
            ta.remove();
            if (nextText.trim()) {
              hitText.text = nextText;
              saEditingTextId = null;
              renderScreenAnnotateAll();
              broadcastScreenAnnotateState('upsert', { item: hitText });
              broadcastScreenAnnotateState('full_sync', { items: saItems });
            }
          };
          ta.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); commitEdit(); }
            else if (ev.key === 'Escape') { ev.preventDefault(); commitEdit(); }
          });
          ta.addEventListener('blur', commitEdit);
          setTimeout(() => { ta.focus(); ta.select(); }, 15);
        }, true);`,
    `          if (!hitText || hitText.locked) return;
          e.stopPropagation();
          e.preventDefault();
          pushSaHistory();
          saSelectedId = hitText.id;
          saEditingTextId = hitText.id;
          renderScreenAnnotateAll();
          setTimeout(() => {
            const el = document.querySelector(\`#screenAnnotateObjectsLayer [data-sa-id="\${hitText.id}"] .sa-text-editable\`);
            if (el) {
              el.focus();
              try {
                const range = document.createRange();
                range.selectNodeContents(el);
                const sel = window.getSelection();
                sel.removeAllRanges();
                sel.addRange(range);
              } catch (err) {}
            }
          }, 15);
        }, true);`,
    `${filePath} dblclick open native compact rich text editor`
  );

  // 2c. In stage mousedown: save active editable text before clearing saEditingTextId
  c = replaceOrThrow(
    c,
    `          if (saEditingTextId) {
            saEditingTextId = null;
            renderScreenAnnotateAll();
          }`,
    `          if (saEditingTextId) {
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
    `${filePath} save editing text on canvas mousedown`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Compact transparent rich text editor restored.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('RESTORE RICH TEXT EDITOR COMPLETE.');
