const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');

function sha256(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').toUpperCase();
}

function replaceExact(content, target, replacement, label, file) {
  if (!content.includes(target)) {
    throw new Error(`[${file}] Anchor not found: ${label}`);
  }
  return content.replace(target, replacement);
}

function patchElectronMain(filename) {
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // 1. Update initial window height (165 -> 138) and compact fit-content HTML/CSS + Minimize button + ResizeObserver
  content = replaceExact(
    content,
`    const w = 260;
    const h = 165;`,
`    const w = 260;
    const h = 138;`,
    'initial floatingParticipantsWindow height',
    filename
  );

  content = replaceExact(
    content,
`    const participantsHtml = \`<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif;user-select:none;}
html,body{width:100%;height:100%;background:transparent;overflow:hidden;}
.shell{width:100%;height:100%;background:rgba(15,23,42,0.92);border:1.5px solid rgba(148,163,184,0.32);border-radius:14px;padding:7px 8px;color:#f1f5f9;display:flex;flex-direction:column;gap:6px;-webkit-app-region:drag;box-shadow:0 10px 26px rgba(0,0,0,0.5);}
.hdr{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px;}
.hdr-title{font-size:10px;font-weight:800;color:#94a3b8;letter-spacing:0.4px;text-transform:uppercase;display:flex;align-items:center;gap:5px;}
.dot{width:7px;height:7px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px #22c55e;}
.close{-webkit-app-region:no-drag;border:none;background:transparent;color:#94a3b8;font-size:12px;cursor:pointer;padding:1px 4px;border-radius:6px;}
.close:hover{background:rgba(255,255,255,0.1);color:#fff;}
.grid{flex:1;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;overflow-y:auto;align-content:start;}
.grid.single{grid-template-columns:1fr;}
.tile{position:relative;border-radius:10px;overflow:hidden;background:#0f172a;border:1px solid rgba(255,255,255,0.12);aspect-ratio:16/10;display:flex;align-items:center;justify-content:center;}
.tile img{width:100%;height:100%;object-fit:cover;display:block;}
.avatar{width:34px;height:34px;border-radius:999px;background:linear-gradient(135deg,#0e72ed,#6366f1);color:#fff;font-size:13px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.35);}
.badge{position:absolute;left:4px;right:4px;bottom:4px;display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(2,6,23,0.78);padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;color:#e2e8f0;}
.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.mic-on{color:#4ade80;flex-shrink:0;}
.mic-off{color:#f87171;flex-shrink:0;}
</style></head><body>
<div class="shell">
  <div class="hdr">
    <span class="hdr-title"><span class="dot"></span><span id="hdrCount">Participantes</span></span>
    <button class="close" title="Ocultar miniaturas" onclick="window.electronAPI?.sendFloatingBarAction?.('toggle-participants')">✕</button>
  </div>
  <div id="tilesGrid" class="grid"></div>
</div>
<script>
  const grid = document.getElementById('tilesGrid');
  const hdrCount = document.getElementById('hdrCount');
  function initials(name) {
    const parts = String(name || 'U').trim().split(/\\s+/).filter(Boolean);
    return ((parts[0] ? parts[0][0] : 'U') + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function renderParticipants(st) {
    const list = (st && Array.isArray(st.participants) && st.participants.length > 0)
      ? st.participants
      : [{ id: 'self', name: 'Tú', audioEnabled: Boolean(st && st.audioEnabled), videoEnabled: Boolean(st && st.videoEnabled), frameDataUrl: null }];
    hdrCount.textContent = 'En vivo (' + list.length + ')';
    grid.classList.toggle('single', list.length <= 1);
    grid.innerHTML = '';
    for (const p of list.slice(0, 6)) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      if (p.frameDataUrl) {
        const img = document.createElement('img');
        img.src = p.frameDataUrl;
        tile.appendChild(img);
      } else {
        const av = document.createElement('div');
        av.className = 'avatar';
        av.textContent = initials(p.name);
        tile.appendChild(av);
      }
      const badge = document.createElement('div');
      badge.className = 'badge';
      const nm = document.createElement('span');
      nm.className = 'name';
      nm.textContent = p.name || 'Participante';
      const mic = document.createElement('span');
      mic.className = p.audioEnabled ? 'mic-on' : 'mic-off';
      mic.textContent = p.audioEnabled ? '🎤' : '🔇';
      badge.appendChild(nm);
      badge.appendChild(mic);
      tile.appendChild(badge);
      grid.appendChild(tile);
    }
  }
  renderParticipants({});
  window.electronAPI?.onFloatingShareStateUpdate?.(renderParticipants);
</script>
</body></html>\`;`,
`    const participantsHtml = \`<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
*{box-sizing:border-box;margin:0;padding:0;font-family:system-ui,-apple-system,sans-serif;user-select:none;}
html,body{width:100%;height:fit-content;background:transparent;overflow:hidden;}
.shell{width:100%;height:fit-content;background:rgba(15,23,42,0.92);border:1.5px solid rgba(148,163,184,0.32);border-radius:14px;padding:6px 8px;color:#f1f5f9;display:flex;flex-direction:column;gap:6px;-webkit-app-region:drag;box-shadow:0 10px 26px rgba(0,0,0,0.5);}
.shell.minimized{gap:0;padding:6px 8px;}
.hdr{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px;min-height:20px;}
.hdr-title{font-size:10px;font-weight:800;color:#94a3b8;letter-spacing:0.4px;text-transform:uppercase;display:flex;align-items:center;gap:5px;}
.dot{width:7px;height:7px;border-radius:50%;background:#22c55e;box-shadow:0 0 6px #22c55e;flex-shrink:0;}
.hdr-actions{display:flex;align-items:center;gap:2px;-webkit-app-region:no-drag;}
.hdr-btn{-webkit-app-region:no-drag;border:none;background:transparent;color:#94a3b8;font-size:12px;line-height:1;cursor:pointer;padding:2px 5px;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;min-width:20px;min-height:20px;}
.hdr-btn:hover{background:rgba(255,255,255,0.12);color:#fff;}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;overflow-y:auto;max-height:290px;align-content:start;}
.grid.single{grid-template-columns:1fr;}
.grid.hidden{display:none;}
.tile{position:relative;border-radius:10px;overflow:hidden;background:#0f172a;border:1px solid rgba(255,255,255,0.12);aspect-ratio:16/10;display:flex;align-items:center;justify-content:center;}
.tile img{width:100%;height:100%;object-fit:cover;display:block;}
.avatar{width:34px;height:34px;border-radius:999px;background:linear-gradient(135deg,#0e72ed,#6366f1);color:#fff;font-size:13px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 2px 8px rgba(0,0,0,0.35);}
.badge{position:absolute;left:4px;right:4px;bottom:4px;display:flex;align-items:center;justify-content:space-between;gap:4px;background:rgba(2,6,23,0.78);padding:2px 6px;border-radius:6px;font-size:9.5px;font-weight:700;color:#e2e8f0;}
.name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.mic-on{color:#4ade80;flex-shrink:0;}
.mic-off{color:#f87171;flex-shrink:0;}
</style></head><body>
<div id="stripShell" class="shell">
  <div class="hdr">
    <span class="hdr-title"><span class="dot"></span><span id="hdrCount">En vivo (1)</span></span>
    <div class="hdr-actions">
      <button id="btnMinimizeStrip" class="hdr-btn" title="Minimizar miniaturas">—</button>
      <button class="hdr-btn" title="Ocultar miniaturas" onclick="window.electronAPI?.sendFloatingBarAction?.('toggle-participants')">✕</button>
    </div>
  </div>
  <div id="tilesGrid" class="grid"></div>
</div>
<script>
  const shell = document.getElementById('stripShell');
  const grid = document.getElementById('tilesGrid');
  const hdrCount = document.getElementById('hdrCount');
  const btnMin = document.getElementById('btnMinimizeStrip');
  let isMinimized = false;
  let lastSentHeight = 0;

  function syncWindowHeight() {
    if (!shell) return;
    const rect = shell.getBoundingClientRect();
    const targetH = Math.max(34, Math.min(340, Math.ceil(rect.height)));
    if (targetH !== lastSentHeight) {
      lastSentHeight = targetH;
      window.electronAPI?.sendFloatingBarAction?.({ type: 'resize-video-strip', height: targetH });
    }
  }

  btnMin.addEventListener('click', () => {
    isMinimized = !isMinimized;
    shell.classList.toggle('minimized', isMinimized);
    grid.classList.toggle('hidden', isMinimized);
    btnMin.textContent = isMinimized ? '▢' : '—';
    btnMin.title = isMinimized ? 'Restaurar miniaturas' : 'Minimizar miniaturas';
    requestAnimationFrame(syncWindowHeight);
  });

  if (typeof ResizeObserver === 'function') {
    new ResizeObserver(() => requestAnimationFrame(syncWindowHeight)).observe(shell);
  }

  function initials(name) {
    const parts = String(name || 'U').trim().split(/\\s+/).filter(Boolean);
    return ((parts[0] ? parts[0][0] : 'U') + (parts[1] ? parts[1][0] : '')).toUpperCase();
  }
  function renderParticipants(st) {
    const list = (st && Array.isArray(st.participants) && st.participants.length > 0)
      ? st.participants
      : [{ id: 'self', name: 'Tú', audioEnabled: Boolean(st && st.audioEnabled), videoEnabled: Boolean(st && st.videoEnabled), frameDataUrl: null }];
    hdrCount.textContent = 'En vivo (' + list.length + ')';
    grid.classList.toggle('single', list.length <= 1);
    grid.innerHTML = '';
    for (const p of list.slice(0, 6)) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      if (p.frameDataUrl) {
        const img = document.createElement('img');
        img.src = p.frameDataUrl;
        tile.appendChild(img);
      } else {
        const av = document.createElement('div');
        av.className = 'avatar';
        av.textContent = initials(p.name);
        tile.appendChild(av);
      }
      const badge = document.createElement('div');
      badge.className = 'badge';
      const nm = document.createElement('span');
      nm.className = 'name';
      nm.textContent = p.name || 'Participante';
      const mic = document.createElement('span');
      mic.className = p.audioEnabled ? 'mic-on' : 'mic-off';
      mic.textContent = p.audioEnabled ? '🎤' : '🔇';
      badge.appendChild(nm);
      badge.appendChild(mic);
      tile.appendChild(badge);
      grid.appendChild(tile);
    }
    requestAnimationFrame(syncWindowHeight);
  }
  renderParticipants({});
  window.electronAPI?.onFloatingShareStateUpdate?.(renderParticipants);
</script>
</body></html>\`;`,
    'participantsHtml compact layout + minimize toggle + ResizeObserver',
    filename
  );

  // 2. Add resize-video-strip handler in floating-bar-action IPC
  content = replaceExact(
    content,
`  ipcMain.handle('floating-bar-action', (_event, action) => {
    if (action === 'toggle-participants') {
      toggleFloatingParticipantsOverlay();
      return true;
    }`,
`  ipcMain.handle('floating-bar-action', (_event, action) => {
    if (action === 'toggle-participants') {
      toggleFloatingParticipantsOverlay();
      return true;
    }
    if (action && typeof action === 'object' && action.type === 'resize-video-strip') {
      if (floatingParticipantsWindow && !floatingParticipantsWindow.isDestroyed()) {
        const targetH = Math.max(34, Math.min(360, Math.round(Number(action.height) || 138)));
        const b = floatingParticipantsWindow.getBounds();
        if (b.height !== targetH) {
          try {
            floatingParticipantsWindow.setResizable(true);
            floatingParticipantsWindow.setBounds({ x: b.x, y: b.y, width: b.width, height: targetH });
            floatingParticipantsWindow.setResizable(false);
          } catch (e) {}
        }
      }
      return true;
    }`,
    'floating-bar-action resize-video-strip IPC handler',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

patchElectronMain('main-host.js');
patchElectronMain('main-student.js');

// Sync student.html byte-for-byte to ELT LIVE WEB\student.html and ELT LIVE WEB\index.html
const srcStudent = path.join(ROOT, 'student.html');
const webStudent = path.join(ROOT, 'ELT LIVE WEB', 'student.html');
const webIndex = path.join(ROOT, 'ELT LIVE WEB', 'index.html');

fs.copyFileSync(srcStudent, webStudent);
fs.copyFileSync(srcStudent, webIndex);

const h1 = sha256(srcStudent);
const h2 = sha256(webStudent);
const h3 = sha256(webIndex);
const hHost = sha256(path.join(ROOT, 'host.html'));

console.log('\n--- SHA-256 Parity Check ---');
console.log(`host.html                : ${hHost}`);
console.log(`student.html             : ${h1}`);
console.log(`ELT LIVE WEB\\student.html: ${h2}`);
console.log(`ELT LIVE WEB\\index.html  : ${h3}`);

if (h1 !== h2 || h1 !== h3) {
  throw new Error('SHA-256 mismatch across student copies!');
}
console.log('[OK] 100% SHA-256 parity verified across student.html and web copies.');
