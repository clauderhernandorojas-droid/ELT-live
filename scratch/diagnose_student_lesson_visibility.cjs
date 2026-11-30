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

const sl = readLines('student.html');
const hl = readLines('host.html');

console.log('==================== 1. STUDENT.HTML: LOAD_LESSON & loadLessonIntoStudent ====================');
sl.forEach((l, i) => {
  if (/loadLessonIntoStudent\(|event:\s*'LOAD_LESSON'|hasLoadedLesson/.test(l)) {
    console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});

const idxLoadEvent = findLine(sl, "event: 'LOAD_LESSON'");
if (idxLoadEvent > 0) dumpRange(sl, Math.max(1, idxLoadEvent - 2), idxLoadEvent + 15, 'student.html: LOAD_LESSON handler');

const idxLoadFn = findLine(sl, 'function loadLessonIntoStudent(');
if (idxLoadFn > 0) dumpRange(sl, idxLoadFn, idxLoadFn + 88, 'student.html: loadLessonIntoStudent');

console.log('\n==================== 2. STUDENT.HTML: hasActiveSharedContent & _syncVideoGalleryModeInternal ====================');
const idxHasContent = findLine(sl, 'function hasActiveSharedContent(');
if (idxHasContent > 0) dumpRange(sl, idxHasContent, idxHasContent + 145, 'student.html: hasActiveSharedContent + syncVideoGalleryMode + _syncVideoGalleryModeInternal');

console.log('\n==================== 3. LITERAL \\n IN LESSON DOM (host.html & student.html) ====================');
[['host.html', hl], ['student.html', sl]].forEach(([name, arr]) => {
  console.log(`\n--- ${name}: occurrences of literal \\n or frameContainer HTML ---`);
  arr.forEach((l, i) => {
    if (l.includes('id="studentFrameContainer"') || l.includes('id="hostFrameContainer"') || l.includes('id="studentFrame"') || l.includes('id="hostFrame"')) {
      console.log(`  [HTML] L${i + 1}: ${l.trim().slice(0, 140)}`);
      if (arr[i + 1]) console.log(`         L${i + 2}: ${arr[i + 1].trim().slice(0, 140)}`);
    }
    if (/\\n</.test(l) || />\\n/.test(l) || /'\\\\n'|"\\\\n"/.test(l)) {
      console.log(`  [\\n]  L${i + 1}: ${l.trim().slice(0, 140)}`);
    }
  });
});
