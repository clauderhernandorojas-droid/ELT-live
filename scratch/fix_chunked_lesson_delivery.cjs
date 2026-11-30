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

const STRIP_LITERAL_NEWLINES_HELPER = `
    function stripStrayLiteralNewlinesFromHtml(html) {
      if (!html || typeof html !== 'string') return html || '';
      try {
        // Preservar intactos bloques <script> y <style>; limpiar solo literal "\\n" suelto en nodos de texto HTML
        const parts = html.split(/(<script\\b[^>]*>[\\s\\S]*?<\\/script>|<style\\b[^>]*>[\\s\\S]*?<\\/style>)/gi);
        for (let i = 0; i < parts.length; i++) {
          if (i % 2 === 1) continue; // dentro de <script> o <style>
          let seg = parts[i];
          if (seg.includes('\\\\n')) {
            // Limpiar "\\n" literal ubicado en texto entre etiquetas (> ... <) o al inicio del documento
            seg = seg.replace(/(^|>)([^<]+)/g, (m, prefix, text) => {
              if (!text.includes('\\\\n')) return m;
              return prefix + text.replace(/\\\\n/g, '');
            });
            parts[i] = seg;
          }
        }
        return parts.join('');
      } catch (e) {
        return html;
      }
    }
`;

// ============================================================================
// 1. PATCH host.html (Chunked broadcastDeckToStudents + pre-render \n cleanup)
// ============================================================================
function patchHostHtml() {
  const filename = 'host.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 3A (host): Strip stray literal \n before doc.write in injectIntoHost
  content = replaceExact(
    content,
`    function injectIntoHost(html) {
      if (hostFrame) hostFrame.remove();
      hostFrame = document.createElement('iframe');
      hostFrame.id = 'hostFrame';
      hostFrame.className = 'w-full h-full border-0 bg-white';
      hostFrameContainer.insertBefore(hostFrame, emptyNotice);

      const safeHtml = (html || '').replace(/(<iframe\\b[^>]*?)\\s+sandbox\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, '$1');`,
`${STRIP_LITERAL_NEWLINES_HELPER}
    function injectIntoHost(html) {
      if (hostFrame) hostFrame.remove();
      hostFrame = document.createElement('iframe');
      hostFrame.id = 'hostFrame';
      hostFrame.className = 'w-full h-full border-0 bg-white';
      hostFrameContainer.insertBefore(hostFrame, emptyNotice);

      const cleanedHtml = stripStrayLiteralNewlinesFromHtml(html || '');
      const safeHtml = cleanedHtml.replace(/(<iframe\\b[^>]*?)\\s+sandbox\\s*=\\s*(?:"[^"]*"|'[^']*'|[^\\s>]+)/gi, '$1');`,
    'host injectIntoHost stripStrayLiteralNewlinesFromHtml',
    filename
  );

  // Fix 1A (host): Chunked LOAD_LESSON_CHUNK broadcast when > 36000 chars
  content = replaceExact(
    content,
`    function broadcastDeckToStudents() {
      if (!roomChannel || !rawLessonHTML) return;
      roomChannel.send({
        type: 'broadcast',
        event: 'LOAD_LESSON',
        payload: { lessonId: lessonId, html: rawLessonHTML, targetSlide: currentSlide, teacherGuidedMode: isTeacherGuidedMode }
      });
    }`,
`    let _deckBroadcastSeq = 0;
    async function broadcastDeckToStudents() {
      if (!roomChannel || !rawLessonHTML) return;
      const CHUNK_SIZE = 36000;
      const htmlToSend = rawLessonHTML;
      const targetLessonId = lessonId;
      const targetSlideNow = currentSlide;
      const guidedNow = isTeacherGuidedMode;

      if (htmlToSend.length <= CHUNK_SIZE) {
        try {
          await roomChannel.send({
            type: 'broadcast',
            event: 'LOAD_LESSON',
            payload: { lessonId: targetLessonId, html: htmlToSend, targetSlide: targetSlideNow, teacherGuidedMode: guidedNow }
          });
        } catch (e) {}
        return;
      }

      const mySeq = ++_deckBroadcastSeq;
      const total = Math.ceil(htmlToSend.length / CHUNK_SIZE);
      const transferId = 'deck_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      console.log(\`[ELT Live] Enviando lección fragmentada (\${htmlToSend.length} chars en \${total} bloques de \${CHUNK_SIZE})...\`);

      for (let index = 0; index < total; index++) {
        if (!roomChannel || mySeq !== _deckBroadcastSeq) return;
        const chunk = htmlToSend.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE);
        try {
          await roomChannel.send({
            type: 'broadcast',
            event: 'LOAD_LESSON_CHUNK',
            payload: {
              transferId,
              lessonId: targetLessonId,
              index,
              total,
              chunk,
              targetSlide: targetSlideNow,
              teacherGuidedMode: guidedNow
            }
          });
        } catch (e) {
          console.warn('[ELT Live] Error enviando fragmento ' + index + '/' + total + ':', e);
        }
        if (index < total - 1) {
          await new Promise(r => setTimeout(r, 15));
        }
      }
    }`,
    'host broadcastDeckToStudents chunked transfer',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

// ============================================================================
// 2. PATCH student.html (Chunked receiver + sync visibility before doc.write + \n cleanup)
// ============================================================================
function patchStudentHtml() {
  const filename = 'student.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // Fix 3B (student): Add stripStrayLiteralNewlinesFromHtml & use in __eltTransformSrcdoc and prepareStudentHTMLContent
  content = replaceExact(
    content,
`    // Transforma el srcdoc de cualquier sub-iframe para inyectar el puente de analíticas
    window.__eltTransformSrcdoc = function(rawSlideHtml) {
      if (!rawSlideHtml || typeof rawSlideHtml !== 'string') return rawSlideHtml;
      const bridgeTag = \`<script>(\${innerSlideBridgeFn.toString()})();<\\/script>\`;
      if (rawSlideHtml.includes('</body>')) {
        return rawSlideHtml.replace('</body>', \`\${bridgeTag}</body>\`);
      }
      return rawSlideHtml + bridgeTag;
    };`,
`${STRIP_LITERAL_NEWLINES_HELPER}
    // Transforma el srcdoc de cualquier sub-iframe para inyectar el puente de analíticas
    window.__eltTransformSrcdoc = function(rawSlideHtml) {
      if (!rawSlideHtml || typeof rawSlideHtml !== 'string') return rawSlideHtml;
      const cleaned = stripStrayLiteralNewlinesFromHtml(rawSlideHtml);
      const bridgeTag = \`<script>(\${innerSlideBridgeFn.toString()})();<\\/script>\`;
      if (cleaned.includes('</body>')) {
        return cleaned.replace('</body>', \`\${bridgeTag}</body>\`);
      }
      return cleaned + bridgeTag;
    };`,
    'student __eltTransformSrcdoc strip stray \\n',
    filename
  );

  content = replaceExact(
    content,
`    function prepareStudentHTMLContent(rawHtml) {
      if (!rawHtml) return '';
      // Eliminar atributo sandbox de los iframes internos para permitir acceso al DOM y ejecución limpia
      let prepared = rawHtml.replace(/\\ssandbox\\s*=\\s*(?:"[^"]*"|'[^']*')/gi, '');`,
`    function prepareStudentHTMLContent(rawHtml) {
      if (!rawHtml) return '';
      // Eliminar literal "\\n" suelto y atributo sandbox de los iframes internos
      let prepared = stripStrayLiteralNewlinesFromHtml(rawHtml).replace(/\\ssandbox\\s*=\\s*(?:"[^"]*"|'[^']*')/gi, '');`,
    'student prepareStudentHTMLContent strip stray \\n',
    filename
  );

  // Fix 2 (student): Force #studentFrameContainer & #studentFrame visible synchronously BEFORE doc.write()
  content = replaceExact(
    content,
`      currentLoadedLessonId = lessonId || Date.now().toString();
      hasLoadedLesson = true;
      window.hasLoadedLesson = true;
      latestPostMessageAnswers = [];
      waitingCover.classList.add('hidden');
      if (typeof syncVideoGalleryMode === 'function') syncVideoGalleryMode();

      if (studentFrame) studentFrame.remove();
      studentFrame = document.createElement('iframe');
      studentFrame.id = 'studentFrame';
      studentFrame.className = 'w-full h-full flex-1 block border-0 bg-white';
      studentFrameContainer.insertBefore(studentFrame, waitingCover);`,
`      currentLoadedLessonId = lessonId || Date.now().toString();
      hasLoadedLesson = true;
      window.hasLoadedLesson = true;
      latestPostMessageAnswers = [];

      // Forzar visibilidad SÍNCRONA antes de doc.open()/doc.write() para evitar inicialización en 0x0
      if (waitingCover) {
        waitingCover.classList.add('hidden');
        waitingCover.style.setProperty('display', 'none', 'important');
      }
      if (studentFrameContainer) {
        studentFrameContainer.classList.remove('hidden');
        studentFrameContainer.style.removeProperty('display');
        studentFrameContainer.style.display = 'flex';
      }
      const _stripSync = document.getElementById('webrtcVideoStrip');
      if (_stripSync) {
        _stripSync.classList.remove('gallery-mode', 'gallery-count-1', 'gallery-count-2', 'gallery-count-3', 'gallery-count-4', 'gallery-count-many');
      }
      const _wsColSync = document.getElementById('leftWorkspaceColumn');
      if (_wsColSync) {
        _wsColSync.classList.remove('bg-[#0a0c10]');
        _wsColSync.classList.add('bg-white');
        _wsColSync.style.removeProperty('background-color');
      }

      if (studentFrame) studentFrame.remove();
      studentFrame = document.createElement('iframe');
      studentFrame.id = 'studentFrame';
      studentFrame.className = 'w-full h-full flex-1 block border-0 bg-white';
      studentFrame.style.display = 'block';
      studentFrameContainer.insertBefore(studentFrame, waitingCover);
      if (typeof syncVideoGalleryMode === 'function') syncVideoGalleryMode();`,
    'student loadLessonIntoStudent synchronous container visibility before doc.write',
    filename
  );

  // Fix 1B (student): Add LOAD_LESSON_CHUNK reassembly receiver
  content = replaceExact(
    content,
`      myChannel.on('broadcast', { event: 'LOAD_LESSON' }, ({ payload }) => {
        if (!isAdmittedToClass) return;
        loadLessonIntoStudent(payload.lessonId, payload.html, payload.targetSlide);
        if (typeof payload?.teacherGuidedMode === 'boolean') {
          applyTeacherGuidedModeUI(payload.teacherGuidedMode);
        }
      });`,
`      myChannel.on('broadcast', { event: 'LOAD_LESSON' }, ({ payload }) => {
        if (!isAdmittedToClass || !payload) return;
        loadLessonIntoStudent(payload.lessonId, payload.html, payload.targetSlide);
        if (typeof payload?.teacherGuidedMode === 'boolean') {
          applyTeacherGuidedModeUI(payload.teacherGuidedMode);
        }
      });

      const incomingLessonChunks = new Map();
      myChannel.on('broadcast', { event: 'LOAD_LESSON_CHUNK' }, ({ payload }) => {
        if (!isAdmittedToClass || !payload || !payload.transferId) return;
        if (payload.lessonId && currentLoadedLessonId === payload.lessonId) {
          if (typeof payload.targetSlide === 'number') syncStudentToSlide(payload.targetSlide);
          return;
        }
        const total = Number(payload.total) || 0;
        const index = Number(payload.index);
        if (total <= 0 || !Number.isInteger(index) || index < 0 || index >= total) return;

        let entry = incomingLessonChunks.get(payload.transferId);
        if (!entry) {
          // Limpiar transferencias previas incompletas de más de 20 s
          const nowTs = Date.now();
          for (const [k, v] of incomingLessonChunks.entries()) {
            if (nowTs - v.createdAt > 20000) incomingLessonChunks.delete(k);
          }
          entry = {
            lessonId: payload.lessonId,
            targetSlide: payload.targetSlide || 1,
            teacherGuidedMode: payload.teacherGuidedMode,
            total,
            chunks: new Array(total),
            receivedCount: 0,
            createdAt: nowTs
          };
          incomingLessonChunks.set(payload.transferId, entry);
        }
        if (entry.chunks[index] === undefined) {
          entry.chunks[index] = String(payload.chunk || '');
          entry.receivedCount++;
        }
        if (entry.receivedCount === entry.total) {
          const fullHtml = entry.chunks.join('');
          incomingLessonChunks.delete(payload.transferId);
          console.log(\`[ELT Live] Lección fragmentada reconstruida (\${fullHtml.length} chars, \${entry.total} bloques).\`);
          loadLessonIntoStudent(entry.lessonId, fullHtml, entry.targetSlide);
          if (typeof entry.teacherGuidedMode === 'boolean') {
            applyTeacherGuidedModeUI(entry.teacherGuidedMode);
          }
        }
      });`,
    'student LOAD_LESSON_CHUNK receiver',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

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
