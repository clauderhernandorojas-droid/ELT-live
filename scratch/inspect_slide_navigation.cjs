const fs = require('fs');

function readLines(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').split('\n');
}

function dumpFn(lines, substr, maxLines, title) {
  const idx = lines.findIndex(l => l.includes(substr));
  if (idx === -1) {
    console.log(`[!] Not found: ${substr}`);
    return;
  }
  console.log(`\n=== ${title} (L${idx + 1}-L${Math.min(lines.length, idx + maxLines)}) ===`);
  for (let i = idx; i < Math.min(lines.length, idx + maxLines); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

const hl = readLines('host.html');
const sl = readLines('student.html');

console.log('==================== HOST.HTML: SLIDE DETECTION & NAVIGATION ====================');
dumpFn(hl, 'function readHostSlideNumber(', 70, 'host.html: readHostSlideNumber');
dumpFn(hl, 'function syncHostSlideToObservedStudent(', 55, 'host.html: syncHostSlideToObservedStudent / navigation');

console.log('\n--- host.html: Prev / Next / Diapositiva controls in HTML/JS ---');
hl.forEach((l, i) => {
  if (/btnPrevSlide|btnNextSlide|currentSlideLabel|readHostSlideNumber|prevSlide|nextSlide|goToSlide|postMessage.*slide/i.test(l)) {
    console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});

console.log('\n==================== STUDENT.HTML: SLIDE DETECTION & SYNC ====================');
dumpFn(sl, 'function getStudentSlideNumber(', 55, 'student.html: getStudentSlideNumber');
dumpFn(sl, 'function syncStudentToSlide(', 95, 'student.html: syncStudentToSlide');
