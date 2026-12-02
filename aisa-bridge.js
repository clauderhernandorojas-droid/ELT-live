// ==================== PUENTE MANUAL OPCIONAL: IA SPEAKING ASSISTANT (AISA) ====================
(function initAisaHostBridge() {
  const AISA_BASE_URL = 'http://127.0.0.1:47821';
  const AISA_WS_URL = 'ws://127.0.0.1:47821/ws/bridge-audio';
  const AISA_VAD_RMS_THRESHOLD = 0.0065;
  const AISA_VAD_HANGOVER_MS = 1300;
  const AISA_CHUNK_MS = 1500;

  const aisaState = {
    active: false,
    sessionId: null,
    studentName: '',
    studentLevel: 'B1',
    durationMinutes: 10,
    endsAt: 0,
    segmentsSent: 0,
    studentsCatalog: [],
    ws: null,
    audioCtx: null,
    teacherRecorder: null,
    studentRecorder: null,
    vadInterval: null,
    countdownInterval: null,
    hardStopTimer: null,
    stopping: false
  };

  function showAisaToast(message, type) {
    if (typeof showToast === 'function') {
      try {
        showToast(message, type || 'info');
        return;
      } catch (e) {}
    }
    let el = document.getElementById('eltAisaToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'eltAisaToast';
      el.className = 'fixed bottom-16 right-4 z-[999999] max-w-sm px-3.5 py-2.5 rounded-xl border text-xs font-semibold shadow-2xl backdrop-blur-md transition-opacity duration-200';
      document.body.appendChild(el);
    }
    const isWarn = type === 'warning' || type === 'error';
    el.style.background = isWarn ? 'rgba(30, 27, 46, 0.96)' : 'rgba(15, 23, 42, 0.96)';
    el.style.borderColor = isWarn ? 'rgba(245, 158, 11, 0.65)' : 'rgba(99, 102, 241, 0.55)';
    el.style.color = isWarn ? '#fde68a' : '#e2e8f0';
    el.textContent = message;
    el.style.opacity = '1';
    el.style.display = 'block';
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
      el.style.opacity = '0';
      setTimeout(() => { el.style.display = 'none'; }, 220);
    }, 4200);
  }

  async function fetchAisaJson(path, options, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => {
      if (ctrl) try { ctrl.abort(); } catch (e) {}
    }, timeoutMs || 2000);
    try {
      const resp = await fetch(AISA_BASE_URL + path, Object.assign({}, options || {}, ctrl ? { signal: ctrl.signal } : {}));
      clearTimeout(timer);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      const text = await resp.text();
      return text ? JSON.parse(text) : {};
    } catch (err) {
      clearTimeout(timer);
      throw err;
    }
  }

  function formatMmSs(ms) {
    const totalSec = Math.max(0, Math.ceil(ms / 1000));
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const ss = String(totalSec % 60).padStart(2, '0');
    return mm + ':' + ss;
  }

  function updateAisaDurationPillsUI() {
    document.querySelectorAll('#aisaDurationPills .aisa-dur-pill').forEach(btn => {
      const mins = Number(btn.getAttribute('data-aisa-min'));
      const selected = mins === aisaState.durationMinutes;
      btn.className = selected
        ? 'aisa-dur-pill py-1 rounded-lg text-[11px] font-bold border border-indigo-500 bg-indigo-600/30 text-indigo-200 transition cursor-pointer'
        : 'aisa-dur-pill py-1 rounded-lg text-[11px] font-bold border border-slate-700 bg-[#0f131b] text-slate-300 hover:bg-slate-800 transition cursor-pointer';
    });
  }

  function updateAisaHeaderBtnUI() {
    const btn = document.getElementById('headerAisaBtn');
    const label = document.getElementById('headerAisaBtnLabel');
    if (!btn || !label) return;
    if (aisaState.active) {
      const rem = formatMmSs(aisaState.endsAt - Date.now());
      label.textContent = '🔴 AISA · ' + rem;
      btn.className = 'bg-rose-600/25 hover:bg-rose-600/40 text-rose-200 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-rose-500/80 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shadow-sm';
      const cdEl = document.getElementById('aisaActiveCountdown');
      if (cdEl) cdEl.textContent = rem;
    } else {
      label.textContent = '🎙️ AISA';
      btn.className = 'bg-slate-800/90 hover:bg-slate-700 text-slate-200 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-700 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap';
    }
  }

  function syncAisaPopoverViews() {
    const setupView = document.getElementById('aisaSetupView');
    const activeView = document.getElementById('aisaActiveView');
    if (setupView) setupView.classList.toggle('hidden', aisaState.active);
    if (activeView) activeView.classList.toggle('hidden', !aisaState.active);
    if (aisaState.active) {
      const stLabel = document.getElementById('aisaActiveStudentLabel');
      const lvBadge = document.getElementById('aisaActiveLevelBadge');
      if (stLabel) stLabel.textContent = aisaState.studentName || 'Alumno';
      if (lvBadge) lvBadge.textContent = aisaState.studentLevel || 'B1';
      updateAisaHeaderBtnUI();
    }
  }

  function populateAisaStudentsSelect(list) {
    const sel = document.getElementById('aisaStudentSelect');
    const newInput = document.getElementById('aisaNewStudentInput');
    const levelSel = document.getElementById('aisaLevelSelect');
    if (!sel) return;

    const normalized = [];
    const rawArr = Array.isArray(list) ? list : (Array.isArray(list?.students) ? list.students : []);
    rawArr.forEach(item => {
      if (typeof item === 'string') {
        normalized.push({ name: item.trim(), level: 'B1' });
      } else if (item && typeof item === 'object') {
        const nm = String(item.name || item.studentName || item.student_name || '').trim();
        const lv = String(item.level || item.studentLevel || item.cefrLevel || item.cefr_level || 'B1').toUpperCase();
        if (nm) normalized.push({ name: nm, level: ['A1','A2','B1','B2','C1','C2'].includes(lv) ? lv : 'B1' });
      }
    });
    aisaState.studentsCatalog = normalized;

    sel.innerHTML = '';
    normalized.forEach((st, idx) => {
      const opt = document.createElement('option');
      opt.value = String(idx);
      opt.textContent = st.name + ' (' + st.level + ')';
      sel.appendChild(opt);
    });
    const newOpt = document.createElement('option');
    newOpt.value = '__new__';
    newOpt.textContent = '+ Nuevo alumno...';
    sel.appendChild(newOpt);

    if (normalized.length > 0) {
      sel.value = '0';
      if (newInput) newInput.classList.add('hidden');
      if (levelSel) levelSel.value = normalized[0].level;
    } else {
      sel.value = '__new__';
      if (newInput) newInput.classList.remove('hidden');
    }
  }

  function getHostLocalAudioTrackForAisa() {
    try {
      if (typeof currentVideoMode !== 'undefined' && currentVideoMode === 'livekit') {
        if (window.__eltLkDf3Track && window.__eltLkDf3Track.readyState === 'live') {
          return window.__eltLkDf3Track;
        }
        if (typeof livekitRoom !== 'undefined' && livekitRoom && livekitRoom.localParticipant) {
          const pubs = livekitRoom.localParticipant.audioTrackPublications;
          if (pubs && typeof pubs.forEach === 'function') {
            let found = null;
            pubs.forEach(pub => {
              const mst = pub?.track?.mediaStreamTrack;
              if (!found && mst && mst.kind === 'audio' && mst.readyState === 'live') found = mst;
            });
            if (found) return found;
          }
        }
      }
      if (typeof p2pLocalStream !== 'undefined' && p2pLocalStream) {
        const t = p2pLocalStream.getAudioTracks().find(tr => tr.readyState === 'live');
        if (t) return t;
      }
      if (typeof originalMicTrack !== 'undefined' && originalMicTrack && originalMicTrack.readyState === 'live') {
        return originalMicTrack;
      }
    } catch (e) {}
    return null;
  }

  function getRemoteStudentAudioTracksForAisa() {
    const tracks = [];
    const seenIds = new Set();
    const addIfLive = (t) => {
      if (t && t.kind === 'audio' && t.readyState === 'live' && !seenIds.has(t.id)) {
        seenIds.add(t.id);
        tracks.push(t);
      }
    };
    try {
      if (typeof currentVideoMode !== 'undefined' && currentVideoMode === 'livekit' && typeof livekitRoom !== 'undefined' && livekitRoom && livekitRoom.remoteParticipants) {
        livekitRoom.remoteParticipants.forEach(participant => {
          participant.audioTrackPublications?.forEach(pub => {
            if (pub?.track?.mediaStreamTrack) addIfLive(pub.track.mediaStreamTrack);
          });
        });
      }
      if (typeof webrtcPeers !== 'undefined' && webrtcPeers) {
        Object.values(webrtcPeers).forEach(peer => {
          if (peer && peer.stream && typeof peer.stream.getAudioTracks === 'function') {
            peer.stream.getAudioTracks().forEach(addIfLive);
          }
        });
      }
    } catch (e) {}
    return tracks;
  }

  function pickAisaRecorderMimeType() {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
    if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return '';
    return candidates.find(m => MediaRecorder.isTypeSupported(m)) || '';
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const commaIdx = res.indexOf(',');
        resolve(commaIdx >= 0 ? res.slice(commaIdx + 1) : res);
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function computeAnalyserRms(analyser, buf) {
    analyser.getFloatTimeDomainData(buf);
    let sumSq = 0;
    for (let i = 0; i < buf.length; i++) {
      const v = buf[i];
      sumSq += v * v;
    }
    return Math.sqrt(sumSq / buf.length);
  }

  function startDualChannelVadCapture(ws, sessionId) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || typeof MediaRecorder === 'undefined') {
      showAisaToast('El navegador no soporta MediaRecorder / AudioContext para AISA.', 'warning');
      return;
    }

    const ctx = new AudioCtx();
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      ctx.resume().catch(() => {});
    }
    aisaState.audioCtx = ctx;

    const mimeType = pickAisaRecorderMimeType();
    const AISA_MAX_SEGMENT_MS = 9000;
    const AISA_MIN_BLOB_BYTES = 1500;
    const channels = {};
    aisaState.segmentsSent = 0;
    const segCountEl = document.getElementById('aisaSegmentsSentCount');
    if (segCountEl) segCountEl.textContent = '0';

    const setupChannel = (role, trackList) => {
      if (!trackList || trackList.length === 0) return null;
      const dest = ctx.createMediaStreamDestination();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;

      trackList.forEach(tr => {
        try {
          const src = ctx.createMediaStreamSource(new MediaStream([tr]));
          src.connect(analyser);
          src.connect(dest);
        } catch (e) {}
      });

      return {
        role,
        stream: dest.stream,
        analyser,
        buf: new Float32Array(analyser.fftSize),
        lastVoiceTs: 0,
        recording: false,
        recordStartTs: 0,
        peakRms: 0,
        recorder: null
      };
    };

    const startChannelSegment = (ch) => {
      if (!ch || !aisaState.active || ch.recording || !ch.stream) return;
      try {
        const recOpts = mimeType ? { mimeType, audioBitsPerSecond: 32000 } : { audioBitsPerSecond: 32000 };
        const rec = new MediaRecorder(ch.stream, recOpts);
        const chunks = [];
        ch.recording = true;
        ch.recordStartTs = Date.now();
        ch.peakRms = 0;
        ch.recorder = rec;
        if (ch.role === 'teacher') aisaState.teacherRecorder = rec;
        else aisaState.studentRecorder = rec;

        rec.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) {
            chunks.push(evt.data);
          }
        };

        rec.onstop = async () => {
          const segPeakRms = typeof rec._capturedPeakRms === 'number' ? rec._capturedPeakRms : ch.peakRms;
          if (ch.recorder === rec) {
            ch.recording = false;
            ch.recordStartTs = 0;
            ch.peakRms = 0;
            ch.recorder = null;
          }
          if (ch.role === 'teacher' && aisaState.teacherRecorder === rec) aisaState.teacherRecorder = null;
          if (ch.role === 'student' && aisaState.studentRecorder === rec) aisaState.studentRecorder = null;

          if (!chunks.length) return;
          const blobType = (chunks[0] && chunks[0].type) || mimeType || 'audio/webm';
          const fullBlob = new Blob(chunks, { type: blobType });
          if (fullBlob.size < AISA_MIN_BLOB_BYTES) return;
          if (!ws || ws.readyState !== WebSocket.OPEN) return;

          try {
            const audioBase64 = await blobToBase64(fullBlob);
            if (!ws || ws.readyState !== WebSocket.OPEN) return;
            ws.send(JSON.stringify({
              type: 'audio_chunk',
              sessionId: sessionId || aisaState.sessionId || null,
              role: ch.role,
              mimeType: fullBlob.type || mimeType || 'audio/webm',
              timestamp: Date.now(),
              rms: Number(segPeakRms.toFixed(4)),
              audioBase64
            }));
            aisaState.segmentsSent = (aisaState.segmentsSent || 0) + 1;
            const countEl = document.getElementById('aisaSegmentsSentCount');
            if (countEl) countEl.textContent = String(aisaState.segmentsSent);
          } catch (e) {}
        };

        rec.start();
      } catch (recErr) {
        ch.recording = false;
        ch.recordStartTs = 0;
        ch.recorder = null;
        console.warn('[AISA] Error iniciando segmento MediaRecorder (' + ch.role + '):', recErr);
      }
    };

    const stopChannelSegment = (ch) => {
      if (!ch || !ch.recorder) return;
      const oldRecorder = ch.recorder;
      oldRecorder._capturedPeakRms = ch.peakRms;
      // Desacoplar de inmediato para permitir nuevo turno de voz sin esperar onstop
      ch.recording = false;
      ch.recordStartTs = 0;
      ch.peakRms = 0;
      ch.recorder = null;
      if (ch.role === 'teacher' && aisaState.teacherRecorder === oldRecorder) aisaState.teacherRecorder = null;
      if (ch.role === 'student' && aisaState.studentRecorder === oldRecorder) aisaState.studentRecorder = null;
      if (oldRecorder.state !== 'inactive') {
        try { oldRecorder.stop(); } catch (e) {}
      }
    };

    const teacherTrack = getHostLocalAudioTrackForAisa();
    const studentTracks = getRemoteStudentAudioTracksForAisa();
    channels.teacher = setupChannel('teacher', teacherTrack ? [teacherTrack] : []);
    channels.student = setupChannel('student', studentTracks);
    aisaState.teacherRecorder = null;
    aisaState.studentRecorder = null;

    const tLabelEl = document.getElementById('aisaVadTeacherStatus');
    const sLabelEl = document.getElementById('aisaVadStudentStatus');
    if (tLabelEl) tLabelEl.textContent = channels.teacher ? 'Docente: en espera' : 'Docente: sin mic';
    if (sLabelEl) sLabelEl.textContent = channels.student ? 'Estudiante: en espera' : 'Estudiante: sin audio';

    aisaState.vadInterval = setInterval(() => {
      if (!aisaState.active) return;
      const now = Date.now();
      ['teacher', 'student'].forEach(role => {
        const ch = channels[role];
        const el = role === 'teacher' ? tLabelEl : sLabelEl;
        if (!ch) return;
        const rms = computeAnalyserRms(ch.analyser, ch.buf);
        if (rms > ch.peakRms) ch.peakRms = rms;
        if (rms >= AISA_VAD_RMS_THRESHOLD) {
          ch.lastVoiceTs = now;
          if (!ch.recording) {
            startChannelSegment(ch);
          }
        }
        const speaking = (now - ch.lastVoiceTs) <= AISA_VAD_HANGOVER_MS;
        if (ch.recording) {
          const exceededMaxDuration = (now - ch.recordStartTs) >= AISA_MAX_SEGMENT_MS;
          if (!speaking || exceededMaxDuration) {
            stopChannelSegment(ch);
          }
        }
        if (el) {
          el.textContent = (role === 'teacher' ? 'Docente: ' : 'Estudiante: ') + (speaking ? '🎙️ voz' : 'silencio');
          el.style.color = speaking ? '#34d399' : '#94a3b8';
        }
      });
    }, 100);
  }

  window.closeAisaPopover = function() {
    const pop = document.getElementById('headerAisaPopover');
    if (pop) pop.classList.add('hidden');
  };

  window.handleHeaderAisaBtnClick = async function(e) {
    if (e && typeof e.stopPropagation === 'function') e.stopPropagation();
    const pop = document.getElementById('headerAisaPopover');
    if (!pop) return;

    if (!pop.classList.contains('hidden')) {
      pop.classList.add('hidden');
      return;
    }

    if (aisaState.active) {
      syncAisaPopoverViews();
      pop.classList.remove('hidden');
      return;
    }

    try {
      await fetchAisaJson('/api/bridge/status', { method: 'GET' }, 1800);
    } catch (err) {
      showAisaToast('IA Speaking Assistant no está abierta. Ábrela manualmente si deseas usar el feedback oral.', 'warning');
      return;
    }

    try {
      const studentsData = await fetchAisaJson('/api/bridge/students', { method: 'GET' }, 2200);
      populateAisaStudentsSelect(studentsData);
    } catch (err) {
      populateAisaStudentsSelect([]);
    }

    updateAisaDurationPillsUI();
    syncAisaPopoverViews();
    pop.classList.remove('hidden');
  };

  window.startAisaOpenTalkSession = async function() {
    if (aisaState.active) return;
    const sel = document.getElementById('aisaStudentSelect');
    const newInput = document.getElementById('aisaNewStudentInput');
    const levelSel = document.getElementById('aisaLevelSelect');
    const startBtn = document.getElementById('aisaStartBtn');

    let studentName = '';
    if (sel && sel.value !== '__new__') {
      const item = aisaState.studentsCatalog[Number(sel.value)];
      studentName = item ? item.name : '';
    } else if (newInput) {
      studentName = String(newInput.value || '').trim();
    }
    if (!studentName) {
      showAisaToast('Escribe o selecciona el nombre del alumno antes de iniciar.', 'warning');
      if (newInput) newInput.focus();
      return;
    }

    const studentLevel = (levelSel && levelSel.value) || 'B1';
    const durationMinutes = aisaState.durationMinutes || 10;

    if (startBtn) {
      startBtn.disabled = true;
      startBtn.textContent = 'Conectando...';
    }

    try {
      const startResp = await fetchAisaJson('/api/bridge/session/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ studentName, studentLevel, durationMinutes })
      }, 3000);

      const sessionId = startResp?.sessionId || startResp?.id || ('aisa_' + Date.now());
      const ws = new WebSocket(AISA_WS_URL);
      aisaState.ws = ws;
      aisaState.active = true;
      aisaState.stopping = false;
      aisaState.sessionId = sessionId;
      aisaState.studentName = studentName;
      aisaState.studentLevel = studentLevel;
      aisaState.endsAt = Date.now() + durationMinutes * 60 * 1000;

      ws.onopen = () => {
        try {
          ws.send(JSON.stringify({
            type: 'hello',
            sessionId,
            studentName,
            studentLevel,
            durationMinutes,
            mimeType: pickAisaRecorderMimeType() || 'audio/webm'
          }));
        } catch (e) {}
        startDualChannelVadCapture(ws, sessionId);
      };

      ws.onerror = () => {
        if (aisaState.active) {
          showAisaToast('Se perdió la conexión de audio con AISA.', 'warning');
          window.stopAisaOpenTalkSession('ws_error');
        }
      };

      ws.onclose = () => {
        if (aisaState.active && !aisaState.stopping) {
          window.stopAisaOpenTalkSession('ws_closed');
        }
      };

      updateAisaHeaderBtnUI();
      syncAisaPopoverViews();
      window.closeAisaPopover();

      aisaState.countdownInterval = setInterval(() => {
        if (!aisaState.active) return;
        updateAisaHeaderBtnUI();
        if (Date.now() >= aisaState.endsAt) {
          window.stopAisaOpenTalkSession('timeout');
        }
      }, 1000);

      aisaState.hardStopTimer = setTimeout(() => {
        if (aisaState.active) {
          window.stopAisaOpenTalkSession('timeout');
        }
      }, durationMinutes * 60 * 1000);

      showAisaToast('🎙️ Open Talk AISA iniciado (' + studentName + ' · ' + durationMinutes + ' min).', 'info');
    } catch (err) {
      showAisaToast('No se pudo iniciar la sesión en AISA. Verifica que siga abierta.', 'warning');
    } finally {
      if (startBtn) {
        startBtn.disabled = false;
        startBtn.innerHTML = '<span>●</span><span>Iniciar Open Talk</span>';
      }
    }
  };

  window.stopAisaOpenTalkSession = async function(reason) {
    if (!aisaState.active && !aisaState.ws) return;
    if (aisaState.stopping) return;
    aisaState.stopping = true;
    const stoppedSessionId = aisaState.sessionId;
    aisaState.active = false;

    if (aisaState.hardStopTimer) { clearTimeout(aisaState.hardStopTimer); aisaState.hardStopTimer = null; }
    if (aisaState.countdownInterval) { clearInterval(aisaState.countdownInterval); aisaState.countdownInterval = null; }
    if (aisaState.vadInterval) { clearInterval(aisaState.vadInterval); aisaState.vadInterval = null; }

    [aisaState.teacherRecorder, aisaState.studentRecorder].forEach(rec => {
      if (rec && rec.state !== 'inactive') {
        try { rec.stop(); } catch (e) {}
      }
    });
    aisaState.teacherRecorder = null;
    aisaState.studentRecorder = null;

    if (aisaState.audioCtx) {
      try { if (aisaState.audioCtx.state !== 'closed') aisaState.audioCtx.close(); } catch (e) {}
      aisaState.audioCtx = null;
    }

    if (aisaState.ws) {
      try {
        if (aisaState.ws.readyState === WebSocket.OPEN || aisaState.ws.readyState === WebSocket.CONNECTING) {
          aisaState.ws.close(1000, reason || 'manual');
        }
      } catch (e) {}
      aisaState.ws = null;
    }

    updateAisaHeaderBtnUI();
    syncAisaPopoverViews();
    window.closeAisaPopover();

    try {
      await fetchAisaJson('/api/bridge/session/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: stoppedSessionId, reason: reason || 'manual' })
      }, 2500);
    } catch (e) {}

    aisaState.sessionId = null;
    aisaState.stopping = false;
    showAisaToast(reason === 'timeout' ? '⏱️ Sesión oral AISA finalizada al cumplir el tiempo.' : '⏹ Sesión oral AISA detenida.', 'info');
  };

  document.getElementById('aisaStudentSelect')?.addEventListener('change', (e) => {
    const val = e.target.value;
    const newInput = document.getElementById('aisaNewStudentInput');
    const levelSel = document.getElementById('aisaLevelSelect');
    if (val === '__new__') {
      if (newInput) {
        newInput.classList.remove('hidden');
        newInput.focus();
      }
    } else {
      if (newInput) newInput.classList.add('hidden');
      const item = aisaState.studentsCatalog[Number(val)];
      if (item && levelSel) levelSel.value = item.level;
    }
  });

  document.querySelectorAll('#aisaDurationPills .aisa-dur-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      const mins = Number(btn.getAttribute('data-aisa-min'));
      if (mins === 5 || mins === 10 || mins === 15) {
        aisaState.durationMinutes = mins;
        updateAisaDurationPillsUI();
      }
    });
  });

  document.addEventListener('click', (e) => {
    const pop = document.getElementById('headerAisaPopover');
    const wrap = document.getElementById('headerAisaWrap');
    if (!pop || pop.classList.contains('hidden')) return;
    if (wrap && !wrap.contains(e.target)) {
      pop.classList.add('hidden');
    }
  });
})();
