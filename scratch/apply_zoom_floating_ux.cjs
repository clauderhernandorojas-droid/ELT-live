const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const normTargetCRLF = target.replace(/\r?\n/g, '\r\n');
  const normReplCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(normTargetCRLF)) {
    return content.replace(normTargetCRLF, normReplCRLF);
  }
  const normTargetLF = target.replace(/\r?\n/g, '\n');
  const normReplLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(normTargetLF)) {
    return content.replace(normTargetLF, normReplLF);
  }
  throw new Error(`[apply_zoom_floating_ux] Anchor not found: ${label}`);
}

// ============================================================================
// 1. Patch preload.js
// ============================================================================
function patchPreload() {
  const filePath = 'preload.js';
  let c = fs.readFileSync(filePath, 'utf8');
  if (c.includes('enterFloatingShareMode')) {
    console.log('[preload.js] Already patched, skipping.');
    return;
  }
  c = replaceOrThrow(
    c,
    `  showShareBorder: (opts) => ipcRenderer.invoke('show-share-border', opts),
  hideShareBorder: () => ipcRenderer.invoke('hide-share-border'),`,
    `  showShareBorder: (opts) => ipcRenderer.invoke('show-share-border', opts),
  hideShareBorder: () => ipcRenderer.invoke('hide-share-border'),
  enterFloatingShareMode: (opts) => ipcRenderer.invoke('enter-floating-share-mode', opts),
  exitFloatingShareMode: () => ipcRenderer.invoke('exit-floating-share-mode'),
  updateFloatingShareState: (state) => ipcRenderer.invoke('update-floating-share-state', state),
  sendFloatingBarAction: (action) => ipcRenderer.invoke('floating-bar-action', action),
  onFloatingBarAction: (callback) => {
    ipcRenderer.on('floating-bar-action', (_event, action) => callback(action));
  },
  onFloatingShareStateUpdate: (callback) => {
    ipcRenderer.on('floating-share-state-update', (_event, state) => callback(state));
  },`,
    'preload.js showShareBorder/hideShareBorder'
  );
  fs.writeFileSync(filePath, c, 'utf8');
  console.log('[preload.js] Patched successfully.');
}

// ============================================================================
// 2. Patch main-host.js & main-student.js
// ============================================================================
function buildElectronFloatingBlock(roleLabel) {
  return `const { app, BrowserWindow, session, ipcMain, desktopCapturer, shell, screen } = require('electron');
const { execFile } = require('child_process');
const path = require('path');

let mainWindow = null;
let shareBorderWindows = [];
let floatingShareBarWindow = null;
let floatingParticipantsWindow = null;
let floatingShareState = {
  active: false,
  audioEnabled: false,
  videoEnabled: false,
  sourceName: '',
  participantsVisible: false
};

function getOwnElectronMediaSourceIds() {
  return new Set(
    BrowserWindow.getAllWindows()
      .filter(w => w && !w.isDestroyed() && typeof w.getMediaSourceId === 'function')
      .map(w => w.getMediaSourceId())
  );
}

function parseWindowHwndFromSourceId(sourceId) {
  const m = String(sourceId || '').match(/^window:(\\d+):/i);
  return m ? m[1] : null;
}

function getWin32WindowRectAsync(hwnd) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32' || !hwnd) return resolve(null);
    const psScript = [
      'Add-Type @"',
      'using System;',
      'using System.Runtime.InteropServices;',
      'public class WinRectHelper {',
      '  [StructLayout(LayoutKind.Sequential)]',
      '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '}',
      '"@',
      \`$h = [IntPtr]::new([int64]${'${hwnd}'});\`,
      '$r = New-Object WinRectHelper+RECT;',
      'if ([WinRectHelper]::GetWindowRect($h, [ref]$r)) {',
      '  Write-Output ("$($r.Left),$($r.Top),$($r.Right - $r.Left),$($r.Bottom - $r.Top)")',
      '}'
    ].join('\\n');
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 2500 }, (err, stdout) => {
      if (err || !stdout) return resolve(null);
      const parts = String(stdout).trim().split(',').map(n => parseInt(n, 10));
      if (parts.length !== 4 || parts.some(isNaN) || parts[2] < 40 || parts[3] < 40) return resolve(null);
      const rawRect = { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
      try {
        if (typeof screen.screenToDipRect === 'function') {
          const dip = screen.screenToDipRect(mainWindow || null, rawRect);
          if (dip && dip.width > 40 && dip.height > 40) return resolve(dip);
        }
      } catch (e) {}
      resolve(rawRect);
    });
  });
}

function bringWin32WindowToFront(hwnd) {
  if (process.platform !== 'win32' || !hwnd) return;
  const psScript = [
    'Add-Type @"',
    'using System;',
    'using System.Runtime.InteropServices;',
    'public class WinFocusHelper {',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
    '}',
    '"@',
    \`$h = [IntPtr]::new([int64]${'${hwnd}'});\`,
    '[WinFocusHelper]::ShowWindow($h, 9) | Out-Null;',
    '[WinFocusHelper]::SetForegroundWindow($h) | Out-Null;'
  ].join('\\n');
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 2500 }, () => {});
}

// Capa 1 (Fondo del overlay): 4 franjas opacas de 4px en verde esmeralda (#22c55e)
function hideShareBorderWindow() {
  for (const w of shareBorderWindows) {
    if (w && !w.isDestroyed()) {
      try { w.destroy(); } catch (e) {}
    }
  }
  shareBorderWindows = [];
}
const hideShareBorderOverlay = hideShareBorderWindow;

async function showShareBorderWindow(opts = {}) {
  try {
    hideShareBorderWindow();
    const allDisplays = screen.getAllDisplays();
    let targetDisplay = screen.getPrimaryDisplay();

    if (opts && opts.sourceId && String(opts.sourceId).startsWith('screen:')) {
      const parts = String(opts.sourceId).split(':');
      const maybeDisplayId = parts[1];
      const matched = allDisplays.find((d, idx) => String(d.id) === String(maybeDisplayId) || String(idx) === String(maybeDisplayId));
      if (matched) targetDisplay = matched;
    } else if (mainWindow && !mainWindow.isDestroyed()) {
      const winDisplay = screen.getDisplayMatching(mainWindow.getBounds());
      if (winDisplay) targetDisplay = winDisplay;
    }

    let bounds = (targetDisplay && targetDisplay.bounds)
      ? { ...targetDisplay.bounds }
      : { x: 0, y: 0, width: 1920, height: 1080 };

    if (opts && !opts.isScreen && opts.sourceId) {
      const hwnd = parseWindowHwndFromSourceId(opts.sourceId);
      if (hwnd) {
        const winRect = await getWin32WindowRectAsync(hwnd);
        if (winRect && winRect.width >= 60 && winRect.height >= 60) {
          bounds = winRect;
        }
      }
    }

    const t = 4;
    const bx = Math.round(bounds.x);
    const by = Math.round(bounds.y);
    const bw = Math.max(40, Math.round(bounds.width));
    const bh = Math.max(40, Math.round(bounds.height));

    const stripRects = [
      { x: bx, y: by, width: bw, height: t },                     // Top
      { x: bx, y: by + bh - t, width: bw, height: t },            // Bottom
      { x: bx, y: by + t, width: t, height: Math.max(1, bh - t * 2) },           // Left
      { x: bx + bw - t, y: by + t, width: t, height: Math.max(1, bh - t * 2) }   // Right
    ];

    const solidHtml = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!DOCTYPE html><html><body style="margin:0;padding:0;background:#22c55e;overflow:hidden;"></body></html>');

    for (const r of stripRects) {
      const stripWin = new BrowserWindow({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        frame: false,
        transparent: false,
        backgroundColor: '#22c55e',
        alwaysOnTop: true,
        skipTaskbar: true,
        focusable: false,
        hasShadow: false,
        resizable: false,
        movable: false,
        fullscreenable: false,
        show: false,
        webPreferences: {
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      stripWin.setIgnoreMouseEvents(true);
      stripWin.setAlwaysOnTop(true, 'floating');
      try { stripWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
      stripWin.once('ready-to-show', () => {
        if (!stripWin.isDestroyed()) {
          stripWin.setBounds(r);
          stripWin.showInactive();
          stripWin.setAlwaysOnTop(true, 'floating');
          stripWin.setIgnoreMouseEvents(true);
        }
      });
      stripWin.loadURL(solidHtml);
      shareBorderWindows.push(stripWin);
    }
  } catch (err) {
    console.error('Error mostrando shareBorderWindows en ${roleLabel}:', err);
  }
}
const showShareBorderOverlay = showShareBorderWindow;

// Capa 2 (Intermedia — Miniaturas de video): esquina superior derecha en nivel Z 'pop-up-menu'
function hideFloatingParticipantsOverlay() {
  if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
    try { floatingParticipantsWindow.destroy(); } catch (e) {}
  }
  floatingParticipantsWindow = null;
  floatingShareState.participantsVisible = false;
}

function toggleFloatingParticipantsOverlay() {
  if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
    hideFloatingParticipantsOverlay();
    pushStateToFloatingBar();
    return;
  }
  try {
    const workArea = screen.getPrimaryDisplay().workArea;
    const w = 248;
    const h = 112;
    floatingParticipantsWindow = new BrowserWindow({
      x: Math.round(workArea.x + workArea.width - w - 16),
      y: Math.round(workArea.y + 16),
      width: w,
      height: h,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });
    floatingParticipantsWindow.setAlwaysOnTop(true, 'pop-up-menu');
    try { floatingParticipantsWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
    const participantsHtml = \`<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif;user-select:none;}
html,body{width:100%;height:100%;background:transparent;overflow:hidden;}
.card{width:100%;height:100%;background:rgba(15,23,42,0.92);border:1px solid rgba(148,163,184,0.35);border-radius:14px;padding:10px 12px;color:#f1f5f9;display:flex;flex-direction:column;justify-content:space-between;-webkit-app-region:drag;box-shadow:0 10px 25px rgba(0,0,0,0.45);}
.row{display:flex;align-items:center;justify-content:space-between;gap:8px;}
.title{font-size:11px;font-weight:700;color:#38bdf8;display:flex;align-items:center;gap:6px;}
.dot{width:8px;height:8px;border-radius:50%;background:#22c55e;}
.desc{font-size:11px;color:#cbd5e1;line-height:1.3;}
.btn{-webkit-app-region:no-drag;border:none;border-radius:8px;padding:5px 10px;font-size:11px;font-weight:700;cursor:pointer;background:#0e72ed;color:#fff;}
.btn:hover{background:#0b5ed7;}
.close{-webkit-app-region:no-drag;border:none;background:transparent;color:#94a3b8;font-size:13px;cursor:pointer;padding:2px 4px;}
.close:hover{color:#fff;}
</style></head><body>
<div class="card">
  <div class="row"><span class="title"><span class="dot"></span>Cámaras en vivo</span><button class="close" onclick="window.electronAPI?.sendFloatingBarAction?.('toggle-participants')">✕</button></div>
  <div class="desc">La reunión sigue activa en segundo plano mientras compartes.</div>
  <div class="row"><button class="btn" onclick="window.electronAPI?.sendFloatingBarAction?.('restore-main')">Ver galería completa</button></div>
</div>
</body></html>\`;
    floatingParticipantsWindow.once('ready-to-show', () => {
      if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
        floatingParticipantsWindow.showInactive();
        floatingParticipantsWindow.setAlwaysOnTop(true, 'pop-up-menu');
      }
    });
    floatingParticipantsWindow.on('closed', () => {
      floatingParticipantsWindow = null;
      floatingShareState.participantsVisible = false;
      pushStateToFloatingBar();
    });
    floatingParticipantsWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(participantsHtml));
    floatingShareState.participantsVisible = true;
    pushStateToFloatingBar();
  } catch (err) {
    console.error('Error mostrando floatingParticipantsWindow:', err);
  }
}

// Capa 3 (Superior): Barra Flotante Inferior estilo Zoom con auto-ocultamiento (4s) en nivel Z 'screen-saver'
function pushStateToFloatingBar() {
  if (floatingShareBarWindow && !floatingShareBarWindow.isDestroyed()) {
    try {
      floatingShareBarWindow.webContents.send('floating-share-state-update', { ...floatingShareState });
    } catch (e) {}
  }
}

function hideFloatingShareBar() {
  if (floatingShareBarWindow && !floatingShareBarWindow.isDestroyed()) {
    try { floatingShareBarWindow.destroy(); } catch (e) {}
  }
  floatingShareBarWindow = null;
}

function showFloatingShareBar() {
  try {
    hideFloatingShareBar();
    const workArea = screen.getPrimaryDisplay().workArea;
    const barWidth = 540;
    const barHeight = 52;
    const x = Math.round(workArea.x + (workArea.width - barWidth) / 2);
    const y = Math.round(workArea.y + workArea.height - 64);

    floatingShareBarWindow = new BrowserWindow({
      x,
      y,
      width: barWidth,
      height: barHeight,
      frame: false,
      transparent: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      resizable: false,
      hasShadow: false,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false
      }
    });

    floatingShareBarWindow.setAlwaysOnTop(true, 'screen-saver');
    try { floatingShareBarWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}

    const barHtml = \`<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; user-select: none; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: transparent; display: flex; align-items: center; justify-content: center; }
  #barRoot {
    display: flex; align-items: center; justify-content: center; gap: 6px;
    padding: 6px 10px; border-radius: 999px;
    background: rgba(15, 23, 42, 0.94); border: 1.5px solid rgba(34, 197, 94, 0.75);
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.55);
    -webkit-app-region: drag;
    transition: all 0.22s ease;
    max-width: 532px;
  }
  #barRoot.collapsed {
    background: rgba(15, 23, 42, 0.62);
    border-color: rgba(34, 197, 94, 0.55);
    padding: 4px 12px;
  }
  .btn {
    -webkit-app-region: no-drag;
    display: inline-flex; align-items: center; gap: 5px;
    border: 1px solid rgba(255,255,255,0.12); background: rgba(30, 41, 59, 0.9);
    color: #e2e8f0; font-size: 11px; font-weight: 700;
    padding: 6px 10px; border-radius: 999px; cursor: pointer;
    transition: background 0.15s, transform 0.1s;
    white-space: nowrap;
  }
  .btn:hover { background: rgba(51, 65, 85, 0.98); color: #fff; }
  .btn.active { background: rgba(16, 185, 129, 0.22); border-color: rgba(52, 211, 153, 0.6); color: #a7f3d0; }
  .btn.muted { background: rgba(239, 68, 68, 0.2); border-color: rgba(248, 113, 113, 0.55); color: #fecaca; }
  .btn.stop { background: #dc2626; border-color: #f87171; color: #fff; }
  .btn.stop:hover { background: #ef4444; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #22c55e; box-shadow: 0 0 8px #22c55e; flex-shrink: 0; }
  .pill-only { display: none; align-items: center; gap: 8px; color: #dcfce7; font-size: 11px; font-weight: 700; }
  .pill-stop {
    -webkit-app-region: no-drag;
    border: none; background: rgba(220, 38, 38, 0.9); color: #fff;
    font-size: 10px; font-weight: 800; padding: 3px 9px; border-radius: 999px; cursor: pointer;
  }
  .pill-stop:hover { background: #ef4444; }
  #barRoot.collapsed .full-only { display: none !important; }
  #barRoot.collapsed .pill-only { display: inline-flex !important; }
</style>
</head>
<body>
  <div id="barRoot">
    <span class="dot full-only"></span>
    <button id="btnMic" class="btn full-only" title="Silenciar / Activar Micrófono">🎤 Mic</button>
    <button id="btnCam" class="btn full-only" title="Encender / Apagar Cámara">📹 Cám</button>
    <button id="btnAnnotate" class="btn full-only" title="Anotar sobre pantalla">✏️ Anotar</button>
    <button id="btnCams" class="btn full-only" title="Mostrar / Ocultar Miniaturas">👥 Cámaras</button>
    <button id="btnStop" class="btn stop full-only" title="Dejar de compartir pantalla">■ Dejar de compartir</button>
    <div class="pill-only">
      <span class="dot"></span>
      <span>Compartiendo</span>
      <button id="btnPillStop" class="pill-stop">Detener</button>
    </div>
  </div>
  <script>
    const root = document.getElementById('barRoot');
    const btnMic = document.getElementById('btnMic');
    const btnCam = document.getElementById('btnCam');
    const btnAnnotate = document.getElementById('btnAnnotate');
    const btnCams = document.getElementById('btnCams');
    const btnStop = document.getElementById('btnStop');
    const btnPillStop = document.getElementById('btnPillStop');
    let hideTimer = null;

    function scheduleCollapse() {
      clearTimeout(hideTimer);
      hideTimer = setTimeout(() => { root.classList.add('collapsed'); }, 4000);
    }
    function expandNow() {
      clearTimeout(hideTimer);
      root.classList.remove('collapsed');
    }

    document.body.addEventListener('mouseenter', expandNow);
    document.body.addEventListener('mouseleave', scheduleCollapse);
    root.addEventListener('mouseenter', expandNow);
    scheduleCollapse();

    btnMic.addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('toggle-mic'));
    btnCam.addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('toggle-cam'));
    btnAnnotate.addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('toggle-annotate'));
    btnCams.addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('toggle-participants'));
    btnStop.addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('stop-share'));
    btnPillStop.addEventListener('click', (e) => { e.stopPropagation(); window.electronAPI?.sendFloatingBarAction?.('stop-share'); });

    function applyState(st) {
      if (!st) return;
      btnMic.textContent = st.audioEnabled ? '🎤 Mic ON' : '🔇 Mic OFF';
      btnMic.classList.toggle('active', Boolean(st.audioEnabled));
      btnMic.classList.toggle('muted', !st.audioEnabled);

      btnCam.textContent = st.videoEnabled ? '📹 Cám ON' : '🚫 Cám OFF';
      btnCam.classList.toggle('active', Boolean(st.videoEnabled));
      btnCam.classList.toggle('muted', !st.videoEnabled);

      btnCams.classList.toggle('active', Boolean(st.participantsVisible));
    }

    window.electronAPI?.onFloatingShareStateUpdate?.(applyState);
  </script>
</body>
</html>\`;

    floatingShareBarWindow.once('ready-to-show', () => {
      if (floatingShareBarWindow && !floatingShareBarWindow.isDestroyed()) {
        floatingShareBarWindow.showInactive();
        floatingShareBarWindow.setAlwaysOnTop(true, 'screen-saver');
        pushStateToFloatingBar();
      }
    });
    floatingShareBarWindow.on('closed', () => {
      floatingShareBarWindow = null;
    });
    floatingShareBarWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(barHtml));
  } catch (err) {
    console.error('Error mostrando floatingShareBarWindow en ${roleLabel}:', err);
  }
}

async function enterFloatingShareMode(opts = {}) {
  floatingShareState.active = true;
  if (typeof opts.audioEnabled === 'boolean') floatingShareState.audioEnabled = opts.audioEnabled;
  if (typeof opts.videoEnabled === 'boolean') floatingShareState.videoEnabled = opts.videoEnabled;
  if (opts.sourceName) floatingShareState.sourceName = String(opts.sourceName);

  if (opts && !opts.isScreen && opts.sourceId) {
    const hwnd = parseWindowHwndFromSourceId(opts.sourceId);
    if (hwnd) bringWin32WindowToFront(hwnd);
  }

  await showShareBorderWindow(opts);
  showFloatingShareBar();
  pushStateToFloatingBar();

  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMinimized()) {
    try { mainWindow.minimize(); } catch (e) {}
  }
  return true;
}

function exitFloatingShareMode() {
  floatingShareState.active = false;
  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    } catch (e) {}
  }
  return true;
}`;
}

function patchMainElectronFile(filePath, roleLabel) {
  let c = fs.readFileSync(filePath, 'utf8');
  if (c.includes('enter-floating-share-mode')) {
    console.log(`[${filePath}] Already patched, skipping.`);
    return;
  }

  // Replace top block from line 1 through `const showShareBorderOverlay = showShareBorderWindow;`
  const endMarker = 'const showShareBorderOverlay = showShareBorderWindow;';
  const endIdx = c.indexOf(endMarker);
  if (endIdx === -1) {
    throw new Error(`[${filePath}] Could not find endMarker: ${endMarker}`);
  }
  c = buildElectronFloatingBlock(roleLabel) + c.slice(endIdx + endMarker.length);

  // Update mainWindow.on('closed', ...) to clean up all floating windows
  c = replaceOrThrow(
    c,
    `  mainWindow.on('closed', () => {
    hideShareBorderOverlay();
    mainWindow = null;
  });`,
    `  mainWindow.on('closed', () => {
    hideShareBorderWindow();
    hideFloatingShareBar();
    hideFloatingParticipantsOverlay();
    mainWindow = null;
  });`,
    `${filePath} mainWindow closed`
  );

  // Update IPC handlers for show-share-border / hide-share-border + add floating mode handlers
  c = replaceOrThrow(
    c,
    `  ipcMain.handle('show-share-border', (_event, opts) => {
    showShareBorderOverlay(opts || {});
    return true;
  });

  ipcMain.handle('hide-share-border', () => {
    hideShareBorderOverlay();
    return true;
  });`,
    `  ipcMain.handle('show-share-border', async (_event, opts) => {
    await showShareBorderWindow(opts || {});
    return true;
  });

  ipcMain.handle('hide-share-border', () => {
    if (floatingShareState.active) {
      exitFloatingShareMode();
    } else {
      hideShareBorderWindow();
    }
    return true;
  });

  ipcMain.handle('enter-floating-share-mode', async (_event, opts) => {
    return await enterFloatingShareMode(opts || {});
  });

  ipcMain.handle('exit-floating-share-mode', () => {
    return exitFloatingShareMode();
  });

  ipcMain.handle('update-floating-share-state', (_event, partial) => {
    if (partial && typeof partial === 'object') {
      Object.assign(floatingShareState, partial);
      pushStateToFloatingBar();
    }
    return true;
  });

  ipcMain.handle('floating-bar-action', (_event, action) => {
    if (action === 'toggle-participants') {
      toggleFloatingParticipantsOverlay();
      return true;
    }
    if (action === 'restore-main') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
      return true;
    }
    if (action === 'toggle-annotate') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('floating-bar-action', 'toggle-annotate');
      }
      return true;
    }
    if (action === 'stop-share') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('floating-bar-action', 'stop-share');
      }
      exitFloatingShareMode();
      return true;
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('floating-bar-action', action);
    }
    return true;
  });`,
    `${filePath} ipcMain share border handlers`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched successfully.`);
}

// ============================================================================
// 3. Patch host.html & student.html
// ============================================================================
function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');
  if (c.includes('enterFloatingShareMode')) {
    console.log(`[${filePath}] Already patched, skipping.`);
    return;
  }

  // 3a. Add helper functions right after `window.stopScreenShare`
  c = replaceOrThrow(
    c,
    `    window.stopScreenShare = function() {
      try { window.electronAPI?.hideShareBorder?.(); } catch (e) {}
      if (isSharingScreen && typeof toggleScreenShare === 'function') {
        toggleScreenShare();
      }
    };`,
    `    function syncElectronFloatingShareState() {
      try {
        window.electronAPI?.updateFloatingShareState?.({
          active: Boolean(isSharingScreen),
          audioEnabled: typeof webrtcAudioEnabled !== 'undefined' ? Boolean(webrtcAudioEnabled) : false,
          videoEnabled: typeof webrtcVideoEnabled !== 'undefined' ? Boolean(webrtcVideoEnabled) : false,
          sourceName: selectedSourceName || ''
        });
      } catch (e) {}
    }

    function enterElectronFloatingShareSession() {
      const payload = {
        sourceId: selectedSourceId,
        isScreen: selectedSourceIsScreen,
        sourceName: selectedSourceName || '',
        audioEnabled: typeof webrtcAudioEnabled !== 'undefined' ? Boolean(webrtcAudioEnabled) : false,
        videoEnabled: typeof webrtcVideoEnabled !== 'undefined' ? Boolean(webrtcVideoEnabled) : false
      };
      try {
        if (window.electronAPI?.enterFloatingShareMode) {
          window.electronAPI.enterFloatingShareMode(payload);
        } else {
          window.electronAPI?.showShareBorder?.(payload);
        }
      } catch (e) {}
    }

    function exitElectronFloatingShareSession() {
      try {
        if (window.electronAPI?.exitFloatingShareMode) {
          window.electronAPI.exitFloatingShareMode();
        } else {
          window.electronAPI?.hideShareBorder?.();
        }
      } catch (e) {}
    }

    if (window.electronAPI?.onFloatingBarAction && !window.__eltFloatingBarBound) {
      window.__eltFloatingBarBound = true;
      window.electronAPI.onFloatingBarAction((action) => {
        if (action === 'toggle-mic' && typeof toggleLocalAudio === 'function') {
          Promise.resolve(toggleLocalAudio()).finally(syncElectronFloatingShareState);
        } else if (action === 'toggle-cam' && typeof toggleLocalVideo === 'function') {
          Promise.resolve(toggleLocalVideo()).finally(syncElectronFloatingShareState);
        } else if (action === 'toggle-annotate') {
          if (isSharingScreen && selectedSourceIsScreen && !forceLocalScreenPreview && typeof window.toggleLocalScreenPreview === 'function') {
            window.toggleLocalScreenPreview();
          }
          const fab = document.getElementById('screenAnnotateFab');
          const toolbar = document.getElementById('screenAnnotateToolbar');
          if (fab && toolbar) {
            saToolbarOpen = !saToolbarOpen;
            toolbar.classList.toggle('hidden', !saToolbarOpen);
            fab.classList.toggle('ring-4', saToolbarOpen);
            fab.classList.toggle('ring-cyan-300', saToolbarOpen);
            if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
          }
        } else if (action === 'stop-share') {
          if (typeof window.stopScreenShare === 'function') window.stopScreenShare();
        }
      });
    }

    window.stopScreenShare = function() {
      exitElectronFloatingShareSession();
      if (isSharingScreen && typeof toggleScreenShare === 'function') {
        toggleScreenShare();
      }
    };`,
    `${filePath} stopScreenShare + floating helpers`
  );

  // 3b. Replace showShareBorder calls with enterElectronFloatingShareSession()
  const showCallPattern = /window\.electronAPI\?\.showShareBorder\?\.\(\{\r?\n\s*sourceId: selectedSourceId,\r?\n\s*isScreen: selectedSourceIsScreen\r?\n\s*\}\);/g;
  const showMatches = c.match(showCallPattern) || [];
  if (showMatches.length === 0) {
    throw new Error(`[${filePath}] No showShareBorder calls matched.`);
  }
  c = c.replace(showCallPattern, 'enterElectronFloatingShareSession();');

  // 3c. Replace remaining hideShareBorder calls with exitElectronFloatingShareSession()
  const hideCallPattern = /try \{ window\.electronAPI\?\.hideShareBorder\?\.\(\); \} catch \(e\) \{\}/g;
  c = c.replace(hideCallPattern, 'exitElectronFloatingShareSession();');

  // 3d. Keep floating bar Mic/Cam state synced inside toggleLocalAudio & toggleLocalVideo
  c = c.replace(
    /broadcastWebRTCMediaState\(\);/g,
    'broadcastWebRTCMediaState(); try { syncElectronFloatingShareState(); } catch (e) {}'
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched successfully (${showMatches.length} enter calls wired).`);
}

patchPreload();
patchMainElectronFile('main-host.js', 'Host');
patchMainElectronFile('main-student.js', 'Student');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('ALL FILES PATCHED CLEANLY.');
