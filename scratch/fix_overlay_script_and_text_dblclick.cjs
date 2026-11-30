const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[fix_overlay_script_and_text_dblclick] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Ensure fs is imported in main-host.js / main-student.js
  if (!c.includes("require('fs')")) {
    c = replaceOrThrow(
      c,
      `const path = require('path');`,
      `const path = require('path');\nconst fs = require('fs');`,
      `${filePath} require('fs')`
    );
  }

  // 1b. Fix the broken newline literal inside overlayHtml (`split('\n')` -> `split(String.fromCharCode(10))`)
  // and ensure button/select/textarea have -webkit-app-region: no-drag
  c = c.replace(/\.split\('\\n'\)/g, '.split(String.fromCharCode(10))');
  c = c.replace(/\.split\("\\n"\)/g, '.split(String.fromCharCode(10))');

  c = replaceOrThrow(
    c,
    `  .tbtn {
    border: 1px solid rgba(255,255,255,0.08); background: rgba(30, 41, 59, 0.72);`,
    `  button, select, textarea { -webkit-app-region: no-drag; }
  .tbtn {
    border: 1px solid rgba(255,255,255,0.08); background: rgba(30, 41, 59, 0.72);`,
    `${filePath} button no-drag CSS`
  );

  // 1c. Upgrade dblclick in annotateOverlayWindow to capture phase using ctx.measureText + 12px padding
  c = replaceOrThrow(
    c,
    `  // Double-click anywhere on canvas (normalized coordinates) to edit existing text inline
  canvas.addEventListener('dblclick', (e) => {
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
    const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
    let hitText = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type !== 'text') continue;
      const b = getTextBoundsPx(it);
      const leftN = (b.x - 10) / Math.max(1, canvas.width);
      const rightN = (b.x + b.w + 10) / Math.max(1, canvas.width);
      const topN = (b.y - 10) / Math.max(1, canvas.height);
      const botN = (b.y + b.h + 10) / Math.max(1, canvas.height);
      if (nx >= leftN && nx <= rightN && ny >= topN && ny <= botN) {
        hitText = it;
        break;
      }
    }
    if (hitText) {
      pushHist();
      openInlineTextEditor(hitText, false);
    }
  });`,
    `  // Double-click in capture phase on #saCanvas using ctx.measureText + 12px padding
  canvas.addEventListener('dblclick', (e) => {
    const rect = canvas.getBoundingClientRect();
    const px = (e.clientX - rect.left) * (canvas.width / Math.max(1, rect.width));
    const py = (e.clientY - rect.top) * (canvas.height / Math.max(1, rect.height));
    let hitText = null;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type !== 'text') continue;
      const b = getTextBoundsPx(it);
      if (px >= b.x - 12 && px <= b.x + b.w + 12 && py >= b.y - 12 && py <= b.y + b.h + 12) {
        hitText = it;
        break;
      }
    }
    if (hitText) {
      e.stopPropagation();
      e.preventDefault();
      pushHist();
      openInlineTextEditor(hitText, false);
    }
  }, true);`,
    `${filePath} overlay capture-phase dblclick with 12px measureText`
  );

  // 1d. Write overlayHtml to temp file and load via annotateOverlayWindow.loadFile(...) instead of data: URL
  c = replaceOrThrow(
    c,
    `    annotateOverlayWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(overlayHtml));`,
    `    const tmpOverlayPath = path.join(app.getPath('temp'), 'elt-annotate-overlay.html');
    fs.writeFileSync(tmpOverlayPath, overlayHtml, 'utf8');
    annotateOverlayWindow.loadFile(tmpOverlayPath);`,
    `${filePath} annotateOverlayWindow loadFile(temp)`
  );

  fs.writeFileSync(filePath, c, 'utf8');

  // Verify the embedded overlayHtml <script> itself has 0 JS syntax errors!
  const htmlStart = c.indexOf('const overlayHtml = `<!DOCTYPE html>');
  const htmlEnd = c.indexOf('</html>\\`;', htmlStart);
  if (htmlStart !== -1 && htmlEnd !== -1) {
    // Evaluate just the template literal safely via Function
    const tpl = c.slice(htmlStart + 'const overlayHtml = '.length, htmlEnd + '</html>\\`'.length);
    const renderedHtml = new Function('return ' + tpl)();
    const sOpen = renderedHtml.indexOf('<script>');
    const sClose = renderedHtml.lastIndexOf('</script>');
    const innerJs = renderedHtml.slice(sOpen + 8, sClose);
    new Function(innerJs);
    console.log(`[${filePath}] Verified embedded annotateOverlayWindow <script>: 0 syntax errors (${innerJs.length} bytes).`);
  }
}

function patchRendererHtml(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 2. Capture-phase dblclick on #screenAnnotateStage using ctx.measureText(line) + 12px margin
  c = replaceOrThrow(
    c,
    `        stage.addEventListener('dblclick', (e) => {
          if (!saToolbarOpen && !isAnyScreenShareActive()) return;
          const rect = stage.getBoundingClientRect();
          const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
          const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
          let hitText = null;
          for (let i = saItems.length - 1; i >= 0; i--) {
            const it = saItems[i];
            if (it.type !== 'text') continue;
            const b = getSaItemNormalizedBounds(it);
            const pad = 0.018;
            if ((nx >= b.left - pad && nx <= b.right + pad && ny >= b.top - pad && ny <= b.bottom + pad) || isPointNearSaItem(it, nx, ny)) {
              hitText = it;
              break;
            }
          }
          if (!hitText) return;`,
    `        stage.addEventListener('dblclick', (e) => {
          if (!saToolbarOpen && !isAnyScreenShareActive()) return;
          const rect = stage.getBoundingClientRect();
          const canvasEl = document.getElementById('screenAnnotateCanvas');
          const cw = (canvasEl && canvasEl.width) || Math.max(1, rect.width);
          const ch = (canvasEl && canvasEl.height) || Math.max(1, rect.height);
          const px = (e.clientX - rect.left) * (cw / Math.max(1, rect.width));
          const py = (e.clientY - rect.top) * (ch / Math.max(1, rect.height));
          const mCtx = canvasEl ? canvasEl.getContext('2d') : null;
          let hitText = null;
          for (let i = saItems.length - 1; i >= 0; i--) {
            const it = saItems[i];
            if (it.type !== 'text') continue;
            const fsPx = Math.max(12, Math.round((it.fontSizeNorm || 0.038) * ch));
            const lines = String(it.text || 'Texto').split(String.fromCharCode(10));
            let maxW = 64;
            if (mCtx) {
              mCtx.save();
              mCtx.font = '700 ' + fsPx + 'px system-ui, -apple-system, sans-serif';
              for (const ln of lines) {
                const wMeasured = mCtx.measureText(ln).width;
                if (wMeasured > maxW) maxW = wMeasured;
              }
              mCtx.restore();
            }
            const tx = (it.nx || 0) * cw;
            const ty = (it.ny || 0) * ch;
            const th = Math.max(fsPx * 1.35, lines.length * fsPx * 1.3);
            if (px >= tx - 12 && px <= tx + maxW + 16 && py >= ty - 12 && py <= ty + th + 12) {
              hitText = it;
              break;
            }
          }
          if (!hitText) return;`,
    `${filePath} dblclick measureText + 12px`
  );

  // Switch that listener to capture phase (true)
  c = replaceOrThrow(
    c,
    `          ta.addEventListener('blur', commitEdit);
          setTimeout(() => { ta.focus(); ta.select(); }, 15);
        });

        stage.addEventListener('mousedown', (e) => {`,
    `          ta.addEventListener('blur', commitEdit);
          setTimeout(() => { ta.focus(); ta.select(); }, 15);
        }, true);

        stage.addEventListener('mousedown', (e) => {`,
    `${filePath} dblclick capture phase true`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Capture-phase measureText dblclick applied.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
patchRendererHtml('host.html');
patchRendererHtml('student.html');
console.log('OVERLAY SCRIPT + TEXT DBLCLICK FIX COMPLETE.');
