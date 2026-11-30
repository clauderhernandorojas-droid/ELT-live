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

  // 1. Add touch-action: pan-y to #studentFrameContainer and #studentFrame
  content = replaceExact(
    content,
`    /* Arrastre táctil fluido para la barra flotante de videos en móvil */
    #webrtcVideoStrip:not(.gallery-mode),
    #webrtcDragHandle {
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }`,
`    /* Arrastre táctil fluido para la barra flotante de videos en móvil */
    #webrtcVideoStrip:not(.gallery-mode),
    #webrtcDragHandle {
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
    }
    /* Desplazamiento vertical táctil fluido en el área de la lección */
    #studentFrameContainer,
    #studentFrame {
      touch-action: pan-y;
    }`,
    'CSS touch-action: pan-y on #studentFrameContainer and #studentFrame',
    filename
  );

  // 2. Update injectFullHeightStyle(doc) to preserve vertical touch scroll in activity/sub-iframe docs
  content = replaceExact(
    content,
`        if (style) {
          style.textContent = \`
            html, body {
              height: 100% !important;
              min-height: 100% !important;
              margin: 0 !important;
              padding: 0 !important;
            }
          \`;
        }`,
`        if (style) {
          const isDeckShellWithViewer = Boolean(doc.querySelector('iframe#viewer, iframe[srcdoc]'));
          style.textContent = isDeckShellWithViewer
            ? \`
              html, body {
                height: 100% !important;
                min-height: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow: hidden !important;
                touch-action: pan-y !important;
              }
            \`
            : \`
              html, body {
                height: auto !important;
                min-height: 100% !important;
                margin: 0 !important;
                padding: 0 !important;
                overflow-y: auto !important;
                overflow-x: hidden !important;
                -webkit-overflow-scrolling: touch !important;
                touch-action: pan-y !important;
              }
            \`;
        }`,
    'injectFullHeightStyle differentiate deck shell vs scrollable activity doc',
    filename
  );

  // 3. Update applyStudentCleanStyleToDoc(doc): remove max-height: 100vh / height: 100% on activity sub-docs,
  //    enable overflow-y: auto + -webkit-overflow-scrolling: touch + touch-action: pan-y,
  //    and replace pb-0 wipe with safe mobile padding-bottom: 72px
  content = replaceExact(
    content,
`        style.textContent = \`
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            height: 100% !important;
            min-height: 100% !important;
            overflow-x: hidden !important;
          }
          header, footer, nav, [role="navigation"], .deck-footer, .lesson-footer {
            display: none !important;
            height: 0px !important;
            min-height: 0px !important;
            max-height: 0px !important;
            line-height: 0 !important;
            overflow: hidden !important;
            opacity: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            border: none !important;
            pointer-events: none !important;
          }
          main, .main-container, #slide-container, #app, #app > div, .slide, .slide-content, .swiper-slide {
            padding: 0 !important;
            padding-bottom: 0 !important;
            margin: 0 !important;
            margin-bottom: 0 !important;
            height: 100% !important;
            min-height: 100% !important;
            max-height: 100vh !important;
            max-width: 100vw !important;
            box-sizing: border-box !important;
          }
          /* Quitar padding-bottom residual reservado para el footer oculto en Tailwind u otros */
          .pb-12, .pb-14, .pb-16, .pb-20, .pb-24, .pb-28, .pb-32, [class*="pb-"] {
            padding-bottom: 0 !important;
          }
          iframe, iframe#viewer {
            height: 100% !important;
            min-height: 100% !important;
            max-height: 100vh !important;
            width: 100% !important;
            border-radius: 0 !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
          }`,
`        const isDeckShellWithViewer = Boolean(doc.querySelector('iframe#viewer, iframe[srcdoc]'));
        const rootLayoutRules = isDeckShellWithViewer
          ? \`
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              height: 100% !important;
              min-height: 100% !important;
              overflow: hidden !important;
              touch-action: pan-y !important;
            }
            main, .main-container, #slide-container, #app, #app > div, .slide, .slide-content, .swiper-slide {
              padding: 0 !important;
              margin: 0 !important;
              height: 100% !important;
              min-height: 100% !important;
              max-height: 100vh !important;
              max-width: 100vw !important;
              box-sizing: border-box !important;
            }
          \`
          : \`
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              height: auto !important;
              min-height: 100% !important;
              overflow-y: auto !important;
              overflow-x: hidden !important;
              -webkit-overflow-scrolling: touch !important;
              touch-action: pan-y !important;
            }
            main, .main-container, #slide-container, #app, #app > div, .slide, .slide-content, .swiper-slide {
              height: auto !important;
              min-height: 100% !important;
              max-height: none !important;
              max-width: 100vw !important;
              overflow-y: visible !important;
              box-sizing: border-box !important;
              touch-action: pan-y !important;
            }
            @media (max-width: 768px) {
              body {
                padding-bottom: 72px !important;
              }
            }
          \`;

        style.textContent = \`
          \${rootLayoutRules}
          header, footer, nav, [role="navigation"], .deck-footer, .lesson-footer {
            display: none !important;
            height: 0px !important;
            min-height: 0px !important;
            max-height: 0px !important;
            line-height: 0 !important;
            overflow: hidden !important;
            opacity: 0 !important;
            padding: 0 !important;
            margin: 0 !important;
            border: none !important;
            pointer-events: none !important;
          }
          iframe, iframe#viewer {
            height: 100% !important;
            min-height: 100% !important;
            max-height: 100vh !important;
            width: 100% !important;
            border-radius: 0 !important;
            border: none !important;
            margin: 0 !important;
            padding: 0 !important;
            box-sizing: border-box !important;
            touch-action: pan-y !important;
          }`,
    'applyStudentCleanStyleToDoc fluid vertical scroll + mobile 72px bottom padding',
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
