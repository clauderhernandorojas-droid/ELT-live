const fs = require('fs');

const sl = fs.readFileSync('student.html', 'utf8').replace(/\r\n/g, '\n').split('\n');

function dumpRange(start1, end1, title) {
  console.log(`\n=== ${title} (L${start1}-L${end1}) ===`);
  for (let i = start1 - 1; i < Math.min(end1, sl.length); i++) {
    console.log(`${i + 1}: ${sl[i]}`);
  }
}

console.log('--- 1. CSS rules for #webrtcVideoStrip / #webrtcDragHandle ---');
sl.forEach((l, i) => {
  if (i < 600 && /webrtcVideoStrip|webrtcDragHandle|webrtcStripExpandedBody|touch-action/i.test(l)) {
    console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});

// Dump mobile media query CSS for webrtcVideoStrip if any
const idxMobileCss = sl.findIndex((l, i) => i < 550 && l.includes('#webrtcVideoStrip') && i > 280);
if (idxMobileCss > 0) dumpRange(Math.max(1, idxMobileCss - 5), idxMobileCss + 55, 'student.html: #webrtcVideoStrip CSS');

// Dump HTML of #webrtcVideoStrip
const idxHtml = sl.findIndex(l => l.includes('id="webrtcVideoStrip"'));
if (idxHtml > 0) dumpRange(idxHtml + 1, idxHtml + 35, 'student.html: #webrtcVideoStrip HTML');

// Dump initDraggableVideoStrip & clampVideoStripIntoBounds
const idxClamp = sl.findIndex(l => l.includes('function clampVideoStripIntoBounds'));
const idxDrag = sl.findIndex(l => l.includes('initDraggableVideoStrip'));
console.log(`\n[Refs] clampVideoStripIntoBounds: L${idxClamp + 1}, initDraggableVideoStrip: L${idxDrag + 1}`);
if (idxClamp > 0) dumpRange(idxClamp + 1, idxClamp + 30, 'student.html: clampVideoStripIntoBounds');
if (idxDrag > 0) dumpRange(idxDrag + 1, idxDrag + 215, 'student.html: initDraggableVideoStrip');
