const fs = require('fs');
const vm = require('vm');
const path = require('path');

function checkFileScripts(filePath) {
  console.log(`Checking ${filePath}...`);
  const content = fs.readFileSync(filePath, 'utf8');
  if (content.includes('truncated for diff preview')) {
    console.error(`  FATAL: ${filePath} contains '[truncated for diff preview]'!`);
    process.exit(1);
  }
  if (filePath.endsWith('.html') && !content.trim().endsWith('</html>')) {
    console.error(`  FATAL: ${filePath} does not end with </html>!`);
    process.exit(1);
  }
  if (filePath.endsWith('.js') || filePath.endsWith('.cjs')) {
    new vm.Script(content, { filename: path.basename(filePath) });
    new Function(content);
    console.log(`  JS Module: OK (${content.length} bytes)`);
    return;
  }
  const openIdx = content.indexOf('<script>');
  const closeIdx = openIdx !== -1 ? content.indexOf('</script>', openIdx) : -1;
  if (openIdx !== -1 && closeIdx > openIdx) {
    const mainCode = content.slice(openIdx + 8, closeIdx);
    new vm.Script(mainCode, { filename: `${path.basename(filePath)}-main-script.js` });
    new Function(mainCode);
    console.log(`  Full Main <script> (vm.Script + new Function): OK (${mainCode.length} bytes)`);
  }
  const scriptRegex = /<script\b[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  let idx = 0;
  while ((match = scriptRegex.exec(content)) !== null) {
    const code = match[1];
    if (!code.trim()) continue;
    idx++;
    try {
      new vm.Script(code, { filename: `${path.basename(filePath)}-script-${idx}.js` });
      new Function(code);
      console.log(`  Script #${idx}: OK (${code.length} bytes)`);
    } catch (e) {
      console.error(`  Script #${idx} Syntax Error:`, e);
      process.exit(1);
    }
  }
}

checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/main-host.js');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/main-student.js');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/main.js');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/preload.js');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/host.html');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/agenda.html');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/ELT LIVE WEB/student.html');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/ELT LIVE WEB/index.html');
checkFileScripts('c:/Users/User/Documents/ANTIGRAVITY PROJECTS/ELT LIVE/student.html');
console.log('All scripts validated successfully!');

