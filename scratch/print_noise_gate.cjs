const fs = require('fs');

function printBlock(file, start, end) {
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  console.log(`\n=== ${file} L${start}-${end} ===`);
  for (let i = start - 1; i < end; i++) {
    console.log(`${i + 1}: ${lines[i]}`);
  }
}

printBlock('student.html', 10745, 10860);
printBlock('student.html', 10860, 10920);
