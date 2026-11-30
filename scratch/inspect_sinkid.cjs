const fs = require('fs');

function findSinkId(file) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n=== setSinkId in ${file} ===`);
  lines.forEach((l, i) => {
    if (l.includes('setSinkId')) {
      for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 3); j++) {
        console.log(`${j + 1}: ${lines[j]}`);
      }
      console.log('---');
    }
  });
}

findSinkId('host.html');
findSinkId('student.html');
