const fs = require('fs');

function showLines(file, start, end, title) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n=== ${file} :: ${title} (L${start}-${end}) ===`);
  for (let i = start - 1; i < Math.min(end, lines.length); i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

showLines('main-host.js', 515, 550, 'annotateOverlayWindow');
showLines('main-host.js', 1675, 1690, 'app.whenReady');
showLines('host.html', 822, 845, 'Header toolbar');
showLines('host.html', 3760, 3815, 'toggleObserveStudent');
showLines('host.html', 12015, 12110, 'host screen share start/stop');
showLines('student.html', 11700, 11805, 'student screen share start/stop');

// Also find broadcast listeners in student.html
const sh = fs.readFileSync('student.html', 'utf8').split('\n');
console.log('\n=== student.html broadcast events ===');
sh.forEach((l, i) => {
  if (/\.on\('broadcast'|screen_share|screen_annotation|sa_state|sa-sync|applyRemoteScreenAnnotation/i.test(l)) {
    console.log(`${i + 1}: ${l.trim().slice(0, 140)}`);
  }
});
