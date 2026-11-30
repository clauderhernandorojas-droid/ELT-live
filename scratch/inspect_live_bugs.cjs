const fs = require('fs');

function scan(file, patterns) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n==================== ${file} ====================`);
  for (const [label, rx] of patterns) {
    console.log(`--- ${label} ---`);
    lines.forEach((l, i) => {
      if (rx.test(l)) console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
    });
  }
}

scan('main-host.js', [
  ['app.whenReady / commandLine', /app\.whenReady|commandLine\.appendSwitch/],
  ['annotateOverlayWindow creation', /annotateOverlayWindow = new BrowserWindow|backgroundColor:/]
]);

scan('main-student.js', [
  ['app.whenReady / commandLine', /app\.whenReady|commandLine\.appendSwitch/],
  ['annotateOverlayWindow creation', /annotateOverlayWindow = new BrowserWindow|backgroundColor:/],
  ['exit-floating-share-mode', /exit-floating-share-mode|exitFloatingShareMode/]
]);

scan('host.html', [
  ['screenAudioTrack', /screenAudioTrack|screenAudioSender/],
  ['startScreenShare / stopScreenShare', /function startScreenShare|function stopScreenShare|async function startScreenShare|async function stopScreenShare/],
  ['Observar / Pizarra Blanca / Grupos', /Pizarra Blanca|Grupos|Observar|observer|btnObserver|toggleObserver|openObserver|mirrorModal|studentMirror/i]
]);

scan('student.html', [
  ['screenAudioTrack', /screenAudioTrack|screenAudioSender/],
  ['startScreenShare / stopScreenShare', /function startScreenShare|function stopScreenShare|async function startScreenShare|async function stopScreenShare/],
  ['sa-sync / screen_share_start / annotation show', /screen_share_start|screen_share_stop|sa_annotate|handleIncomingScreenAnnotation|saOverlay/i]
]);
