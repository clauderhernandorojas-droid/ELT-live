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

const SHARED_SIG_HELPERS = `    function isVisibleMirrorControl(el) {
      if (!el || el.nodeType !== 1) return false;
      const type = (el.type || (el.tagName || '').toLowerCase()).toLowerCase();
      if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') return false;
      return el.offsetParent !== null;
    }

    function buildMirrorFieldSignature(el, visibleControlsInDoc) {
      try {
        const container = el.closest('.question, .item, li, tr, p') || el.parentElement;
        let contextText = '';
        if (container) {
          const clone = container.cloneNode(true);
          clone.querySelectorAll('input, textarea, select, button, script, style').forEach(n => n.remove());
          contextText = (clone.textContent || '').replace(/\\s+/g, ' ').trim().toLowerCase().slice(0, 50);
        }
        let localIdx = 0;
        if (container) {
          const siblings = Array.from(container.querySelectorAll('input, textarea, select')).filter(isVisibleMirrorControl);
          const pos = siblings.indexOf(el);
          localIdx = pos >= 0 ? pos : 0;
        } else if (Array.isArray(visibleControlsInDoc)) {
          localIdx = Math.max(0, visibleControlsInDoc.indexOf(el));
        }
        return contextText + '#' + localIdx;
      } catch (e) {
        return '';
      }
    }
`;

// ============================================================================
// 1. PATCH student.html
// ============================================================================
function patchStudentHtml() {
  const filename = 'student.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // 1A. Replace collectStudentLiveMirrorFields with visible-only + structural signature (sig)
  const oldCollect = `    function collectStudentLiveMirrorFields() {
      const docs = typeof getAccessibleLessonDocs === 'function' ? getAccessibleLessonDocs() : [];
      const rootDoc = studentFrame?.contentDocument || (studentFrame?.contentWindow && studentFrame.contentWindow.document);
      const fields = [];

      docs.forEach((doc, docIdx) => {
        if (!doc) return;
        const isInnerViewer = Boolean(rootDoc && doc !== rootDoc);
        const formEls = Array.from(doc.querySelectorAll('input, textarea, select'));

        formEls.forEach((el, idx) => {
          const tagName = (el.tagName || '').toLowerCase();
          const type = (el.type || tagName).toLowerCase();
          if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') return;
          const isEditable = Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');

          fields.push({
            docIdx,
            isInnerViewer,
            idx, // índice global en querySelectorAll('input, textarea, select')
            formIndex: idx,
            id: el.id || null,
            name: el.name || null,
            tagName,
            type,
            value: isEditable ? (el.textContent || '') : (el.value !== undefined ? el.value : ''),
            checked: (type === 'checkbox' || type === 'radio') ? Boolean(el.checked) : undefined,
            selectedIndex: tagName === 'select' ? el.selectedIndex : undefined,
            isEditable
          });
        });
      });

      return fields;
    }`;

  const newCollect = `${SHARED_SIG_HELPERS}
    function collectStudentLiveMirrorFields() {
      const docs = typeof getAccessibleLessonDocs === 'function' ? getAccessibleLessonDocs() : [];
      const rootDoc = studentFrame?.contentDocument || (studentFrame?.contentWindow && studentFrame.contentWindow.document);
      const fields = [];

      docs.forEach((doc, docIdx) => {
        if (!doc) return;
        const isInnerViewer = Boolean(rootDoc && doc !== rootDoc);
        const visibleEls = Array.from(doc.querySelectorAll('input, textarea, select')).filter(isVisibleMirrorControl);

        visibleEls.forEach((el, visIdx) => {
          const tagName = (el.tagName || '').toLowerCase();
          const type = (el.type || tagName).toLowerCase();
          const isEditable = Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
          const sig = buildMirrorFieldSignature(el, visibleEls);

          fields.push({
            docIdx,
            isInnerViewer,
            visIdx,
            idx: visIdx,
            formIndex: visIdx,
            sig,
            id: el.id || null,
            name: el.name || null,
            tagName,
            type,
            value: isEditable ? (el.textContent || '') : (el.value !== undefined ? el.value : ''),
            checked: (type === 'checkbox' || type === 'radio') ? Boolean(el.checked) : undefined,
            selectedIndex: tagName === 'select' ? el.selectedIndex : undefined,
            isEditable
          });
        });
      });

      return fields;
    }`;

  content = replaceExact(content, oldCollect, newCollect, 'student collectStudentLiveMirrorFields visible + sig', filename);

  // 1B. Update sendStudentLiveMirrorSnapshot loop to also use visible controls + sig
  const oldSnap = `          const formEls = Array.from(doc.querySelectorAll('input, textarea, select'));

          formEls.forEach((el, idx) => {
            const tagName = (el.tagName || '').toLowerCase();
            const type = (el.type || tagName).toLowerCase();
            if (type === 'hidden' || type === 'submit' || type === 'button' || type === 'reset') return;
            const isEditable = Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
            const sameTagEls = Array.from(doc.querySelectorAll(tagName));

            fields.push({
              docIdx,
              isInnerViewer,
              elIndex: allEls.indexOf(el),
              idx, // índice global en querySelectorAll('input, textarea, select')
              formIndex: idx,
              tagIndex: sameTagEls.indexOf(el),
              id: el.id || null,
              name: el.name || null,
              tagName,
              type,
              value: isEditable ? (el.textContent || '') : (el.value !== undefined ? el.value : ''),
              checked: (type === 'checkbox' || type === 'radio') ? Boolean(el.checked) : undefined,
              selectedIndex: tagName === 'select' ? el.selectedIndex : undefined,
              isEditable
            });
          });`;

  const newSnap = `          const visibleEls = Array.from(doc.querySelectorAll('input, textarea, select')).filter(isVisibleMirrorControl);

          visibleEls.forEach((el, visIdx) => {
            const tagName = (el.tagName || '').toLowerCase();
            const type = (el.type || tagName).toLowerCase();
            const isEditable = Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
            const sameTagEls = Array.from(doc.querySelectorAll(tagName));
            const sig = buildMirrorFieldSignature(el, visibleEls);

            fields.push({
              docIdx,
              isInnerViewer,
              elIndex: allEls.indexOf(el),
              visIdx,
              idx: visIdx,
              formIndex: visIdx,
              sig,
              tagIndex: sameTagEls.indexOf(el),
              id: el.id || null,
              name: el.name || null,
              tagName,
              type,
              value: isEditable ? (el.textContent || '') : (el.value !== undefined ? el.value : ''),
              checked: (type === 'checkbox' || type === 'radio') ? Boolean(el.checked) : undefined,
              selectedIndex: tagName === 'select' ? el.selectedIndex : undefined,
              isEditable
            });
          });`;

  content = replaceExact(content, oldSnap, newSnap, 'student sendStudentLiveMirrorSnapshot visible + sig', filename);

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// 2. PATCH host.html
// ============================================================================
function patchHostHtml() {
  const filename = 'host.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  const oldApply = `    function applyAllFieldsToHostMirror(docs, fields) {
      if (!Array.isArray(fields) || fields.length === 0) return;
      window.__isApplyingStudentMirror = true;
      try {
        const byDoc = {};
        fields.forEach(f => {
          const dIdx = f.docIdx || 0;
          if (!byDoc[dIdx]) byDoc[dIdx] = [];
          byDoc[dIdx].push(f);
        });

        docs.forEach((doc, docIdx) => {
          if (!doc) return;
          const docFields = byDoc[docIdx] || (docIdx === 0 ? byDoc[0] : null);
          if (!docFields) return;
          const formEls = Array.from(doc.querySelectorAll('input, textarea, select'));

          docFields.forEach(item => {
            let el = null;
            if (typeof item.idx === 'number' && formEls[item.idx]) {
              el = formEls[item.idx];
            } else if (typeof item.formIndex === 'number' && formEls[item.formIndex]) {
              el = formEls[item.formIndex];
            } else if (item.id) {
              try { el = doc.getElementById(item.id) || doc.querySelector('#' + CSS.escape(item.id)); } catch (e) {}
            } else if (item.name) {
              try { el = doc.querySelector(\`[name="\${CSS.escape(item.name)}"]\`); } catch (e) {}
            }

            if (!el) return;

            const tag = (el.tagName || '').toLowerCase();
            const type = (el.type || item.type || tag).toLowerCase();
            const isEditable = Boolean(item.isEditable || el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');

            if (type === 'checkbox' || type === 'radio') {
              if (typeof item.checked === 'boolean') {
                el.checked = item.checked;
              }
            } else if (tag === 'select') {
              if (item.value !== undefined) el.value = item.value;
              if (typeof item.selectedIndex === 'number' && item.selectedIndex >= 0) {
                el.selectedIndex = item.selectedIndex;
              }
            } else if (isEditable) {
              if (item.value !== undefined) el.textContent = item.value;
            } else if (item.value !== undefined) {
              el.value = item.value;
            }

            try {
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (e) {}
          });
        });
      } catch (err) {
        console.warn('[HostMirror] Error aplicando campos sincronizados:', err);
      } finally {
        setTimeout(() => { window.__isApplyingStudentMirror = false; }, 40);
      }
    }`;

  const newApply = `${SHARED_SIG_HELPERS}
    function applyAllFieldsToHostMirror(docs, fields) {
      if (!Array.isArray(fields) || fields.length === 0) return;
      window.__isApplyingStudentMirror = true;
      try {
        const byDoc = {};
        fields.forEach(f => {
          const dIdx = f.docIdx || 0;
          if (!byDoc[dIdx]) byDoc[dIdx] = [];
          byDoc[dIdx].push(f);
        });

        docs.forEach((doc, docIdx) => {
          if (!doc) return;
          const docFields = byDoc[docIdx] || (docIdx === 0 ? byDoc[0] : null);
          if (!docFields) return;

          const visibleEls = Array.from(doc.querySelectorAll('input, textarea, select')).filter(isVisibleMirrorControl);
          const bySig = new Map();
          visibleEls.forEach(el => {
            const sig = buildMirrorFieldSignature(el, visibleEls);
            if (sig) {
              if (!bySig.has(sig)) bySig.set(sig, []);
              bySig.get(sig).push(el);
            }
          });
          const usedEls = new Set();

          docFields.forEach(item => {
            let el = null;

            // 1. Emparejar primero por id o name exacto
            if (item.id) {
              try {
                const byId = doc.getElementById(item.id) || doc.querySelector('#' + CSS.escape(item.id));
                if (byId && isVisibleMirrorControl(byId) && !usedEls.has(byId)) {
                  el = byId;
                }
              } catch (e) {}
            }
            if (!el && item.name) {
              try {
                const byName = Array.from(doc.querySelectorAll(\`[name="\${CSS.escape(item.name)}"]\`)).filter(isVisibleMirrorControl);
                if (byName.length === 1 && !usedEls.has(byName[0])) {
                  el = byName[0];
                } else if (byName.length > 1) {
                  const exactRadio = byName.find(c => !usedEls.has(c) && item.value !== undefined && c.value === item.value);
                  el = exactRadio || byName.find(c => !usedEls.has(c)) || null;
                }
              } catch (e) {}
            }

            // 2. Emparejar segundo por huella estructural (oración + localIdx)
            if (!el && item.sig && bySig.has(item.sig)) {
              const candidates = bySig.get(item.sig);
              el = candidates.find(c => !usedEls.has(c)) || candidates[0] || null;
            }

            // 3. Respaldo final por índice visible visIdx
            if (!el) {
              const vIdx = typeof item.visIdx === 'number' ? item.visIdx : item.idx;
              if (typeof vIdx === 'number' && visibleEls[vIdx] && !usedEls.has(visibleEls[vIdx])) {
                el = visibleEls[vIdx];
              }
            }

            if (!el) return;
            usedEls.add(el);

            const tag = (el.tagName || '').toLowerCase();
            const type = (el.type || item.type || tag).toLowerCase();
            const isEditable = Boolean(item.isEditable || el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');

            if (type === 'checkbox' || type === 'radio') {
              if (typeof item.checked === 'boolean') {
                el.checked = item.checked;
              }
            } else if (tag === 'select') {
              if (item.value !== undefined) el.value = item.value;
              if (typeof item.selectedIndex === 'number' && item.selectedIndex >= 0) {
                el.selectedIndex = item.selectedIndex;
              }
            } else if (isEditable) {
              if (item.value !== undefined) el.textContent = item.value;
            } else if (item.value !== undefined) {
              el.value = item.value;
            }

            try {
              el.dispatchEvent(new Event('input', { bubbles: true }));
              el.dispatchEvent(new Event('change', { bubbles: true }));
            } catch (e) {}
          });
        });
      } catch (err) {
        console.warn('[HostMirror] Error aplicando campos sincronizados:', err);
      } finally {
        setTimeout(() => { window.__isApplyingStudentMirror = false; }, 40);
      }
    }`;

  content = replaceExact(content, oldApply, newApply, 'host applyAllFieldsToHostMirror visible + sig alignment', filename);

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

patchStudentHtml();
patchHostHtml();

// Sync student.html byte-for-byte to ELT LIVE WEB\student.html and ELT LIVE WEB\index.html
const srcStudent = path.join(ROOT, 'student.html');
const webStudent = path.join(ROOT, 'ELT LIVE WEB', 'student.html');
const webIndex = path.join(ROOT, 'ELT LIVE WEB', 'index.html');

fs.copyFileSync(srcStudent, webStudent);
fs.copyFileSync(srcStudent, webIndex);

const hHost = sha256(path.join(ROOT, 'host.html'));
const h1 = sha256(srcStudent);
const h2 = sha256(webStudent);
const h3 = sha256(webIndex);

console.log('\n--- SHA-256 Parity Check ---');
console.log(`host.html                : ${hHost}`);
console.log(`student.html             : ${h1}`);
console.log(`ELT LIVE WEB\\student.html: ${h2}`);
console.log(`ELT LIVE WEB\\index.html  : ${h3}`);

if (h1 !== h2 || h1 !== h3) {
  throw new Error('SHA-256 mismatch across student copies!');
}
console.log('[OK] 100% SHA-256 parity verified across student.html and web copies.');
