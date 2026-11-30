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

function patchFile(filename) {
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // =========================================================================
  // 1A. Read elt_pref_noise_suppression in changeActiveMicrophone
  // =========================================================================
  content = replaceExact(
    content,
`      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { ideal: deviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: false,
            channelCount: 1,
            sampleRate: { ideal: 48000 }
          },
          video: false
        });`,
`      try {
        const useBrowserNs = localStorage.getItem('elt_pref_noise_suppression') !== 'false';
        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { ideal: deviceId },
            echoCancellation: true,
            noiseSuppression: useBrowserNs,
            autoGainControl: false,
            channelCount: 1,
            sampleRate: { ideal: 48000 }
          },
          video: false
        });`,
    'changeActiveMicrophone noiseSuppression toggle',
    filename
  );

  // =========================================================================
  // 1B. Read elt_pref_noise_suppression in ensureP2PLocalStream
  // =========================================================================
  content = replaceExact(
    content,
`        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: { ideal: 48000 }
        };`,
`        const useBrowserNs = localStorage.getItem('elt_pref_noise_suppression') !== 'false';
        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: useBrowserNs,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: { ideal: 48000 }
        };`,
    'ensureP2PLocalStream noiseSuppression toggle',
    filename
  );

  // =========================================================================
  // 2. Remove gateGain dynamic modulation + adjust vocal bandpass (100Hz - 8500Hz, Q: 0.7)
  // =========================================================================
  content = replaceExact(
    content,
`        // 1. Highpass Filter (70 Hz, Q: 0.5): conserva el cuerpo natural de la voz y elimina zumbidos subsónicos
        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(70, ctx.currentTime);
        highpass.Q.setValueAtTime(0.5, ctx.currentTime);

        // 1b. De-Hiss Lowpass Filter (10,500 Hz, Q: 0.7): recorta siseo eléctrico ultra-agudo preservando consonantes (3-8.5 kHz)
        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(10500, ctx.currentTime);
        lowpass.Q.setValueAtTime(0.7, ctx.currentTime);

        // 2. Compuerta de Ruido (Noise Gate) con GainNode y AnalyserNode (sin DynamicsCompressorNode para no sobre-comprimir)
        const gateGain = ctx.createGain();
        gateGain.gain.setValueAtTime(0.35, ctx.currentTime); // Piso de reposo natural (0.35) para evitar bombeo o hiss residual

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

        // Algoritmo de detección RMS en banda de voz con retención suave y ganancia configurable (Mic Boost)
        const clampMicGain = (v) => {
          const n = parseFloat(v);
          return Number.isFinite(n) ? Math.min(2.0, Math.max(0.8, n)) : 1.0;
        };
        let micGain = clampMicGain(localStorage.getItem('elt_pref_mic_gain') || '1.0');
        let currentVoiceLevel = 0;

        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.012;
        let holdUntil = 0;
        let isGateOpen = false;

        window._eltSetMicGain = function(val) {
          micGain = clampMicGain(val);
          if (isGateOpen) {
            try { gateGain.gain.setTargetAtTime(micGain, ctx.currentTime, 0.02); } catch (e) {}
          }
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
              try { gateGain.gain.setTargetAtTime(0.35, ctx.currentTime, 0.04); } catch (e) {}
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
            holdUntil = now + 450; // 450 ms de retención para no cortar respiraciones ni finales de palabra
            if (!isGateOpen) {
              isGateOpen = true;
              try { gateGain.gain.setTargetAtTime(micGain, ctx.currentTime, 0.012); } catch (e) {} // 12 ms ataque rápido
              updateVoiceGateVisualIndicator(true);
            }
          } else if (now > holdUntil) {
            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.35, ctx.currentTime, 0.08); } catch (e) {} // 80 ms liberación suave sin hiss residual
              updateVoiceGateVisualIndicator(false);
            }
          }
        }, 20);`,
`        // 1. Pasa-banda vocal (100 Hz - 8,500 Hz, Q: 0.7): elimina zumbidos subsónicos y hiss eléctrico sin perder claridad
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
        }, 20);`,
    'createVoiceNoiseGateStream constant gain + 100-8500Hz bandpass',
    filename
  );

  // =========================================================================
  // 3A. Add "Supresión de ruido del navegador" checkbox inside #popoverAudioExtrasGroup
  // =========================================================================
  content = replaceExact(
    content,
`      <!-- Botón Probar altavoz -->
      <button type="button" id="popoverTestSpeakerBtn" class="w-full flex items-center justify-center gap-1.5 bg-[#26292e] hover:bg-slate-700/90 border border-slate-600/80 text-slate-100 font-medium text-[11px] py-1.5 px-2.5 rounded-lg transition-colors cursor-pointer">
        🔊 Probar altavoz
      </button>`,
`      <!-- Supresión de ruido del navegador -->
      <label for="popoverNoiseSuppressionToggle" class="flex items-center justify-between gap-2 text-[11px] text-slate-300 cursor-pointer select-none py-0.5">
        <span class="flex items-center gap-1.5 font-medium">
          <i class="fa-solid fa-wand-magic-sparkles text-amber-400"></i> Supresión de ruido del navegador
        </span>
        <input id="popoverNoiseSuppressionToggle" type="checkbox" checked class="accent-sky-500 w-3.5 h-3.5 cursor-pointer rounded">
      </label>

      <!-- Botón Probar altavoz -->
      <button type="button" id="popoverTestSpeakerBtn" class="w-full flex items-center justify-center gap-1.5 bg-[#26292e] hover:bg-slate-700/90 border border-slate-600/80 text-slate-100 font-medium text-[11px] py-1.5 px-2.5 rounded-lg transition-colors cursor-pointer">
        🔊 Probar altavoz
      </button>`,
    'popoverAudioExtrasGroup noise suppression checkbox',
    filename
  );

  // =========================================================================
  // 3B. Sync checkbox state in syncPopoverMicGainUI and wire live listener
  // =========================================================================
  content = replaceExact(
    content,
`      if (slider) slider.value = String(pct);
      if (valEl) valEl.textContent = pct + '%';
    }`,
`      if (slider) slider.value = String(pct);
      if (valEl) valEl.textContent = pct + '%';
      const nsToggle = document.getElementById('popoverNoiseSuppressionToggle');
      if (nsToggle) {
        nsToggle.checked = localStorage.getItem('elt_pref_noise_suppression') !== 'false';
      }
    }`,
    'syncPopoverMicGainUI sync noise suppression toggle',
    filename
  );

  content = replaceExact(
    content,
`      document.getElementById('popoverTestSpeakerBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        playSpeakerTestChord();
      });`,
`      const nsToggle = document.getElementById('popoverNoiseSuppressionToggle');
      if (nsToggle) {
        nsToggle.checked = localStorage.getItem('elt_pref_noise_suppression') !== 'false';
        nsToggle.addEventListener('change', (e) => {
          const enabled = Boolean(e.target.checked);
          try { localStorage.setItem('elt_pref_noise_suppression', enabled ? 'true' : 'false'); } catch (err) {}
          const activeMicId = document.getElementById('popoverMicSelect')?.value || localStorage.getItem('elt_pref_mic_id') || 'default';
          changeActiveMicrophone(activeMicId);
        });
      }

      document.getElementById('popoverTestSpeakerBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        playSpeakerTestChord();
      });`,
    'initMediaDeviceManager noise suppression listener',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

for (const t of TARGETS) {
  patchFile(t);
}

// 4. Sync student.html byte-for-byte to ELT LIVE WEB\student.html and ELT LIVE WEB\index.html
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
