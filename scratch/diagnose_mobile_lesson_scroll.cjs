const fs = require('fs');

const sl = fs.readFileSync('student.html', 'utf8').replace(/\r\n/g, '\n').split('\n');

function dumpRange(start1, end1, title) {
  console.log(`\n=== ${title} (L${start1}-L${end1}) ===`);
  for (let i = start1 - 1; i < Math.min(end1, sl.length); i++) {
    console.log(`${i + 1}: ${sl[i]}`);
  }
}

console.log('==================== 1. CSS & HTML FOR #studentFrameContainer / #studentFrame ====================');
sl.forEach((l, i) => {
  if (i < 550 && /studentFrame|leftWorkspaceColumn|overflow|touch-action/i.test(l)) {
    console.log(`  [CSS] L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});

const idxContainer = sl.findIndex(l => l.includes('id="studentFrameContainer"'));
if (idxContainer > 0) dumpRange(Math.max(1, idxContainer - 4), idxContainer + 85, 'student.html: #studentFrameContainer & sibling overlays HTML');

const idxFullH = sl.findIndex(l => l.includes('function applyFullHeightFixToFrame'));
if (idxFullH > 0) dumpRange(idxFullH + 1, idxFullH + 55, 'student.html: applyFullHeightFixToFrame');

const idxCleanStyle = sl.findIndex(l => l.includes('function applyStudentCleanStyleToDoc'));
if (idxCleanStyle > 0) dumpRange(idxCleanStyle + 1, idxCleanStyle + 85, 'student.html: applyStudentCleanStyleToDoc');

console.log('\n==================== 2. OVERLAYS & GLOBAL preventDefault ON TOUCH/WHEEL ====================');
sl.forEach((l, i) => {
  if (/inset-0|teacherGuidedShield|screenAnnotateStage|whiteboardView|remoteScreenShareOverlay|waitingCover/i.test(l) && i < 1200) {
    console.log(`  [OVERLAY] L${i + 1}: ${l.trim().slice(0, 145)}`);
  }
});

console.log('\n--- All touchmove / touchstart / preventDefault references ---');
sl.forEach((l, i) => {
  if (/touchmove|touchstart|overscroll-behavior|-webkit-overflow-scrolling/.test(l)) {
    console.log(`  [TOUCH] L${i + 1}: ${l.trim().slice(0, 145)}`);
  }
});
