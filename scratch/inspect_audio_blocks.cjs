const fs = require('fs');

function inspectAudio(file) {
  const content = fs.readFileSync(file, 'utf8');
  const lines = content.split('\n');
  console.log(`\n==================== ${file} ====================`);

  lines.forEach((l, i) => {
    if (l.includes("elt_pref_noise_suppression") || l.includes("createVoiceNoiseGateStream") || l.includes("setSinkId") || l.includes("clampMicGain")) {
      console.log(`L${i + 1}: ${l.trim().slice(0, 130)}`);
    }
  });
}

inspectAudio('host.html');
inspectAudio('student.html');
