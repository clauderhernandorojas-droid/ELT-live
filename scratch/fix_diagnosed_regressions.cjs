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
  return content.replace(target, () => replacement);
}

// ============================================================================
// Shared Fix 4: Default RAW WebRTC audio unless elt_pref_dsp_mode === 'dsp'
// ============================================================================
function patchDefaultRawAudio(content, filename) {
  content = replaceExact(
    content,
`    function createVoiceNoiseGateStream(rawStream) {
      if (!rawStream) return rawStream;
      if (localStorage.getItem('elt_pref_raw_audio') === 'true') {
        console.log('[ELT Live Audio DSP] Modo Audio Directo (Raw WebRTC / Bypass DSP) activo.');
        return rawStream;
      }`,
`    function createVoiceNoiseGateStream(rawStream) {
      if (!rawStream) return rawStream;
      if (localStorage.getItem('elt_pref_dsp_mode') !== 'dsp') {
        console.log('[ELT Live Audio] Modo Audio Directo limpio (RAW WebRTC + Opus 64 kbps) activo por defecto.');
        return rawStream;
      }`,
    'createVoiceNoiseGateStream default RAW mode',
    filename
  );

  content = content.replace(
    /const isRawWebRTCMode = localStorage\.getItem\('elt_pref_raw_audio'\) === 'true';/g,
    "const isRawWebRTCMode = localStorage.getItem('elt_pref_dsp_mode') !== 'dsp';"
  );

  return content;
}

// ============================================================================
// 1. PATCH student.html (Fixes 1, 2, 4)
// ============================================================================
function patchStudentHtml() {
  const filename = 'student.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 1A: Remove per-second ensureLessonContrastGuard from applyStudentCleanStyleToDoc
  content = replaceExact(
    content,
`    function applyStudentCleanStyleToDoc(doc) {
      if (!doc || !doc.body) return;
      ensureLessonContrastGuard(doc);
      try {`,
`    function applyStudentCleanStyleToDoc(doc) {
      if (!doc || !doc.body) return;
      try {`,
    'remove per-1s ensureLessonContrastGuard from applyStudentCleanStyleToDoc',
    filename
  );

  // Fix 1B: Fix loadLessonIntoStudent race condition (doc.write BEFORE load listener, no about:blank trap)
  content = replaceExact(
    content,
`      const finalizeHydratedLessonInit = () => {
        if (!studentFrame || studentFrame.__eltHydratedInitDone) return;
        studentFrame.__eltHydratedInitDone = true;
        applyFullHeightFixToFrame(studentFrame);
        const innerDoc = studentFrame.contentDocument || (studentFrame.contentWindow && studentFrame.contentWindow.document);
        if (innerDoc) {
          optimizeStudentLayout(innerDoc);
          injectLiveAnalytics(innerDoc);
        }
        syncStudentToSlide(targetSlide || 1);

        if (typeof sendStudentLiveMirrorSnapshot === 'function') {
          try { sendStudentLiveMirrorSnapshot(); } catch (e) {}
        }

        if (analyticsInterval) clearInterval(analyticsInterval);
        analyticsInterval = setInterval(() => {
          const curDoc = studentFrame && (studentFrame.contentDocument || (studentFrame.contentWindow && studentFrame.contentWindow.document));
          if (curDoc) injectLiveAnalytics(curDoc);

          // Guardián activo: si la diapositiva detectada difiere de la asignada por el profesor, forzar resincronización
          const detected = getStudentSlideNumber();
          if (detected && assignedSlide && detected !== assignedSlide) {
            console.warn(\`[Slide Guard] Desincronización detectada (detectada: \${detected}, asignada: \${assignedSlide}). Resincronizando...\`);
            syncStudentToSlide(assignedSlide);
          }

          scrapeStudentAnswersAndReport(false);
        }, 1000);
      };

      studentFrame.addEventListener('load', () => {
        applyFullHeightFixToFrame(studentFrame);
        // Esperar 150 ms tras onload para no interferir con scripts inline (DOMContentLoaded) que hidratan opciones dinámicas
        setTimeout(finalizeHydratedLessonInit, 150);
      });
      studentFrameContainer.insertBefore(studentFrame, waitingCover);

      const preparedHTML = prepareStudentHTMLContent(htmlContent);
      const doc = studentFrame.contentWindow.document;
      doc.open();
      doc.write(preparedHTML);
      doc.close();

      // Respaldo de seguridad si doc.write no re-dispara load en algún navegador
      setTimeout(finalizeHydratedLessonInit, 450);`,
`      studentFrameContainer.insertBefore(studentFrame, waitingCover);

      const preparedHTML = prepareStudentHTMLContent(htmlContent);
      const doc = studentFrame.contentWindow.document;
      doc.open();
      doc.write(preparedHTML);
      doc.close();

      const runLessonHydration = () => {
        if (!studentFrame) return;
        const innerDoc = studentFrame.contentDocument || (studentFrame.contentWindow && studentFrame.contentWindow.document);
        if (!innerDoc || !innerDoc.body || innerDoc.body.innerHTML.trim().length === 0) return;

        applyFullHeightFixToFrame(studentFrame);
        if (typeof ensureLessonContrastGuard === 'function') {
          ensureLessonContrastGuard(innerDoc);
        }
        optimizeStudentLayout(innerDoc);
        injectLiveAnalytics(innerDoc);
        syncStudentToSlide(targetSlide || 1);

        if (typeof sendStudentLiveMirrorSnapshot === 'function') {
          try { sendStudentLiveMirrorSnapshot(); } catch (e) {}
        }

        if (analyticsInterval) clearInterval(analyticsInterval);
        analyticsInterval = setInterval(() => {
          const curDoc = studentFrame && (studentFrame.contentDocument || (studentFrame.contentWindow && studentFrame.contentWindow.document));
          if (curDoc) injectLiveAnalytics(curDoc);

          // Guardián activo: si la diapositiva detectada difiere de la asignada por el profesor, forzar resincronización
          const detected = getStudentSlideNumber();
          if (detected && assignedSlide && detected !== assignedSlide) {
            console.warn(\`[Slide Guard] Desincronización detectada (detectada: \${detected}, asignada: \${assignedSlide}). Resincronizando...\`);
            syncStudentToSlide(assignedSlide);
          }

          scrapeStudentAnswersAndReport(false);
        }, 1000);
      };

      // Registrar listener load DESPUÉS de doc.write para evitar disparo prematuro sobre about:blank
      studentFrame.addEventListener('load', () => {
        applyFullHeightFixToFrame(studentFrame);
        setTimeout(runLessonHydration, 150);
      });

      // Respaldo de seguridad por si doc.write ya completó de forma síncrona sin volver a emitir load
      setTimeout(runLessonHydration, 350);`,
    'student loadLessonIntoStudent doc.write before load listener',
    filename
  );

  // Fix 2: Debounce syncVideoGalleryMode (120ms) & reinforce hasActiveSharedContent
  content = replaceExact(
    content,
`      // 3. Hay pantalla compartida en vivo (remota o local)
      const stageOverlay = document.getElementById('remoteScreenShareOverlay');
      const hasScreenShare = Boolean(
        (typeof isSharingScreen !== 'undefined' && isSharingScreen) ||
        (typeof window.__remoteScreenSharingActive !== 'undefined' && window.__remoteScreenSharingActive) ||
        (stageOverlay && !stageOverlay.classList.contains('hidden') && stageOverlay.style.display !== 'none')
      );

      return hasLesson || hasWhiteboard || hasScreenShare;
    }

    let __isSyncingGallery = false;
    function syncVideoGalleryMode() {
      if (__isSyncingGallery) return;
      __isSyncingGallery = true;
      try {
        _syncVideoGalleryModeInternal();
      } finally {
        __isSyncingGallery = false;
      }
    }`,
`      // 3. Hay pantalla compartida en vivo (remota o local)
      const stageOverlay = document.getElementById('remoteScreenShareOverlay');
      const anyPeerSharing = (typeof webrtcPeers !== 'undefined' && webrtcPeers)
        ? Object.values(webrtcPeers).some(p => Boolean(p && p.isSharingScreen))
        : false;
      const hasScreenShare = Boolean(
        (typeof isSharingScreen !== 'undefined' && isSharingScreen) ||
        (typeof remoteScreenShareActive !== 'undefined' && remoteScreenShareActive) ||
        (typeof window.__remoteScreenSharingActive !== 'undefined' && window.__remoteScreenSharingActive) ||
        anyPeerSharing ||
        (stageOverlay && !stageOverlay.classList.contains('hidden') && stageOverlay.style.display !== 'none')
      );

      return hasLesson || hasWhiteboard || hasScreenShare;
    }

    let __isSyncingGallery = false;
    let __syncGalleryDebounceTimer = null;
    function syncVideoGalleryMode() {
      if (__syncGalleryDebounceTimer) clearTimeout(__syncGalleryDebounceTimer);
      __syncGalleryDebounceTimer = setTimeout(() => {
        __syncGalleryDebounceTimer = null;
        if (__isSyncingGallery) return;
        __isSyncingGallery = true;
        try {
          _syncVideoGalleryModeInternal();
        } finally {
          __isSyncingGallery = false;
        }
      }, 120);
    }`,
    'student debounce syncVideoGalleryMode 120ms + hasActiveSharedContent',
    filename
  );

  // Fix 4A: Default RAW WebRTC audio in student.html
  content = patchDefaultRawAudio(content, filename);

  // Fix 4B: Update REMOTE_AUDIO_OPTIMIZE in student.html to use elt_pref_dsp_mode ('dsp' for boost, 'raw' for standard/raw)
  content = replaceExact(
    content,
`            if (mode === 'raw_webrtc') {
              try {
                localStorage.setItem('elt_pref_raw_audio', 'true');
                localStorage.setItem('elt_pref_noise_suppression', 'true');
              } catch (e) {}
              if (typeof changeActiveMicrophone === 'function') {
                await changeActiveMicrophone(activeMicId);
              }
              noticeMsg = '🎙️ Audio: Modo Directo (WebRTC Puro / Bypass DSP) activado por el profesor.';
            } else if (mode === 'standard') {
              try {
                localStorage.setItem('elt_pref_raw_audio', 'false');
                localStorage.setItem('elt_pref_noise_suppression', 'false');
                localStorage.setItem('elt_pref_mic_gain', '1.05');
              } catch (e) {}
              if (typeof changeActiveMicrophone === 'function') {
                await changeActiveMicrophone(activeMicId);
              }
              if (typeof window._eltSetMicGain === 'function') window._eltSetMicGain(1.05);
              noticeMsg = '🎙️ Audio: Modo Estándar restaurado por el profesor.';
            } else {
              // boost_notch
              const wasRaw = localStorage.getItem('elt_pref_raw_audio') === 'true';
              try {
                localStorage.setItem('elt_pref_raw_audio', 'false');
                localStorage.setItem('elt_pref_noise_suppression', 'false');
                localStorage.setItem('elt_pref_mic_gain', '1.75');
              } catch (e) {}
              if (wasRaw && typeof changeActiveMicrophone === 'function') {
                await changeActiveMicrophone(activeMicId);
              }
              if (typeof window._eltSetMicGain === 'function') window._eltSetMicGain(1.75);
              noticeMsg = '🎙️ Audio: Refuerzo vocal + Filtros Notch 50/60Hz activado por el profesor.';
            }`,
`            if (mode === 'boost_notch') {
              try {
                localStorage.setItem('elt_pref_dsp_mode', 'dsp');
                localStorage.setItem('elt_pref_raw_audio', 'false');
                localStorage.setItem('elt_pref_noise_suppression', 'false');
                localStorage.setItem('elt_pref_mic_gain', '1.75');
              } catch (e) {}
              if (typeof changeActiveMicrophone === 'function') {
                await changeActiveMicrophone(activeMicId);
              }
              if (typeof window._eltSetMicGain === 'function') window._eltSetMicGain(1.75);
              noticeMsg = '🎙️ Audio: Refuerzo vocal (+175%) activado por el profesor.';
            } else {
              // raw_webrtc o standard -> modo directo limpio WebRTC + Opus 64 kbps
              try {
                localStorage.setItem('elt_pref_dsp_mode', 'raw');
                localStorage.setItem('elt_pref_raw_audio', 'true');
                localStorage.setItem('elt_pref_noise_suppression', 'true');
              } catch (e) {}
              if (typeof changeActiveMicrophone === 'function') {
                await changeActiveMicrophone(activeMicId);
              }
              noticeMsg = '🎙️ Audio: Modo Directo limpio (WebRTC + Opus 64 kbps) activado por el profesor.';
            }`,
    'student REMOTE_AUDIO_OPTIMIZE align with elt_pref_dsp_mode',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// 2. PATCH host.html (Fixes 3, 4)
// ============================================================================
function patchHostHtml() {
  const filename = 'host.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 3: Set webrtcVideoEnabled = true BEFORE ensureP2PLocalStream in toggleLocalVideo
  content = replaceExact(
    content,
`          if (nextState) {
            if (!p2pLocalStream || (!p2pLocalStream.getVideoTracks().length || !p2pLocalStream.getVideoTracks().some(t => t.readyState === 'live'))) {
              await ensureP2PLocalStream(webrtcAudioEnabled, true);
            }
            if (p2pLocalStream) {
              p2pLocalStream.getVideoTracks().forEach(t => { t.enabled = true; });
            }
            webrtcVideoEnabled = true;
          } else {`,
`          if (nextState) {
            webrtcVideoEnabled = true;
            if (!p2pLocalStream || (!p2pLocalStream.getVideoTracks().length || !p2pLocalStream.getVideoTracks().some(t => t.readyState === 'live'))) {
              await ensureP2PLocalStream(webrtcAudioEnabled, true);
            }
            if (p2pLocalStream) {
              p2pLocalStream.getVideoTracks().forEach(t => { t.enabled = true; });
            }
            handleP2PLocalVideoUI();
          } else {`,
    'host toggleLocalVideo set webrtcVideoEnabled=true before ensureP2PLocalStream',
    filename
  );

  // Fix 4: Default RAW WebRTC audio in host.html
  content = patchDefaultRawAudio(content, filename);

  // Align host remote audio cycle button (Toggle clean RAW <-> Boost +175%)
  content = replaceExact(
    content,
`      const modes = [
        { id: 'boost_notch', label: 'Refuerzo vocal + Notch 50/60Hz', badge: '🎙️+', cls: 'border-emerald-500/70 bg-emerald-950/70 text-emerald-300' },
        { id: 'raw_webrtc', label: 'Audio Directo (WebRTC Puro / Bypass DSP)', badge: '🎙️RAW', cls: 'border-amber-500/70 bg-amber-950/70 text-amber-300' },
        { id: 'standard', label: 'Estándar', badge: '🎙️', cls: 'border-slate-700 bg-slate-800/90 text-slate-300' }
      ];`,
`      const modes = [
        { id: 'boost_notch', label: 'Refuerzo vocal (+175%)', badge: '🎙️+175%', cls: 'border-emerald-500/70 bg-emerald-950/70 text-emerald-300' },
        { id: 'raw_webrtc', label: 'Estándar limpio (RAW WebRTC + Opus 64k)', badge: '🎙️+', cls: 'border-slate-700 bg-slate-800/90 text-slate-300' }
      ];`,
    'host sendRemoteAudioOptimize align modes with RAW default + Boost 175%',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

patchStudentHtml();
patchHostHtml();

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
