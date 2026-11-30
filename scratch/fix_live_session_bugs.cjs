const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
}

function replaceExact(content, target, replacement, label, file) {
  if (!content.includes(target)) {
    throw new Error(`[${file}] Anchor not found: ${label}`);
  }
  return content.replace(target, replacement);
}

// ============================================================================
// PART A: Patch main-host.js & main-student.js (Fix 3 + Fix 2 foreground restore)
// ============================================================================
function patchElectronMain(filename, isStudent) {
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 3A: Disable DirectCompositionVideoOverlays before app.whenReady()
  if (!content.includes('DirectCompositionVideoOverlays')) {
    content = replaceExact(
      content,
`// Ciclo de vida de la aplicación
app.whenReady().then(() => {`,
`// Evitar que Windows DWM blanquee elementos <video> (ej. YouTube) bajo ventanas transparentes interactivas
app.commandLine.appendSwitch('disable-features', 'DirectCompositionVideoOverlays');

// Ciclo de vida de la aplicación
app.whenReady().then(() => {`,
      'appendSwitch DirectCompositionVideoOverlays',
      filename
    );
  }

  // Fix 3B: Add backgroundColor: '#00000001' to annotateOverlayWindow
  content = replaceExact(
    content,
`    annotateOverlayWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      alwaysOnTop: true,`,
`    annotateOverlayWindow = new BrowserWindow({
      x: bounds.x,
      y: bounds.y,
      width: bounds.width,
      height: bounds.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000001',
      alwaysOnTop: true,`,
    'annotateOverlayWindow backgroundColor #00000001',
    filename
  );

  // Fix 2 (main-student.js): Guarantee foreground window bring-to-front on exitFloatingShareMode
  if (isStudent) {
    content = replaceExact(
      content,
`  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    } catch (e) {}
  }`,
`  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.setAlwaysOnTop(true);
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(false);
    } catch (e) {}
  }`,
      'main-student exitFloatingShareMode foreground restore',
      filename
    );
  }

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// Shared helper code for Fix 1 (Echo-cancelled screen share audio)
// ============================================================================
const SCREEN_AUDIO_MIX_HELPER = `
    function createEchoCancelledScreenAudioTrack(rawScreenAudioTrack) {
      if (!rawScreenAudioTrack) return null;
      try {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) return rawScreenAudioTrack;

        const remoteAudioTracks = [];
        if (typeof webrtcPeers !== 'undefined' && webrtcPeers) {
          for (const pid of Object.keys(webrtcPeers)) {
            const p = webrtcPeers[pid];
            if (p && p.stream && typeof p.stream.getAudioTracks === 'function') {
              p.stream.getAudioTracks().forEach(t => {
                if (t && t.readyState === 'live') remoteAudioTracks.push(t);
              });
            }
          }
        }

        const mixCtx = new AudioContextClass({ sampleRate: 48000 });
        if (mixCtx.state === 'suspended' && typeof mixCtx.resume === 'function') {
          mixCtx.resume().catch(() => {});
        }
        const dest = mixCtx.createMediaStreamDestination();
        const screenSrc = mixCtx.createMediaStreamSource(new MediaStream([rawScreenAudioTrack]));
        const screenGain = mixCtx.createGain();
        screenGain.gain.value = 1.0;
        screenSrc.connect(screenGain);
        screenGain.connect(dest);

        // Cancelación por inversión de fase (-1.0) de las pistas de audio remoto WebRTC para eliminar eco de voz
        const invertedNodes = [];
        remoteAudioTracks.forEach(rTrack => {
          try {
            const rSrc = mixCtx.createMediaStreamSource(new MediaStream([rTrack]));
            const invGain = mixCtx.createGain();
            invGain.gain.value = -1.0;
            rSrc.connect(invGain);
            invGain.connect(dest);
            invertedNodes.push(rSrc, invGain);
          } catch (e) {}
        });

        const processedTrack = dest.stream.getAudioTracks()[0];
        if (!processedTrack) {
          try { mixCtx.close(); } catch (e) {}
          return rawScreenAudioTrack;
        }
        processedTrack._rawScreenAudioTrack = rawScreenAudioTrack;
        processedTrack._cleanupScreenAudioMix = () => {
          try { screenSrc.disconnect(); } catch (e) {}
          try { screenGain.disconnect(); } catch (e) {}
          invertedNodes.forEach(n => { try { n.disconnect(); } catch (e) {} });
          try { rawScreenAudioTrack.stop(); } catch (e) {}
          try { mixCtx.close(); } catch (e) {}
        };
        return processedTrack;
      } catch (err) {
        console.warn('[ScreenAudioAEC] Fallback a pista de pantalla directa:', err);
        return rawScreenAudioTrack;
      }
    }
`;

// ============================================================================
// PART B: Patch host.html (Fix 1 + Fix 2 sender + Fix 4 Header Observer button)
// ============================================================================
function patchHostHtml() {
  const filename = 'host.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 1 & Fix 2 (host): Echo-cancelled screen audio + HOST_SCREEN_SHARE_OVERRIDE broadcast
  content = replaceExact(
    content,
`    async function startP2PScreenShare() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        alert('Tu navegador no soporta compartir pantalla.');
        return;
      }
      try {
        screenStream = await acquireScreenDisplayStream();
      } catch (err) {
        return;
      }
      if (!screenStream) return;

      const screenVideoTrack = screenStream.getVideoTracks()[0];
      if (!screenVideoTrack) return;
      screenAudioTrack = screenStream.getAudioTracks()[0] || null;
      isSharingScreen = true;`,
`${SCREEN_AUDIO_MIX_HELPER}
    async function startP2PScreenShare() {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
        alert('Tu navegador no soporta compartir pantalla.');
        return;
      }
      try {
        screenStream = await acquireScreenDisplayStream();
      } catch (err) {
        return;
      }
      if (!screenStream) return;

      const screenVideoTrack = screenStream.getVideoTracks()[0];
      if (!screenVideoTrack) return;
      const rawScreenAudioTrack = screenStream.getAudioTracks()[0] || null;
      screenAudioTrack = rawScreenAudioTrack ? createEchoCancelledScreenAudioTrack(rawScreenAudioTrack) : null;
      isSharingScreen = true;
      try {
        if (typeof myChannel !== 'undefined' && myChannel) {
          myChannel.send({
            type: 'broadcast',
            event: 'HOST_SCREEN_SHARE_OVERRIDE',
            payload: { hostPeerId: webrtcPeerId, ts: Date.now() }
          });
        }
      } catch (e) {}`,
    'host startP2PScreenShare echo cancel + override broadcast',
    filename
  );

  // Cleanup mix nodes on stopP2PScreenShare
  content = replaceExact(
    content,
`      if (screenAudioTrack) {
        try { screenAudioTrack.stop(); } catch (e) {}
        screenAudioTrack = null;
      }`,
`      if (screenAudioTrack) {
        try { if (typeof screenAudioTrack._cleanupScreenAudioMix === 'function') screenAudioTrack._cleanupScreenAudioMix(); } catch (e) {}
        try { screenAudioTrack.stop(); } catch (e) {}
        screenAudioTrack = null;
      }`,
    'host stopP2PScreenShare cleanup screenAudioTrack mix',
    filename
  );

  // Fix 4: Restore "👁️ Observar" button in Host top header toolbar next to Pizarra Blanca & Grupos
  content = replaceExact(
    content,
`      <!-- Botón Breakout Rooms (Grupos) en Cabecera -->
      <button id="headerBreakoutBtn" type="button" class="bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-700 flex items-center gap-1.5 transition cursor-pointer relative" title="Salas para grupos pequeños (Breakout Rooms)">
        <i class="fa-solid fa-shapes text-xs text-indigo-400"></i>
        <span>Grupos</span>
        <span id="headerBreakoutActiveDot" class="hidden w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
      </button>`,
`      <!-- Botón Breakout Rooms (Grupos) en Cabecera -->
      <button id="headerBreakoutBtn" type="button" class="bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-700 flex items-center gap-1.5 transition cursor-pointer relative" title="Salas para grupos pequeños (Breakout Rooms)">
        <i class="fa-solid fa-shapes text-xs text-indigo-400"></i>
        <span>Grupos</span>
        <span id="headerBreakoutActiveDot" class="hidden w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
      </button>

      <!-- Botón Modo Observador en Cabecera -->
      <div id="headerObserveWrap" class="relative">
        <button id="headerObserveBtn" type="button" onclick="window.handleHeaderObserveBtnClick && window.handleHeaderObserveBtnClick(event)" class="bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-700 flex items-center gap-1.5 transition cursor-pointer" title="Observar en tiempo real la actividad HTML del estudiante">
          <span id="headerObserveBtnLabel">👁️ Observar</span>
          <span id="headerObserveActiveDot" class="hidden w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
        </button>
        <div id="headerObserveDropdown" class="hidden absolute right-0 top-full mt-1.5 w-56 bg-[#1a1d21] border border-slate-700 rounded-xl shadow-2xl p-1.5 z-[99999] text-xs text-slate-200"></div>
      </div>`,
    'host header toolbar Observar button',
    filename
  );

  // Wire headerObserveBtn visual state & dropdown logic into toggleObserveStudent / stopObservingStudent
  content = replaceExact(
    content,
`      renderStudentsDashboard();
    };

    window.stopObservingStudent = function() {
      observedStudentId = null;
      observedStudentName = null;
      const banner = document.getElementById('studentMirrorBanner');
      const cursor = document.getElementById('studentMirrorCursor');
      const ripple = document.getElementById('studentMirrorClickRipple');
      if (banner) banner.classList.add('hidden');
      if (cursor) cursor.style.opacity = '0';
      if (ripple) ripple.style.opacity = '0';
      renderStudentsDashboard();
    };`,
`      renderStudentsDashboard();
      if (typeof window.syncHeaderObserveButtonUI === 'function') window.syncHeaderObserveButtonUI();
    };

    window.stopObservingStudent = function() {
      observedStudentId = null;
      observedStudentName = null;
      const banner = document.getElementById('studentMirrorBanner');
      const cursor = document.getElementById('studentMirrorCursor');
      const ripple = document.getElementById('studentMirrorClickRipple');
      if (banner) banner.classList.add('hidden');
      if (cursor) cursor.style.opacity = '0';
      if (ripple) ripple.style.opacity = '0';
      renderStudentsDashboard();
      if (typeof window.syncHeaderObserveButtonUI === 'function') window.syncHeaderObserveButtonUI();
    };

    window.syncHeaderObserveButtonUI = function() {
      const btn = document.getElementById('headerObserveBtn');
      const lbl = document.getElementById('headerObserveBtnLabel');
      const dot = document.getElementById('headerObserveActiveDot');
      if (!btn || !lbl) return;
      if (observedStudentName) {
        lbl.textContent = '👁️ Observando: ' + observedStudentName;
        btn.classList.remove('bg-slate-800/90', 'border-slate-700', 'text-slate-200');
        btn.classList.add('bg-cyan-700/90', 'border-cyan-400', 'text-white');
        if (dot) dot.classList.remove('hidden');
      } else {
        lbl.textContent = '👁️ Observar';
        btn.classList.remove('bg-cyan-700/90', 'border-cyan-400', 'text-white');
        btn.classList.add('bg-slate-800/90', 'border-slate-700', 'text-slate-200');
        if (dot) dot.classList.add('hidden');
      }
    };

    window.handleHeaderObserveBtnClick = function(ev) {
      if (ev) ev.stopPropagation();
      const dd = document.getElementById('headerObserveDropdown');
      if (observedStudentName) {
        window.stopObservingStudent();
        if (dd) dd.classList.add('hidden');
        return;
      }
      const names = Object.keys(studentsState || {}).filter(n => n && studentsState[n]);
      if (names.length === 0) {
        if (typeof showToast === 'function') {
          showToast('No hay estudiantes conectados para observar.', 'info');
        } else {
          alert('No hay estudiantes conectados para observar.');
        }
        return;
      }
      if (names.length === 1) {
        const nm = names[0];
        const st = studentsState[nm];
        window.toggleObserveStudent(nm, (st && st.studentId) || nm);
        if (dd) dd.classList.add('hidden');
        return;
      }
      if (!dd) {
        const nm = names[0];
        const st = studentsState[nm];
        window.toggleObserveStudent(nm, (st && st.studentId) || nm);
        return;
      }
      const isHidden = dd.classList.contains('hidden');
      if (!isHidden) {
        dd.classList.add('hidden');
        return;
      }
      dd.innerHTML = '<div class="px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-700/60 mb-1">Elegir estudiante</div>';
      names.forEach(nm => {
        const st = studentsState[nm];
        const itemBtn = document.createElement('button');
        itemBtn.type = 'button';
        itemBtn.className = 'w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-cyan-600/30 hover:text-white flex items-center justify-between gap-2 transition cursor-pointer';
        itemBtn.innerHTML = '<span class="truncate font-semibold">👁️ ' + nm.replace(/</g, '&lt;') + '</span><span class="text-[10px] text-slate-400">Ver</span>';
        itemBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          dd.classList.add('hidden');
          window.toggleObserveStudent(nm, (st && st.studentId) || nm);
        });
        dd.appendChild(itemBtn);
      });
      dd.classList.remove('hidden');
    };

    document.addEventListener('click', () => {
      const dd = document.getElementById('headerObserveDropdown');
      if (dd && !dd.classList.contains('hidden')) dd.classList.add('hidden');
    });`,
    'host syncHeaderObserveButtonUI + handleHeaderObserveBtnClick',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// PART C: Patch student.html (Fix 1 + Fix 2 receiver & auto-annotation display)
// ============================================================================
function patchStudentHtml() {
  const filename = 'student.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 1 (student): Echo-cancelled screen audio in startP2PScreenShare & cleanup in stopP2PScreenShare
  content = replaceExact(
    content,
`      const screenVideoTrack = screenStream.getVideoTracks()[0];
      if (!screenVideoTrack) return;
      screenAudioTrack = screenStream.getAudioTracks()[0] || null;
      isSharingScreen = true;`,
`      const screenVideoTrack = screenStream.getVideoTracks()[0];
      if (!screenVideoTrack) return;
      const rawScreenAudioTrack = screenStream.getAudioTracks()[0] || null;
      screenAudioTrack = rawScreenAudioTrack ? createEchoCancelledScreenAudioTrack(rawScreenAudioTrack) : null;
      isSharingScreen = true;`,
    'student startP2PScreenShare echo cancel',
    filename
  );

  content = replaceExact(
    content,
`    async function startP2PScreenShare() {`,
`${SCREEN_AUDIO_MIX_HELPER}
    async function startP2PScreenShare() {`,
    'student insert createEchoCancelledScreenAudioTrack',
    filename
  );

  content = replaceExact(
    content,
`      if (screenAudioTrack) {
        try { screenAudioTrack.stop(); } catch (e) {}
        screenAudioTrack = null;
      }`,
`      if (screenAudioTrack) {
        try { if (typeof screenAudioTrack._cleanupScreenAudioMix === 'function') screenAudioTrack._cleanupScreenAudioMix(); } catch (e) {}
        try { screenAudioTrack.stop(); } catch (e) {}
        screenAudioTrack = null;
      }`,
    'student stopP2PScreenShare cleanup screenAudioTrack mix',
    filename
  );

  // Fix 2A (student): Auto-show & sync annotation canvas geometry when receiving SCREEN_ANNOTATE_STATE
  content = replaceExact(
    content,
`      channel.on('broadcast', { event: 'SCREEN_ANNOTATE_STATE' }, ({ payload }) => {
        if (!payload || payload.senderId === saClientId) return;
        const action = payload.action;
        if (action === 'upsert' && payload.item) {
          upsertSaItemLocal(payload.item);
          renderScreenAnnotateAll();
        } else if (action === 'delete' && payload.id) {
          deleteSaItemById(payload.id, false);
        } else if (action === 'clear') {
          saItems = [];
          saSelectedId = null;
          saEditingTextId = null;
          renderScreenAnnotateAll();
        } else if (action === 'full_sync' && Array.isArray(payload.items)) {
          saItems = payload.items;
          renderScreenAnnotateAll();
        } else if (action === 'request_sync' && saItems.length > 0) {
          broadcastScreenAnnotateState('full_sync', { items: saItems });
        }
      });`,
`      channel.on('broadcast', { event: 'SCREEN_ANNOTATE_STATE' }, ({ payload }) => {
        if (!payload || payload.senderId === saClientId) return;
        const action = payload.action;
        if (action === 'upsert' && payload.item) {
          upsertSaItemLocal(payload.item);
          if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
          renderScreenAnnotateAll();
        } else if (action === 'delete' && payload.id) {
          deleteSaItemById(payload.id, false);
        } else if (action === 'clear') {
          saItems = [];
          saSelectedId = null;
          saEditingTextId = null;
          renderScreenAnnotateAll();
        } else if (action === 'full_sync' && Array.isArray(payload.items)) {
          saItems = payload.items;
          if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
          renderScreenAnnotateAll();
        } else if (action === 'request_sync' && saItems.length > 0) {
          broadcastScreenAnnotateState('full_sync', { items: saItems });
        }
      });`,
    'student SCREEN_ANNOTATE_STATE auto-sync geometry',
    filename
  );

  // Fix 2B (student): Handle HOST_SCREEN_SHARE_OVERRIDE and auto-relay in SCREEN_SHARE_STATE
  content = replaceExact(
    content,
`      channel.on('broadcast', { event: 'SCREEN_SHARE_STATE' }, ({ payload }) => {
        if (!isAdmittedToClass) return;
        if (!payload) return;
        const remoteId = payload.peerId || payload.fromPeerId || payload.from;
        if (remoteId === webrtcPeerId) return;
        window.__remoteScreenSharingActive = Boolean(payload.isSharing);
        if (payload.name) window.__remoteScreenSharingName = payload.name;
        if (webrtcPeers[remoteId]) {
          webrtcPeers[remoteId].isSharingScreen = Boolean(payload.isSharing);
        }
        syncStudentRemoteScreenShareOverlay();
        if (typeof syncVideoGalleryMode === 'function') {
          syncVideoGalleryMode();
        }
      });`,
`      channel.on('broadcast', { event: 'HOST_SCREEN_SHARE_OVERRIDE' }, async ({ payload }) => {
        if (!isAdmittedToClass) return;
        if (isSharingScreen || screenStream) {
          try { await stopP2PScreenShare(); } catch (e) {}
        }
        try { exitElectronFloatingShareSession(); } catch (e) {}
        window.__remoteScreenSharingActive = true;
        const restoreBtn = document.getElementById('btnRestoreScreenShareStage');
        if (restoreBtn) restoreBtn.classList.add('hidden');
        syncStudentRemoteScreenShareOverlay();
        if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
        if (typeof syncVideoGalleryMode === 'function') syncVideoGalleryMode();
        setTimeout(() => {
          try {
            if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
            if (typeof broadcastScreenAnnotateState === 'function') broadcastScreenAnnotateState('request_sync');
          } catch (e) {}
        }, 300);
      });

      channel.on('broadcast', { event: 'SCREEN_SHARE_STATE' }, async ({ payload }) => {
        if (!isAdmittedToClass) return;
        if (!payload) return;
        const remoteId = payload.peerId || payload.fromPeerId || payload.from;
        if (remoteId === webrtcPeerId) return;
        const isHostSender = String(remoteId || '').startsWith('host_') || payload.role === 'host';
        if (payload.isSharing && isHostSender && (isSharingScreen || screenStream)) {
          try { await stopP2PScreenShare(); } catch (e) {}
          try { exitElectronFloatingShareSession(); } catch (e) {}
        }
        window.__remoteScreenSharingActive = Boolean(payload.isSharing);
        if (payload.name) window.__remoteScreenSharingName = payload.name;
        if (webrtcPeers[remoteId]) {
          webrtcPeers[remoteId].isSharingScreen = Boolean(payload.isSharing);
        }
        if (payload.isSharing) {
          const restoreBtn = document.getElementById('btnRestoreScreenShareStage');
          if (restoreBtn) restoreBtn.classList.add('hidden');
        }
        syncStudentRemoteScreenShareOverlay();
        if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
        if (typeof syncVideoGalleryMode === 'function') {
          syncVideoGalleryMode();
        }
        if (payload.isSharing) {
          setTimeout(() => {
            try {
              if (typeof syncScreenAnnotateStageGeometry === 'function') syncScreenAnnotateStageGeometry();
              if (typeof broadcastScreenAnnotateState === 'function') broadcastScreenAnnotateState('request_sync');
            } catch (e) {}
          }, 300);
        }
      });`,
    'student HOST_SCREEN_SHARE_OVERRIDE + auto-sync annotations',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// Execute all patches
patchElectronMain('main-host.js', false);
patchElectronMain('main-student.js', true);
patchHostHtml();
patchStudentHtml();

// Sync student.html byte-for-byte to ELT LIVE WEB\student.html and ELT LIVE WEB\index.html
const srcStudent = path.join(ROOT, 'student.html');
const webStudent = path.join(ROOT, 'ELT LIVE WEB', 'student.html');
const webIndex = path.join(ROOT, 'ELT LIVE WEB', 'index.html');

fs.copyFileSync(srcStudent, webStudent);
fs.copyFileSync(srcStudent, webIndex);

const hHost = sha256(path.join(ROOT, 'host.html'));
const h1 = sha256(srcStudent);
const h2 = sha256(webStudent);
const h3 = sha256(webIndex);

console.log('\n--- SHA-256 Parity Check ---');
console.log(`host.html                : ${hHost}`);
console.log(`student.html             : ${h1}`);
console.log(`ELT LIVE WEB\\student.html: ${h2}`);
console.log(`ELT LIVE WEB\\index.html  : ${h3}`);

if (h1 !== h2 || h1 !== h3) {
  throw new Error('SHA-256 mismatch across student copies!');
}
console.log('[OK] 100% SHA-256 parity verified across student.html and web copies.');
