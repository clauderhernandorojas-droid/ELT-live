const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[refinements] Anchor not found: ${label}`);
}

function patchMainFile(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1. Upgrade bringWin32WindowToFront(hwnd, sourceName) with UWP ApplicationFrameWindow / partial title fallback
  c = replaceOrThrow(
    c,
    `function bringWin32WindowToFront(hwnd) {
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
    \`$h = [IntPtr]::new([int64]\${hwnd});\`,
    '[WinFocusHelper]::ShowWindow($h, 9) | Out-Null;',
    '[WinFocusHelper]::SetForegroundWindow($h) | Out-Null;'
  ].join('\\n');
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 2500 }, () => {});
}`,
    `function bringWin32WindowToFront(hwnd, sourceName = '') {
  if (process.platform !== 'win32' || (!hwnd && !sourceName)) return;
  const safeTitle = String(sourceName || '').replace(/'/g, "''").slice(0, 80);
  const psScript = [
    'Add-Type @"',
    'using System;',
    'using System.Text;',
    'using System.Runtime.InteropServices;',
    'public class WinFocusHelper {',
    '  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);',
    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);',
    '  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);',
    '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);',
    '  public static IntPtr FindVisibleByPartialTitle(string needle) {',
    '    if (string.IsNullOrWhiteSpace(needle)) return IntPtr.Zero;',
    '    IntPtr found = IntPtr.Zero;',
    '    EnumWindows((h, l) => {',
    '      if (!IsWindowVisible(h)) return true;',
    '      var sb = new StringBuilder(512);',
    '      GetWindowText(h, sb, sb.Capacity);',
    '      string title = sb.ToString();',
    '      if (!string.IsNullOrEmpty(title) && title.IndexOf(needle, StringComparison.OrdinalIgnoreCase) >= 0) {',
    '        found = h;',
    '        return false;',
    '      }',
    '      return true;',
    '    }, IntPtr.Zero);',
    '    return found;',
    '  }',
    '}',
    '"@',
    \`$targetTitle = '\${safeTitle}';\`,
    \`$h = \${hwnd ? \`[IntPtr]::new([int64]\${hwnd})\` : '[IntPtr]::Zero'};\`,
    'if ($h -ne [IntPtr]::Zero) {',
    '  $cls = New-Object System.Text.StringBuilder 256;',
    '  [WinFocusHelper]::GetClassName($h, $cls, $cls.Capacity) | Out-Null;',
    '  if ($cls.ToString() -eq "ApplicationFrameWindow" -and $targetTitle.Length -gt 0) {',
    '    $uwp = [WinFocusHelper]::FindVisibleByPartialTitle($targetTitle);',
    '    if ($uwp -ne [IntPtr]::Zero) { $h = $uwp; }',
    '  }',
    '} elseif ($targetTitle.Length -gt 0) {',
    '  $h = [WinFocusHelper]::FindVisibleByPartialTitle($targetTitle);',
    '}',
    'if ($h -ne [IntPtr]::Zero) {',
    '  [WinFocusHelper]::ShowWindow($h, 9) | Out-Null;',
    '  [WinFocusHelper]::BringWindowToTop($h) | Out-Null;',
    '  [WinFocusHelper]::SetForegroundWindow($h) | Out-Null;',
    '}'
  ].join('\\n');
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], { timeout: 3000 }, () => {});
}`,
    `${filePath} bringWin32WindowToFront`
  );

  // 2. Use display.bounds directly (no GetWindowRect UWP offset) + add minWidth: 1, minHeight: 1, useContentSize: true
  c = replaceOrThrow(
    c,
    `    let bounds = (targetDisplay && targetDisplay.bounds)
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
    }`,
    `    // Usar siempre los límites exactos del monitor activo (evita desfases de GetWindowRect en apps UWP como Sticky Notes)
    const bounds = (targetDisplay && targetDisplay.bounds)
      ? { ...targetDisplay.bounds }
      : { x: 0, y: 0, width: 1920, height: 1080 };`,
    `${filePath} display.bounds`
  );

  c = replaceOrThrow(
    c,
    `      const stripWin = new BrowserWindow({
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
      });`,
    `      const stripWin = new BrowserWindow({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        minWidth: 1,
        minHeight: 1,
        useContentSize: true,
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
      try { stripWin.setMinimumSize(1, 1); } catch (e) {}
      stripWin.setIgnoreMouseEvents(true);
      stripWin.setAlwaysOnTop(true, 'floating');
      try { stripWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true }); } catch (e) {}
      stripWin.once('ready-to-show', () => {
        if (!stripWin.isDestroyed()) {
          try { stripWin.setMinimumSize(1, 1); } catch (e) {}
          stripWin.setBounds(r);
          stripWin.showInactive();
          stripWin.setAlwaysOnTop(true, 'floating');
          stripWin.setIgnoreMouseEvents(true);
        }
      });`,
    `${filePath} stripWin minWidth/minHeight/useContentSize`
  );

  // 3. enterFloatingShareMode: minimize/hide mainWindow FIRST, then after 120ms bring external window to front
  c = replaceOrThrow(
    c,
    `async function enterFloatingShareMode(opts = {}) {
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
}`,
    `async function enterFloatingShareMode(opts = {}) {
  floatingShareState.active = true;
  if (typeof opts.audioEnabled === 'boolean') floatingShareState.audioEnabled = opts.audioEnabled;
  if (typeof opts.videoEnabled === 'boolean') floatingShareState.videoEnabled = opts.videoEnabled;
  if (opts.sourceName) floatingShareState.sourceName = String(opts.sourceName);

  // 1. Minimizar primero la ventana principal de ELT Live (con fallback a hide() si minimize() es bloqueado)
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.minimize(); } catch (e) {}
    if (!mainWindow.isMinimized()) {
      try { mainWindow.hide(); } catch (e) {}
    }
  }

  await showShareBorderWindow(opts);
  showFloatingShareBar();
  pushStateToFloatingBar();

  // 2. Tras 120ms, traer al frente la ventana externa compartida (incluye soporte UWP ApplicationFrameWindow)
  if (opts && !opts.isScreen && opts.sourceId) {
    const hwnd = parseWindowHwndFromSourceId(opts.sourceId);
    const titleHint = opts.sourceName || '';
    if (hwnd || titleHint) {
      setTimeout(() => {
        bringWin32WindowToFront(hwnd, titleHint);
      }, 120);
    }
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
      mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } catch (e) {}
  }
  return true;
}`,
    `${filePath} enterFloatingShareMode / exitFloatingShareMode`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Refinements applied cleanly.`);
}

patchMainFile('main-host.js');
patchMainFile('main-student.js');
