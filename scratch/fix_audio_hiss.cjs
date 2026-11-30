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

  // 1A. Disable autoGainControl in changeActiveMicrophone
  content = replaceExact(
    content,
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
`        const newStream = await navigator.mediaDevices.getUserMedia({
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
    'changeActiveMicrophone autoGainControl: false',
    filename
  );

  // 1B. Disable autoGainControl in ensureP2PLocalStream
  content = replaceExact(
    content,
`        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
          sampleRate: { ideal: 48000 }
        };`,
`        const audioConstraints = {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false,
          channelCount: 1,
          sampleRate: { ideal: 48000 }
        };`,
    'ensureP2PLocalStream autoGainControl: false',
    filename
  );

  // 2A. Add De-Hiss lowpass (10,500 Hz, Q: 0.7) + update gateGain resting floor (0.35) & wiring
  content = replaceExact(
    content,
`        // 1. Highpass Filter (70 Hz, Q: 0.5): conserva el cuerpo natural de la voz y elimina zumbidos subsónicos
        const highpass = ctx.createBiquadFilter();
        highpass.type = 'highpass';
        highpass.frequency.setValueAtTime(70, ctx.currentTime);
        highpass.Q.setValueAtTime(0.5, ctx.currentTime);

        // 2. Compuerta de Ruido (Noise Gate) con GainNode y AnalyserNode (sin DynamicsCompressorNode para no sobre-comprimir)
        const gateGain = ctx.createGain();
        gateGain.gain.setValueAtTime(0.12, ctx.currentTime); // Inicia en reposo suave (0.12) evitando sonido hueco o bombeo

        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        analyser.smoothingTimeConstant = 0.2;

        const audioOnlyStream = new MediaStream([rawTrack]);
        const sourceNode = ctx.createMediaStreamSource(audioOnlyStream);
        const destinationNode = ctx.createMediaStreamDestination();

        sourceNode.connect(highpass);
        highpass.connect(gateGain);
        highpass.connect(analyser);
        gateGain.connect(destinationNode);`,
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
        gateGain.connect(destinationNode);`,
    'createVoiceNoiseGateStream lowpass + floor 0.35',
    filename
  );

  // 2B. Update voiceThreshold (0.012) and gateGain release floor (0.35, 0.08s)
  content = replaceExact(
    content,
`        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.008;
        let holdUntil = 0;
        let isGateOpen = false;`,
`        const timeData = new Float32Array(analyser.fftSize);
        const voiceThreshold = 0.012;
        let holdUntil = 0;
        let isGateOpen = false;`,
    'voiceThreshold 0.012',
    filename
  );

  content = replaceExact(
    content,
`            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.04); } catch (e) {}
              updateVoiceGateVisualIndicator(false);
            }`,
`            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.35, ctx.currentTime, 0.04); } catch (e) {}
              updateVoiceGateVisualIndicator(false);
            }`,
    'mute gateGain floor 0.35',
    filename
  );

  content = replaceExact(
    content,
`          } else if (now > holdUntil) {
            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.12, ctx.currentTime, 0.18); } catch (e) {} // 180 ms caída suave
              updateVoiceGateVisualIndicator(false);
            }
          }`,
`          } else if (now > holdUntil) {
            if (isGateOpen) {
              isGateOpen = false;
              try { gateGain.gain.setTargetAtTime(0.35, ctx.currentTime, 0.08); } catch (e) {} // 80 ms liberación suave sin hiss residual
              updateVoiceGateVisualIndicator(false);
            }
          }`,
    'release gateGain floor 0.35 / 0.08s',
    filename
  );

  // 2C. Disconnect lowpass in cleanupGate
  content = replaceExact(
    content,
`          try { sourceNode.disconnect(); } catch (e) {}
          try { highpass.disconnect(); } catch (e) {}
          try { analyser.disconnect(); } catch (e) {}
          try { gateGain.disconnect(); } catch (e) {}`,
`          try { sourceNode.disconnect(); } catch (e) {}
          try { highpass.disconnect(); } catch (e) {}
          try { lowpass.disconnect(); } catch (e) {}
          try { analyser.disconnect(); } catch (e) {}
          try { gateGain.disconnect(); } catch (e) {}`,
    'cleanupGate disconnect lowpass',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

for (const t of TARGETS) {
  patchFile(t);
}

// 3. Sync student.html byte-for-byte to ELT LIVE WEB\student.html and ELT LIVE WEB\index.html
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
