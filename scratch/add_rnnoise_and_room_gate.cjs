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
  return content.replace(target, () => replacement);
}

const RNNOISE_LOADER_HELPER = `
    // Cargador ligero de RNNoise WASM / AudioWorklet vía CDN con respaldo automático sin interrupción
    let _eltRnnoiseModulePromise = null;
    async function loadEltRnnoiseWorklet(ctx) {
      if (!ctx || !ctx.audioWorklet || typeof AudioWorkletNode !== 'function') return null;
      if (window._eltRnnoiseFailed) return null;
      if (ctx._eltRnnoiseLoaded) return window._eltRnnoiseWasmBinary || true;
      if (_eltRnnoiseModulePromise) return _eltRnnoiseModulePromise;

      _eltRnnoiseModulePromise = (async () => {
        try {
          const controller = typeof AbortController === 'function' ? new AbortController() : null;
          const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
          const fetchOpts = controller ? { signal: controller.signal, mode: 'cors' } : { mode: 'cors' };

          // Intentar cargar @timephy/rnnoise-wasm (worklet + wasm) desde CDN
          const baseUrls = [
            'https://cdn.jsdelivr.net/npm/@timephy/rnnoise-wasm@1.1.0/dist',
            'https://unpkg.com/@timephy/rnnoise-wasm@1.1.0/dist'
          ];
          let workletCode = null;
          let wasmBinary = null;

          for (const base of baseUrls) {
            try {
              const [jsRes, wasmRes] = await Promise.all([
                fetch(base + '/rnnoise-processor.js', fetchOpts),
                fetch(base + '/rnnoise.wasm', fetchOpts)
              ]);
              if (jsRes.ok && wasmRes.ok) {
                workletCode = await jsRes.text();
                wasmBinary = await wasmRes.arrayBuffer();
                break;
              }
            } catch (e) {}
          }
          if (timer) clearTimeout(timer);

          if (!workletCode || !wasmBinary) {
            window._eltRnnoiseFailed = true;
            return null;
          }

          const blob = new Blob([workletCode], { type: 'application/javascript' });
          const blobUrl = URL.createObjectURL(blob);
          try {
            await ctx.audioWorklet.addModule(blobUrl);
          } finally {
            setTimeout(() => { try { URL.revokeObjectURL(blobUrl); } catch (e) {} }, 2000);
          }
          window._eltRnnoiseWasmBinary = wasmBinary;
          ctx._eltRnnoiseLoaded = true;
          return wasmBinary;
        } catch (err) {
          window._eltRnnoiseFailed = true;
          console.info('[ELT Live Audio DSP] RNNoise CDN no disponible, usando Adaptive Room Gate local.');
          return null;
        } finally {
          _eltRnnoiseModulePromise = null;
        }
      })();
      return _eltRnnoiseModulePromise;
    }
`;

function patchFile(filename) {
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // 1. Update default slider / localStorage fallback from 1.3 (130%) to 1.05 (105%)
  content = content.replace(
    /<span id="popoverMicGainValue" class="text-\[11px\] font-semibold text-sky-300 font-mono">130%<\/span>/g,
    '<span id="popoverMicGainValue" class="text-[11px] font-semibold text-sky-300 font-mono">105%</span>'
  );
  content = content.replace(
    /<input id="popoverMicGainSlider" type="range" min="80" max="200" step="10" value="130" /g,
    '<input id="popoverMicGainSlider" type="range" min="80" max="200" step="5" value="105" '
  );
  content = content.replace(
    /const saved = parseFloat\(localStorage\.getItem\('elt_pref_mic_gain'\) \|\| '1\.3'\);/g,
    "const saved = parseFloat(localStorage.getItem('elt_pref_mic_gain') || '1.05');"
  );

  // 2. Insert RNNoise loader helper right before createVoiceNoiseGateStream
  content = replaceExact(
    content,
`    function createVoiceNoiseGateStream(rawStream) {`,
`${RNNOISE_LOADER_HELPER}
    function createVoiceNoiseGateStream(rawStream) {`,
    'insert loadEltRnnoiseWorklet helper',
    filename
  );

  // 3. Upgrade DSP graph inside createVoiceNoiseGateStream:
  //    - Base gain 1.05 + conservative auto-calibration (rms < 0.018 -> up to 1.65)
  //    - RNNoise WASM AudioWorklet bridge with zero-drop graceful fallback
  //    - Adaptive Room Gate measuring vocal band (250-3400Hz) ratio + hysteresis + 180ms hold + 0.04 floor
  const oldDsp = `        // 2. Ganancia con base inicial 1.3 (130%) y limitador ultra-suave (sin bombeo de ruido en silencios)
        const clampMicGain = (v) => {
          const n = parseFloat(v);
          return Number.isFinite(n) ? Math.min(2.0, Math.max(0.8, n)) : 1.3;
        };
        let micGain = clampMicGain(localStorage.getItem('elt_pref_mic_gain') || '1.3');
        let currentVoiceLevel = 0;

        const gateGain = ctx.createGain();
        gateGain.gain.value = micGain;

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-3, ctx.currentTime);
        compressor.knee.setValueAtTime(12, ctx.currentTime);
        compressor.ratio.setValueAtTime(2.5, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.15, ctx.currentTime);

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.2;

        const audioOnlyStream = new MediaStream([rawTrack]);
        const sourceNode = ctx.createMediaStreamSource(audioOnlyStream);
        const destinationNode = ctx.createMediaStreamDestination();

        sourceNode.connect(highpass);
        highpass.connect(notch50);
        notch50.connect(notch60);
        notch60.connect(notch100);
        notch100.connect(notch120);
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

  const newDsp = `        // 2. Ganancia base equilibrada (1.05) + RNNoise WASM opcional + Adaptive Room Gate vocal (250-3400 Hz)
        const clampMicGain = (v) => {
          const n = parseFloat(v);
          return Number.isFinite(n) ? Math.min(2.0, Math.max(0.8, n)) : 1.05;
        };
        let micGain = clampMicGain(localStorage.getItem('elt_pref_mic_gain') || '1.05');
        let currentVoiceLevel = 0;

        // Puente sin interrupciones para insertar RNNoise AudioWorklet cuando el WASM esté listo
        const rnnoiseBridgeIn = ctx.createGain();
        rnnoiseBridgeIn.gain.value = 1.0;
        const rnnoiseBridgeOut = ctx.createGain();
        rnnoiseBridgeOut.gain.value = 1.0;
        let rnnoiseWorkletNode = null;
        let isDisposed = false;

        const gateFloorGain = 0.04;
        const gateGain = ctx.createGain();
        gateGain.gain.setValueAtTime(gateFloorGain, ctx.currentTime);

        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.setValueAtTime(-3, ctx.currentTime);
        compressor.knee.setValueAtTime(12, ctx.currentTime);
        compressor.ratio.setValueAtTime(2.5, ctx.currentTime);
        compressor.attack.setValueAtTime(0.003, ctx.currentTime);
        compressor.release.setValueAtTime(0.15, ctx.currentTime);

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.25;

        const audioOnlyStream = new MediaStream([rawTrack]);
        const sourceNode = ctx.createMediaStreamSource(audioOnlyStream);
        const destinationNode = ctx.createMediaStreamDestination();

        sourceNode.connect(highpass);
        highpass.connect(notch50);
        notch50.connect(notch60);
        notch60.connect(notch100);
        notch100.connect(notch120);
        notch120.connect(lowpass);
        lowpass.connect(rnnoiseBridgeIn);
        rnnoiseBridgeIn.connect(rnnoiseBridgeOut);
        // Analizador conectado ANTES de gateGain para evitar lazo de realimentación al cerrar la compuerta
        rnnoiseBridgeOut.connect(analyser);
        rnnoiseBridgeOut.connect(gateGain);
        gateGain.connect(compressor);
        compressor.connect(destinationNode);

        // Activar supresor neuronal RNNoise (48 kHz) de forma asíncrona con fallback silencioso
        loadEltRnnoiseWorklet(ctx).then((wasmBin) => {
          if (isDisposed || !wasmBin || rawTrack.readyState === 'ended') return;
          try {
            const node = new AudioWorkletNode(ctx, 'rnnoise-processor', {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              outputChannelCount: [1],
              processorOptions: { wasmBinary: wasmBin.slice ? wasmBin.slice(0) : wasmBin }
            });
            rnnoiseWorkletNode = node;
            rnnoiseBridgeIn.connect(node);
            node.connect(rnnoiseBridgeOut);
            try { rnnoiseBridgeIn.disconnect(rnnoiseBridgeOut); } catch (e) {}
            console.log('[ELT Live Audio DSP] RNNoise WASM AudioWorklet activo a 48 kHz.');
          } catch (e) {
            // Fallback intacto: rnnoiseBridgeIn -> rnnoiseBridgeOut sigue conectado
          }
        }).catch(() => {});

        const timeData = new Float32Array(analyser.fftSize);
        const freqData = new Uint8Array(analyser.frequencyBinCount);
        const binHz = (ctx.sampleRate || 48000) / analyser.fftSize;
        const vocalBinStart = Math.max(1, Math.floor(250 / binHz));
        const vocalBinEnd = Math.min(freqData.length - 1, Math.ceil(3400 / binHz));
        const clickBinStart = Math.min(freqData.length - 1, Math.floor(4000 / binHz));
        const clickBinEnd = Math.min(freqData.length - 1, Math.ceil(14000 / binHz));

        // Adaptive Room Gate con histéresis (open vs close) y retención de 180 ms
        const openThreshold = 0.014;
        const closeThreshold = 0.008;
        const holdTimeMs = 180;
        let holdUntil = 0;
        let isGateOpen = false;
        let voiceActiveTimeMs = 0;
        let autoCalibrated = false;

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
              try { gateGain.gain.setTargetAtTime(gateFloorGain, ctx.currentTime, 0.04); } catch (e) {}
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

          // Medir proporción de energía en banda vocal (250 - 3,400 Hz) frente a transitorios/teclado (4 - 14 kHz)
          analyser.getByteFrequencyData(freqData);
          let vocalSum = 0;
          for (let b = vocalBinStart; b <= vocalBinEnd; b++) vocalSum += freqData[b];
          const vocalAvg = vocalSum / Math.max(1, (vocalBinEnd - vocalBinStart + 1));

          let clickSum = 0;
          for (let b = clickBinStart; b <= clickBinEnd; b++) clickSum += freqData[b];
          const clickAvg = clickSum / Math.max(1, (clickBinEnd - clickBinStart + 1));

          const vocalRatio = vocalAvg / (vocalAvg + clickAvg + 1);
          const now = performance.now();

          const shouldOpen = (!isGateOpen && rms >= openThreshold && vocalRatio >= 0.42);
          const shouldStayOpen = (isGateOpen && rms >= closeThreshold && vocalRatio >= 0.34);

          if (shouldOpen || shouldStayOpen) {
            holdUntil = now + holdTimeMs;
            if (!isGateOpen) {
              isGateOpen = true;
              try { gateGain.gain.setTargetAtTime(micGain, ctx.currentTime, 0.008); } catch (e) {}
              updateVoiceGateVisualIndicator(true);
            }

            // Autocalibración conservadora durante los primeros 5 segundos de habla:
            // Solo sube hasta 1.65 si el hablante está realmente bajo (rms < 0.018)
            if (!autoCalibrated && voiceActiveTimeMs < 5000) {
              voiceActiveTimeMs += 20;
              if (rms < 0.018 && micGain < 1.65) {
                micGain = Math.min(1.65, Math.round((micGain + 0.012) * 1000) / 1000);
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
              try { gateGain.gain.setTargetAtTime(gateFloorGain, ctx.currentTime, 0.06); } catch (e) {}
              updateVoiceGateVisualIndicator(false);
            }
          }
        }, 20);`;

  content = replaceExact(content, oldDsp, newDsp, 'upgrade DSP to RNNoise + Adaptive Room Gate', filename);

  // 4. Clean up RNNoise bridge & worklet in cleanupGate
  content = replaceExact(
    content,
`        function cleanupGate() {
          clearInterval(gateIntervalId);
          currentVoiceLevel = 0;
          updateVoiceGateVisualIndicator(false);
          try { sourceNode.disconnect(); } catch (e) {}
          try { highpass.disconnect(); } catch (e) {}
          try { notch50.disconnect(); } catch (e) {}
          try { notch60.disconnect(); } catch (e) {}
          try { notch100.disconnect(); } catch (e) {}
          try { notch120.disconnect(); } catch (e) {}
          try { lowpass.disconnect(); } catch (e) {}
          try { analyser.disconnect(); } catch (e) {}
          try { gateGain.disconnect(); } catch (e) {}
          try { compressor.disconnect(); } catch (e) {}
        }`,
`        function cleanupGate() {
          isDisposed = true;
          clearInterval(gateIntervalId);
          currentVoiceLevel = 0;
          updateVoiceGateVisualIndicator(false);
          try { sourceNode.disconnect(); } catch (e) {}
          try { highpass.disconnect(); } catch (e) {}
          try { notch50.disconnect(); } catch (e) {}
          try { notch60.disconnect(); } catch (e) {}
          try { notch100.disconnect(); } catch (e) {}
          try { notch120.disconnect(); } catch (e) {}
          try { lowpass.disconnect(); } catch (e) {}
          try { rnnoiseBridgeIn.disconnect(); } catch (e) {}
          try { if (rnnoiseWorkletNode) rnnoiseWorkletNode.disconnect(); } catch (e) {}
          try { rnnoiseBridgeOut.disconnect(); } catch (e) {}
          try { analyser.disconnect(); } catch (e) {}
          try { gateGain.disconnect(); } catch (e) {}
          try { compressor.disconnect(); } catch (e) {}
        }`,
    'cleanupGate disconnect RNNoise bridge',
    filename
  );

  // Also update 'standard' remote mode in student.html to restore balanced 1.05 instead of 1.30
  if (filename === 'student.html') {
    content = content.replace(
      "localStorage.setItem('elt_pref_mic_gain', '1.30');",
      "localStorage.setItem('elt_pref_mic_gain', '1.05');"
    );
    content = content.replace(
      "if (typeof window._eltSetMicGain === 'function') window._eltSetMicGain(1.30);",
      "if (typeof window._eltSetMicGain === 'function') window._eltSetMicGain(1.05);"
    );
  }

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

TARGETS.forEach(patchFile);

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
