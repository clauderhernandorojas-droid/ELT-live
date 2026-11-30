const fs = require('fs');

function inspect(file) {
  const txt = fs.readFileSync(file, 'utf8');
  const lines = txt.split('\n');
  console.log(`\n==================== ${file} ====================`);

  // 1. createVoiceNoiseGateStream full body
  const ngIdx = lines.findIndex(l => l.includes('function createVoiceNoiseGateStream('));
  console.log(`--- createVoiceNoiseGateStream (L${ngIdx + 1}) ---`);
  for (let i = ngIdx; i < ngIdx + 145 && i < lines.length; i++) {
    console.log(`${i + 1}: ${lines[i]}`);
    if (lines[i].includes('const applyVoiceNoiseReduction =')) break;
  }

  // 2. toggleMediaDevicesPopover & closeMediaDevicesPopover
  const togIdx = lines.findIndex(l => l.includes('async function toggleMediaDevicesPopover('));
  console.log(`\n--- toggleMediaDevicesPopover (L${togIdx + 1}) ---`);
  for (let i = togIdx; i < togIdx + 48 && i < lines.length; i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }

  // 3. mediaDevicesPopover HTML
  const popIdx = lines.findIndex(l => l.includes('id="mediaDevicesPopover"'));
  console.log(`\n--- mediaDevicesPopover HTML (L${popIdx + 1}) ---`);
  for (let i = popIdx; i < popIdx + 45 && i < lines.length; i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }

  // 4. SDP Opus munging
  const sdpIdx = lines.findIndex(l => l.includes("fmtpParams.includes('maxaveragebitrate=')"));
  console.log(`\n--- SDP Opus munging (L${sdpIdx + 1}) ---`);
  for (let i = sdpIdx - 3; i < sdpIdx + 36 && i < lines.length; i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

inspect('host.html');
