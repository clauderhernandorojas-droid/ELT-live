const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const TARGETS = ['host.html', 'student.html'];

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
}

function replaceExact(content, target, replacement, label, file) {
  if (!content.includes(target)) {
    throw new Error(`[${file}] Anchor not found: ${label}`);
  }
  return content.replace(target, replacement);
}

function patchAudioPipeline(filename) {
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // =========================================================================
  // 1. Change noiseSuppression default to false when null/unset
  // =========================================================================
  content = content.replace(
    /const useBrowserNs = localStorage\.getItem\('elt_pref_noise_suppression'\) !== 'false';/g,
    "const useBrowserNs = localStorage.getItem('elt_pref_noise_suppression') === 'true';"
  );

  content = content.replace(
    /nsToggle\.checked = localStorage\.getItem\('elt_pref_noise_suppression'\) !== 'false';/g,
    "nsToggle.checked = localStorage.getItem('elt_pref_noise_suppression') === 'true';"
  );

  content = content.replace(
    /<input id="popoverNoiseSuppressionToggle" type="checkbox" checked /g,
    '<input id="popoverNoiseSuppressionToggle" type="checkbox" '
  );

  // Update default value for slider to 130%
  content = content.replace(
    /<span id="popoverMicGainValue" class="text-\[11px\] font-semibold text-sky-300 font-mono">100%<\/span>/g,
    '<span id="popoverMicGainValue" class="text-[11px] font-semibold text-sky-300 font-mono">130%</span>'
  );
  content = content.replace(
    /<input id="popoverMicGainSlider" type="range" min="80" max="200" step="10" value="100" /g,
    '<input id="popoverMicGainSlider" type="range" min="80" max="200" step="10" value="130" '
  );
  content = content.replace(
    /const saved = parseFloat\(localStorage\.getItem\('elt_pref_mic_gain'\) \|\| '1\.0'\);/g,
    "const saved = parseFloat(localStorage.getItem('elt_pref_mic_gain') || '1.3');"
  );

  // =========================================================================
  // 2. Silence AbortError in setSinkId
  // =========================================================================
  content = replaceExact(
    content,
`      if (targetId) {
        mediaEl.setSinkId(targetId).catch(err => {
          console.warn('[AudioOutput] Error al aplicar setSinkId:', err);
        });
      }`,
`      if (targetId) {
        mediaEl.setSinkId(targetId).catch(err => {
          if (err && err.name === 'AbortError') return;
          console.warn('[AudioOutput] Error al aplicar setSinkId:', err);
        });
      }`,
    'applyAudioOutputDevice silence AbortError',
    filename
  );

  content = replaceExact(
    content,
`        if (el.id === 'webrtcLocalVideo') return;
        el.setSinkId(targetId).catch(() => {});`,
`        if (el.id === 'webrtcLocalVideo') return;
        el.setSinkId(targetId).catch(err => {
          if (err && err.name === 'AbortError') return;
        });`,
    'applyAudioOutputToAllElements silence AbortError',
    filename
  );

  content = replaceExact(
    content,
`          try {
            await testAudioEl.setSinkId(targetSinkId);
          } catch (sinkErr) {
            console.warn('[AudioTest] No se pudo aplicar setSinkId, usando salida por defecto:', sinkErr);
          }`,
`          try {
            await testAudioEl.setSinkId(targetSinkId);
          } catch (sinkErr) {
            if (!sinkErr || sinkErr.name !== 'AbortError') {
              console.warn('[AudioTest] No se pudo aplicar setSinkId, usando salida por defecto:', sinkErr);
            }
          }`,
    'playSpeakerTestChord silence AbortError',
    filename
  );

  // =========================================================================
  // 3. Upgrade createVoiceNoiseGateStream:
  //    - Notch 60Hz and 120Hz (Q = 12)
  //    - DynamicsCompressorNode limiter (-6dB, ratio: 4, attack: 3ms, release: 150ms)
  //    - Base gain 1.3
  //    - Auto-calibration up to 1.75 during first 5 seconds of active voice
  // =========================================================================
  const oldDspBlock = `        // 1. Pasa-banda vocal (100 Hz - 8,500 Hz, Q: 0.7): elimina zumbidos subsónicos y hiss eléctrico sin perder claridad
        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(100, ctx.currentTime);
        highpass.Q.setValueAtTime(0.7, ctx.currentTime);

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(8500, ctx.currentTime);
        lowpass.Q.setValueAtTime(0.7, ctx.currentTime);

        // 2. Ganancia constante configurable (sin modulación dinámica de compuerta para eliminar el bombeo/hiss residual)
        const clampMicGain = (v) => {
          const n = parseFloat(v);
          return Number.isFinite(n) ? Math.min(2.0, Math.max(0.8, n)) : 1.0;
        };
        let micGain = clampMicGain(localStorage.getItem('elt_pref_mic_gain') || '1.0');
        let currentVoiceLevel = 0;

        const gateGain = ctx.createGain();
        gateGain.gain.value = micGain;

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.2;

        const audioOnlyStream = new MediaStream([rawTrack]);
        const sourceNode = ctx.createMediaStreamSource(audioOnlyStream);
        const destinationNode = ctx.createMediaStreamDestination();

        sourceNode.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(gateGain);
        lowpass.connect(analyser);
        gateGain.connect(destinationNode);

        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.012;
        let holdUntil = 0;
        let isGateOpen = false;

        window._eltSetMicGain = function(val) {
          micGain = clampMicGain(val);
          try { gateGain.gain.setTargetAtTime(micGain, ctx.currentTime, 0.02); } catch (e) {}
        };

        window._eltGetVoiceLevel = function() {
          if (rawTrack.readyState === 'ended' || !rawTrack.enabled || (typeof webrtcAudioEnabled !== 'undefined' && !webrtcAudioEnabled)) {
            return 0;
          }
          return currentVoiceLevel;
        };

        const gateIntervalId = setInterval(() => {
          if (rawTrack.readyState === 'ended' || !rawTrack.enabled || (typeof webrtcAudioEnabled !== 'undefined' && !webrtcAudioEnabled)) {
            currentVoiceLevel = 0;
            if (isGateOpen) {
              isGateOpen = false;
              updateVoiceGateVisualIndicator(false);
            }
            return;
          }

          analyser.getFloatTimeDomainData(timeData);
          let sumSquares = 0;
          for (let i = 0; i < timeData.length; i++) {
            const val = timeData[i];
            sumSquares += val * val;
          }
          const rms = Math.sqrt(sumSquares / timeData.length);
          currentVoiceLevel = Math.min(1, Math.max(0, rms * 6.5));
          const now = performance.now();

          if (rms >= voiceThreshold) {
            holdUntil = now + 450;
            if (!isGateOpen) {
              isGateOpen = true;
              updateVoiceGateVisualIndicator(true);
            }
          } else if (now > holdUntil) {
            if (isGateOpen) {
              isGateOpen = false;
              updateVoiceGateVisualIndicator(false);
            }
          }
        }, 20);`;

  const newDspBlock = `        // 1. Pasa-banda vocal (100 Hz - 8,500 Hz, Q: 0.7) + Doble filtro Notch anti-zumbido eléctrico (60 Hz y 120 Hz, Q: 12)
        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(100, ctx.currentTime);
        highpass.Q.setValueAtTime(0.7, ctx.currentTime);

        const notch60 = ctx.createBiquadFilter();
        notch60.type = 'notch';
        notch60.frequency.setValueAtTime(60, ctx.currentTime);
        notch60.Q.setValueAtTime(12, ctx.currentTime);

        const notch120 = ctx.createBiquadFilter();
        notch120.type = 'notch';
        notch120.frequency.setValueAtTime(120, ctx.currentTime);
        notch120.Q.setValueAtTime(12, ctx.currentTime);

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(8500, ctx.currentTime);
        lowpass.Q.setValueAtTime(0.7, ctx.currentTime);

        // 2. Ganancia con base inicial 1.3 (130%) y compresor/limitador suave de picos
        const clampMicGain = (v) => {
          const n = parseFloat(v);
          return Number.isFinite(n) ? Math.min(2.0, Math.max(0.8, n)) : 1.3;
        };
        let micGain = clampMicGain(localStorage.getItem('elt_pref_mic_gain') || '1.3');
        let currentVoiceLevel = 0;

        const gateGain = ctx.createGain();
        gateGain.gain.value = micGain;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-6, ctx.currentTime);
        compressor.knee.setValueAtTime(12, ctx.currentTime);
        compressor.ratio.setValueAtTime(4, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.15, ctx.currentTime);

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.2;

        const audioOnlyStream = new MediaStream([rawTrack]);
        const sourceNode = ctx.createMediaStreamSource(audioOnlyStream);
        const destinationNode = ctx.createMediaStreamDestination();

        sourceNode.connect(highpass);
        highpass.connect(notch60);
        notch60.connect(notch120);
        notch120.connect(lowpass);
        lowpass.connect(gateGain);
        gateGain.connect(compressor);
        compressor.connect(destinationNode);
        gateGain.connect(analyser);

        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.012;
        let holdUntil = 0;
        let isGateOpen = false;
        let voiceActiveTimeMs = 0;
        let autoCalibrated = false;

        window._eltSetMicGain = function(val) {
          micGain = clampMicGain(val);
          try { gateGain.gain.setTargetAtTime(micGain, ctx.currentTime, 0.02); } catch (e) {}
        };

        window._eltGetVoiceLevel = function() {
          if (rawTrack.readyState === 'ended' || !rawTrack.enabled || (typeof webrtcAudioEnabled !== 'undefined' && !webrtcAudioEnabled)) {
            return 0;
          }
          return currentVoiceLevel;
        };

        const gateIntervalId = setInterval(() => {
          if (rawTrack.readyState === 'ended' || !rawTrack.enabled || (typeof webrtcAudioEnabled !== 'undefined' && !webrtcAudioEnabled)) {
            currentVoiceLevel = 0;
            if (isGateOpen) {
              isGateOpen = false;
              updateVoiceGateVisualIndicator(false);
            }
            return;
          }

          analyser.getFloatTimeDomainData(timeData);
          let sumSquares = 0;
          for (let i = 0; i < timeData.length; i++) {
            const val = timeData[i];
            sumSquares += val * val;
          }
          const rms = Math.sqrt(sumSquares / timeData.length);
          currentVoiceLevel = Math.min(1, Math.max(0, rms * 6.5));
          const now = performance.now();

          if (rms >= voiceThreshold) {
            holdUntil = now + 450;
            if (!isGateOpen) {
              isGateOpen = true;
              updateVoiceGateVisualIndicator(true);
            }

            // Autocalibración automática durante los primeros 5 segundos de voz activa:
            // Si el nivel promedio es bajo (rms < 0.025), incrementa progresivamente la ganancia hasta 1.75
            if (!autoCalibrated && voiceActiveTimeMs < 5000) {
              voiceActiveTimeMs += 20;
              if (rms < 0.025 && micGain < 1.75) {
                micGain = Math.min(1.75, Math.round((micGain + 0.015) * 1000) / 1000);
                try { gateGain.gain.setTargetAtTime(micGain, ctx.currentTime, 0.05); } catch (e) {}
                try { localStorage.setItem('elt_pref_mic_gain', micGain.toFixed(2)); } catch (e) {}
                if (typeof syncPopoverMicGainUI === 'function') syncPopoverMicGainUI();
              }
            } else if (voiceActiveTimeMs >= 5000) {
              autoCalibrated = true;
            }
          } else if (now > holdUntil) {
            if (isGateOpen) {
              isGateOpen = false;
              updateVoiceGateVisualIndicator(false);
            }
          }
        }, 20);`;

  content = replaceExact(content, oldDspBlock, newDspBlock, 'upgrade DSP chain with notches and compressor', filename);

  const oldCleanup = `        function cleanupGate() {
          clearInterval(gateIntervalId);
          currentVoiceLevel = 0;
          updateVoiceGateVisualIndicator(false);
          try { sourceNode.disconnect(); } catch (e) {}
          try { highpass.disconnect(); } catch (e) {}
          try { lowpass.disconnect(); } catch (e) {}
          try { analyser.disconnect(); } catch (e) {}
          try { gateGain.disconnect(); } catch (e) {}
        }`;

  const newCleanup = `        function cleanupGate() {
          clearInterval(gateIntervalId);
          currentVoiceLevel = 0;
          updateVoiceGateVisualIndicator(false);
          try { sourceNode.disconnect(); } catch (e) {}
          try { highpass.disconnect(); } catch (e) {}
          try { notch60.disconnect(); } catch (e) {}
          try { notch120.disconnect(); } catch (e) {}
          try { lowpass.disconnect(); } catch (e) {}
          try { analyser.disconnect(); } catch (e) {}
          try { gateGain.disconnect(); } catch (e) {}
          try { compressor.disconnect(); } catch (e) {}
        }`;

  content = replaceExact(content, oldCleanup, newCleanup, 'cleanupGate disconnect notch and compressor', filename);

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched audio pipeline in ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// 4. Add Remote Audio Control in host.html & student.html
// ============================================================================
function patchRemoteAudioControl() {
  // --- host.html ---
  let hostPath = path.join(ROOT, 'host.html');
  let hostRaw = fs.readFileSync(hostPath, 'utf8');
  const hostCRLF = hostRaw.includes('\r\n');
  let hostContent = hostRaw.replace(/\r\n/g, '\n');

  // Insert boost button in initial card creation
  hostContent = replaceExact(
    hostContent,
`                  <div class="flex items-center gap-1.5 flex-shrink-0">
                    <button type="button" data-action="observe"`,
`                  <div class="flex items-center gap-1.5 flex-shrink-0">
                    <button type="button" data-action="boost-audio" data-student-name="\${safeNameAttr}" data-student-id="\${safeIdAttr}" title="Optimizar / Realzar audio del alumno" class="text-[10px] font-bold px-1.5 py-0.5 rounded-md border border-slate-700 bg-slate-800/90 hover:bg-emerald-950/70 text-slate-300 hover:text-emerald-300 transition cursor-pointer flex items-center gap-0.5">
                      <span>🎙️+</span>
                    </button>
                    <button type="button" data-action="observe"`,
    'host insert boost-audio button in card template',
    'host.html'
  );

  // Update boost button in surgical update branch
  hostContent = replaceExact(
    hostContent,
`          const obsBtn = cardEl.querySelector('[data-action="observe"]');`,
`          const boostBtn = cardEl.querySelector('[data-action="boost-audio"]');
          if (boostBtn) {
            boostBtn.setAttribute('data-student-name', safeNameAttr);
            boostBtn.setAttribute('data-student-id', safeIdAttr);
          }

          const obsBtn = cardEl.querySelector('[data-action="observe"]');`,
    'host update boost-audio button in surgical update',
    'host.html'
  );

  // Add click delegation for boost-audio
  hostContent = replaceExact(
    hostContent,
`          const obsBtn = e.target.closest('[data-action="observe"]');`,
`          const boostBtn = e.target.closest('[data-action="boost-audio"]');
          if (boostBtn) {
            e.stopPropagation();
            const sName = boostBtn.getAttribute('data-student-name');
            const sId = boostBtn.getAttribute('data-student-id');
            if (typeof window.sendRemoteAudioOptimize === 'function') {
              window.sendRemoteAudioOptimize(sName, sId);
            }
            return;
          }
          const obsBtn = e.target.closest('[data-action="observe"]');`,
    'host click delegation for boost-audio',
    'host.html'
  );

  // Add sendRemoteAudioOptimize implementation
  const sendRemoteAudioOptimizeCode = `
    window.sendRemoteAudioOptimize = function(studentName, studentId) {
      if (!roomChannel) return;
      try {
        roomChannel.send({
          type: 'broadcast',
          event: 'REMOTE_AUDIO_OPTIMIZE',
          payload: {
            targetStudentId: studentId,
            targetStudentName: studentName,
            ts: Date.now()
          }
        });
        if (typeof showToast === 'function') {
          showToast(\`Optimización de audio enviada a \${studentName}\`, 'success');
        }
      } catch (err) {
        console.warn('[RemoteAudioOptimize] Error emitiendo optimización:', err);
      }
    };
`;

  hostContent = replaceExact(
    hostContent,
    `    function requestObservedStudentSnapshot() {`,
    `${sendRemoteAudioOptimizeCode}
    function requestObservedStudentSnapshot() {`,
    'host insert sendRemoteAudioOptimize',
    'host.html'
  );

  const finalHost = hostCRLF ? hostContent.replace(/\n/g, '\r\n') : hostContent;
  fs.writeFileSync(hostPath, finalHost, 'utf8');
  console.log(`[OK] Added remote audio control to host.html (${finalHost.length} bytes)`);

  // --- student.html ---
  let studentPath = path.join(ROOT, 'student.html');
  let studentRaw = fs.readFileSync(studentPath, 'utf8');
  const studentCRLF = studentRaw.includes('\r\n');
  let studentContent = studentRaw.replace(/\r\n/g, '\n');

  const remoteAudioListenerCode = `      myChannel.on('broadcast', { event: 'REMOTE_AUDIO_OPTIMIZE' }, ({ payload }) => {
        if (!isAdmittedToClass || !payload) return;
        const matchId = payload.targetStudentId && (payload.targetStudentId === myStudentId || payload.targetStudentId === webrtcPeerId);
        const matchName = payload.targetStudentName && myName && String(payload.targetStudentName).trim().toLowerCase() === String(myName).trim().toLowerCase();
        if (matchId || matchName) {
          try {
            if (typeof window._eltSetMicGain === 'function') {
              window._eltSetMicGain(1.75);
            }
            try { localStorage.setItem('elt_pref_mic_gain', '1.75'); } catch (e) {}
            if (typeof syncPopoverMicGainUI === 'function') syncPopoverMicGainUI();
            if (typeof showMediaAlert === 'function') {
              showMediaAlert('🎙️ Audio optimizado por el profesor (refuerzo vocal activado).');
            } else if (typeof showToast === 'function') {
              showToast('🎙️ Audio optimizado por el profesor', 'info');
            }
          } catch (e) {
            console.warn('[RemoteAudioOptimize] Error aplicando refuerzo de audio:', e);
          }
        }
      });
`;

  studentContent = replaceExact(
    studentContent,
    `      myChannel.on('broadcast', { event: 'REQUEST_STUDENT_SNAPSHOT' }, ({ payload }) => {`,
    `${remoteAudioListenerCode}
      myChannel.on('broadcast', { event: 'REQUEST_STUDENT_SNAPSHOT' }, ({ payload }) => {`,
    'student insert REMOTE_AUDIO_OPTIMIZE broadcast listener',
    'student.html'
  );

  const finalStudent = studentCRLF ? studentContent.replace(/\n/g, '\r\n') : studentContent;
  fs.writeFileSync(studentPath, finalStudent, 'utf8');
  console.log(`[OK] Added remote audio receiver to student.html (${finalStudent.length} bytes)`);
}

// Run patches
TARGETS.forEach(patchAudioPipeline);
patchRemoteAudioControl();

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
