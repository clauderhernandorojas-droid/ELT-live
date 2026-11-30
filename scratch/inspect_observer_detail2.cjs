const fs = require('fs');

function printRange(file, start, end, title) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n=== ${file} :: ${title} (L${start}-${end}) ===`);
  for (let i = start - 1; i < Math.min(end, lines.length); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

printRange('host.html', 3360, 3420, 'renderStudentsDashboard card buttons & event listeners');
printRange('host.html', 3550, 3620, 'applySingleFieldToHostMirror & findHostMirrorElement');
printRange('student.html', 2700, 2830, 'student collectStudentInputsSnapshot');
printRange('student.html', 2830, 2960, 'student sendStudentLiveMirrorEvent and DOM listeners');
