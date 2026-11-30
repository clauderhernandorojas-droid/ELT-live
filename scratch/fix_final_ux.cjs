const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_final_ux] Anchor not found: ${label}`);
}

function patchMainElectron(filePath, roleLabel) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Import spawn alongside execFile
  c = replaceOrThrow(
    c,
    `const { execFile } = require('child_process');`,
    `const { execFile, spawn } = require('child_process');`,
    `${filePath} import spawn`
  );

  // 1b. Replace shareBorderWindows with shareBorderProc
  c = replaceOrThrow(
    c,
    `let shareBorderWindows = [];`,
    `let shareBorderProc = null;`,
    `${filePath} shareBorderProc var`
  );

  // 1c. Replace hideShareBorderWindow + showShareBorderWindow with WinForms + DwmGetWindowAttribute 3px tracker
  const startAnchor = '// Capa 1 (Fondo del overlay): 4 franjas opacas de 4px en verde esmeralda (#22c55e)';
  const endAnchor = 'const showShareBorderOverlay = showShareBorderWindow;';
  const sIdx = c.indexOf(startAnchor);
  const eIdx = c.indexOf(endAnchor);
  if (sIdx === -1 || eIdx === -1) {
    throw new Error(`[fix_final_ux] Could not find border block in ${filePath}`);
  }

  const newBorderBlock = `// Capa 1 (Fondo del overlay): 4 paneles WinForms opacos de 3px (#22c55e) con seguimiento dinámico DWM (120ms)
function hideShareBorderWindow() {
  if (shareBorderProc) {
    try { shareBorderProc.kill(); } catch (e) {}
    shareBorderProc = null;
  }
}
const hideShareBorderOverlay = hideShareBorderWindow;

async function showShareBorderWindow(opts = {}) {
  try {
    hideShareBorderWindow();
    if (process.platform !== 'win32') return;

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

    const dipBounds = (targetDisplay && targetDisplay.bounds)
      ? targetDisplay.bounds
      : { x: 0, y: 0, width: 1920, height: 1080 };

    let physBounds = { ...dipBounds };
    try {
      if (typeof screen.dipToScreenRect === 'function') {
        physBounds = screen.dipToScreenRect(null, dipBounds);
      } else {
        const sf = (targetDisplay && targetDisplay.scaleFactor) || 1;
        physBounds = {
          x: Math.round(dipBounds.x * sf),
          y: Math.round(dipBounds.y * sf),
          width: Math.round(dipBounds.width * sf),
          height: Math.round(dipBounds.height * sf)
        };
      }
    } catch (e) {}

    const isScreenMode = Boolean(!opts || opts.isScreen || !opts.sourceId || String(opts.sourceId).startsWith('screen:'));
    const hwnd = isScreenMode ? '0' : (parseWindowHwndFromSourceId(opts.sourceId) || '0');
    const bx = Math.round(physBounds.x);
    const by = Math.round(physBounds.y);
    const bw = Math.max(40, Math.round(physBounds.width));
    const bh = Math.max(40, Math.round(physBounds.height));

    const psCode = [
      'Add-Type -AssemblyName System.Windows.Forms',
      'Add-Type -AssemblyName System.Drawing',
      'Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing @"',
      'using System;',
      'using System.Drawing;',
      'using System.Runtime.InteropServices;',
      'using System.Windows.Forms;',
      'public static class BorderNative {',
      '  [StructLayout(LayoutKind.Sequential)]',
      '  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
      '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
      '  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',
      '  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);',
      '  [DllImport("user32.dll")] public static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint crKey, byte bAlpha, uint dwFlags);',
      '  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);',
      '  public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);',
      '  public const uint SWP_NOACTIVATE = 0x0010;',
      '  public const uint SWP_SHOWWINDOW = 0x0040;',
      '  public static bool TryGetExtendedBounds(IntPtr hwnd, out RECT rect) {',
      '    int hr = DwmGetWindowAttribute(hwnd, 9, out rect, Marshal.SizeOf(typeof(RECT)));',
      '    if (hr == 0 && (rect.Right - rect.Left) > 20 && (rect.Bottom - rect.Top) > 20) return true;',
      '    return GetWindowRect(hwnd, out rect);',
      '  }',
      '}',
      'public class StripForm : Form {',
      '  public StripForm() {',
      '    this.FormBorderStyle = FormBorderStyle.None;',
      '    this.ShowInTaskbar = false;',
      '    this.TopMost = true;',
      '    this.StartPosition = FormStartPosition.Manual;',
      '    this.BackColor = Color.FromArgb(0x22, 0xC5, 0x5E);',
      '    this.MinimumSize = new Size(1, 1);',
      '    this.MaximumSize = new Size(0, 0);',
      '  }',
      '  protected override bool ShowWithoutActivation { get { return true; } }',
      '  protected override CreateParams CreateParams {',
      '    get {',
      '      CreateParams cp = base.CreateParams;',
      '      cp.ExStyle |= 0x20 | 0x80000 | 0x80 | 0x08000000;', // WS_EX_TRANSPARENT | WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE
      '      return cp;',
      '    }',
      '  }',
      '  public void Place(int x, int y, int w, int h) {',
      '    if (!this.IsHandleCreated) this.CreateHandle();',
      '    BorderNative.SetLayeredWindowAttributes(this.Handle, 0, 255, 0x2);',
      '    BorderNative.SetWindowPos(this.Handle, BorderNative.HWND_TOPMOST, x, y, Math.Max(1, w), Math.Max(1, h), BorderNative.SWP_NOACTIVATE | BorderNative.SWP_SHOWWINDOW);',
      '  }',
      '}',
      '"@',
      '[BorderNative]::SetProcessDPIAware() | Out-Null',
      '$t = 3',
      '$fTop = New-Object StripForm',
      '$fBot = New-Object StripForm',
      '$fLeft = New-Object StripForm',
      '$fRight = New-Object StripForm',
      '$strips = @($fTop, $fBot, $fLeft, $fRight)',
      'function Set-FrameRect([int]$L, [int]$T, [int]$R, [int]$B) {',
      '  $W = [Math]::Max(10, $R - $L)',
      '  $H = [Math]::Max(10, $B - $T)',
      '  $fTop.Place($L, $T, $W, $t)',
      '  $fBot.Place($L, $B - $t, $W, $t)',
      '  $fLeft.Place($L, $T + $t, $t, [Math]::Max(1, $H - 2 * $t))',
      '  $fRight.Place($R - $t, $T + $t, $t, [Math]::Max(1, $H - 2 * $t))',
      '}',
      \`$targetHwnd = [IntPtr]::new([int64]\${hwnd})\`,
      \`$isScreen = \${isScreenMode ? '$true' : '$false'}\`,
      'if ($isScreen -or $targetHwnd -eq [IntPtr]::Zero) {',
      \`  Set-FrameRect \${bx} \${by} \${bx + bw} \${by + bh}\`,
      '} else {',
      '  $script:lastKey = ""',
      '  $timer = New-Object System.Windows.Forms.Timer',
      '  $timer.Interval = 120',
      '  $timer.Add_Tick({',
      '    if (-not [BorderNative]::IsWindow($targetHwnd)) {',
      '      $timer.Stop()',
      '      [System.Windows.Forms.Application]::Exit()',
      '      return',
      '    }',
      '    if ([BorderNative]::IsIconic($targetHwnd)) {',
      '      if ($script:lastKey -ne "ICONIC") {',
      '        $script:lastKey = "ICONIC"',
      '        foreach ($s in $strips) { $s.Hide() }',
      '      }',
      '      return',
      '    }',
      '    $rect = New-Object BorderNative+RECT',
      '    if ([BorderNative]::TryGetExtendedBounds($targetHwnd, [ref]$rect)) {',
      '      $key = "$($rect.Left),$($rect.Top),$($rect.Right),$($rect.Bottom)"',
      '      if ($key -ne $script:lastKey) {',
      '        $script:lastKey = $key',
      '        Set-FrameRect $rect.Left $rect.Top $rect.Right $rect.Bottom',
      '      }',
      '    }',
      '  })',
      '  $timer.Start()',
      '  $initRect = New-Object BorderNative+RECT',
      '  if ([BorderNative]::TryGetExtendedBounds($targetHwnd, [ref]$initRect)) {',
      '    Set-FrameRect $initRect.Left $initRect.Top $initRect.Right $initRect.Bottom',
      '  } else {',
      \`    Set-FrameRect \${bx} \${by} \${bx + bw} \${by + bh}\`,
      '  }',
      '}',
      '[System.Windows.Forms.Application]::Run()'
    ].join('\\n');

    shareBorderProc = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-Command', psCode], {
      windowsHide: true,
      stdio: 'ignore'
    });
    shareBorderProc.on('exit', () => {
      shareBorderProc = null;
    });
  } catch (err) {
    console.error('Error mostrando shareBorderProc en ${roleLabel}:', err);
  }
}
const showShareBorderOverlay = showShareBorderWindow;`;

  c = c.slice(0, sIdx) + newBorderBlock + c.slice(eIdx + endAnchor.length);

  // 2. enterFloatingShareMode: mainWindow.hide() + auto-open floatingParticipantsWindow
  c = replaceOrThrow(
    c,
    `  // 1. Minimizar primero la ventana principal de ELT Live (con fallback a hide() si minimize() es bloqueado)
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.minimize(); } catch (e) {}
    if (!mainWindow.isMinimized()) {
      try { mainWindow.hide(); } catch (e) {}
    }
  }

  await showShareBorderWindow(opts);
  showFloatingShareBar();
  pushStateToFloatingBar();`,
    `  // 1. Ocultar completamente la ventana principal de ELT Live (Modo Zoom real)
  if (mainWindow && !mainWindow.isDestroyed()) {
    try { mainWindow.hide(); } catch (e) {}
  }

  await showShareBorderWindow(opts);
  showFloatingShareBar();
  if (!floatingParticipantsWindow || floatingParticipantsWindow.isDestroyed()) {
    toggleFloatingParticipantsOverlay();
  }
  pushStateToFloatingBar();`,
    `${filePath} enterFloatingShareMode hide + auto-open participants`
  );

  // Ensure app before-quit kills shareBorderProc
  if (!c.includes("app.on('before-quit'")) {
    c = replaceOrThrow(
      c,
      `app.on('window-all-closed', () => {`,
      `app.on('before-quit', () => {
  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
});

app.on('window-all-closed', () => {`,
      `${filePath} before-quit cleanup`
    );
  }

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched successfully.`);
}

function patchRendererHtml(filePath, isStudent) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 3. Release text/annotation drag cleanly on mouseup, pointerup, pointercancel, mouseleave, blur, and buttons===0
  c = replaceOrThrow(
    c,
    `      window.addEventListener('mousemove', (e) => {
        if (!saIsDrawing && !saIsDraggingItem && !saIsResizingItem && !saIsErasing) return;
        const pt = clientToSaNormalized(e.clientX, e.clientY);`,
    `      const finishSaInteraction = () => {
        if (!saIsDrawing && !saIsDraggingItem && !saIsResizingItem && !saIsErasing) return;
        clearSaSmartGuides();
        if (saIsDrawing && saActiveItem) {
          broadcastScreenAnnotateState('upsert', { item: saActiveItem });
          if (saActiveItem.type === 'shape') {
            saSelectedId = saActiveItem.id;
            renderScreenAnnotateAll();
          }
        }
        saIsDrawing = false;
        saIsDraggingItem = false;
        saIsResizingItem = false;
        saIsErasing = false;
        saActiveItem = null;
        saDragStartNorm = null;
        saDragOrigNorm = null;
      };

      window.addEventListener('mousemove', (e) => {
        if (!saIsDrawing && !saIsDraggingItem && !saIsResizingItem && !saIsErasing) return;
        if (typeof e.buttons === 'number' && e.buttons === 0) {
          finishSaInteraction();
          return;
        }
        const pt = clientToSaNormalized(e.clientX, e.clientY);`,
    `${filePath} finishSaInteraction + mousemove buttons===0 guard`
  );

  c = replaceOrThrow(
    c,
    `      window.addEventListener('mouseup', () => {
        if (!saIsDrawing && !saIsDraggingItem && !saIsResizingItem && !saIsErasing) return;
        clearSaSmartGuides();
        if (saIsDrawing && saActiveItem) {
          broadcastScreenAnnotateState('upsert', { item: saActiveItem });
          if (saActiveItem.type === 'shape') {
            saSelectedId = saActiveItem.id;
            renderScreenAnnotateAll();
          }
        }
        saIsDrawing = false;
        saIsDraggingItem = false;
        saIsResizingItem = false;
        saIsErasing = false;
        saActiveItem = null;
      });`,
    `      window.addEventListener('mouseup', finishSaInteraction, true);
      window.addEventListener('pointerup', finishSaInteraction, true);
      window.addEventListener('pointercancel', finishSaInteraction, true);
      window.addEventListener('blur', finishSaInteraction);
      document.addEventListener('mouseleave', finishSaInteraction);`,
    `${filePath} mouseup/pointerup/mouseleave/blur release`
  );

  // 4. In student.html, keep #remoteScreenShareOverlay framed to the left of Meeting chat when open
  if (isStudent) {
    c = replaceOrThrow(
      c,
      `      if (overlay) {
        overlay.style.boxShadow = activeShare ? 'inset 0 0 0 3px #22c55e' : '';
      }`,
      `      if (overlay) {
        overlay.style.boxShadow = activeShare ? 'inset 0 0 0 3px #22c55e' : '';
        try {
          const parentRect = (overlay.parentElement || document.body).getBoundingClientRect();
          let rightReserve = 0;
          const chatCandidates = [
            document.getElementById('zmChatDockSlot'),
            document.getElementById('zmChatFloatingWindow')
          ];
          for (const chatEl of chatCandidates) {
            if (!chatEl || chatEl.classList.contains('hidden')) continue;
            const cs = window.getComputedStyle(chatEl);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const cr = chatEl.getBoundingClientRect();
            if (cr.width > 40 && cr.left > parentRect.left + 180 && cr.left < parentRect.right) {
              const overlap = Math.round(parentRect.right - cr.left);
              if (overlap > rightReserve && overlap < parentRect.width - 180) {
                rightReserve = overlap;
              }
            }
          }
          overlay.style.right = rightReserve + 'px';
          overlay.style.width = rightReserve > 0 ? 'auto' : '';
        } catch (e) {}
      }`,
      'student.html overlay right-margin chat awareness'
    );
  }

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Patched successfully.`);
}

patchMainElectron('main-host.js', 'Host');
patchMainElectron('main-student.js', 'Student');
patchRendererHtml('host.html', false);
patchRendererHtml('student.html', true);
console.log('ALL FINAL UX FIXES APPLIED.');
