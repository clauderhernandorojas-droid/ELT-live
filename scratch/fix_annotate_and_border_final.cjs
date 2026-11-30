const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_annotate_and_border_final] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Add annotatePaletteWindow state variable
  c = replaceOrThrow(
    c,
    `let floatingParticipantsWindow = null;`,
    `let floatingParticipantsWindow = null;\nlet annotatePaletteWindow = null;`,
    `${filePath} annotatePaletteWindow var`
  );

  // 1b. Add GetForegroundWindow fallback to BorderNative in showShareBorderWindow() (for Microsoft Edge / Chrome / PDF)
  c = replaceOrThrow(
    c,
    `      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',`,
    `      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',`,
    `${filePath} BorderNative GetForegroundWindow import`
  );

  c = replaceOrThrow(
    c,
    `      '  public static bool TryGetExtendedBounds(IntPtr hwnd, out RECT rect) {',
      '    IntPtr root = ResolveRoot(hwnd);',
      '    int hr = DwmGetWindowAttribute(root, 9, out rect, Marshal.SizeOf(typeof(RECT)));',
      '    bool ok = (hr == 0 && (rect.Right - rect.Left) > 20 && (rect.Bottom - rect.Top) > 20);',
      '    if (!ok) ok = GetWindowRect(root, out rect);',
      '    if (!ok) return false;',
      '    Rectangle wa = Screen.FromHandle(root).WorkingArea;',
      '    Rectangle raw = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);',
      '    Rectangle clamped = Rectangle.Intersect(raw, wa);',
      '    if (clamped.Width > 20 && clamped.Height > 20) {',
      '      rect.Left = clamped.Left; rect.Top = clamped.Top; rect.Right = clamped.Right; rect.Bottom = clamped.Bottom;',
      '    }',
      '    return true;',
      '  }',`,
    `      '  public static bool TryGetExtendedBounds(IntPtr hwnd, out RECT rect) {',
      '    rect = new RECT();',
      '    IntPtr root = ResolveRoot(hwnd);',
      '    if (root == IntPtr.Zero || !IsWindow(root)) {',
      '      root = ResolveRoot(GetForegroundWindow());',
      '    }',
      '    if (root == IntPtr.Zero || !IsWindow(root)) return false;',
      '    int hr = DwmGetWindowAttribute(root, 9, out rect, Marshal.SizeOf(typeof(RECT)));',
      '    bool ok = (hr == 0 && (rect.Right - rect.Left) > 0 && (rect.Bottom - rect.Top) > 0);',
      '    if (!ok) {',
      '      ok = GetWindowRect(root, out rect) && (rect.Right - rect.Left) > 0 && (rect.Bottom - rect.Top) > 0;',
      '    }',
      '    if (!ok) {',
      '      IntPtr fg = ResolveRoot(GetForegroundWindow());',
      '      if (fg != IntPtr.Zero && IsWindow(fg)) {',
      '        root = fg;',
      '        hr = DwmGetWindowAttribute(root, 9, out rect, Marshal.SizeOf(typeof(RECT)));',
      '        ok = (hr == 0 && (rect.Right - rect.Left) > 0 && (rect.Bottom - rect.Top) > 0);',
      '        if (!ok) ok = GetWindowRect(root, out rect) && (rect.Right - rect.Left) > 0 && (rect.Bottom - rect.Top) > 0;',
      '      }',
      '    }',
      '    if (!ok) return false;',
      '    Rectangle wa = Screen.FromHandle(root).WorkingArea;',
      '    Rectangle raw = Rectangle.FromLTRB(rect.Left, rect.Top, rect.Right, rect.Bottom);',
      '    Rectangle clamped = Rectangle.Intersect(raw, wa);',
      '    if (clamped.Width > 20 && clamped.Height > 20) {',
      '      rect.Left = clamped.Left; rect.Top = clamped.Top; rect.Right = clamped.Right; rect.Bottom = clamped.Bottom;',
      '    }',
      '    return true;',
      '  }',`,
    `${filePath} BorderNative Edge GetWindowRect + GetForegroundWindow fallback`
  );

  c = replaceOrThrow(
    c,
    `      '    if (-not [BorderNative]::IsWindow($rootCheck)) {',
      '      $timer.Stop()',
      '      [System.Windows.Forms.Application]::Exit()',
      '      return',
      '    }',`,
    `      '    if (-not [BorderNative]::IsWindow($rootCheck)) {',
      '      $fgFallback = [BorderNative]::ResolveRoot([BorderNative]::GetForegroundWindow())',
      '      if ([BorderNative]::IsWindow($fgFallback)) {',
      '        $targetHwnd = $fgFallback',
      '        $rootCheck = $fgFallback',
      '      } else {',
      '        return',
      '      }',
      '    }',`,
    `${filePath} timer Edge foreground fallback`
  );

  // 2. Add hideAnnotatePaletteWindow() & toggleAnnotatePaletteWindow() right before enterFloatingShareMode()
  const paletteHelpers = `function hideAnnotatePaletteWindow() {
  if (annotatePaletteWindow && !annotatePaletteWindow.isDestroyed()) {
    try { annotatePaletteWindow.destroy(); } catch (e) {}
  }
  annotatePaletteWindow = null;
}

function toggleAnnotatePaletteWindow() {
  if (annotatePaletteWindow && !annotatePaletteWindow.isDestroyed()) {
    hideAnnotatePaletteWindow();
    return;
  }
  try {
    const workArea = screen.getPrimaryDisplay().workArea;
    const w = 84;
    const h = 428;
    annotatePaletteWindow = new BrowserWindow({
      x: Math.round(workArea.x + 16),
      y: Math.round(workArea.y + Math.max(24, Math.floor((workArea.height - h) / 2))),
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
    annotatePaletteWindow.setAlwaysOnTop(true, 'screen-saver');
    try { annotatePaletteWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}

    const paletteHtml = \`<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;user-select:none;font-family:system-ui,-apple-system,sans-serif;}
html,body{width:100%;height:100%;background:transparent;overflow:hidden;display:flex;align-items:center;justify-content:center;}
.pal{
  width:78px;background:rgba(15,23,42,0.94);border:1.5px solid rgba(56,189,248,0.45);
  border-radius:16px;padding:8px 6px;color:#f1f5f9;display:flex;flex-direction:column;align-items:center;gap:6px;
  box-shadow:0 12px 28px rgba(0,0,0,0.55);-webkit-app-region:drag;
}
.grip{font-size:9px;font-weight:800;letter-spacing:0.5px;color:#94a3b8;text-transform:uppercase;}
.grid2{display:grid;grid-template-columns:repeat(2,1fr);gap:4px;width:100%;}
.btn{
  -webkit-app-region:no-drag;border:1px solid rgba(255,255,255,0.1);background:rgba(30,41,59,0.9);
  color:#e2e8f0;border-radius:9px;height:30px;font-size:13px;cursor:pointer;
  display:flex;align-items:center;justify-content:center;transition:background .15s,border-color .15s;
}
.btn:hover{background:rgba(51,65,85,1);color:#fff;}
.btn.active{background:#0e72ed;border-color:#60a5fa;color:#fff;}
.btn.danger{color:#fda4af;}
.btn.danger:hover{background:rgba(225,29,72,0.35);color:#fff;}
.sep{width:100%;height:1px;background:rgba(255,255,255,0.14);margin:1px 0;}
.colors{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;justify-items:center;width:100%;padding:2px 0;}
.sw{
  -webkit-app-region:no-drag;width:18px;height:18px;border-radius:999px;border:2px solid transparent;cursor:pointer;
  transition:transform .12s,border-color .12s;
}
.sw.active{border-color:#fff;transform:scale(1.15);}
</style></head><body>
<div class="pal">
  <span class="grip">✏️ Anotar</span>
  <div class="grid2">
    <button class="btn active" data-tool="pen" title="Lápiz">✏️</button>
    <button class="btn" data-tool="highlighter" title="Resaltador">🖍️</button>
    <button class="btn" data-tool="rect" title="Rectángulo">▭</button>
    <button class="btn" data-tool="arrow" title="Flecha">➜</button>
    <button class="btn" data-tool="text" title="Texto">T</button>
    <button class="btn" data-tool="select" title="Seleccionar">↖️</button>
  </div>
  <div class="sep"></div>
  <div class="colors">
    <button class="sw active" data-color="#ef4444" style="background:#ef4444" title="Rojo"></button>
    <button class="sw" data-color="#0e72ed" style="background:#0e72ed" title="Azul"></button>
    <button class="sw" data-color="#22c55e" style="background:#22c55e" title="Verde"></button>
    <button class="sw" data-color="#f59e0b" style="background:#f59e0b" title="Amarillo"></button>
    <button class="sw" data-color="#ffffff" style="background:#ffffff" title="Blanco"></button>
    <button class="sw" data-color="#000000" style="background:#000000;border-color:#475569" title="Negro"></button>
  </div>
  <div class="sep"></div>
  <div class="grid2">
    <button class="btn" id="btnUndo" title="Deshacer">↩️</button>
    <button class="btn danger" id="btnClear" title="Borrar todo">🗑️</button>
  </div>
  <button class="btn" id="btnClose" style="width:100%;font-size:11px;font-weight:700;" title="Cerrar paleta">✕ Cerrar</button>
</div>
<script>
  document.querySelectorAll('[data-tool]').forEach(b => {
    b.addEventListener('click', () => {
      document.querySelectorAll('[data-tool]').forEach(x => x.classList.remove('active'));
      b.classList.add('active');
      window.electronAPI?.sendFloatingBarAction?.('annotate:tool:' + b.dataset.tool);
    });
  });
  document.querySelectorAll('[data-color]').forEach(s => {
    s.addEventListener('click', () => {
      document.querySelectorAll('[data-color]').forEach(x => x.classList.remove('active'));
      s.classList.add('active');
      window.electronAPI?.sendFloatingBarAction?.('annotate:color:' + s.dataset.color);
    });
  });
  document.getElementById('btnUndo').addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('annotate:undo'));
  document.getElementById('btnClear').addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('annotate:clear'));
  document.getElementById('btnClose').addEventListener('click', () => window.electronAPI?.sendFloatingBarAction?.('annotate:close'));
</script>
</body></html>\`;

    annotatePaletteWindow.once('ready-to-show', () => {
      if (annotatePaletteWindow && !annotatePaletteWindow.isDestroyed()) {
        annotatePaletteWindow.showInactive();
        annotatePaletteWindow.setAlwaysOnTop(true, 'screen-saver');
      }
    });
    annotatePaletteWindow.on('closed', () => {
      annotatePaletteWindow = null;
    });
    annotatePaletteWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(paletteHtml));
  } catch (err) {
    console.error('Error mostrando annotatePaletteWindow:', err);
  }
}

`;

  c = replaceOrThrow(
    c,
    `async function enterFloatingShareMode(opts = {}) {`,
    paletteHelpers + `async function enterFloatingShareMode(opts = {}) {`,
    `${filePath} insert annotatePaletteWindow helpers`
  );

  // Clean up annotatePaletteWindow in exitFloatingShareMode, closed, and before-quit
  c = replaceOrThrow(
    c,
    `  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  if (mainWindow && !mainWindow.isDestroyed()) {`,
    `  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  hideAnnotatePaletteWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {`,
    `${filePath} exitFloatingShareMode hideAnnotatePaletteWindow`
  );

  c = replaceOrThrow(
    c,
    `  mainWindow.on('closed', () => {
    hideShareBorderWindow();
    hideFloatingShareBar();
    hideFloatingParticipantsOverlay();
    mainWindow = null;
  });`,
    `  mainWindow.on('closed', () => {
    hideShareBorderWindow();
    hideFloatingShareBar();
    hideFloatingParticipantsOverlay();
    hideAnnotatePaletteWindow();
    mainWindow = null;
  });`,
    `${filePath} mainWindow closed hideAnnotatePaletteWindow`
  );

  c = replaceOrThrow(
    c,
    `app.on('before-quit', () => {
  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
});`,
    `app.on('before-quit', () => {
  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  hideAnnotatePaletteWindow();
});`,
    `${filePath} before-quit hideAnnotatePaletteWindow`
  );

  // Update floating-bar-action handler: toggle-annotate / annotate MUST NOT call mainWindow.show() or mainWindow.restore()
  c = replaceOrThrow(
    c,
    `    if (action === 'toggle-annotate') {
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
        mainWindow.webContents.send('floating-bar-action', 'toggle-annotate');
      }
      return true;
    }`,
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
    `${filePath} floating-bar-action annotate without showing Host`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched cleanly.`);
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 2b. Handle annotate:tool / annotate:color / annotate:undo / annotate:clear from floating annotatePaletteWindow
  c = replaceOrThrow(
    c,
    `        } else if (action === 'stop-share') {
          if (typeof window.stopScreenShare === 'function') window.stopScreenShare();
        }`,
    `        } else if (typeof action === 'string' && action.startsWith('annotate:tool:')) {
          const tool = action.slice('annotate:tool:'.length);
          if (typeof setActiveSaTool === 'function') setActiveSaTool(tool);
        } else if (typeof action === 'string' && action.startsWith('annotate:color:')) {
          saColor = action.slice('annotate:color:'.length);
        } else if (action === 'annotate:undo') {
          document.getElementById('screenAnnotateUndoBtn')?.click();
        } else if (action === 'annotate:clear') {
          document.getElementById('screenAnnotateClearBtn')?.click();
        } else if (action === 'stop-share') {
          if (typeof window.stopScreenShare === 'function') window.stopScreenShare();
        }`,
    `${filePath} annotate palette IPC actions`
  );

  // 2c + 3. Ensure #screenAnnotateFab is display:flex when activeShare is true, AND hide redundant bottom #webrtcVideoStrip while #remoteScreenShareOverlay is visible
  c = replaceOrThrow(
    c,
    `      const activeShare = isAnyScreenShareActive();
      if (fab) {
        fab.classList.toggle('hidden', !activeShare);
      }`,
    `      const activeShare = isAnyScreenShareActive();
      const overlayVisibleNow = Boolean(overlay && !overlay.classList.contains('hidden'));
      if (fab) {
        fab.classList.toggle('hidden', !(activeShare || overlayVisibleNow));
        fab.style.display = (activeShare || overlayVisibleNow) ? 'flex' : '';
      }
      const bottomVideoStrip = document.getElementById('webrtcVideoStrip');
      if (bottomVideoStrip) {
        if (overlayVisibleNow) {
          if (bottomVideoStrip.dataset.hiddenByScreenShare !== '1') {
            bottomVideoStrip.dataset.hiddenByScreenShare = '1';
            bottomVideoStrip.style.display = 'none';
          }
        } else if (bottomVideoStrip.dataset.hiddenByScreenShare === '1') {
          delete bottomVideoStrip.dataset.hiddenByScreenShare;
          bottomVideoStrip.style.display = '';
        }
      }`,
    `${filePath} fab display:flex + hide redundant bottom webrtcVideoStrip`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched cleanly.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('ALL ANNOTATE + EDGE BORDER + STRIP FIXES APPLIED.');
