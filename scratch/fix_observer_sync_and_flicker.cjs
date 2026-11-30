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

// ============================================================================
// 1. PATCH host.html
// ============================================================================
function patchHostHtml() {
  const filename = 'host.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  if (content.includes('applyAllFieldsToHostMirror') && content.includes('data-role="observe-text"')) {
    console.log(`[SKIP] ${filename} already has flicker-free dashboard and applyAllFieldsToHostMirror`);
    return;
  }

  // 1A. Replace renderStudentsDashboard to eliminate flicker and lost clicks
  const idxStart = content.indexOf('    function renderStudentsDashboard() {');
  const idxEnd = content.indexOf('    setInterval(renderStudentsDashboard, 1000);', idxStart);
  if (idxStart === -1 || idxEnd === -1) {
    throw new Error('Could not locate renderStudentsDashboard in host.html');
  }
  const oldRenderDashboard = content.slice(idxStart, idxEnd);

  const newRenderDashboard = `    function renderStudentsDashboard() {
      const container = document.getElementById('studentsGrid');
      const countBadge = document.getElementById('studentCount');
      if (!container) return;

      const names = Object.keys(studentsState);
      if (countBadge) countBadge.textContent = names.length + " Alumnos";

      if (names.length === 0) {
        container.innerHTML = '<p class="text-xs text-slate-500 text-center py-8">Esperando que los alumnos ingresen con el PIN...</p>';
        return;
      }

      // Quitar mensaje de espera si ya hay alumnos
      const emptyMsg = container.querySelector('p.text-slate-500');
      if (emptyMsg) emptyMsg.remove();

      // Delegación de clic en contenedor padre (resuelve clics al primer toque y evita fugas)
      if (!container.__clickDelegated) {
        container.__clickDelegated = true;
        container.addEventListener('click', (e) => {
          const obsBtn = e.target.closest('[data-action="observe"]');
          if (obsBtn) {
            e.stopPropagation();
            const sName = obsBtn.getAttribute('data-student-name');
            const sId = obsBtn.getAttribute('data-student-id');
            if (sName && typeof window.toggleObserveStudent === 'function') {
              window.toggleObserveStudent(sName, sId);
            }
            return;
          }
          const kickBtn = e.target.closest('[data-action="kick"]');
          if (kickBtn) {
            e.stopPropagation();
            const sName = kickBtn.getAttribute('data-student-name');
            if (sName && typeof window.kickStudent === 'function') {
              window.kickStudent(sName);
            }
            return;
          }
          const card = e.target.closest('[data-student-card]');
          if (card) {
            const sName = card.getAttribute('data-student-name');
            if (sName && typeof toggleStudentView === 'function') {
              toggleStudentView(sName);
            }
          }
        });
      }

      // Mantener orden estable por studentId para evitar saltos visuales
      const sortedNames = names.slice().sort((a, b) => {
        const idA = String(studentsState[a]?.studentId || a);
        const idB = String(studentsState[b]?.studentId || b);
        return idA.localeCompare(idB);
      });

      // Eliminar tarjetas de alumnos desconectados
      const currentCards = container.querySelectorAll('[data-student-card]');
      currentCards.forEach(c => {
        const cName = c.getAttribute('data-student-name');
        if (!studentsState[cName]) c.remove();
      });

      sortedNames.forEach((name, orderIndex) => {
        const st = studentsState[name];
        if (!st) return;
        const studentId = String(st.studentId || name);

        const isCurrentSlide = (st.slide === currentSlide);
        const slideBadgeHtml = isCurrentSlide 
          ? \`<span class="bg-emerald-950 text-emerald-400 border border-emerald-800 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">Diapositiva \${st.slide}</span>\`
          : \`<span class="bg-amber-950 text-amber-400 border border-amber-800 text-[9px] px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">Diapositiva \${st.slide || '?'}</span>\`;
        
        let activityStatusHtml = \`<p class="text-[10px] text-slate-400 mt-0.5 truncate">Estado: Conectado</p>\`;
        if (st.isReconnecting) {
          activityStatusHtml = \`<p class="text-[10px] text-amber-400 font-bold mt-0.5 animate-pulse truncate">Reconectando (señal débil)...</p>\`;
        } else if (st.lastActivityTime) {
           const secondsAgo = Math.floor((Date.now() - st.lastActivityTime) / 1000);
           if (secondsAgo < 6) activityStatusHtml = \`<p class="text-[10px] text-indigo-400 mt-0.5 font-medium truncate">Actualizando ahora...</p>\`;
           else activityStatusHtml = \`<p class="text-[10px] text-slate-400 mt-0.5 truncate">Última acción hace \${secondsAgo}s</p>\`;
        }

        const isExpanded = expandedStudent === name;
        const toggleIcon = isExpanded ? '▲' : '▼';
        const detailsHTML = isExpanded ? generateStudentInputsHTML(st) : '';
        
        const activeAnswers = getActiveSlideAnswers(st);
        const officialScore = (st.officialScoreHistory && st.officialScoreHistory[currentSlide]) || null;
        const totalAnswers = (officialScore && officialScore.total > 0) ? officialScore.total : activeAnswers.length;
        const filledAnswers = activeAnswers.filter(a => a.value !== '' && !a.value.includes('--')).length;
        const scrapedCorrect = activeAnswers.filter(a => a.status === 'correct').length;
        const scrapedIncorrect = activeAnswers.filter(a => a.status === 'incorrect').length;
        const gradedCount = officialScore ? officialScore.total : (scrapedCorrect + scrapedIncorrect);
        const correctCount = officialScore ? officialScore.score : scrapedCorrect;
        const incorrectCount = officialScore ? Math.max(0, officialScore.total - officialScore.score) : scrapedIncorrect;

        let scoreSummaryHTML = '';
        if (totalAnswers > 0) {
          if (gradedCount > 0) {
            const isPassing = correctCount >= incorrectCount && correctCount > 0;
            const dotColor = isPassing ? 'bg-emerald-400' : 'bg-rose-500';
            const badgeStyle = isPassing
              ? 'bg-emerald-950/80 text-emerald-300 border-emerald-800'
              : 'bg-rose-950/80 text-rose-300 border-rose-800';

            scoreSummaryHTML = \`
              <div class="mt-2 flex items-center justify-between">
                <span class="inline-flex items-center gap-1.5 text-[10px] font-bold px-2 py-0.5 rounded-md border \${badgeStyle}">
                  <span class="w-2 h-2 rounded-full \${dotColor}"></span>
                  \${correctCount} / \${totalAnswers} correctas
                </span>
                <span class="text-[9px] text-slate-400">\${isExpanded ? 'Ocultar detalle' : 'Clic para ver'}</span>
              </div>
            \`;
          } else {
            scoreSummaryHTML = \`
              <p class="text-[9px] text-slate-400 mt-1.5">
                \${filledAnswers}/\${totalAnswers} respuestas en progreso. \${isExpanded ? 'Ocultar detalle' : 'Clic para ver.'}
              </p>
            \`;
          }
        }

        const isObservingThis = Boolean(
          (observedStudentName && String(observedStudentName).trim().toLowerCase() === String(name).trim().toLowerCase()) ||
          (observedStudentId && st.studentId && observedStudentId === st.studentId)
        );

        const safeNameAttr = String(name).replace(/"/g, '&quot;');
        const safeIdAttr = String(studentId).replace(/"/g, '&quot;');
        const observeBtnClass = isObservingThis
          ? 'bg-cyan-500/20 text-cyan-300 border-cyan-400/80 ring-1 ring-cyan-400/50 shadow-xs'
          : 'bg-slate-800/90 hover:bg-cyan-950/70 text-slate-300 hover:text-cyan-300 border-slate-700';

        const cardBorderClass = isObservingThis
          ? 'border-cyan-500/70 bg-slate-800/90 ring-1 ring-cyan-500/30'
          : (isExpanded ? 'border-indigo-600/50 bg-slate-800' : 'border-slate-800 bg-slate-900');

        let cardEl = container.querySelector(\`[data-student-id="\${CSS.escape(studentId)}"]\`) ||
                     container.querySelector(\`[data-student-name="\${CSS.escape(name)}"]\`);

        if (!cardEl) {
          cardEl = document.createElement('div');
          cardEl.setAttribute('data-student-card', '1');
          cardEl.setAttribute('data-student-id', studentId);
          cardEl.setAttribute('data-student-name', name);
          cardEl.className = \`rounded-xl border \${cardBorderClass} p-3 shadow-sm transition-colors cursor-pointer hover:bg-slate-800\`;
          cardEl.innerHTML = \`
            <div class="flex items-start justify-between">
              <div class="w-full">
                <div class="flex items-center justify-between mb-1 gap-1">
                  <div class="flex items-center gap-2 min-w-0">
                    <p class="text-xs font-bold text-white truncate" data-role="name">\${name}</p>
                    <span data-role="signal-dot" class="w-2 h-2 rounded-full \${isObservingThis ? 'bg-cyan-400 animate-ping' : 'bg-emerald-500 animate-pulse'} flex-shrink-0"></span>
                  </div>
                  <div class="flex items-center gap-1.5 flex-shrink-0">
                    <button type="button" data-action="observe" data-student-name="\${safeNameAttr}" data-student-id="\${safeIdAttr}" title="\${isObservingThis ? 'Dejar de observar pantalla del alumno' : 'Observar pantalla del alumno en vivo'}" class="text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer flex items-center gap-1 \${observeBtnClass}">
                      <span>👁️</span>
                      <span data-role="observe-text">\${isObservingThis ? 'Observando' : 'Observar'}</span>
                    </button>
                    <button type="button" data-action="kick" data-student-name="\${safeNameAttr}" title="Expulsar de la clase" class="text-slate-400 hover:text-rose-400 p-1 rounded hover:bg-rose-500/10 transition-colors">
                      <i class="fa-solid fa-user-xmark text-xs"></i>
                    </button>
                    <span data-role="toggle-icon" class="text-slate-500 text-[10px]">\${toggleIcon}</span>
                  </div>
                </div>
                <div class="flex items-center justify-between">
                   <div data-role="activity-status">\${activityStatusHtml}</div>
                   <div data-role="slide-badge">\${slideBadgeHtml}</div>
                </div>
                <div data-role="score-summary">\${scoreSummaryHTML}</div>
              </div>
            </div>
            <div data-role="details-wrapper" data-is-expanded="\${isExpanded ? '1' : '0'}">\${detailsHTML}</div>
          \`;
          container.appendChild(cardEl);
        } else {
          // Actualización quirúrgica sobre el nodo existente (sin parpadeo ni pérdida de foco/clic)
          cardEl.setAttribute('data-student-id', studentId);
          cardEl.setAttribute('data-student-name', name);
          cardEl.className = \`rounded-xl border \${cardBorderClass} p-3 shadow-sm transition-colors cursor-pointer hover:bg-slate-800\`;

          const dot = cardEl.querySelector('[data-role="signal-dot"]');
          if (dot) dot.className = \`w-2 h-2 rounded-full \${isObservingThis ? 'bg-cyan-400 animate-ping' : 'bg-emerald-500 animate-pulse'} flex-shrink-0\`;

          const obsBtn = cardEl.querySelector('[data-action="observe"]');
          if (obsBtn) {
            obsBtn.setAttribute('data-student-name', safeNameAttr);
            obsBtn.setAttribute('data-student-id', safeIdAttr);
            obsBtn.className = \`text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer flex items-center gap-1 \${observeBtnClass}\`;
            obsBtn.title = isObservingThis ? 'Dejar de observar pantalla del alumno' : 'Observar pantalla del alumno en vivo';
            const obsText = obsBtn.querySelector('[data-role="observe-text"]');
            if (obsText) obsText.textContent = isObservingThis ? 'Observando' : 'Observar';
          }

          const icon = cardEl.querySelector('[data-role="toggle-icon"]');
          if (icon && icon.textContent !== toggleIcon) icon.textContent = toggleIcon;

          const actEl = cardEl.querySelector('[data-role="activity-status"]');
          if (actEl && actEl.innerHTML !== activityStatusHtml) actEl.innerHTML = activityStatusHtml;

          const slideEl = cardEl.querySelector('[data-role="slide-badge"]');
          if (slideEl && slideEl.innerHTML !== slideBadgeHtml) slideEl.innerHTML = slideBadgeHtml;

          const scoreEl = cardEl.querySelector('[data-role="score-summary"]');
          if (scoreEl && scoreEl.innerHTML !== scoreSummaryHTML) scoreEl.innerHTML = scoreSummaryHTML;

          const detailsWrap = cardEl.querySelector('[data-role="details-wrapper"]');
          if (detailsWrap) {
            const curExp = detailsWrap.getAttribute('data-is-expanded') === '1';
            if (curExp !== isExpanded || isExpanded) {
              detailsWrap.setAttribute('data-is-expanded', isExpanded ? '1' : '0');
              detailsWrap.innerHTML = detailsHTML;
            }
          }
        }
      });
    }
`;

  content = replaceExact(
    content,
    oldRenderDashboard,
    newRenderDashboard,
    'host renderStudentsDashboard flicker-free update',
    filename
  );

  // 1B. Add applyAllFieldsToHostMirror function
  const applyAllFieldsCode = `    function applyAllFieldsToHostMirror(docs, fields) {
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
    }
`;

  content = replaceExact(
    content,
    `    function applySingleFieldToHostMirror(doc, item, shouldFlash = true) {`,
    `${applyAllFieldsCode}
    function applySingleFieldToHostMirror(doc, item, shouldFlash = true) {`,
    'host insert applyAllFieldsToHostMirror',
    filename
  );

  // 1C. Hook applyAllFieldsToHostMirror in kind === 'fields_sync' and kind === 'snapshot'
  content = replaceExact(
    content,
`      } else if (kind === 'field') {
        applySingleFieldToHostMirror(ctxInfo.targetDoc, data, true);`,
`      } else if (kind === 'fields_sync') {
        const docs = typeof getAccessibleHostLessonDocs === 'function' ? getAccessibleHostLessonDocs() : [ctxInfo.targetDoc];
        if (Array.isArray(data.fields)) {
          applyAllFieldsToHostMirror(docs, data.fields);
        }
      } else if (kind === 'field') {
        applySingleFieldToHostMirror(ctxInfo.targetDoc, data, true);`,
    'host apply fields_sync event',
    filename
  );

  content = replaceExact(
    content,
`        const docs = typeof getAccessibleHostLessonDocs === 'function' ? getAccessibleHostLessonDocs() : [ctxInfo.targetDoc];
        if (Array.isArray(data.fields)) {
          data.fields.forEach(f => {
            const targetD = (f.isInnerViewer && docs.length > 1) ? docs[docs.length - 1] : (docs[f.docIdx] || ctxInfo.targetDoc);
            applySingleFieldToHostMirror(targetD, f, true);
          });
        }`,
`        const docs = typeof getAccessibleHostLessonDocs === 'function' ? getAccessibleHostLessonDocs() : [ctxInfo.targetDoc];
        if (Array.isArray(data.fields)) {
          applyAllFieldsToHostMirror(docs, data.fields);
        }`,
    'host snapshot fields applyAllFieldsToHostMirror',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// 2. PATCH student.html
// ============================================================================
function patchStudentHtml() {
  const filename = 'student.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // 2A. Insert collectStudentLiveMirrorFields + triggerDebouncedFieldsSync (120ms debounce)
  if (!content.includes('collectStudentLiveMirrorFields')) {
    const fieldsCollectorHelper = `    function collectStudentLiveMirrorFields() {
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
    }

    let studentFieldsSyncDebounceTimer = null;
    function triggerDebouncedFieldsSync() {
      if (studentFieldsSyncDebounceTimer) clearTimeout(studentFieldsSyncDebounceTimer);
      studentFieldsSyncDebounceTimer = setTimeout(() => {
        studentFieldsSyncDebounceTimer = null;
        if (!myChannel || !isAdmittedToClass) return;
        const fields = collectStudentLiveMirrorFields();
        emitStudentLiveMirror('fields_sync', {
          slide: getStudentSlideNumber() || assignedSlide || 1,
          fields
        });
      }, 120);
    }
`;

    content = replaceExact(
      content,
`    function emitStudentLiveMirror(kind, data) {`,
`${fieldsCollectorHelper}
    function emitStudentLiveMirror(kind, data) {`,
      'student insert collectStudentLiveMirrorFields and triggerDebouncedFieldsSync',
      filename
    );
  }

  // 2B. Update onFieldEvent to listen to input, change, AND blur with 120ms debounce
  const idxFieldStart = content.indexOf('// 2. input y change sobre campos interactivos');
  const strFieldEnd = "targetDoc.addEventListener('change', onFieldEvent, true);";
  const idxFieldEnd = content.indexOf(strFieldEnd, idxFieldStart);
  if (idxFieldStart === -1 || idxFieldEnd === -1) {
    throw new Error('Could not find onFieldEvent in student.html');
  }
  const oldFieldListener = content.slice(idxFieldStart, idxFieldEnd + strFieldEnd.length);

  const newFieldListener = `// 2. input, change y blur sobre campos interactivos con debounce de 120ms para sincronización completa
      const onFieldEvent = (e) => {
        if (window.isSyntheticTeacherAction || !e.isTrusted) return;
        const el = e.target;
        if (!el || el.nodeType !== 1) return;
        const tagName = (el.tagName || '').toLowerCase();
        const isEditable = Boolean(el.isContentEditable || el.getAttribute?.('contenteditable') === 'true');
        if (tagName !== 'input' && tagName !== 'textarea' && tagName !== 'select' && !isEditable) return;

        triggerDebouncedFieldsSync();
      };
      targetDoc.addEventListener('input', onFieldEvent, true);
      targetDoc.addEventListener('change', onFieldEvent, true);
      targetDoc.addEventListener('blur', onFieldEvent, true);`;

  content = replaceExact(
    content,
    oldFieldListener,
    newFieldListener,
    'student onFieldEvent debounced sync on input change blur',
    filename
  );

  // 2C. Ensure sendStudentLiveMirrorSnapshot uses idx on all querySelectorAll('input, textarea, select')
  const strSnapStart = "const formEls = Array.from(doc.querySelectorAll('input, textarea, select, [contenteditable=\"true\"]'));";
  const strSnapEnd = "const optEls = doc.querySelectorAll(";
  const idxSnapStart = content.indexOf(strSnapStart);
  const idxSnapEnd = content.indexOf(strSnapEnd, idxSnapStart);
  if (idxSnapStart === -1 || idxSnapEnd === -1) {
    throw new Error('Could not find snapshot loop in student.html');
  }
  const oldSnapshotLoop = content.slice(idxSnapStart, idxSnapEnd);

  const newSnapshotLoop = `const formEls = Array.from(doc.querySelectorAll('input, textarea, select'));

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
          });

          `;

  content = replaceExact(
    content,
    oldSnapshotLoop,
    newSnapshotLoop,
    'student sendStudentLiveMirrorSnapshot idx mapping',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// Execute patches
patchHostHtml();
patchStudentHtml();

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
