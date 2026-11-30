const fs = require('fs');

function inspectFile(file, patterns) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n==================== ${file} (${lines.length} lines) ====================`);
  patterns.forEach(([label, rx]) => {
    console.log(`\n--- ${label} ---`);
    lines.forEach((l, i) => {
      if (rx.test(l)) {
        console.log(`  L${i + 1}: ${l.trim().slice(0, 140)}`);
      }
    });
  });
}

inspectFile('host.html', [
  ['renderStudentsDashboard', /function renderStudentsDashboard|studentsDashboard|studentCard|toggleObserveStudent|observedStudentName/],
  ['snapshot/telemetry receive', /REQUEST_STUDENT_SNAPSHOT|STUDENT_SNAPSHOT|studentMirror|applyStudentMirror|STUDENT_DOM_SYNC|inputSnapshot/i],
  ['applyStudentLiveMirrorEvent', /applyStudentLiveMirrorEvent|getHostMirrorTargetDoc|applyStudentMirrorScroll/i]
]);

inspectFile('student.html', [
  ['telemetry/snapshot send', /REQUEST_STUDENT_SNAPSHOT|STUDENT_SNAPSHOT|STUDENT_DOM_SYNC|sendStudentMirror|telemetry|inputSnapshot/i],
  ['input listeners in student lesson', /querySelectorAll\(['"]input|lessonIframe|lessonFrame/i]
]);
