const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const TARGETS = ['host.html', 'student.html'];

function sha256(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
}

function replaceExact(content, target, replacement, label, file) {
  if (!content.includes(target)) {
    throw new Error(`[${file}] Anchor not found: ${label}`);
  }
  return content.replace(target, replacement);
}

function patchFile(filename) {
  const filePath = path.join(ROOT, filename);
  let raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // =========================================================================
  // 1A. Add sampleRate: { ideal: 48000 } to changeActiveMicrophone
  // =========================================================================
  content = replaceExact(
    content,
`        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { ideal: deviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1
          },
          video: false
        });`,
`        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { ideal: deviceId },
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
            sampleRate: { ideal: 48000 }
          },
          video: false
        });`,
    'changeActiveMicrophone getUserMedia constraints',
    filename
  );

  // =========================================================================
  // 1B. Add sampleRate: { ideal: 48000 } to ensureP2PLocalStream
  // =========================================================================
  content = replaceExact(
    content,
`        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1
        };`,
`        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: { ideal: 48000 }
        };`,
    'ensureP2PLocalStream audioConstraints',
    filename
  );

  // =========================================================================
  // 1C. Upgrade createVoiceNoiseGateStream with Mic Boost + VU Level API
  // =========================================================================
  content = replaceExact(
    content,
`    function createVoiceNoiseGateStream(rawStream) {
      if (!rawStream) return rawStream;`,
`    if (typeof window._eltSetMicGain !== 'function') {
      window._eltSetMicGain = function(val) {
        const n = parseFloat(val);
        if (Number.isFinite(n)) {
          const clamped = Math.min(2.0, Math.max(0.8, n));
          try { localStorage.setItem('elt_pref_mic_gain', clamped.toFixed(2)); } catch (e) {}
        }
      };
    }
    if (typeof window._eltGetVoiceLevel !== 'function') {
      window._eltGetVoiceLevel = function() { return 0; };
    }

    function createVoiceNoiseGateStream(rawStream) {
      if (!rawStream) return rawStream;`,
    'createVoiceNoiseGateStream global defaults',
    filename
  );

  content = replaceExact(
    content,
`        // Algoritmo de detección RMS en banda de voz con retención suave y transparente
        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.008;
        let holdUntil = 0;
        let isGateOpen = false;

        const gateIntervalId = setInterval(() => {
          if (rawTrack.readyState === 'ended' || !rawTrack.enabled || (typeof webrtcAudioEnabled !== 'undefined' && !webrtcAudioEnabled)) {
            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.04); } catch (e) {}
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
          const now = performance.now();

          if (rms >= voiceThreshold) {
            holdUntil = now + 450; // 450 ms de retención para no cortar respiraciones ni finales de palabra
            if (!isGateOpen) {
              isGateOpen = true;
              try { gateGain.gain.setTargetAtTime(1.0, ctx.currentTime, 0.012); } catch (e) {} // 12 ms ataque rápido
              updateVoiceGateVisualIndicator(true);
            }
          } else if (now > holdUntil) {
            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.18); } catch (e) {} // 180 ms caída suave
              updateVoiceGateVisualIndicator(false);
            }
          }
        }, 20);`,
`        // Algoritmo de detección RMS en banda de voz con retención suave y ganancia configurable (Mic Boost)
        const clampMicGain = (v) => {
          const n = parseFloat(v);
          return Number.isFinite(n) ? Math.min(2.0, Math.max(0.8, n)) : 1.0;
        };
        let micGain = clampMicGain(localStorage.getItem('elt_pref_mic_gain') || '1.0');
        let currentVoiceLevel = 0;

        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.008;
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
              try { gateGain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.04); } catch (e) {}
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
              try { gateGain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.18); } catch (e) {} // 180 ms caída suave
              updateVoiceGateVisualIndicator(false);
            }
          }
        }, 20);`,
    'createVoiceNoiseGateStream RMS + Mic Boost + VU API',
    filename
  );

  content = replaceExact(
    content,
`        function cleanupGate() {
          clearInterval(gateIntervalId);
          updateVoiceGateVisualIndicator(false);`,
`        function cleanupGate() {
          clearInterval(gateIntervalId);
          currentVoiceLevel = 0;
          updateVoiceGateVisualIndicator(false);`,
    'cleanupGate reset voice level',
    filename
  );

  // =========================================================================
  // 2A. Add Audio Extras HTML (VU Meter, Mic Gain Slider, Test Speaker) to #mediaDevicesPopover
  // =========================================================================
  content = replaceExact(
    content,
`    <!-- Altavoz / Audífonos -->
    <div id="popoverSpeakerGroup" class="space-y-1">
      <label class="block text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
        <i class="fa-solid fa-volume-high text-cyan-400"></i> Altavoz / Audífonos:
      </label>
      <select id="popoverSpeakerSelect" class="w-full bg-[#26292e] border border-slate-600 rounded-lg px-2 py-1.5 text-slate-200 focus:outline-none focus:border-sky-500 text-[11px] cursor-pointer">
        <option value="">Cargando altavoces...</option>
      </select>
    </div>`,
`    <!-- Altavoz / Audífonos -->
    <div id="popoverSpeakerGroup" class="space-y-1">
      <label class="block text-[11px] font-medium text-slate-400 flex items-center gap-1.5">
        <i class="fa-solid fa-volume-high text-cyan-400"></i> Altavoz / Audífonos:
      </label>
      <select id="popoverSpeakerSelect" class="w-full bg-[#26292e] border border-slate-600 rounded-lg px-2 py-1.5 text-slate-200 focus:outline-none focus:border-sky-500 text-[11px] cursor-pointer">
        <option value="">Cargando altavoces...</option>
      </select>
    </div>

    <!-- Controles avanzados de Audio (solo visibles en modo 'audio') -->
    <div id="popoverAudioExtrasGroup" class="hidden space-y-2.5 pt-2 border-t border-slate-700/60">
      <!-- Medidor de voz en vivo (VU Meter) -->
      <div class="space-y-1">
        <div class="flex items-center justify-between text-[11px] text-slate-400">
          <span class="flex items-center gap-1.5"><i class="fa-solid fa-wave-square text-emerald-400"></i> Nivel de voz</span>
          <span id="popoverVuMeterPct" class="text-[10px] font-mono text-slate-400">0%</span>
        </div>
        <div class="w-full h-2 bg-[#26292e] border border-slate-700/80 rounded-full overflow-hidden">
          <div id="popoverVuMeterFill" class="h-full w-0 rounded-full bg-gradient-to-r from-emerald-400 via-amber-400 to-rose-500" style="transition: width 50ms linear;"></div>
        </div>
      </div>

      <!-- Volumen / Ganancia de micrófono (80% - 200%) -->
      <div class="space-y-1">
        <div class="flex items-center justify-between text-[11px] text-slate-400">
          <label for="popoverMicGainSlider" class="flex items-center gap-1.5 font-medium">
            <i class="fa-solid fa-microphone-lines text-sky-400"></i> Volumen de micrófono
          </label>
          <span id="popoverMicGainValue" class="text-[11px] font-semibold text-sky-300 font-mono">100%</span>
        </div>
        <input id="popoverMicGainSlider" type="range" min="80" max="200" step="10" value="100" class="w-full accent-sky-500 cursor-pointer h-1.5 bg-slate-700 rounded-lg">
      </div>

      <!-- Botón Probar altavoz -->
      <button type="button" id="popoverTestSpeakerBtn" class="w-full flex items-center justify-center gap-1.5 bg-[#26292e] hover:bg-slate-700/90 border border-slate-600/80 text-slate-100 font-medium text-[11px] py-1.5 px-2.5 rounded-lg transition-colors cursor-pointer">
        🔊 Probar altavoz
      </button>
    </div>`,
    'mediaDevicesPopover HTML audio extras',
    filename
  );

  // =========================================================================
  // 2B. Wire VU Meter rAF loop, visibility in toggleMediaDevicesPopover/closeMediaDevicesPopover, and Speaker Test
  // =========================================================================
  content = replaceExact(
    content,
`    async function toggleMediaDevicesPopover(focusSection, triggerBtn) {
      const pop = document.getElementById('mediaDevicesPopover');
      if (!pop) return;
      ensureMediaDevicesPopoverInBody();

      const isHidden = pop.classList.contains('hidden');
      if (isHidden) {
        pop.classList.remove('hidden');
        pop.style.display = 'block';
        lastMediaDevicesTriggerBtn = triggerBtn || lastMediaDevicesTriggerBtn;
        positionMediaDevicesPopover(pop, lastMediaDevicesTriggerBtn);

        await refreshMediaDeviceLists(true);
        // Reajustar tras poblar las listas (la altura real puede cambiar)
        positionMediaDevicesPopover(pop, lastMediaDevicesTriggerBtn);

        if (focusSection === 'audio') {
          document.getElementById('popoverMicSelect')?.focus();
        } else if (focusSection === 'video') {
          document.getElementById('popoverCamSelect')?.focus();
        }
      } else {
        pop.classList.add('hidden');
        pop.style.display = 'none';
      }
    }

    window.addEventListener('resize', () => {
      const pop = document.getElementById('mediaDevicesPopover');
      if (pop && !pop.classList.contains('hidden') && lastMediaDevicesTriggerBtn) {
        positionMediaDevicesPopover(pop, lastMediaDevicesTriggerBtn);
      }
    });

    function closeMediaDevicesPopover() {
      const pop = document.getElementById('mediaDevicesPopover');
      if (pop) {
        pop.classList.add('hidden');
        pop.style.display = 'none';
      }
    }`,
`    let popoverVuMeterRafId = null;

    function stopPopoverVuMeter() {
      if (popoverVuMeterRafId !== null) {
        cancelAnimationFrame(popoverVuMeterRafId);
        popoverVuMeterRafId = null;
      }
      const fill = document.getElementById('popoverVuMeterFill');
      const pctEl = document.getElementById('popoverVuMeterPct');
      if (fill) fill.style.width = '0%';
      if (pctEl) pctEl.textContent = '0%';
    }

    function startPopoverVuMeter() {
      stopPopoverVuMeter();
      let smoothLevel = 0;
      const tick = () => {
        const pop = document.getElementById('mediaDevicesPopover');
        const extras = document.getElementById('popoverAudioExtrasGroup');
        if (!pop || pop.classList.contains('hidden') || !extras || extras.classList.contains('hidden')) {
          stopPopoverVuMeter();
          return;
        }
        const rawLevel = typeof window._eltGetVoiceLevel === 'function' ? window._eltGetVoiceLevel() : 0;
        smoothLevel = smoothLevel * 0.65 + rawLevel * 0.35;
        const pct = Math.min(100, Math.max(0, Math.round(smoothLevel * 100)));
        const fill = document.getElementById('popoverVuMeterFill');
        const pctEl = document.getElementById('popoverVuMeterPct');
        if (fill) fill.style.width = pct + '%';
        if (pctEl) pctEl.textContent = pct + '%';
        popoverVuMeterRafId = requestAnimationFrame(tick);
      };
      popoverVuMeterRafId = requestAnimationFrame(tick);
    }

    function syncPopoverMicGainUI() {
      const slider = document.getElementById('popoverMicGainSlider');
      const valEl = document.getElementById('popoverMicGainValue');
      const saved = parseFloat(localStorage.getItem('elt_pref_mic_gain') || '1.0');
      const clamped = Number.isFinite(saved) ? Math.min(2.0, Math.max(0.8, saved)) : 1.0;
      const pct = Math.round(clamped * 100);
      if (slider) slider.value = String(pct);
      if (valEl) valEl.textContent = pct + '%';
    }

    async function playSpeakerTestChord() {
      const btn = document.getElementById('popoverTestSpeakerBtn');
      const speakerSelect = document.getElementById('popoverSpeakerSelect');
      const targetSinkId = (speakerSelect && speakerSelect.value) || localStorage.getItem('elt_pref_speaker_id') || '';
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;

      if (btn) {
        btn.disabled = true;
        btn.textContent = '🔊 Reproduciendo...';
      }

      let testCtx = null;
      let testAudioEl = null;
      try {
        testCtx = new AudioContextClass();
        if (testCtx.state === 'suspended') {
          await testCtx.resume();
        }
        const now = testCtx.currentTime;
        const masterGain = testCtx.createGain();
        masterGain.gain.setValueAtTime(0.001, now);
        masterGain.gain.exponentialRampToValueAtTime(0.22, now + 0.04);
        masterGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.65);

        // Acorde agradable (Do mayor: C5, E5, G5)
        const freqs = [523.25, 659.25, 783.99];
        freqs.forEach((f, idx) => {
          const osc = testCtx.createOscillator();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + idx * 0.055);
          osc.connect(masterGain);
          osc.start(now + idx * 0.055);
          osc.stop(now + 0.68);
        });

        // Enrutar al altavoz seleccionado usando setSinkId si el navegador lo soporta
        if (typeof HTMLMediaElement.prototype.setSinkId === 'function' && targetSinkId) {
          const dest = testCtx.createMediaStreamDestination();
          masterGain.connect(dest);
          testAudioEl = document.createElement('audio');
          testAudioEl.srcObject = dest.stream;
          testAudioEl.volume = 1.0;
          try {
            await testAudioEl.setSinkId(targetSinkId);
          } catch (sinkErr) {
            console.warn('[AudioTest] No se pudo aplicar setSinkId, usando salida por defecto:', sinkErr);
          }
          await testAudioEl.play().catch(() => {});
        } else {
          masterGain.connect(testCtx.destination);
        }

        await new Promise(resolve => setTimeout(resolve, 750));
      } catch (err) {
        console.warn('[AudioTest] Error reproduciendo sonido de prueba:', err);
      } finally {
        if (testAudioEl) {
          try { testAudioEl.pause(); testAudioEl.srcObject = null; } catch (e) {}
        }
        if (testCtx) {
          try { await testCtx.close(); } catch (e) {}
        }
        if (btn) {
          btn.disabled = false;
          btn.textContent = '🔊 Probar altavoz';
        }
      }
    }

    async function toggleMediaDevicesPopover(focusSection, triggerBtn) {
      const pop = document.getElementById('mediaDevicesPopover');
      if (!pop) return;
      ensureMediaDevicesPopoverInBody();

      const isHidden = pop.classList.contains('hidden');
      const audioExtras = document.getElementById('popoverAudioExtrasGroup');

      if (isHidden) {
        if (audioExtras) {
          if (focusSection === 'audio') {
            audioExtras.classList.remove('hidden');
            syncPopoverMicGainUI();
          } else {
            audioExtras.classList.add('hidden');
          }
        }

        pop.classList.remove('hidden');
        pop.style.display = 'block';
        lastMediaDevicesTriggerBtn = triggerBtn || lastMediaDevicesTriggerBtn;
        positionMediaDevicesPopover(pop, lastMediaDevicesTriggerBtn);

        await refreshMediaDeviceLists(true);
        // Reajustar tras poblar las listas (la altura real puede cambiar)
        positionMediaDevicesPopover(pop, lastMediaDevicesTriggerBtn);

        if (focusSection === 'audio') {
          startPopoverVuMeter();
          document.getElementById('popoverMicSelect')?.focus();
        } else {
          stopPopoverVuMeter();
          if (focusSection === 'video') {
            document.getElementById('popoverCamSelect')?.focus();
          }
        }
      } else {
        stopPopoverVuMeter();
        pop.classList.add('hidden');
        pop.style.display = 'none';
      }
    }

    window.addEventListener('resize', () => {
      const pop = document.getElementById('mediaDevicesPopover');
      if (pop && !pop.classList.contains('hidden') && lastMediaDevicesTriggerBtn) {
        positionMediaDevicesPopover(pop, lastMediaDevicesTriggerBtn);
      }
    });

    function closeMediaDevicesPopover() {
      stopPopoverVuMeter();
      const pop = document.getElementById('mediaDevicesPopover');
      if (pop) {
        pop.classList.add('hidden');
        pop.style.display = 'none';
      }
    }`,
    'toggleMediaDevicesPopover + VU meter + speaker test',
    filename
  );

  // =========================================================================
  // 2C. Attach listeners for popoverMicGainSlider & popoverTestSpeakerBtn in initMediaDeviceManager
  // =========================================================================
  content = replaceExact(
    content,
`      document.getElementById('popoverCamSelect')?.addEventListener('change', (e) => {
        changeActiveCamera(e.target.value);
      });
    }`,
`      document.getElementById('popoverCamSelect')?.addEventListener('change', (e) => {
        changeActiveCamera(e.target.value);
      });

      const micGainSlider = document.getElementById('popoverMicGainSlider');
      if (micGainSlider) {
        syncPopoverMicGainUI();
        const onGainInput = (e) => {
          const pct = Math.min(200, Math.max(80, parseInt(e.target.value, 10) || 100));
          const gainVal = pct / 100;
          const valEl = document.getElementById('popoverMicGainValue');
          if (valEl) valEl.textContent = pct + '%';
          try { localStorage.setItem('elt_pref_mic_gain', gainVal.toFixed(2)); } catch (err) {}
          if (typeof window._eltSetMicGain === 'function') {
            window._eltSetMicGain(gainVal);
          }
        };
        micGainSlider.addEventListener('input', onGainInput);
        micGainSlider.addEventListener('change', onGainInput);
      }

      document.getElementById('popoverTestSpeakerBtn')?.addEventListener('click', (e) => {
        e.stopPropagation();
        playSpeakerTestChord();
      });
    }`,
    'initMediaDeviceManager listeners for micGainSlider and testSpeakerBtn',
    filename
  );

  // =========================================================================
  // 3. Complete Opus SDP tuning: add sprop-maxcapturerate=48000;usedtx=0
  // =========================================================================
  content = replaceExact(
    content,
`            if (!fmtpParams.includes('useinbandfec=')) {
              fmtpParams = fmtpParams ? \`\${fmtpParams};useinbandfec=1\` : 'useinbandfec=1';
            } else {
              fmtpParams = fmtpParams.replace(/useinbandfec=\\d+/g, 'useinbandfec=1');
            }
            outLines.push(\`a=fmtp:\${opusPt} \${fmtpParams}\`);`,
`            if (!fmtpParams.includes('useinbandfec=')) {
              fmtpParams = fmtpParams ? \`\${fmtpParams};useinbandfec=1\` : 'useinbandfec=1';
            } else {
              fmtpParams = fmtpParams.replace(/useinbandfec=\\d+/g, 'useinbandfec=1');
            }
            if (!fmtpParams.includes('sprop-maxcapturerate=')) {
              fmtpParams = fmtpParams ? \`\${fmtpParams};sprop-maxcapturerate=48000\` : 'sprop-maxcapturerate=48000';
            } else {
              fmtpParams = fmtpParams.replace(/sprop-maxcapturerate=\\d+/g, 'sprop-maxcapturerate=48000');
            }
            if (!fmtpParams.includes('usedtx=')) {
              fmtpParams = fmtpParams ? \`\${fmtpParams};usedtx=0\` : 'usedtx=0';
            } else {
              fmtpParams = fmtpParams.replace(/usedtx=\\d+/g, 'usedtx=0');
            }
            outLines.push(\`a=fmtp:\${opusPt} \${fmtpParams}\`);`,
    'SDP Opus existing fmtp tuning',
    filename
  );

  content = replaceExact(
    content,
`        if (rtpIndex !== -1) {
          outLines.splice(rtpIndex + 1, 0, \`a=fmtp:\${opusPt} maxaveragebitrate=48000;useinbandfec=1\`);
        }`,
`        if (rtpIndex !== -1) {
          outLines.splice(rtpIndex + 1, 0, \`a=fmtp:\${opusPt} maxaveragebitrate=48000;useinbandfec=1;sprop-maxcapturerate=48000;usedtx=0\`);
        }`,
    'SDP Opus fallback fmtp injection',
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

const h1 = sha256(srcStudent);
const h2 = sha256(webStudent);
const h3 = sha256(webIndex);
const hHost = sha256(path.join(ROOT, 'host.html'));

console.log('\n--- SHA-256 Parity Check ---');
console.log(`host.html              : ${hHost}`);
console.log(`student.html           : ${h1}`);
console.log(`ELT LIVE WEB\\student.html: ${h2}`);
console.log(`ELT LIVE WEB\\index.html  : ${h3}`);

if (h1 !== h2 || h1 !== h3) {
  throw new Error('SHA-256 mismatch across student copies!');
}
console.log('[OK] 100% SHA-256 parity verified across student.html and web copies.');
