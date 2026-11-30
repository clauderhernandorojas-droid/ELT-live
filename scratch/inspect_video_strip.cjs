const fs = require('fs');

function inspectFile(file, keywords) {
  const txt = fs.readFileSync(file, 'utf8');
  const lines = txt.split('\n');
  console.log(`\n==================== ${file} (${lines.length} lines) ====================`);
  keywords.forEach(kw => {
    lines.forEach((l, i) => {
      if (l.includes(kw)) {
        console.log(`  [${kw}] L${i + 1}: ${l.trim().slice(0, 140)}`);
      }
    });
  });
}

inspectFile('main-host.js', ['floatingParticipantsWindow', 'EN VIVO', 'participants-strip', 'resize-video-strip', 'showFloatingParticipants']);
inspectFile('host.html', ['EN VIVO', 'floatingVideoStrip', 'videoStrip', 'pipVideoStrip', 'shareVideoStrip', 'floating-video', 'participantsStrip']);
inspectFile('student.html', ['EN VIVO', 'floatingVideoStrip', 'videoStrip', 'pipVideoStrip', 'shareVideoStrip', 'floating-video', 'participantsStrip']);
