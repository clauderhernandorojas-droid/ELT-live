const fs = require('fs');
const { execSync } = require('child_process');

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

console.log('==================== 0. GIT LOG -N 3 --STAT ====================');
try {
  console.log(execSync('git log -n 3 --stat', { encoding: 'utf8' }));
} catch (e) {
  console.log('git log error:', e.message);
}

const studentLines = readLines('student.html');
const hostLines = readLines('host.html');

console.log('\n==================== 1. STUDENT LESSON LOAD & CONTRAST / SCREEN SHARE ====================');
const idxContrast = findLine(studentLines, 'const ELT_CONTRAST_GUARD_CSS');
if (idxContrast > 0) dumpRange(studentLines, idxContrast, idxContrast + 62, 'student.html: ELT_CONTRAST_GUARD_CSS + ensureLessonContrastGuard + applyStudentCleanStyleToDoc');

const idxPrepare = findLine(studentLines, 'function prepareStudentHTMLContent(');
if (idxPrepare > 0) dumpRange(studentLines, idxPrepare, idxPrepare + 42, 'student.html: prepareStudentHTMLContent');

const idxLoad = findLine(studentLines, 'function loadLessonIntoStudent(');
if (idxLoad > 0) dumpRange(studentLines, idxLoad, idxLoad + 82, 'student.html: loadLessonIntoStudent');

// Check for any reference order bug! E.g. is ELT_CONTRAST_GUARD_CSS declared before or after prepareStudentHTMLContent?
console.log(`\n[Order check] ELT_CONTRAST_GUARD_CSS at L${idxContrast}, prepareStudentHTMLContent at L${idxPrepare}`);
// Check if prepareStudentHTMLContent or __eltTransformSrcdoc has any issues
const idxTransform = findLine(studentLines, '__eltTransformSrcdoc');
console.log(`[Ref] __eltTransformSrcdoc first occurrence at L${idxTransform}`);
if (idxTransform > 0) dumpRange(studentLines, Math.max(1, idxTransform - 2), idxTransform + 25, 'student.html: __eltTransformSrcdoc');

// Check what happens on SCREEN_SHARE_STATE / syncStudentRemoteScreenShareOverlay / syncVideoGalleryMode
const idxShareState = findLine(studentLines, "event: 'HOST_SCREEN_SHARE_OVERRIDE'");
if (idxShareState > 0) dumpRange(studentLines, idxShareState, idxShareState + 55, 'student.html: HOST_SCREEN_SHARE_OVERRIDE & SCREEN_SHARE_STATE');

console.log('\n==================== 2. HOST LOCAL VIDEO INIT (getUserMedia & srcObject) ====================');
const idxHostEnsure = findLine(hostLines, 'async function ensureP2PLocalStream(');
if (idxHostEnsure > 0) dumpRange(hostLines, idxHostEnsure, idxHostEnsure + 135, 'host.html: ensureP2PLocalStream');

console.log('\n--- host.html: all webrtcLocalVideo.srcObject / localVideo assignments ---');
hostLines.forEach((l, i) => {
  if (/webrtcLocalVideo|localVideo\.srcObject|srcObject\s*=\s*p2pLocalStream/.test(l)) {
    console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});

console.log('\n==================== 3. createVoiceNoiseGateStream (RAW vs STANDARD) ====================');
const idxHostNG = findLine(hostLines, 'function createVoiceNoiseGateStream(');
if (idxHostNG > 0) dumpRange(hostLines, idxHostNG, idxHostNG + 45, 'host.html: createVoiceNoiseGateStream (top)');

const idxStuNG = findLine(studentLines, 'function createVoiceNoiseGateStream(');
if (idxStuNG > 0) dumpRange(studentLines, idxStuNG, idxStuNG + 45, 'student.html: createVoiceNoiseGateStream (top)');

console.log('\n--- Checking audioConstraints & voiceIsolation in host.html / student.html ---');
[ ['host.html', hostLines], ['student.html', studentLines] ].forEach(([name, arr]) => {
  arr.forEach((l, i) => {
    if (/voiceIsolation|elt_pref_raw_audio|autoGainControl|noiseSuppression/.test(l)) {
      console.log(`  [${name}] L${i + 1}: ${l.trim().slice(0, 130)}`);
    }
  });
});
