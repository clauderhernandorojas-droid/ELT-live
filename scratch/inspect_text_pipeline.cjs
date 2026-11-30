const fs = require('fs');

function showSnippets(filePath, patterns) {
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  console.log(`\n================ ${filePath} ================`);
  for (const { label, needle, before = 2, after = 18 } of patterns) {
    const idx = lines.findIndex(l => l.includes(needle));
    console.log(`\n--- [${label}] (line ${idx + 1}) ---`);
    if (idx === -1) {
      console.log('NOT FOUND');
      continue;
    }
    const start = Math.max(0, idx - before);
    const end = Math.min(lines.length - 1, idx + after);
    for (let i = start; i <= end; i++) {
      console.log(`${i + 1}: ${lines[i]}`);
    }
  }
}

showSnippets('main-host.js', [
  { label: 'overlay render text', needle: "else if (it.type === 'text')", before: 1, after: 20 },
  { label: 'overlay commit()', needle: 'const commit = () => {', before: 2, after: 26 },
  { label: 'overlay tool === text', needle: "if (tool === 'text') {", before: 1, after: 22 },
  { label: 'overlay onFloatingShareStateUpdate', needle: 'onFloatingShareStateUpdate?.((st)', before: 1, after: 10 },
  { label: 'main-host sa-overlay-sync IPC', needle: "action.type === 'sa-overlay-sync'", before: 2, after: 14 },
  { label: 'main-host pushStateToFloatingBar', needle: 'function pushStateToFloatingBar()', before: 0, after: 22 }
]);

showSnippets('host.html', [
  { label: 'host sa-overlay-sync handler', needle: "action.type === 'sa-overlay-sync'", before: 1, after: 20 },
  { label: 'host syncElectronFloatingShareState', needle: 'function syncElectronFloatingShareState()', before: 0, after: 24 },
  { label: 'host renderScreenAnnotateCanvas', needle: 'function renderScreenAnnotateCanvas()', before: 0, after: 12 },
  { label: 'host tool === text creation', needle: "if (saTool === 'text') {", before: 1, after: 28 },
  { label: 'host commitActiveTextEditor', needle: 'function commitActiveTextEditor()', before: 0, after: 32 }
]);
