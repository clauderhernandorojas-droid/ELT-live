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

const ENHANCE_OPUS_HELPER = `
    function enhanceOpusSdp(sdpOrDesc) {
      if (!sdpOrDesc) return sdpOrDesc;
      const isObj = typeof sdpOrDesc === 'object' && typeof sdpOrDesc.sdp === 'string';
      const rawSdp = isObj ? sdpOrDesc.sdp : String(sdpOrDesc);
      const lines = rawSdp.split(/\\r?\\n/);
      let opusPt = null;
      for (const line of lines) {
        const m = line.match(/^a=rtpmap:(\\d+)\\s+opus\\/48000/i);
        if (m) { opusPt = m[1]; break; }
      }
      if (!opusPt) return sdpOrDesc;

      let hasFmtp = false;
      const desiredParams = [
        ['maxaveragebitrate', '64000'],
        ['useinbandfec', '1'],
        ['usedtx', '0'],
        ['cbr', '0'],
        ['sprop-maxcapturerate', '48000']
      ];
      const fmtpRx = new RegExp('^a=fmtp:' + opusPt + '\\\\s*(.*)$', 'i');
      const out = lines.map(line => {
        const m = line.match(fmtpRx);
        if (!m) return line;
        hasFmtp = true;
        let params = (m[1] || '').trim();
        desiredParams.forEach(([k, v]) => {
          const rx = new RegExp('(^|;\\\\s*)' + k + '=[^;\\\\s]*', 'i');
          if (rx.test(params)) {
            params = params.replace(rx, '$1' + k + '=' + v);
          } else {
            params = params ? (params + ';' + k + '=' + v) : (k + '=' + v);
          }
        });
        return \`a=fmtp:\${opusPt} \${params}\`;
      });
      if (!hasFmtp) {
        const rtpIdx = out.findIndex(l => l.startsWith(\`a=rtpmap:\${opusPt} \`));
        if (rtpIdx !== -1) {
          out.splice(rtpIdx + 1, 0, \`a=fmtp:\${opusPt} maxaveragebitrate=64000;useinbandfec=1;usedtx=0;cbr=0;sprop-maxcapturerate=48000\`);
        }
      }
      const finalSdp = out.join('\\r\\n');
      return isObj ? { type: sdpOrDesc.type, sdp: finalSdp } : finalSdp;
    }
`;

function patchCommonAudio(filename, isStudent) {
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // =========================================================================
  // 1. Opus HD Wideband helper + wrap setLocalDescription(offer/answer)
  // =========================================================================
  content = replaceExact(
    content,
    `      const cleanSdp = outLines.join('\\r\\n') + '\\r\\n';`,
    `      const cleanSdp = outLines.join('\\r\\n') + '\\r\\n';`,
    'verify cleanSdp anchor',
    filename
  );

  // Update existing 48000 fallback to 64000 + cbr=0 inside sanitizer as well
  content = content.replace(/maxaveragebitrate=48000/g, 'maxaveragebitrate=64000');

  // Insert enhanceOpusSdp right before createAndSendP2POffer
  content = replaceExact(
    content,
    `    async function createAndSendP2POffer(`,
    `${ENHANCE_OPUS_HELPER}
    async function createAndSendP2POffer(`,
    'insert enhanceOpusSdp helper',
    filename
  );

  // Wrap local offer & local answer with enhanceOpusSdp before setLocalDescription
  content = replaceExact(
    content,
    `        await pc.setLocalDescription(sanitizedOffer);`,
    `        await pc.setLocalDescription(enhanceOpusSdp(sanitizedOffer));`,
    'enhanceOpusSdp on local offer',
    filename
  );

  content = replaceExact(
    content,
    `        await pc.setLocalDescription(sanitizedAnswer);`,
    `        await pc.setLocalDescription(enhanceOpusSdp(sanitizedAnswer));`,
    'enhanceOpusSdp on local answer',
    filename
  );

  // =========================================================================
  // 2A. Update getUserMedia constraints: voiceIsolation: false, sampleRate: { ideal: 48000 }, channelCount: { ideal: 1 }
  //     + Raw WebRTC mode awareness
  // =========================================================================
  content = replaceExact(
    content,
`      try {
        const useBrowserNs = localStorage.getItem('elt_pref_noise_suppression') === 'true';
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
`      try {
        const isRawWebRTCMode = localStorage.getItem('elt_pref_raw_audio') === 'true';
        const useBrowserNs = isRawWebRTCMode ? true : (localStorage.getItem('elt_pref_noise_suppression') === 'true');
        const newStream = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: { ideal: deviceId },
            echoCancellation: true,
            noiseSuppression: useBrowserNs,
            autoGainControl: isRawWebRTCMode ? true : false,
            voiceIsolation: false,
            channelCount: { ideal: 1 },
            sampleRate: { ideal: 48000 }
          },
          video: false
        });`,
    'changeActiveMicrophone voiceIsolation + raw mode',
    filename
  );

  content = replaceExact(
    content,
`        const useBrowserNs = localStorage.getItem('elt_pref_noise_suppression') === 'true';
        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: useBrowserNs,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: { ideal: 48000 }
        };`,
`        const isRawWebRTCMode = localStorage.getItem('elt_pref_raw_audio') === 'true';
        const useBrowserNs = isRawWebRTCMode ? true : (localStorage.getItem('elt_pref_noise_suppression') === 'true');
        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: useBrowserNs,
          autoGainControl: isRawWebRTCMode ? true : false,
          voiceIsolation: false,
          channelCount: { ideal: 1 },
          sampleRate: { ideal: 48000 }
        };`,
    'ensureP2PLocalStream voiceIsolation + raw mode',
    filename
  );

  // =========================================================================
  // 2B. Upgrade createVoiceNoiseGateStream:
  //     - Raw WebRTC bypass when elt_pref_raw_audio === 'true'
  //     - 4-band Notch 50 / 60 / 100 / 120 Hz (Q = 14)
  //     - Gentle DynamicsCompressorNode (threshold: -3, ratio: 2.5)
  // =========================================================================
  content = replaceExact(
    content,
`    function createVoiceNoiseGateStream(rawStream) {
      if (!rawStream) return rawStream;`,
`    function createVoiceNoiseGateStream(rawStream) {
      if (!rawStream) return rawStream;
      if (localStorage.getItem('elt_pref_raw_audio') === 'true') {
        console.log('[ELT Live Audio DSP] Modo Audio Directo (Raw WebRTC / Bypass DSP) activo.');
        return rawStream;
      }`,
    'createVoiceNoiseGateStream raw audio bypass',
    filename
  );

  content = replaceExact(
    content,
`        // 1. Pasa-banda vocal (100 Hz - 8,500 Hz, Q: 0.7) + Doble filtro Notch anti-zumbido eléctrico (60 Hz y 120 Hz, Q: 12)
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
        gateGain.connect(analyser);`,
`        // 1. Pasa-banda vocal (100 Hz - 8,500 Hz, Q: 0.7) + Cuádruple filtro Notch internacional (50/60/100/120 Hz, Q: 14)
        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(100, ctx.currentTime);
        highpass.Q.setValueAtTime(0.7, ctx.currentTime);

        const notch50 = ctx.createBiquadFilter();
        notch50.type = 'notch';
        notch50.frequency.setValueAtTime(50, ctx.currentTime);
        notch50.Q.setValueAtTime(14, ctx.currentTime);

        const notch60 = ctx.createBiquadFilter();
        notch60.type = 'notch';
        notch60.frequency.setValueAtTime(60, ctx.currentTime);
        notch60.Q.setValueAtTime(14, ctx.currentTime);

        const notch100 = ctx.createBiquadFilter();
        notch100.type = 'notch';
        notch100.frequency.setValueAtTime(100, ctx.currentTime);
        notch100.Q.setValueAtTime(14, ctx.currentTime);

        const notch120 = ctx.createBiquadFilter();
        notch120.type = 'notch';
        notch120.frequency.setValueAtTime(120, ctx.currentTime);
        notch120.Q.setValueAtTime(14, ctx.currentTime);

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = 'lowpass';
        lowpass.frequency.setValueAtTime(8500, ctx.currentTime);
        lowpass.Q.setValueAtTime(0.7, ctx.currentTime);

        // 2. Ganancia con base inicial 1.3 (130%) y limitador ultra-suave (sin bombeo de ruido en silencios)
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
        gateGain.connect(analyser);`,
    'createVoiceNoiseGateStream 50/60/100/120 notch + soft compressor',
    filename
  );

  content = replaceExact(
    content,
`          try { highpass.disconnect(); } catch (e) {}
          try { notch60.disconnect(); } catch (e) {}
          try { notch120.disconnect(); } catch (e) {}`,
`          try { highpass.disconnect(); } catch (e) {}
          try { notch50.disconnect(); } catch (e) {}
          try { notch60.disconnect(); } catch (e) {}
          try { notch100.disconnect(); } catch (e) {}
          try { notch120.disconnect(); } catch (e) {}`,
    'cleanupGate disconnect notch50 and notch100',
    filename
  );

  // =========================================================================
  // 3. Cyclic Remote Audio Optimize (Host sender / Student receiver)
  // =========================================================================
  if (!isStudent) {
    // HOST: Cycle through 3 modes per student and update button badge
    content = replaceExact(
      content,
`    window.sendRemoteAudioOptimize = function(studentName, studentId) {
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
    };`,
`    window._studentAudioCycleState = window._studentAudioCycleState || {};
    window.sendRemoteAudioOptimize = function(studentName, studentId) {
      if (!roomChannel) return;
      const key = String(studentId || studentName || 'default');
      const modes = [
        { id: 'boost_notch', label: 'Refuerzo vocal + Notch 50/60Hz', badge: '🎙️+', cls: 'border-emerald-500/70 bg-emerald-950/70 text-emerald-300' },
        { id: 'raw_webrtc', label: 'Audio Directo (WebRTC Puro / Bypass DSP)', badge: '🎙️RAW', cls: 'border-amber-500/70 bg-amber-950/70 text-amber-300' },
        { id: 'standard', label: 'Estándar', badge: '🎙️', cls: 'border-slate-700 bg-slate-800/90 text-slate-300' }
      ];
      const nextIdx = ((window._studentAudioCycleState[key] ?? -1) + 1) % modes.length;
      window._studentAudioCycleState[key] = nextIdx;
      const chosen = modes[nextIdx];

      try {
        roomChannel.send({
          type: 'broadcast',
          event: 'REMOTE_AUDIO_OPTIMIZE',
          payload: {
            targetStudentId: studentId,
            targetStudentName: studentName,
            mode: chosen.id,
            modeLabel: chosen.label,
            ts: Date.now()
          }
        });
        // Actualizar visualmente el botón de la tarjeta del estudiante
        const grid = document.getElementById('studentsGrid');
        if (grid) {
          const btn = grid.querySelector(\`[data-action="boost-audio"][data-student-id="\${CSS.escape(key)}"]\`) ||
                      grid.querySelector(\`[data-action="boost-audio"][data-student-name="\${CSS.escape(String(studentName || ''))}"]\`);
          if (btn) {
            btn.className = \`text-[10px] font-bold px-1.5 py-0.5 rounded-md border transition cursor-pointer flex items-center gap-0.5 \${chosen.cls}\`;
            btn.title = \`Audio (\${chosen.label}) — Clic para cambiar modo\`;
            btn.innerHTML = \`<span>\${chosen.badge}</span>\`;
          }
        }
        if (typeof showToast === 'function') {
          showToast(\`Audio de \${studentName}: \${chosen.label}\`, 'success');
        }
      } catch (err) {
        console.warn('[RemoteAudioOptimize] Error emitiendo optimización:', err);
      }
    };`,
      'host cyclic sendRemoteAudioOptimize',
      filename
    );
  } else {
    // STUDENT: Handle 3 modes (boost_notch, raw_webrtc, standard) and immediately hot-swap mic track
    content = replaceExact(
      content,
`      myChannel.on('broadcast', { event: 'REMOTE_AUDIO_OPTIMIZE' }, ({ payload }) => {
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
      });`,
`      myChannel.on('broadcast', { event: 'REMOTE_AUDIO_OPTIMIZE' }, async ({ payload }) => {
        if (!isAdmittedToClass || !payload) return;
        const matchId = payload.targetStudentId && (payload.targetStudentId === myStudentId || payload.targetStudentId === webrtcPeerId);
        const matchName = payload.targetStudentName && myName && String(payload.targetStudentName).trim().toLowerCase() === String(myName).trim().toLowerCase();
        if (matchId || matchName) {
          try {
            const mode = payload.mode || 'boost_notch';
            const activeMicId = document.getElementById('popoverMicSelect')?.value || localStorage.getItem('elt_pref_mic_id') || 'default';
            let noticeMsg = '🎙️ Audio optimizado por el profesor.';

            if (mode === 'raw_webrtc') {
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
                localStorage.setItem('elt_pref_mic_gain', '1.30');
              } catch (e) {}
              if (typeof changeActiveMicrophone === 'function') {
                await changeActiveMicrophone(activeMicId);
              }
              if (typeof window._eltSetMicGain === 'function') window._eltSetMicGain(1.30);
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
            }

            if (typeof syncPopoverMicGainUI === 'function') syncPopoverMicGainUI();
            if (typeof showMediaAlert === 'function') {
              showMediaAlert(noticeMsg);
            } else if (typeof showToast === 'function') {
              showToast(noticeMsg, 'info');
            }
          } catch (e) {
            console.warn('[RemoteAudioOptimize] Error aplicando modo de audio remoto:', e);
          }
        }
      });`,
      'student cyclic REMOTE_AUDIO_OPTIMIZE receiver',
      filename
    );
  }

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

patchCommonAudio('host.html', false);
patchCommonAudio('student.html', true);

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
