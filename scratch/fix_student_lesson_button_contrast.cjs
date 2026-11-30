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

  // =========================================================================
  // 1A. Inject color-scheme meta + #elt-contrast-guard in applyStudentCleanStyleToDoc
  //     (covers root lesson doc AND every nested sub-iframe slide doc)
  // =========================================================================
  content = replaceExact(
    content,
`    function applyStudentCleanStyleToDoc(doc) {
      if (!doc || !doc.body) return;
      try {`,
`    const ELT_CONTRAST_GUARD_CSS = \`
      :root, html, body { color-scheme: light only !important; color: #0f172a; }
      button:not([class*="bg-indigo-6"]):not([class*="bg-indigo-7"]):not([class*="bg-blue-6"]):not([class*="bg-blue-7"]):not([class*="bg-emerald-6"]):not([class*="bg-green-6"]):not([class*="bg-rose-6"]):not([class*="bg-red-6"]):not([class*="bg-slate-8"]):not([class*="bg-slate-9"]):not([class*="bg-gray-8"]):not([class*="bg-gray-9"]):not([class*="bg-black"]):not(.selected):not(.active):not([aria-pressed="true"]),
      [role="button"]:not([class*="bg-indigo-6"]):not([class*="bg-blue-6"]):not([class*="bg-emerald-6"]):not([class*="bg-slate-8"]):not([class*="bg-slate-9"]):not(.selected):not(.active):not([aria-pressed="true"]),
      .option:not(.selected):not(.active):not([aria-pressed="true"]),
      .option-btn:not(.selected):not(.active):not([aria-pressed="true"]),
      .choice:not(.selected):not(.active):not([aria-pressed="true"]) {
        color: #0f172a;
      }
    \`;

    function ensureLessonContrastGuard(doc) {
      if (!doc) return;
      try {
        const head = doc.head || doc.getElementsByTagName('head')[0] || doc.documentElement;
        if (head) {
          if (!doc.querySelector('meta[name="color-scheme"]')) {
            const meta = doc.createElement('meta');
            meta.name = 'color-scheme';
            meta.content = 'light only';
            head.insertBefore(meta, head.firstChild);
          }
          if (!doc.getElementById('elt-contrast-guard')) {
            const st = doc.createElement('style');
            st.id = 'elt-contrast-guard';
            st.textContent = ELT_CONTRAST_GUARD_CSS;
            head.appendChild(st);
          }
        }
        // Verificación de contraste computado: corregir botones con texto blanco sobre fondo claro
        const win = doc.defaultView;
        if (win && typeof win.getComputedStyle === 'function' && doc.body) {
          const parseRgb = (str) => {
            const m = String(str || '').match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)(?:,\\s*([\\d.]+))?\\)/i);
            if (!m) return null;
            return { r: +m[1], g: +m[2], b: +m[3], a: m[4] !== undefined ? +m[4] : 1 };
          };
          const lum = (c) => (0.299 * c.r + 0.587 * c.g + 0.114 * c.b) / 255;
          const btns = doc.querySelectorAll('button, [role="button"], .option, .option-btn, .choice');
          for (let i = 0; i < btns.length; i++) {
            const el = btns[i];
            const cs = win.getComputedStyle(el);
            const fg = parseRgb(cs.color);
            const bg = parseRgb(cs.backgroundColor);
            const isLightBg = !bg || bg.a < 0.25 || lum(bg) > 0.72;
            const isLightFg = fg && lum(fg) > 0.78;
            if (isLightBg && isLightFg) {
              el.style.setProperty('color', '#0f172a', 'important');
            }
          }
        }
      } catch (e) {}
    }

    function applyStudentCleanStyleToDoc(doc) {
      if (!doc || !doc.body) return;
      ensureLessonContrastGuard(doc);
      try {`,
    'student applyStudentCleanStyleToDoc contrast guard',
    filename
  );

  // =========================================================================
  // 1B. Inject color-scheme meta + #elt-contrast-guard in prepareStudentHTMLContent
  //     BEFORE doc.write so there is zero flash of unstyled/white-on-white buttons
  // =========================================================================
  content = replaceExact(
    content,
`      if (prepared.includes('<head>')) {
        prepared = prepared.replace('<head>', '<head>' + srcdocInterceptor);
      } else {
        prepared = srcdocInterceptor + prepared;
      }
      return prepared;`,
`      const contrastHeadBlock = '<meta name="color-scheme" content="light only"><style id="elt-contrast-guard">' + ELT_CONTRAST_GUARD_CSS + '</style>';
      if (/<head(\\s[^>]*)?>/i.test(prepared)) {
        prepared = prepared.replace(/<head(\\s[^>]*)?>/i, (m) => m + contrastHeadBlock + srcdocInterceptor);
      } else {
        prepared = contrastHeadBlock + srcdocInterceptor + prepared;
      }
      return prepared;`,
    'student prepareStudentHTMLContent inject contrastHeadBlock',
    filename
  );

  // =========================================================================
  // 2. Safe Observer Mode hydration AFTER iframe.onload + setTimeout(..., 150)
  // =========================================================================
  content = replaceExact(
    content,
`      studentFrame.addEventListener('load', () => {
        applyFullHeightFixToFrame(studentFrame);
      });
      studentFrameContainer.insertBefore(studentFrame, waitingCover);

      const preparedHTML = prepareStudentHTMLContent(htmlContent);
      const doc = studentFrame.contentWindow.document;
      doc.open();
      doc.write(preparedHTML);
      doc.close();

      setTimeout(() => {
        applyFullHeightFixToFrame(studentFrame);
        const innerDoc = studentFrame.contentDocument || studentFrame.contentWindow.document;
        optimizeStudentLayout(innerDoc);
        injectLiveAnalytics(innerDoc);
        syncStudentToSlide(targetSlide || 1);

        if (analyticsInterval) clearInterval(analyticsInterval);
        analyticsInterval = setInterval(() => {
          injectLiveAnalytics(studentFrame.contentDocument || studentFrame.contentWindow.document);

          // Guardián activo: si la diapositiva detectada difiere de la asignada por el profesor, forzar resincronización
          const detected = getStudentSlideNumber();
          if (detected && assignedSlide && detected !== assignedSlide) {
            console.warn(\`[Slide Guard] Desincronización detectada (detectada: \${detected}, asignada: \${assignedSlide}). Resincronizando...\`);
            syncStudentToSlide(assignedSlide);
          }

          scrapeStudentAnswersAndReport(false);
        }, 1000);

      }, 350);`,
`      const finalizeHydratedLessonInit = () => {
        if (!studentFrame || studentFrame.__eltHydratedInitDone) return;
        studentFrame.__eltHydratedInitDone = true;
        applyFullHeightFixToFrame(studentFrame);
        const innerDoc = studentFrame.contentDocument || (studentFrame.contentWindow && studentFrame.contentWindow.document);
        if (innerDoc) {
          optimizeStudentLayout(innerDoc);
          injectLiveAnalytics(innerDoc);
        }
        syncStudentToSlide(targetSlide || 1);

        if (typeof sendStudentLiveMirrorSnapshot === 'function') {
          try { sendStudentLiveMirrorSnapshot(); } catch (e) {}
        }

        if (analyticsInterval) clearInterval(analyticsInterval);
        analyticsInterval = setInterval(() => {
          const curDoc = studentFrame && (studentFrame.contentDocument || (studentFrame.contentWindow && studentFrame.contentWindow.document));
          if (curDoc) injectLiveAnalytics(curDoc);

          // Guardián activo: si la diapositiva detectada difiere de la asignada por el profesor, forzar resincronización
          const detected = getStudentSlideNumber();
          if (detected && assignedSlide && detected !== assignedSlide) {
            console.warn(\`[Slide Guard] Desincronización detectada (detectada: \${detected}, asignada: \${assignedSlide}). Resincronizando...\`);
            syncStudentToSlide(assignedSlide);
          }

          scrapeStudentAnswersAndReport(false);
        }, 1000);
      };

      studentFrame.addEventListener('load', () => {
        applyFullHeightFixToFrame(studentFrame);
        // Esperar 150 ms tras onload para no interferir con scripts inline (DOMContentLoaded) que hidratan opciones dinámicas
        setTimeout(finalizeHydratedLessonInit, 150);
      });
      studentFrameContainer.insertBefore(studentFrame, waitingCover);

      const preparedHTML = prepareStudentHTMLContent(htmlContent);
      const doc = studentFrame.contentWindow.document;
      doc.open();
      doc.write(preparedHTML);
      doc.close();

      // Respaldo de seguridad si doc.write no re-dispara load en algún navegador
      setTimeout(finalizeHydratedLessonInit, 450);`,
    'student loadLessonIntoStudent onload + 150ms hydration guard',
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
