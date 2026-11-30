const fs = require('fs');

function printRange(file, start, end, title) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n=== ${file} :: ${title} (L${start}-${end}) ===`);
  for (let i = start - 1; i < Math.min(end, lines.length); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

printRange('host.html', 3290, 3405, 'renderStudentsDashboard');
printRange('student.html', 2620, 2750, 'student mirror telemetry init');
printRange('student.html', 2750, 2950, 'student mirror DOM inputs snapshot');
printRange('student.html', 4010, 4040, 'REQUEST_STUDENT_SNAPSHOT handler');
printRange('host.html', 3935, 4030, 'host applyStudentLiveMirrorEvent inputs');
