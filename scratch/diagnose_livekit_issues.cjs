const fs = require('fs');

function readLines(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
}

function dumpRange(lines, start1, end1, title) {
  console.log(`\n--- ${title} (L${start1}-L${end1}) ---`);
  for (let i = start1 - 1; i < Math.min(end1, lines.length); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

function findLine(lines, substr, fromIdx = 0) {
  for (let i = fromIdx; i < lines.length; i++) {
    if (lines[i].includes(substr)) return i + 1;
  }
  return -1;
}

const hostLines = readLines('host.html');
const studentLines = readLines('student.html');

console.log('==================== 1. HOST.HTML LIVEKIT INIT & LOCAL CAMERA ====================');
const idxHostLkMsg = findLine(hostLines, 'Inicializando motor de video Host');
console.log(`Found 'Inicializando motor de video Host' at L${idxHostLkMsg}`);
if (idxHostLkMsg > 0) dumpRange(hostLines, Math.max(1, idxHostLkMsg - 5), idxHostLkMsg + 95, 'host.html: LiveKit init & room setup');

const idxHandleLocalCam = findLine(hostLines, 'function handleLocalCameraTrack');
if (idxHandleLocalCam > 0) dumpRange(hostLines, idxHandleLocalCam, idxHandleLocalCam + 40, 'host.html: handleLocalCameraTrack');

const idxHostLkRoom = findLine(hostLines, 'new LivekitClient.Room');
console.log(`Found host 'new LivekitClient.Room' at L${idxHostLkRoom}`);
if (idxHostLkRoom > 0) dumpRange(hostLines, Math.max(1, idxHostLkRoom - 5), idxHostLkRoom + 125, 'host.html: new LivekitClient.Room & listeners');

console.log('\n==================== 2. STUDENT.HTML LIVEKIT INIT & LISTENERS ====================');
const idxStuLkRoom = findLine(studentLines, 'new LivekitClient.Room');
console.log(`Found student 'new LivekitClient.Room' at L${idxStuLkRoom}`);
if (idxStuLkRoom > 0) dumpRange(studentLines, Math.max(1, idxStuLkRoom - 5), idxStuLkRoom + 130, 'student.html: new LivekitClient.Room & listeners');

console.log('\n==================== 3. ALL LIVEKIT AUDIO/CAMERA/SCREEN CALLS ====================');
[['host.html', hostLines], ['student.html', studentLines]].forEach(([name, arr]) => {
  console.log(`\n--- ${name}: LiveKit audio/camera/screen/adaptiveStream refs ---`);
  arr.forEach((l, i) => {
    if (/adaptiveStream|dynacast|audioCaptureDefaults|videoCaptureDefaults|setMicrophoneEnabled|setCameraEnabled|setScreenShareEnabled|publishTrack|unpublishTrack|TrackSubscribed|TrackUnpublished|LocalTrackPublished|LocalTrackUnpublished|handleLocalCameraTrack|livekitRoom/.test(l)) {
      console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
    }
  });
});
