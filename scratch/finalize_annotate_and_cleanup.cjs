const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[finalize_annotate_and_cleanup] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 3. Remove shareBorderProc PowerShell/WinForms subprocess -> clean no-op showShareBorderWindow / hideShareBorderWindow
  c = replaceOrThrow(
    c,
    `let shareBorderProc = null;`,
    `// Borde verde externo deshabilitado (no-op limpio; se mantiene la píldora inferior y banner superior)`,
    `${filePath} remove shareBorderProc var`
  );

  const bStart = '// Capa 1 (Fondo del overlay):';
  const bEnd = 'const showShareBorderOverlay = showShareBorderWindow;';
  const bsIdx = c.indexOf(bStart);
  const beIdx = c.indexOf(bEnd);
  if (bsIdx === -1 || beIdx === -1) {
    throw new Error(`[finalize_annotate_and_cleanup] Border block not found in ${filePath}`);
  }
  const cleanBorderBlock = `// Borde verde externo limpiado (no-op)
function hideShareBorderWindow() {}
const hideShareBorderOverlay = hideShareBorderWindow;
async function showShareBorderWindow() {}
const showShareBorderOverlay = showShareBorderWindow;`;
  c = c.slice(0, bsIdx) + cleanBorderBlock + c.slice(beIdx + bEnd.length);

  // 1. Replace annotatePaletteWindow with full-monitor transparent annotateOverlayWindow
  c = replaceOrThrow(
    c,
    `let annotatePaletteWindow = null;`,
    `let annotateOverlayWindow = null;`,
    `${filePath} rename annotatePaletteWindow to annotateOverlayWindow`
  );

  const pStart = 'function hideAnnotatePaletteWindow() {';
  const pEnd = 'async function enterFloatingShareMode(opts = {}) {';
  const psIdx = c.indexOf(pStart);
  const peIdx = c.indexOf(pEnd);
  if (psIdx === -1 || peIdx === -1) {
    throw new Error(`[finalize_annotate_and_cleanup] annotatePaletteWindow block not found in ${filePath}`);
  }

  const newAnnotateOverlayBlock = `function hideAnnotateOverlayWindow() {
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    try { annotateOverlayWindow.destroy(); } catch (e) {}
  }
  annotateOverlayWindow = null;
}
const hideAnnotatePaletteWindow = hideAnnotateOverlayWindow;

function toggleAnnotateOverlayWindow() {
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    hideAnnotateOverlayWindow();
    return;
  }
  try {
    const targetDisplay = screen.getPrimaryDisplay();
    const bounds = (targetDisplay && targetDisplay.bounds)
      ? targetDisplay.bounds
      : { x: 0, y: 0, width: 1920, height: 1080 };

    annotateOverlayWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      hasShadow: false,
      fullscreenable: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    annotateOverlayWindow.setAlwaysOnTop(true, 'screen-saver');
    try { annotateOverlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}

    const overlayHtml = \`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  html, body { width: 100vw; height: 100vh; overflow: hidden; background: transparent; position: relative; }
  #saCanvas { position: fixed; inset: 0; width: 100vw; height: 100vh; display: block; cursor: crosshair; }
  #saToolbar {
    position: fixed; left: 16px; top: 50%; transform: translateY(-50%); z-index: 99999;
    width: 78px; max-height: 78vh; overflow-y: auto;
    background: rgba(24, 26, 31, 0.95); border: 1.5px solid rgba(255,255,255,0.16);
    border-radius: 16px; padding: 8px 6px; color: #f8fafc;
    display: flex; flex-direction: column; align-items: center; gap: 6px;
    box-shadow: 0 14px 34px rgba(0, 0, 0, 0.55);
  }
  .grid2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 4px; width: 100%; }
  .tbtn {
    border: 1px solid rgba(255,255,255,0.08); background: rgba(30, 41, 59, 0.72);
    color: #e2e8f0; border-radius: 9px; height: 30px; font-size: 13px; font-weight: 700;
    cursor: pointer; display: flex; align-items: center; justify-content: center;
    transition: background .14s, border-color .14s, color .14s;
  }
  .tbtn:hover { background: rgba(51, 65, 85, 0.95); color: #fff; }
  .tbtn.active { background: #0e72ed; border-color: #60a5fa; color: #fff; }
  .tbtn.danger { color: #fda4af; }
  .tbtn.danger:hover { background: rgba(225, 29, 72, 0.35); color: #fff; }
  .sep { width: 100%; height: 1px; background: rgba(255,255,255,0.15); margin: 1px 0; }
  .colors { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px; justify-items: center; width: 100%; padding: 2px 0; }
  .sw {
    width: 17px; height: 17px; border-radius: 999px; border: 2px solid transparent; cursor: pointer;
    transition: transform .12s, border-color .12s;
  }
  .sw.active { border-color: #fff; transform: scale(1.16); }
  select#saSize {
    width: 100%; background: #1e293b; color: #fff; border: 1px solid #475569;
    border-radius: 7px; font-size: 10px; padding: 3px 2px; cursor: pointer;
  }
  .inline-editor {
    position: fixed; z-index: 100000; min-width: 120px; min-height: 32px;
    background: rgba(15, 23, 42, 0.88); border: 2px solid #38bdf8; border-radius: 8px;
    padding: 4px 8px; outline: none; font-weight: 700; line-height: 1.25;
    resize: both; overflow: hidden; box-shadow: 0 8px 20px rgba(0,0,0,0.45);
    user-select: text;
  }
</style>
</head>
<body>
  <canvas id="saCanvas"></canvas>
  <div id="saToolbar">
    <div class="grid2">
      <button class="tbtn" data-tool="select" title="Seleccionar / Mover">↖</button>
      <button class="tbtn" data-tool="move" title="Mover objeto">✥</button>
      <button class="tbtn active" data-tool="pen" title="Lápiz">✏️</button>
      <button class="tbtn" data-tool="highlighter" title="Resaltador">🖍️</button>
      <button class="tbtn" data-tool="text" title="Texto (doble clic para editar)">A</button>
      <button class="tbtn" data-tool="rect" title="Rectángulo">▭</button>
      <button class="tbtn" data-tool="ellipse" title="Círculo / Elipse">◯</button>
      <button class="tbtn" data-tool="arrow" title="Flecha">➜</button>
      <button class="tbtn" data-tool="eraser" style="grid-column:span 2;" title="Borrador">⌫</button>
    </div>
    <div class="sep"></div>
    <div class="colors">
      <button class="sw active" data-color="#ef4444" style="background:#ef4444" title="Rojo"></button>
      <button class="sw" data-color="#0e72ed" style="background:#0e72ed" title="Azul"></button>
      <button class="sw" data-color="#10b981" style="background:#10b981" title="Verde"></button>
      <button class="sw" data-color="#f59e0b" style="background:#f59e0b" title="Amarillo"></button>
      <button class="sw" data-color="#ffffff" style="background:#ffffff" title="Blanco"></button>
      <button class="sw" data-color="#000000" style="background:#000000;border-color:#64748b" title="Negro"></button>
    </div>
    <div class="sep"></div>
    <select id="saSize" title="Grosor / Tamaño">
      <option value="3">Fino</option>
      <option value="5" selected>Medio</option>
      <option value="9">Grueso</option>
    </select>
    <div class="grid2">
      <button class="tbtn" id="btnUndo" title="Deshacer">↩</button>
      <button class="tbtn" id="btnRedo" title="Rehacer">↪</button>
      <button class="tbtn danger" id="btnClear" title="Limpiar todo">🗑</button>
      <button class="tbtn" id="btnClose" title="Cerrar anotación (devolver clics)">✕</button>
    </div>
  </div>
<script>
  const canvas = document.getElementById('saCanvas');
  const ctx = canvas.getContext('2d');
  let items = [];
  let history = [];
  let redoStack = [];
  let tool = 'pen';
  let color = '#ef4444';
  let size = 5;
  let isDrawing = false;
  let isDragging = false;
  let isErasing = false;
  let activeItem = null;
  let dragStart = null;
  let dragOrig = null;
  let activeEditor = null;

  function resizeCanvas() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    renderAll();
  }
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();

  function sendSync(action, payload) {
    try {
      window.electronAPI?.sendFloatingBarAction?.(Object.assign({ type: 'sa-overlay-sync', action }, payload || {}));
    } catch (e) {}
  }

  function pushHist() {
    history.push(JSON.stringify(items));
    if (history.length > 40) history.shift();
    redoStack = [];
  }

  function toNorm(clientX, clientY) {
    return {
      nx: Math.round(Math.max(0, Math.min(1, clientX / Math.max(1, canvas.width))) * 10000) / 10000,
      ny: Math.round(Math.max(0, Math.min(1, clientY / Math.max(1, canvas.height))) * 10000) / 10000
    };
  }

  function getTextBoundsPx(it) {
    const fsPx = Math.max(14, Math.round((it.fontSizeNorm || 0.038) * canvas.height));
    ctx.save();
    ctx.font = '700 ' + fsPx + 'px system-ui, -apple-system, sans-serif';
    const lines = String(it.text || 'Texto').split('\\n');
    let maxW = 60;
    for (const ln of lines) {
      const m = ctx.measureText(ln).width;
      if (m > maxW) maxW = m;
    }
    ctx.restore();
    const x = (it.nx || 0) * canvas.width;
    const y = (it.ny || 0) * canvas.height;
    const h = Math.max(fsPx * 1.3, lines.length * fsPx * 1.28);
    return { x: x - 6, y: y - 4, w: maxW + 16, h: h + 10, fsPx };
  }

  function hitTestItem(nx, ny) {
    const px = nx * canvas.width;
    const py = ny * canvas.height;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type === 'text') {
        const b = getTextBoundsPx(it);
        if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return it;
      } else if (it.type === 'shape') {
        const x1 = Math.min(it.nx, it.nx + (it.nw || 0)) * canvas.width - 10;
        const x2 = Math.max(it.nx, it.nx + (it.nw || 0)) * canvas.width + 10;
        const y1 = Math.min(it.ny, it.ny + (it.nh || 0)) * canvas.height - 10;
        const y2 = Math.max(it.ny, it.ny + (it.nh || 0)) * canvas.height + 10;
        if (px >= x1 && px <= x2 && py >= y1 && py <= y2) return it;
      } else if (it.type === 'stroke' && Array.isArray(it.points)) {
        for (const p of it.points) {
          if (Math.hypot(p.nx * canvas.width - px, p.ny * canvas.height - py) <= 14) return it;
        }
      }
    }
    return null;
  }

  function renderAll() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const w = canvas.width;
    const h = canvas.height;
    for (const it of items) {
      if (it.type === 'stroke' && Array.isArray(it.points) && it.points.length > 0) {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.strokeStyle = it.color || '#ef4444';
        ctx.globalAlpha = it.isHighlighter ? 0.36 : 1;
        ctx.lineWidth = Math.max(2, (it.sizeNorm || 0.004) * w);
        ctx.beginPath();
        ctx.moveTo(it.points[0].nx * w, it.points[0].ny * h);
        for (let i = 1; i < it.points.length; i++) {
          ctx.lineTo(it.points[i].nx * w, it.points[i].ny * h);
        }
        ctx.stroke();
        ctx.restore();
      } else if (it.type === 'shape') {
        const x = it.nx * w;
        const y = it.ny * h;
        const sw = (it.nw || 0) * w;
        const sh = (it.nh || 0) * h;
        ctx.save();
        ctx.strokeStyle = it.color || '#ef4444';
        ctx.fillStyle = it.color || '#ef4444';
        ctx.lineWidth = Math.max(2, (it.sizeNorm || 0.004) * w);
        if (it.shape === 'rect') {
          ctx.strokeRect(x, y, sw, sh);
        } else if (it.shape === 'ellipse') {
          ctx.beginPath();
          ctx.ellipse(x + sw / 2, y + sh / 2, Math.abs(sw / 2), Math.abs(sh / 2), 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (it.shape === 'arrow') {
          const x2 = x + sw;
          const y2 = y + sh;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x2, y2);
          ctx.stroke();
          const ang = Math.atan2(y2 - y, x2 - x);
          const head = Math.max(12, ctx.lineWidth * 3.2);
          ctx.beginPath();
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(ang - Math.PI / 6), y2 - head * Math.sin(ang - Math.PI / 6));
          ctx.lineTo(x2 - head * Math.cos(ang + Math.PI / 6), y2 - head * Math.sin(ang + Math.PI / 6));
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      } else if (it.type === 'text') {
        const fsPx = Math.max(14, Math.round((it.fontSizeNorm || 0.038) * h));
        ctx.save();
        ctx.font = '700 ' + fsPx + 'px system-ui, -apple-system, sans-serif';
        ctx.textBaseline = 'top';
        ctx.shadowColor = 'rgba(0,0,0,0.85)';
        ctx.shadowBlur = 4;
        ctx.fillStyle = it.color || '#ffffff';
        const lines = String(it.text || 'Texto').split('\\n');
        lines.forEach((ln, idx) => {
          ctx.fillText(ln, (it.nx || 0) * w, (it.ny || 0) * h + idx * fsPx * 1.25);
        });
        ctx.restore();
      }
    }
  }

  function openInlineTextEditor(item, isNew) {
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
  }

  function setTool(t) {
    tool = t;
    document.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === t));
    canvas.style.cursor = (t === 'select' || t === 'move') ? 'default' : 'crosshair';
  }

  document.querySelectorAll('[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  document.querySelectorAll('[data-color]').forEach(s => {
    s.addEventListener('click', () => {
      color = s.dataset.color;
      document.querySelectorAll('[data-color]').forEach(x => x.classList.remove('active'));
      s.classList.add('active');
    });
  });
  document.getElementById('saSize').addEventListener('change', (e) => { size = parseInt(e.target.value, 10) || 5; });
  document.getElementById('btnUndo').addEventListener('click', () => {
    if (!history.length) return;
    redoStack.push(JSON.stringify(items));
    items = JSON.parse(history.pop());
    renderAll();
    sendSync('full_sync', { items });
  });
  document.getElementById('btnRedo').addEventListener('click', () => {
    if (!redoStack.length) return;
    history.push(JSON.stringify(items));
    items = JSON.parse(redoStack.pop());
    renderAll();
    sendSync('full_sync', { items });
  });
  document.getElementById('btnClear').addEventListener('click', () => {
    if (!items.length) return;
    pushHist();
    items = [];
    renderAll();
    sendSync('clear', {});
  });
  document.getElementById('btnClose').addEventListener('click', () => {
    window.electronAPI?.sendFloatingBarAction?.('annotate:close');
  });

  // Double-click anywhere on canvas to edit existing text inline
  canvas.addEventListener('dblclick', (e) => {
    const pt = toNorm(e.clientX, e.clientY);
    const hit = hitTestItem(pt.nx, pt.ny);
    if (hit && hit.type === 'text') {
      pushHist();
      openInlineTextEditor(hit, false);
    }
  });

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || activeEditor) return;
    const pt = toNorm(e.clientX, e.clientY);
    if (tool === 'select' || tool === 'move') {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit) {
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
    }
    if (tool === 'pen' || tool === 'highlighter') {
      pushHist();
      isDrawing = true;
      const pxSize = tool === 'highlighter' ? Math.max(16, size * 3.2) : size;
      activeItem = {
        id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: 'stroke',
        color,
        isHighlighter: tool === 'highlighter',
        sizeNorm: Math.round((pxSize / Math.max(1, canvas.width)) * 10000) / 10000,
        points: [pt]
      };
      items.push(activeItem);
      renderAll();
      return;
    }
    if (tool === 'rect' || tool === 'ellipse' || tool === 'arrow') {
      pushHist();
      isDrawing = true;
      activeItem = {
        id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: 'shape',
        shape: tool,
        color,
        sizeNorm: Math.round((size / Math.max(1, canvas.width)) * 10000) / 10000,
        nx: pt.nx, ny: pt.ny, nw: 0.001, nh: 0.001
      };
      items.push(activeItem);
      renderAll();
      return;
    }
    if (tool === 'text') {
      const existing = hitTestItem(pt.nx, pt.ny);
      if (existing && existing.type === 'text') {
        pushHist();
        openInlineTextEditor(existing, false);
        return;
      }
      pushHist();
      const fsNorm = size <= 3 ? 0.032 : (size <= 5 ? 0.042 : 0.056);
      const newText = {
        id: 'sa_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        type: 'text',
        nx: pt.nx,
        ny: Math.max(0, pt.ny - fsNorm / 2),
        fontSizeNorm: fsNorm,
        color,
        text: ''
      };
      items.push(newText);
      renderAll();
      openInlineTextEditor(newText, true);
    }
  });

  function finishDrag() {
    if (!isDrawing && !isDragging && !isErasing) return;
    if (isDrawing && activeItem) sendSync('upsert', { item: activeItem });
    isDrawing = false;
    isDragging = false;
    isErasing = false;
    activeItem = null;
    dragStart = null;
    dragOrig = null;
  }

  window.addEventListener('mousemove', (e) => {
    if (!isDrawing && !isDragging && !isErasing) return;
    if (typeof e.buttons === 'number' && e.buttons === 0) { finishDrag(); return; }
    const pt = toNorm(e.clientX, e.clientY);
    if (isDrawing && activeItem) {
      if (activeItem.type === 'stroke') activeItem.points.push(pt);
      else if (activeItem.type === 'shape') {
        activeItem.nw = Math.round((pt.nx - activeItem.nx) * 10000) / 10000;
        activeItem.nh = Math.round((pt.ny - activeItem.ny) * 10000) / 10000;
      }
      renderAll();
      sendSync('upsert', { item: activeItem });
    } else if (isErasing) {
      const hit = hitTestItem(pt.nx, pt.ny);
      if (hit) {
        items = items.filter(x => x.id !== hit.id);
        renderAll();
        sendSync('delete', { id: hit.id });
      }
    } else if (isDragging && activeItem && dragStart && dragOrig) {
      const dnx = pt.nx - dragStart.nx;
      const dny = pt.ny - dragStart.ny;
      if (activeItem.type === 'stroke' && Array.isArray(dragOrig.points)) {
        activeItem.points = dragOrig.points.map(p => ({ nx: Math.max(0, Math.min(1, p.nx + dnx)), ny: Math.max(0, Math.min(1, p.ny + dny)) }));
      } else {
        activeItem.nx = Math.max(0, Math.min(0.98, dragOrig.nx + dnx));
        activeItem.ny = Math.max(0, Math.min(0.98, dragOrig.ny + dny));
      }
      renderAll();
      sendSync('upsert', { item: activeItem });
    }
  });

  window.addEventListener('mouseup', finishDrag, true);
  window.addEventListener('pointerup', finishDrag, true);
  window.addEventListener('blur', finishDrag);
  document.addEventListener('mouseleave', finishDrag);

  window.electronAPI?.onFloatingShareStateUpdate?.((st) => {
    if (st && Array.isArray(st.saItems) && !isDrawing && !isDragging) {
      items = st.saItems;
      renderAll();
    }
  });
</script>
</body>
</html>\`;

    annotateOverlayWindow.once('ready-to-show', () => {
      if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
        annotateOverlayWindow.show();
        annotateOverlayWindow.setAlwaysOnTop(true, 'screen-saver');
        pushStateToFloatingBar();
      }
    });
    annotateOverlayWindow.on('closed', () => {
      annotateOverlayWindow = null;
    });
    annotateOverlayWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(overlayHtml));
  } catch (err) {
    console.error('Error mostrando annotateOverlayWindow:', err);
  }
}
const toggleAnnotatePaletteWindow = toggleAnnotateOverlayWindow;

`;

  c = c.slice(0, psIdx) + newAnnotateOverlayBlock + c.slice(peIdx);

  // Also forward state to annotateOverlayWindow in pushStateToFloatingBar()
  c = replaceOrThrow(
    c,
    `  if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
    try {
      floatingParticipantsWindow.webContents.send('floating-share-state-update', snapshot);
    } catch (e) {}
  }
}`,
    `  if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
    try {
      floatingParticipantsWindow.webContents.send('floating-share-state-update', snapshot);
    } catch (e) {}
  }
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    try {
      annotateOverlayWindow.webContents.send('floating-share-state-update', snapshot);
    } catch (e) {}
  }
}`,
    `${filePath} pushStateToFloatingBar to annotateOverlayWindow`
  );

  // Handle object actions (`{ type: 'sa-overlay-sync', ... }`) in floating-bar-action IPC
  c = replaceOrThrow(
    c,
    `    if (action === 'toggle-annotate' || action === 'annotate') {
      toggleAnnotatePaletteWindow();
      return true;
    }
    if (typeof action === 'string' && action.startsWith('annotate:')) {
      if (action === 'annotate:close') {
        hideAnnotatePaletteWindow();
        return true;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }`,
    `    if (action === 'toggle-annotate' || action === 'annotate') {
      toggleAnnotateOverlayWindow();
      return true;
    }
    if (action && typeof action === 'object' && action.type === 'sa-overlay-sync') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }
    if (typeof action === 'string' && action.startsWith('annotate:')) {
      if (action === 'annotate:close') {
        hideAnnotateOverlayWindow();
        return true;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', action);
      }
      return true;
    }`,
    `${filePath} handle sa-overlay-sync IPC`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] annotateOverlayWindow + border cleanup applied.`);
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1b. Receive sa-overlay-sync from annotateOverlayWindow and sync live via WebRTC/Supabase Broadcast
  c = replaceOrThrow(
    c,
    `        } else if (typeof action === 'string' && action.startsWith('annotate:tool:')) {`,
    `        } else if (action && typeof action === 'object' && action.type === 'sa-overlay-sync') {
          if (action.action === 'upsert' && action.item) {
            upsertSaItemLocal(action.item);
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('upsert', { item: action.item });
          } else if (action.action === 'delete' && action.id) {
            deleteSaItemById(action.id, true);
          } else if (action.action === 'clear') {
            saItems = [];
            saSelectedId = null;
            saEditingTextId = null;
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('clear');
          } else if (action.action === 'full_sync' && Array.isArray(action.items)) {
            saItems = action.items;
            renderScreenAnnotateAll();
            broadcastScreenAnnotateState('full_sync', { items: saItems });
          }
        } else if (typeof action === 'string' && action.startsWith('annotate:tool:')) {`,
    `${filePath} handle sa-overlay-sync in renderer`
  );

  // Also include saItems in syncElectronFloatingShareState() so overlay stays in sync with remote drawings
  c = replaceOrThrow(
    c,
    `          participants: isSharingScreen ? collectFloatingParticipantsSnapshot() : []
        });`,
    `          participants: isSharingScreen ? collectFloatingParticipantsSnapshot() : [],
          saItems: Array.isArray(saItems) ? saItems : []
        });`,
    `${filePath} include saItems in floating state`
  );

  // 2. Add dblclick inline text editor on #screenAnnotateStage / canvas
  c = replaceOrThrow(
    c,
    `        stage.addEventListener('mousedown', (e) => {`,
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
          };
          ta.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); commitEdit(); }
            else if (ev.key === 'Escape') { ev.preventDefault(); commitEdit(); }
          });
          ta.addEventListener('blur', commitEdit);
          setTimeout(() => { ta.focus(); ta.select(); }, 15);
        });

        stage.addEventListener('mousedown', (e) => {`,
    `${filePath} stage dblclick inline text editor`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Overlay sync + dblclick text editor applied.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('FINALIZE ANNOTATE + CLEANUP COMPLETE.');
