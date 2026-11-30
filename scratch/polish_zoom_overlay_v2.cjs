const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[polish_zoom_overlay_v2] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. bringWin32WindowToFront: GA_ROOT + SetForegroundWindow only (ShowWindow 9 ONLY if IsIconic)
  c = replaceOrThrow(
    c,
    `    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr hWnd);',`,
    `    '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);',
    '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
    '  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);',
    '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);',`,
    `${filePath} WinFocusHelper GetAncestor`
  );

  c = replaceOrThrow(
    c,
    `    'if ($h -ne [IntPtr]::Zero) {',
    '  if ([WinFocusHelper]::IsIconic($h)) { [WinFocusHelper]::ShowWindow($h, 9) | Out-Null; } else { [WinFocusHelper]::ShowWindow($h, 5) | Out-Null; }',
    '  [WinFocusHelper]::BringWindowToTop($h) | Out-Null;',
    '  [WinFocusHelper]::SetForegroundWindow($h) | Out-Null;',
    '}'`,
    `    'if ($h -ne [IntPtr]::Zero) {',
    '  $root = [WinFocusHelper]::GetAncestor($h, 2);',
    '  if ($root -ne [IntPtr]::Zero) { $h = $root; }',
    '  if ([WinFocusHelper]::IsIconic($h)) { [WinFocusHelper]::ShowWindow($h, 9) | Out-Null; }',
    '  [WinFocusHelper]::SetForegroundWindow($h) | Out-Null;',
    '}'`,
    `${filePath} WinFocusHelper non-resizing foreground`
  );

  // 1b. showShareBorderWindow: 5px green border + GetAncestor(hwnd, 2) GA_ROOT + Screen.FromHandle(rootHwnd).WorkingArea Intersect
  c = replaceOrThrow(
    c,
    `      '  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',`,
    `      '  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr hWnd, uint gaFlags);',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);',`,
    `${filePath} BorderNative GetAncestor`
  );

  c = replaceOrThrow(
    c,
    `      '  public static bool TryGetExtendedBounds(IntPtr hwnd, out RECT rect) {',
      '    int hr = DwmGetWindowAttribute(hwnd, 9, out rect, Marshal.SizeOf(typeof(RECT)));',
      '    if (hr == 0 && (rect.Right - rect.Left) > 20 && (rect.Bottom - rect.Top) > 20) return true;',
      '    return GetWindowRect(hwnd, out rect);',
      '  }',`,
    `      '  public static IntPtr ResolveRoot(IntPtr hwnd) {',
      '    if (hwnd == IntPtr.Zero) return IntPtr.Zero;',
      '    IntPtr root = GetAncestor(hwnd, 2);',
      '    return root != IntPtr.Zero ? root : hwnd;',
      '  }',
      '  public static bool TryGetExtendedBounds(IntPtr hwnd, out RECT rect) {',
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
    `${filePath} BorderNative TryGetExtendedBounds WorkingArea Intersect`
  );

  c = replaceOrThrow(
    c,
    `      '$t = 3',`,
    `      '$t = 5',`,
    `${filePath} border thickness 5px`
  );

  c = replaceOrThrow(
    c,
    `      '    if (-not [BorderNative]::IsWindow($targetHwnd)) {',`,
    `      '    $rootCheck = [BorderNative]::ResolveRoot($targetHwnd)',
      '    if (-not [BorderNative]::IsWindow($rootCheck)) {',`,
    `${filePath} resolve root in timer`
  );

  c = replaceOrThrow(
    c,
    `      '    if ([BorderNative]::IsIconic($targetHwnd)) {',`,
    `      '    if ([BorderNative]::IsIconic($rootCheck)) {',`,
    `${filePath} IsIconic on rootCheck`
  );

  // Also clamp full-screen display bounds to workArea if needed? Keep display.bounds or workArea:
  // Actually for full-screen mode, display.workArea ensures the bottom 5px border is visible above the Windows taskbar!
  c = replaceOrThrow(
    c,
    `    const dipBounds = (targetDisplay && targetDisplay.bounds)
      ? targetDisplay.bounds
      : { x: 0, y: 0, width: 1920, height: 1080 };`,
    `    const dipBounds = (targetDisplay && (targetDisplay.workArea || targetDisplay.bounds))
      ? (targetDisplay.workArea || targetDisplay.bounds)
      : { x: 0, y: 0, width: 1920, height: 1080 };`,
    `${filePath} full-screen dipBounds workArea`
  );

  // 2. Replace floatingParticipantsWindow placeholder with live 260x165 camera/avatar thumbnails strip
  const pStart = 'function toggleFloatingParticipantsOverlay() {';
  const pEnd = '// Capa 3 (Superior): Barra Flotante Inferior estilo Zoom';
  const psIdx = c.indexOf(pStart);
  const peIdx = c.indexOf(pEnd);
  if (psIdx === -1 || peIdx === -1) {
    throw new Error(`[polish_zoom_overlay_v2] Could not find toggleFloatingParticipantsOverlay in ${filePath}`);
  }

  const newParticipantsFn = `function toggleFloatingParticipantsOverlay() {
  if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
    hideFloatingParticipantsOverlay();
    pushStateToFloatingBar();
    return;
  }
  try {
    const workArea = screen.getPrimaryDisplay().workArea;
    const w = 260;
    const h = 165;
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
.shell{width:100%;height:100%;background:rgba(15,23,42,0.92);border:1.5px solid rgba(148,163,184,0.32);border-radius:14px;padding:7px 8px;color:#f1f5f9;display:flex;flex-direction:column;gap:6px;-webkit-app-region:drag;box-shadow:0 10px 26px rgba(0,0,0,0.5);}
.hdr{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px;}
.hdr-title{font-size:10px;font-weight:800;color:#94a3b8;letter-spacing:0.4px;text-transform:uppercase;display:flex;align-items:center;gap:5px;}
.dot{width:7px;height:7px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px #22c55e;}
.close{-webkit-app-region:no-drag;border:none;background:transparent;color:#94a3b8;font-size:12px;cursor:pointer;padding:1px 4px;border-radius:6px;}
.close:hover{background:rgba(255,255,255,0.1);color:#fff;}
.grid{flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;overflow-y:auto;align-content:start;}
.grid.single{grid-template-columns:1fr;}
.tile{position:relative;border-radius:10px;overflow:hidden;background:#0f172a;border:1px solid rgba(255,255,255,0.12);aspect-ratio:16/10;display:flex;align-items:center;justify-content:center;}
.tile img{width:100%;height:100%;object-fit:cover;display:block;}
.avatar{width:34px;height:34px;border-radius:999px;background:linear-gradient(135deg,#0e72ed,#6366f1);color:#fff;font-size:13px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.35);}
.badge{position:absolute;left:4px;right:4px;bottom:4px;display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(2,6,23,0.78);padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;color:#e2e8f0;}
.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.mic-on{color:#4ade80;flex-shrink:0;}
.mic-off{color:#f87171;flex-shrink:0;}
</style></head><body>
<div class="shell">
  <div class="hdr">
    <span class="hdr-title"><span class="dot"></span><span id="hdrCount">Participantes</span></span>
    <button class="close" title="Ocultar miniaturas" onclick="window.electronAPI?.sendFloatingBarAction?.('toggle-participants')">✕</button>
  </div>
  <div id="tilesGrid" class="grid"></div>
</div>
<script>
  const grid = document.getElementById('tilesGrid');
  const hdrCount = document.getElementById('hdrCount');
  function initials(name) {
    const parts = String(name || 'U').trim().split(/\\s+/).filter(Boolean);
    return ((parts[0] ? parts[0][0] : 'U') + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function renderParticipants(st) {
    const list = (st && Array.isArray(st.participants) && st.participants.length > 0)
      ? st.participants
      : [{ id: 'self', name: 'Tú', audioEnabled: Boolean(st && st.audioEnabled), videoEnabled: Boolean(st && st.videoEnabled), frameDataUrl: null }];
    hdrCount.textContent = 'En vivo (' + list.length + ')';
    grid.classList.toggle('single', list.length <= 1);
    grid.innerHTML = '';
    for (const p of list.slice(0, 6)) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      if (p.frameDataUrl) {
        const img = document.createElement('img');
        img.src = p.frameDataUrl;
        tile.appendChild(img);
      } else {
        const av = document.createElement('div');
        av.className = 'avatar';
        av.textContent = initials(p.name);
        tile.appendChild(av);
      }
      const badge = document.createElement('div');
      badge.className = 'badge';
      const nm = document.createElement('span');
      nm.className = 'name';
      nm.textContent = p.name || 'Participante';
      const mic = document.createElement('span');
      mic.className = p.audioEnabled ? 'mic-on' : 'mic-off';
      mic.textContent = p.audioEnabled ? '🎤' : '🔇';
      badge.appendChild(nm);
      badge.appendChild(mic);
      tile.appendChild(badge);
      grid.appendChild(tile);
    }
  }
  renderParticipants({});
  window.electronAPI?.onFloatingShareStateUpdate?.(renderParticipants);
</script>
</body></html>\`;
    floatingParticipantsWindow.once('ready-to-show', () => {
      if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
        floatingParticipantsWindow.showInactive();
        floatingParticipantsWindow.setAlwaysOnTop(true, 'pop-up-menu');
        pushStateToFloatingBar();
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

`;

  c = c.slice(0, psIdx) + newParticipantsFn + c.slice(peIdx);

  // Forward floatingShareState (including participants) to floatingParticipantsWindow inside pushStateToFloatingBar()
  c = replaceOrThrow(
    c,
    `function pushStateToFloatingBar() {
  if (floatingShareBarWindow && !floatingShareBarWindow.isDestroyed()) {
    try {
      floatingShareBarWindow.webContents.send('floating-share-state-update', { ...floatingShareState });
    } catch (e) {}
  }
}`,
    `function pushStateToFloatingBar() {
  const snapshot = { ...floatingShareState };
  if (floatingShareBarWindow && !floatingShareBarWindow.isDestroyed()) {
    try {
      floatingShareBarWindow.webContents.send('floating-share-state-update', snapshot);
    } catch (e) {}
  }
  if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
    try {
      floatingParticipantsWindow.webContents.send('floating-share-state-update', snapshot);
    } catch (e) {}
  }
}`,
    `${filePath} pushStateToFloatingBar broadcast to participants window`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] v2 overlay polish applied cleanly.`);
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  if (c.includes('collectFloatingParticipantsSnapshot')) {
    console.log(`[${filePath}] Already has participant snapshot broadcaster, skipping.`);
    return;
  }

  c = replaceOrThrow(
    c,
    `    function syncElectronFloatingShareState() {
      try {
        window.electronAPI?.updateFloatingShareState?.({
          active: Boolean(isSharingScreen),
          audioEnabled: typeof webrtcAudioEnabled !== 'undefined' ? Boolean(webrtcAudioEnabled) : false,
          videoEnabled: typeof webrtcVideoEnabled !== 'undefined' ? Boolean(webrtcVideoEnabled) : false,
          sourceName: selectedSourceName || ''
        });
      } catch (e) {}
    }`,
    `    let floatingParticipantsTimerId = null;
    let floatingThumbCanvas = null;

    function captureVideoThumbDataUrl(videoEl) {
      if (!videoEl || videoEl.classList.contains('hidden')) return null;
      if (!videoEl.videoWidth || !videoEl.videoHeight || videoEl.readyState < 2) return null;
      try {
        if (!floatingThumbCanvas) {
          floatingThumbCanvas = document.createElement('canvas');
          floatingThumbCanvas.width = 160;
          floatingThumbCanvas.height = 100;
        }
        const ctx = floatingThumbCanvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(videoEl, 0, 0, floatingThumbCanvas.width, floatingThumbCanvas.height);
        return floatingThumbCanvas.toDataURL('image/jpeg', 0.62);
      } catch (e) {
        return null;
      }
    }

    function collectFloatingParticipantsSnapshot() {
      const list = [];
      const localCard = document.getElementById('webrtcLocalCard');
      const localVid = document.getElementById('webrtcLocalVideo');
      const localName = (typeof myName !== 'undefined' && myName) ? myName : 'Profesor (Tú)';
      list.push({
        id: 'local',
        name: localName,
        audioEnabled: typeof webrtcAudioEnabled !== 'undefined' ? Boolean(webrtcAudioEnabled) : false,
        videoEnabled: typeof webrtcVideoEnabled !== 'undefined' ? Boolean(webrtcVideoEnabled) : false,
        frameDataUrl: (localCard && !localCard.classList.contains('hidden')) ? captureVideoThumbDataUrl(localVid) : null
      });

      const remoteContainer = document.getElementById('webrtcRemoteCards');
      if (remoteContainer) {
        const cards = Array.from(remoteContainer.children);
        for (const card of cards) {
          if (!card || card.classList.contains('hidden')) continue;
          const pid = card.getAttribute('data-peer-id') || card.id || ('p_' + list.length);
          const peerObj = (typeof webrtcPeers !== 'undefined' && webrtcPeers && webrtcPeers[pid]) ? webrtcPeers[pid] : null;
          const labelEl = card.querySelector('.video-name-label, [data-peer-name], span.truncate');
          const name = (peerObj && peerObj.name) || (labelEl && labelEl.textContent && labelEl.textContent.trim()) || 'Participante';
          const audioEnabled = peerObj ? Boolean(peerObj.audioEnabled) : true;
          const vidEl = card.querySelector('video');
          const frameDataUrl = captureVideoThumbDataUrl(vidEl);
          list.push({
            id: pid,
            name,
            audioEnabled,
            videoEnabled: Boolean(frameDataUrl),
            frameDataUrl
          });
        }
      }
      return list;
    }

    function syncElectronFloatingShareState() {
      try {
        window.electronAPI?.updateFloatingShareState?.({
          active: Boolean(isSharingScreen),
          audioEnabled: typeof webrtcAudioEnabled !== 'undefined' ? Boolean(webrtcAudioEnabled) : false,
          videoEnabled: typeof webrtcVideoEnabled !== 'undefined' ? Boolean(webrtcVideoEnabled) : false,
          sourceName: selectedSourceName || '',
          participants: isSharingScreen ? collectFloatingParticipantsSnapshot() : []
        });
      } catch (e) {}
    }

    function startFloatingParticipantsSyncLoop() {
      if (floatingParticipantsTimerId) clearInterval(floatingParticipantsTimerId);
      syncElectronFloatingShareState();
      floatingParticipantsTimerId = setInterval(() => {
        if (!isSharingScreen) {
          stopFloatingParticipantsSyncLoop();
          return;
        }
        syncElectronFloatingShareState();
      }, 280);
    }

    function stopFloatingParticipantsSyncLoop() {
      if (floatingParticipantsTimerId) {
        clearInterval(floatingParticipantsTimerId);
        floatingParticipantsTimerId = null;
      }
    }`,
    `${filePath} collectFloatingParticipantsSnapshot`
  );

  c = replaceOrThrow(
    c,
    `    function enterElectronFloatingShareSession() {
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
    }`,
    `    function enterElectronFloatingShareSession() {
      const payload = {
        sourceId: selectedSourceId,
        isScreen: selectedSourceIsScreen,
        sourceName: selectedSourceName || '',
        audioEnabled: typeof webrtcAudioEnabled !== 'undefined' ? Boolean(webrtcAudioEnabled) : false,
        videoEnabled: typeof webrtcVideoEnabled !== 'undefined' ? Boolean(webrtcVideoEnabled) : false,
        participants: collectFloatingParticipantsSnapshot()
      };
      try {
        if (window.electronAPI?.enterFloatingShareMode) {
          window.electronAPI.enterFloatingShareMode(payload);
          startFloatingParticipantsSyncLoop();
        } else {
          window.electronAPI?.showShareBorder?.(payload);
        }
      } catch (e) {}
    }

    function exitElectronFloatingShareSession() {
      stopFloatingParticipantsSyncLoop();
      try {
        if (window.electronAPI?.exitFloatingShareMode) {
          window.electronAPI.exitFloatingShareMode();
        } else {
          window.electronAPI?.hideShareBorder?.();
        }
      } catch (e) {}
    }`,
    `${filePath} start/stop participants sync loop`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Live participants thumbnail loop wired.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('POLISH ZOOM OVERLAY V2 COMPLETE.');
