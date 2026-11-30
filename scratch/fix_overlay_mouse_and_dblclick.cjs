const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_overlay_mouse_and_dblclick] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Track annotateOpen in floatingShareState
  c = replaceOrThrow(
    c,
    `  sourceName: '',
  participantsVisible: false
};`,
    `  sourceName: '',
  participantsVisible: false,
  annotateOpen: false
};`,
    `${filePath} floatingShareState.annotateOpen`
  );

  // 1b. Update floatingShareBarWindow button to show "✏️ Cerrar anotación" in amber/red when annotateOpen is true
  c = replaceOrThrow(
    c,
    `      btnCams.classList.toggle('active', Boolean(st.participantsVisible));
    }`,
    `      btnCams.classList.toggle('active', Boolean(st.participantsVisible));

      if (st.annotateOpen) {
        btnAnnotate.textContent = '✏️ Cerrar anotación';
        btnAnnotate.style.background = '#d97706';
        btnAnnotate.style.borderColor = '#fbbf24';
        btnAnnotate.style.color = '#ffffff';
      } else {
        btnAnnotate.textContent = '✏️ Anotar';
        btnAnnotate.style.background = '';
        btnAnnotate.style.borderColor = '';
        btnAnnotate.style.color = '';
      }
    }`,
    `${filePath} floatingShareBarWindow btnAnnotate toggle visual`
  );

  // 1c. Update closeAnnotateOverlay to reset annotateOpen and push state to floating bar
  c = replaceOrThrow(
    c,
    `function closeAnnotateOverlay() {
  try { globalShortcut.unregister('Escape'); } catch (e) {}
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    try { annotateOverlayWindow.destroy(); } catch (e) {}
  }
  annotateOverlayWindow = null;
}`,
    `function closeAnnotateOverlay() {
  try { globalShortcut.unregister('Escape'); } catch (e) {}
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    try { annotateOverlayWindow.destroy(); } catch (e) {}
  }
  annotateOverlayWindow = null;
  floatingShareState.annotateOpen = false;
  pushStateToFloatingBar();
}`,
    `${filePath} closeAnnotateOverlay state sync`
  );

  // 1d. Put #saCanvas at z-index: 1 and #saToolbar at position: fixed; z-index: 2147483647; pointer-events: auto;
  c = replaceOrThrow(
    c,
    `  #saCanvas { position: fixed; inset: 0; width: 100vw; height: 100vh; display: block; cursor: crosshair; }
  #saToolbar {
    position: fixed; left: 16px; top: 50%; transform: translateY(-50%); z-index: 99999;`,
    `  #saCanvas { position: fixed; inset: 0; width: 100vw; height: 100vh; display: block; cursor: crosshair; z-index: 1; }
  #saToolbar {
    position: fixed; left: 16px; top: 50%; transform: translateY(-50%); z-index: 2147483647; pointer-events: auto;`,
    `${filePath} saToolbar z-index 2147483647 + saCanvas z-index 1`
  );

  // 1e. Add "🖱️ Ratón" button to #saToolbar + hover passthrough toggling + normalized dblclick in overlay HTML
  c = replaceOrThrow(
    c,
    `    <div class="grid2">
      <button class="tbtn" data-tool="select" title="Seleccionar / Mover">↖</button>
      <button class="tbtn" data-tool="move" title="Mover objeto">✥</button>`,
    `    <button class="tbtn" data-tool="mouse" style="width:100%;font-size:10px;height:28px;" title="Modo Ratón (pasar clics a Edge/PDF)">🖱️ Ratón</button>
    <div class="grid2">
      <button class="tbtn" data-tool="select" title="Seleccionar / Mover">↖</button>
      <button class="tbtn" data-tool="move" title="Mover objeto">✥</button>`,
    `${filePath} add Mouse passthrough button`
  );

  c = replaceOrThrow(
    c,
    `  function toNorm(clientX, clientY) {
    return {
      nx: Math.round(Math.max(0, Math.min(1, clientX / Math.max(1, canvas.width))) * 10000) / 10000,
      ny: Math.round(Math.max(0, Math.min(1, clientY / Math.max(1, canvas.height))) * 10000) / 10000
    };
  }`,
    `  function toNorm(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const rw = Math.max(1, rect.width || canvas.width || 1);
    const rh = Math.max(1, rect.height || canvas.height || 1);
    return {
      nx: Math.round(Math.max(0, Math.min(1, (clientX - rect.left) / rw)) * 10000) / 10000,
      ny: Math.round(Math.max(0, Math.min(1, (clientY - rect.top) / rh)) * 10000) / 10000
    };
  }`,
    `${filePath} overlay toNorm using getBoundingClientRect`
  );

  c = replaceOrThrow(
    c,
    `      if (val) {
        item.text = val;
        renderAll();
        sendSync('upsert', { item });
      }`,
    `      if (val) {
        item.text = val;
        renderAll();
        sendSync('upsert', { item });
        sendSync('full_sync', { items });
      }`,
    `${filePath} overlay text edit upsert + full_sync`
  );

  c = replaceOrThrow(
    c,
    `  function setTool(t) {
    tool = t;
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    canvas.style.cursor = (t === 'select' || t === 'move') ? 'default' : 'crosshair';
  }`,
    `  const toolbarEl = document.getElementById('saToolbar');
  function setTool(t) {
    tool = t;
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    if (t === 'mouse') {
      canvas.style.cursor = 'default';
      canvas.style.pointerEvents = 'none';
      window.electronAPI?.sendFloatingBarAction?.('annotate:passthrough:on');
    } else {
      canvas.style.pointerEvents = 'auto';
      canvas.style.cursor = (t === 'select' || t === 'move') ? 'default' : 'crosshair';
      window.electronAPI?.sendFloatingBarAction?.('annotate:passthrough:off');
    }
  }
  toolbarEl.addEventListener('mouseenter', () => {
    if (tool === 'mouse') {
      window.electronAPI?.sendFloatingBarAction?.('annotate:passthrough:off');
    }
  });
  toolbarEl.addEventListener('mouseleave', () => {
    if (tool === 'mouse') {
      window.electronAPI?.sendFloatingBarAction?.('annotate:passthrough:on');
    }
  });`,
    `${filePath} overlay setTool mouse passthrough + toolbar hover`
  );

  c = replaceOrThrow(
    c,
    `  // Double-click anywhere on canvas to edit existing text inline
  canvas.addEventListener('dblclick', (e) => {
    const pt = toNorm(e.clientX, e.clientY);
    const hit = hitTestItem(pt.nx, pt.ny);
    if (hit && hit.type === 'text') {
      pushHist();
      openInlineTextEditor(hit, false);
    }
  });`,
    `  // Double-click anywhere on canvas (normalized coordinates) to edit existing text inline
  canvas.addEventListener('dblclick', (e) => {
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    let hitText = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type !== 'text') continue;
      const b = getTextBoundsPx(it);
      const leftN = (b.x - 10) / Math.max(1, canvas.width);
      const rightN = (b.x + b.w + 10) / Math.max(1, canvas.width);
      const topN = (b.y - 10) / Math.max(1, canvas.height);
      const botN = (b.y + b.h + 10) / Math.max(1, canvas.height);
      if (nx >= leftN && nx <= rightN && ny >= topN && ny <= botN) {
        hitText = it;
        break;
      }
    }
    if (hitText) {
      pushHist();
      openInlineTextEditor(hitText, false);
    }
  });`,
    `${filePath} overlay normalized dblclick hit test`
  );

  // 1f. Mark annotateOpen = true when ready-to-show, reset on closed, and handle annotate:passthrough:on/off in IPC
  c = replaceOrThrow(
    c,
    `        try {
          globalShortcut.unregister('Escape');
          globalShortcut.register('Escape', () => closeAnnotateOverlay());
        } catch (e) {}
        pushStateToFloatingBar();
      }
    });
    annotateOverlayWindow.on('closed', () => {
      try { globalShortcut.unregister('Escape'); } catch (e) {}
      annotateOverlayWindow = null;
    });`,
    `        floatingShareState.annotateOpen = true;
        try {
          globalShortcut.unregister('Escape');
          globalShortcut.register('Escape', () => closeAnnotateOverlay());
        } catch (e) {}
        pushStateToFloatingBar();
      }
    });
    annotateOverlayWindow.on('closed', () => {
      try { globalShortcut.unregister('Escape'); } catch (e) {}
      annotateOverlayWindow = null;
      floatingShareState.annotateOpen = false;
      pushStateToFloatingBar();
    });`,
    `${filePath} annotateOpen ready-to-show / closed`
  );

  c = replaceOrThrow(
    c,
    `    if (typeof action === 'string' && action.startsWith('annotate:')) {
      if (action === 'annotate:close') {
        hideAnnotateOverlayWindow();
        return true;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }`,
    `    if (typeof action === 'string' && action.startsWith('annotate:')) {
      if (action === 'annotate:close') {
        closeAnnotateOverlay();
        return true;
      }
      if (action === 'annotate:passthrough:on') {
        if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
          annotateOverlayWindow.setIgnoreMouseEvents(true, { forward: true });
        }
        return true;
      }
      if (action === 'annotate:passthrough:off') {
        if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
          annotateOverlayWindow.setIgnoreMouseEvents(false);
        }
        return true;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }`,
    `${filePath} IPC annotate:passthrough:on/off`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched cleanly.`);
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 2. Normalized-coordinate dblclick on #screenAnnotateStage in host.html & student.html
  c = replaceOrThrow(
    c,
    `        stage.addEventListener('dblclick', (e) => {
          if (!saToolbarOpen) return;
          const pt = clientToSaNormalized(e.clientX, e.clientY);
          let hitText = null;
          for (let i = saItems.length - 1; i >= 0; i--) {
            if (saItems[i].type === 'text' && isPointNearSaItem(saItems[i], pt.nx, pt.ny)) {
              hitText = saItems[i];
              break;
            }
          }
          if (!hitText) return;
          e.stopPropagation();
          e.preventDefault();
          pushSaHistory();
          const rect = stage.getBoundingClientRect();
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
            }
          };`,
    `        stage.addEventListener('dblclick', (e) => {
          if (!saToolbarOpen && !isAnyScreenShareActive()) return;
          const rect = stage.getBoundingClientRect();
          const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
          const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
          let hitText = null;
          for (let i = saItems.length - 1; i >= 0; i--) {
            const it = saItems[i];
            if (it.type !== 'text') continue;
            const b = getSaItemNormalizedBounds(it);
            const pad = 0.018;
            if ((nx >= b.left - pad && nx <= b.right + pad && ny >= b.top - pad && ny <= b.bottom + pad) || isPointNearSaItem(it, nx, ny)) {
              hitText = it;
              break;
            }
          }
          if (!hitText) return;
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
          };`,
    `${filePath} normalized dblclick + full_sync`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Normalized dblclick text edit applied.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('FIX OVERLAY MOUSE + DBLCLICK COMPLETE.');
