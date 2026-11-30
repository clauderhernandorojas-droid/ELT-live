const fs = require('fs');

const lines = fs.readFileSync('host.html', 'utf8').split('\n');
console.log('=== student buttons in host.html ===');
for (let i = 3360; i < 3425; i++) {
  console.log(`${i + 1}: ${lines[i]}`);
}
