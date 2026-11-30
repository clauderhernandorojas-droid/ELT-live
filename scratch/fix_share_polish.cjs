const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_share_polish] Anchor not found: ${label}`);
}

function patchMainFile(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1. Do not un-maximize shared windows: add IsIconic and only use SW_RESTORE (9) if iconic, else SW_SHOW (5)
  c = replaceOrThrow(
    c,
    `    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);',`,
    `    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);',`,
    `${filePath} WinFocusHelper IsIconic import`
  );

  c = replaceOrThrow(
    c,
    `    'if ($h -ne [IntPtr]::Zero) {',
    '  [WinFocusHelper]::ShowWindow($h, 9) | Out-Null;',
    '  [WinFocusHelper]::BringWindowToTop($h) | Out-Null;',
    '  [WinFocusHelper]::SetForegroundWindow($h) | Out-Null;',
    '}'`,
    `    'if ($h -ne [IntPtr]::Zero) {',
    '  if ([WinFocusHelper]::IsIconic($h)) { [WinFocusHelper]::ShowWindow($h, 9) | Out-Null; } else { [WinFocusHelper]::ShowWindow($h, 5) | Out-Null; }',
    '  [WinFocusHelper]::BringWindowToTop($h) | Out-Null;',
    '  [WinFocusHelper]::SetForegroundWindow($h) | Out-Null;',
    '}'`,
    `${filePath} WinFocusHelper IsIconic conditional ShowWindow`
  );

  // 2. True 4px green border without Windows 11 DWM minimum width (thickFrame: false, minimizable: false, maximizable: false, closable: false)
  c = replaceOrThrow(
    c,
    `        hasShadow: false,
        resizable: false,
        movable: false,
        fullscreenable: false,`,
    `        hasShadow: false,
        thickFrame: false,
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        closable: false,
        fullscreenable: false,`,
    `${filePath} stripWin thickFrame/minimizable/maximizable/closable`
  );

  c = replaceOrThrow(
    c,
    `      stripWin.once('ready-to-show', () => {
        if (!stripWin.isDestroyed()) {
          try { stripWin.setMinimumSize(1, 1); } catch (e) {}
          stripWin.setBounds(r);
          stripWin.showInactive();
          stripWin.setAlwaysOnTop(true, 'floating');
          stripWin.setIgnoreMouseEvents(true);
        }
      });`,
    `      stripWin.once('ready-to-show', () => {
        if (!stripWin.isDestroyed()) {
          try { stripWin.setMinimumSize(1, 1); } catch (e) {}
          stripWin.showInactive();
          stripWin.setBounds({ x: r.x, y: r.y, width: r.width, height: r.height });
          stripWin.setAlwaysOnTop(true, 'floating');
          stripWin.setIgnoreMouseEvents(true);
        }
      });`,
    `${filePath} stripWin setBounds after ready-to-show`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Polish applied cleanly.`);
}

function patchHtmlBanner(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  c = replaceOrThrow(
    c,
    `class="absolute top-3 left-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none" style="width: calc(100% - 24px); max-width: calc(100% - 24px); box-sizing: border-box; flex-wrap: wrap;"`,
    `class="z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none" style="position: absolute; top: 12px; left: 12px; right: 12px; width: auto; max-width: calc(100% - 24px); box-sizing: border-box; flex-wrap: wrap;"`,
    `${filePath} remoteScreenShareOverlay top banner positioning`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Banner alignment applied cleanly.`);
}

patchMainFile('main-host.js');
patchMainFile('main-student.js');
patchHtmlBanner('student.html');
patchHtmlBanner('host.html');
console.log('ALL POLISH FIXES APPLIED.');
