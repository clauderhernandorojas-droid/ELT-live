const fs = require('fs');

const content = fs.readFileSync('student.html', 'utf8').replace(/\r\n/g, '\n');
const lines = content.split('\n');

for (let i = 2755; i < 2805; i++) {
  console.log(`${i+1}: ${lines[i]}`);
}
