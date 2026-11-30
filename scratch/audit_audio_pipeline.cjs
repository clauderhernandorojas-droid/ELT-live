const fs = require('fs');
const path = require('path');

function auditFile(file) {
  const content = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const lines = content.split('\n');

  console.log(`\n================================================================`);
  console.log(`  AUDIT REPORT: ${file} (Total: ${lines.length} lines)`);
  console.log(`================================================================`);

  // 1. getUserMedia calls & constraints
  console.log(`\n[1. CAPTURA DE MICRÓFONO - getUserMedia & CONSTRAINTS]`);
  lines.forEach((l, i) => {
    if (l.includes('const audioConstraints =')) {
      console.log(`  Línea ${i + 1} (definición de audioConstraints):`);
      for (let j = i; j <= Math.min(lines.length - 1, i + 8); j++) {
        console.log(`    ${j + 1}: ${lines[j]}`);
      }
    }
    if (l.includes('changeActiveMicrophone(')) {
      console.log(`  Línea ${i + 1} (cambio de micrófono en caliente):`);
      for (let j = i; j <= Math.min(lines.length - 1, i + 20); j++) {
        console.log(`    ${j + 1}: ${lines[j]}`);
      }
    }
  });

  // 2. Audio dropdown / Popover
  console.log(`\n[2. MENÚ DESPLEGABLE DE AUDIO (^ / POPOVER)]`);
  lines.forEach((l, i) => {
    if (l.includes("toggleMediaDevicesPopover('audio'") || l.includes('mediaDevicesPopover')) {
      console.log(`  Línea ${i + 1}: ${l.trim()}`);
    }
  });
  // Print Popover HTML block
  lines.forEach((l, i) => {
    if (l.includes('id="mediaDevicesPopover"')) {
      console.log(`  Línea ${i + 1} (HTML del Popover):`);
      for (let j = i; j <= Math.min(lines.length - 1, i + 40); j++) {
        console.log(`    ${j + 1}: ${lines[j]}`);
        if (lines[j].includes('</div>') && j > i + 30) break;
      }
    }
  });

  // 3. AudioContext & Audio Nodes
  console.log(`\n[3. PROCESAMIENTO DE AUDIO (AudioContext, GainNode, AnalyserNode, etc.)]`);
  lines.forEach((l, i) => {
    if (l.includes('function createVoiceNoiseGateStream(')) {
      console.log(`  Línea ${i + 1} (función createVoiceNoiseGateStream):`);
      for (let j = i; j <= Math.min(lines.length - 1, i + 48); j++) {
        console.log(`    ${j + 1}: ${lines[j]}`);
      }
    }
  });

  // 4. WebRTC addTrack, replaceTrack & SDP Opus
  console.log(`\n[4. WEBRTC (addTrack / replaceTrack / SDP Opus)]`);
  lines.forEach((l, i) => {
    if (l.includes('function sanitizeSdpOffer(') || l.includes('function tuneSdpOpus(') || l.includes('maxaveragebitrate=')) {
      console.log(`  Línea ${i + 1} (SDP Opus Munging):`);
      for (let j = Math.max(0, i - 1); j <= Math.min(lines.length - 1, i + 15); j++) {
        console.log(`    ${j + 1}: ${lines[j]}`);
      }
    }
  });
}

auditFile('host.html');
auditFile('student.html');
