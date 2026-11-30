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

const hl = readLines('host.html');
const sl = readLines('student.html');

console.log('==================== 1. HOST.HTML: FILE UPLOAD, rawLessonHTML & REQUEST_LESSON ====================');
hl.forEach((l, i) => {
  if (/rawLessonHTML|broadcastDeckToStudents|REQUEST_LESSON|lessonFileInput/.test(l)) {
    console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});

const idxUpload = findLine(hl, 'lessonFileInput');
const idxUpload2 = findLine(hl, 'lessonFileInput', idxUpload);
if (idxUpload2 > 0) dumpRange(hl, idxUpload2, idxUpload2 + 55, 'host.html: lessonFileInput change handler');

const idxReqLesson = findLine(hl, "event: 'REQUEST_LESSON'");
if (idxReqLesson > 0) dumpRange(hl, Math.max(1, idxReqLesson - 3), idxReqLesson + 25, 'host.html: REQUEST_LESSON handler');

console.log('\n==================== 2. STUDENT.HTML: ADMISSION, REQUEST_LESSON & LOAD_LESSON ====================');
const idxAdmit = findLine(sl, 'function admitStudentToClass');
if (idxAdmit > 0) dumpRange(sl, idxAdmit, idxAdmit + 65, 'student.html: admitStudentToClass & REQUEST_LESSON');

const idxLoadEvt = findLine(sl, "event: 'LOAD_LESSON'");
if (idxLoadEvt > 0) dumpRange(sl, Math.max(1, idxLoadEvt - 5), idxLoadEvt + 30, 'student.html: LOAD_LESSON & surrounding handlers');

console.log('\n==================== 3. STUDENT.HTML: srcdoc INTERCEPTOR & prepareStudentHTMLContent ====================');
const idxPrep = findLine(sl, 'function prepareStudentHTMLContent');
if (idxPrep > 0) dumpRange(sl, idxPrep, idxPrep + 40, 'student.html: prepareStudentHTMLContent');

const idxBridge = findLine(sl, 'window.__eltTransformSrcdoc');
if (idxBridge > 0) dumpRange(sl, Math.max(1, idxBridge - 2), idxBridge + 18, 'student.html: __eltTransformSrcdoc');

// Also check host.html prepareHostHTML or doc.write
console.log('\n--- host.html: doc.write / hostFrame loading ---');
hl.forEach((l, i) => {
  if (/hostFrame\.contentWindow|doc\.write\(|cleanStrayNewlines\(/.test(l)) {
    console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});
