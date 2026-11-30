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
  return content.replace(target, () => replacement);
}

function patchStudentHtml() {
  const filename = 'student.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // 1 & 2A. Add touch-action: none + remove !important from top/bottom/right in landscape @media
  content = replaceExact(
    content,
`    /* Modo horizontal móvil (landscape con poca altura, ej. Samsung A52 con max-height <= 450px) */
    @media (max-height: 450px) and (orientation: landscape), (max-height: 450px) {
      #webrtcVideoStrip {
        top: 8px !important;
        bottom: auto !important;
        right: 8px !important;
        max-width: 48% !important;
        padding: 3px !important;
      }`,
`    /* Arrastre táctil fluido para la barra flotante de videos en móvil */
    #webrtcVideoStrip:not(.gallery-mode),
    #webrtcDragHandle {
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }

    /* Modo horizontal móvil (landscape con poca altura, ej. Samsung A52 con max-height <= 450px) */
    @media (max-height: 450px) and (orientation: landscape), (max-height: 450px) {
      #webrtcVideoStrip {
        top: 8px;
        bottom: auto;
        right: 8px;
        max-width: 48% !important;
        padding: 3px !important;
      }`,
    'CSS touch-action: none and remove !important in landscape @media',
    filename
  );

  // 3. Make #webrtcDragHandle visible on mobile with comfortable 36x36 touch target
  content = replaceExact(
    content,
`<div id="webrtcDragHandle" class="hidden md:flex flex-col items-center justify-center px-1 py-2 text-slate-500 hover:text-slate-300 cursor-move shrink-0" title="Arrastrar cámaras">`,
`<div id="webrtcDragHandle" class="flex flex-col items-center justify-center min-w-[36px] min-h-[36px] px-1.5 py-2 text-slate-400 hover:text-slate-200 cursor-move shrink-0" title="Arrastrar cámaras">`,
    'HTML #webrtcDragHandle visible on mobile (36x36)',
    filename
  );

  // 2B. Touch drag with passive: false + preventDefault only when isDragging === true + userDragged flag
  content = replaceExact(
    content,
`        if (isDragging) {
          const cRect = container.getBoundingClientRect();
          const sRect = strip.getBoundingClientRect();
          const pad = 8;
          const maxLeft = Math.max(pad, cRect.width - sRect.width - pad);
          const maxTop = Math.max(pad, cRect.height - sRect.height - pad);

          let nextLeft = t.clientX - cRect.left - dragOffsetX;
          let nextTop = t.clientY - cRect.top - dragOffsetY;

          nextLeft = Math.min(Math.max(pad, nextLeft), maxLeft);
          nextTop = Math.min(Math.max(pad, nextTop), maxTop);

          strip.style.left = \`\${Math.round(nextLeft)}px\`;
          strip.style.top = \`\${Math.round(nextTop)}px\`;
        }
      }, { passive: true });

      window.addEventListener('touchend', () => {
        touchCanDrag = false;
        if (!isDragging) return;
        isDragging = false;
        strip.classList.remove('ring-2', 'ring-indigo-500/60', 'shadow-indigo-950/60');
      }, { passive: true });

      // Posicionamiento adaptado para modo horizontal móvil (evita tapar la barra central de mandos)
      function applyLandscapePositionIfNeeded() {
        if (isGalleryModeActive) return;
        const isLandscapeMobile = window.innerHeight <= 450 || (window.innerWidth <= 950 && window.innerHeight < window.innerWidth && window.innerHeight <= 480);
        if (isLandscapeMobile) {
          strip.style.top = '8px';
          strip.style.right = '8px';
          strip.style.bottom = 'auto';
          strip.style.left = 'auto';
        }
      }`,
`        if (isDragging) {
          if (e.cancelable) e.preventDefault();
          strip.dataset.userDragged = '1';
          const cRect = container.getBoundingClientRect();
          const sRect = strip.getBoundingClientRect();
          const pad = 8;
          const maxLeft = Math.max(pad, cRect.width - sRect.width - pad);
          const maxTop = Math.max(pad, cRect.height - sRect.height - pad);

          let nextLeft = t.clientX - cRect.left - dragOffsetX;
          let nextTop = t.clientY - cRect.top - dragOffsetY;

          nextLeft = Math.min(Math.max(pad, nextLeft), maxLeft);
          nextTop = Math.min(Math.max(pad, nextTop), maxTop);

          strip.style.left = \`\${Math.round(nextLeft)}px\`;
          strip.style.top = \`\${Math.round(nextTop)}px\`;
        }
      }, { passive: false });

      window.addEventListener('touchend', () => {
        touchCanDrag = false;
        if (!isDragging) return;
        isDragging = false;
        strip.dataset.userDragged = '1';
        strip.classList.remove('ring-2', 'ring-indigo-500/60', 'shadow-indigo-950/60');
      }, { passive: true });

      // Posicionamiento adaptado para modo horizontal móvil (respetando posición arrastrada manualmente)
      function applyLandscapePositionIfNeeded() {
        if (isGalleryModeActive) return;
        if (strip.dataset.userDragged === '1') {
          clampVideoStripIntoBounds();
          return;
        }
        const isLandscapeMobile = window.innerHeight <= 450 || (window.innerWidth <= 950 && window.innerHeight < window.innerWidth && window.innerHeight <= 480);
        if (isLandscapeMobile) {
          strip.style.top = '8px';
          strip.style.right = '8px';
          strip.style.bottom = 'auto';
          strip.style.left = 'auto';
        }
      }`,
    'touchmove passive:false + preventDefault + userDragged + applyLandscapePositionIfNeeded',
    filename
  );

  // Also mark userDragged on mouse/pointer drag move
  content = replaceExact(
    content,
`        strip.style.left = \`\${Math.round(nextLeft)}px\`;
        strip.style.top = \`\${Math.round(nextTop)}px\`;
      });

      window.addEventListener('mouseup', stopDragging, true);`,
`        strip.dataset.userDragged = '1';
        strip.style.left = \`\${Math.round(nextLeft)}px\`;
        strip.style.top = \`\${Math.round(nextTop)}px\`;
      });

      window.addEventListener('mouseup', stopDragging, true);`,
    'mark userDragged on pointer/mouse drag',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

patchStudentHtml();

// Sync student.html byte-for-byte to ELT LIVE WEB\student.html and ELT LIVE WEB\index.html
const srcStudent = path.join(ROOT, 'student.html');
const webStudent = path.join(ROOT, 'ELT LIVE WEB', 'student.html');
const webIndex = path.join(ROOT, 'ELT LIVE WEB', 'index.html');

fs.copyFileSync(srcStudent, webStudent);
fs.copyFileSync(srcStudent, webIndex);

const h1 = sha256(srcStudent);
const h2 = sha256(webStudent);
const h3 = sha256(webIndex);

console.log('\n--- SHA-256 Parity Check ---');
console.log(`student.html             : ${h1}`);
console.log(`ELT LIVE WEB\\student.html: ${h2}`);
console.log(`ELT LIVE WEB\\index.html  : ${h3}`);

if (h1 !== h2 || h1 !== h3) {
  throw new Error('SHA-256 mismatch across student copies!');
}
console.log('[OK] 100% SHA-256 parity verified across student.html and web copies.');
