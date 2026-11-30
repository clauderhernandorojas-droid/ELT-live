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

function patchHostHtml() {
  const filename = 'host.html';
  const filePath = path.join(ROOT, filename);
  const raw = fs.readFileSync(filePath, 'utf8');
  const usesCRLF = raw.includes('\r\n');
  let content = raw.replace(/\r\n/g, '\n');

  // 1. Always start in free P2P mode ($0.00 USD) and clear stored elt_host_video_mode on load
  content = replaceExact(
    content,
`    // ==================== ARQUITECTURA DUAL DE VIDEO: WEBRTC NATIVO (P2P) / LIVEKIT SFU ====================
    let rawStoredMode = localStorage.getItem('elt_host_video_mode');
    if (rawStoredMode === 'daily') {
      rawStoredMode = 'p2p';
      try { localStorage.setItem('elt_host_video_mode', 'p2p'); } catch (e) {}
    }
    let currentVideoMode = (rawStoredMode === 'livekit') ? 'livekit' : 'p2p';
    let hasAutoSwitchedToLiveKit = false;

    function setHostVideoMode(mode) {
      currentVideoMode = (mode === 'livekit') ? 'livekit' : 'p2p';
      if (currentVideoMode === 'p2p') {
        hasAutoSwitchedToLiveKit = false;
      }
      try {
        localStorage.setItem('elt_host_video_mode', currentVideoMode);
      } catch (e) {}
      updateVideoModeUI();
      if (roomPin && roomChannel) {
        broadcastVideoModeConfig(currentVideoMode);
        startHostVideoEngine(currentVideoMode);
      }
    }`,
`    // ==================== ARQUITECTURA DUAL DE VIDEO: WEBRTC NATIVO (P2P) / LIVEKIT SFU ====================
    // Garantizar arranque siempre en modo gratuito P2P ($0.00 USD); LiveKit SFU solo por selección manual del profesor
    try { localStorage.removeItem('elt_host_video_mode'); } catch (e) {}
    let currentVideoMode = 'p2p';
    let hasAutoSwitchedToLiveKit = false;

    function setHostVideoMode(mode) {
      currentVideoMode = (mode === 'livekit') ? 'livekit' : 'p2p';
      if (currentVideoMode === 'p2p') {
        hasAutoSwitchedToLiveKit = false;
      }
      updateVideoModeUI();
      if (roomPin && roomChannel) {
        broadcastVideoModeConfig(currentVideoMode);
        startHostVideoEngine(currentVideoMode);
      }
    }`,
    'host unconditional P2P startup',
    filename
  );

  // 2. Disable silent auto-switch to LiveKit on ICE failed / disconnected; use local P2P ICE restart + discrete toast
  content = replaceExact(
    content,
`        } else if (state === 'failed' || pc.iceConnectionState === 'failed') {
          // Disparo INMEDIATO al fallar la conexión (bloqueo por NAT móvil estricto 4G/5G)
          if (peerObj?.disconnectTimer) {
            clearTimeout(peerObj.disconnectTimer);
            peerObj.disconnectTimer = null;
          }
          const failedStudentName = peerObj?.name || remoteName || 'un alumno';
          console.warn(\`[P2P] Falla inmediata de conexión ('failed') con \${failedStudentName} (\${remotePeerId}).\`);
          if (currentVideoMode === 'p2p' && !hasAutoSwitchedToLiveKit) {
            hasAutoSwitchedToLiveKit = true;
            console.log(\`[P2P -> LiveKit] Activando LiveKit SFU al instante debido a 'failed' en \${failedStudentName}.\`);
            setHostVideoMode('livekit');
            if (typeof showHostSwitchToLiveKitToast === 'function') {
              showHostSwitchToLiveKitToast(failedStudentName);
            }
          }
          removeRemotePeerCard(remotePeerId, webrtcPeers[remotePeerId]?.name);
          syncHostScreenShareStage();
          refreshAllP2PBitrateProfiles();
        } else if (state === 'disconnected') {
          // Auto-recuperación con pc.restartIce() (máximo 1 intento por incidente)
          const attempts = peerObj?.iceRestartAttempts || 0;
          if (attempts < 1) {
            if (peerObj) peerObj.iceRestartAttempts = attempts + 1;
            console.log(\`[P2P] Disparando pc.restartIce() (intento 1/1) para \${peerObj?.name || remotePeerId} (\${state})...\`);
            if (typeof pc.restartIce === 'function') {
              try { pc.restartIce(); } catch (e) {}
            }
            if (typeof createAndSendP2POffer === 'function') {
              createAndSendP2POffer(remotePeerId, peerObj?.name || remoteName, { iceRestart: true }).catch(() => {});
            }
          }

          // Ventana de gracia de 4.5 segundos antes de cambiar automáticamente a LiveKit SFU y limpiar la tarjeta
          if (!peerObj?.disconnectTimer) {
            peerObj.disconnectTimer = setTimeout(() => {
              if (webrtcPeers[remotePeerId] && webrtcPeers[remotePeerId].pc === pc) {
                if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                  const failedStudentName = peerObj?.name || remoteName || 'un alumno';
                  console.warn(\`[P2P] Conexión con \${failedStudentName} (\${remotePeerId}) no se recuperó tras 4.5s (bloqueo móvil 4G/5G).\`);
                  if (currentVideoMode === 'p2p' && !hasAutoSwitchedToLiveKit) {
                    hasAutoSwitchedToLiveKit = true;
                    console.log(\`[P2P -> LiveKit] Activando LiveKit SFU automáticamente debido a bloqueo de red móvil en \${failedStudentName}.\`);
                    setHostVideoMode('livekit');
                    if (typeof showHostSwitchToLiveKitToast === 'function') {
                      showHostSwitchToLiveKitToast(failedStudentName);
                    }
                  }
                  removeRemotePeerCard(remotePeerId, webrtcPeers[remotePeerId]?.name);
                  syncHostScreenShareStage();
                  refreshAllP2PBitrateProfiles();
                }
              }
            }, 4500);
          }
        }`,
`        } else if (state === 'failed' || pc.iceConnectionState === 'failed') {
          // Reconexión P2P local sin cambiar el motor de la sala a LiveKit SFU
          if (peerObj?.disconnectTimer) {
            clearTimeout(peerObj.disconnectTimer);
            peerObj.disconnectTimer = null;
          }
          const failedStudentName = peerObj?.name || remoteName || 'un alumno';
          console.warn(\`[P2P] Falla de conexión ('failed') con \${failedStudentName} (\${remotePeerId}). Reintentando ICE en P2P...\`);
          const attempts = peerObj?.iceRestartAttempts || 0;
          if (currentVideoMode === 'p2p' && attempts < 2) {
            if (peerObj) peerObj.iceRestartAttempts = attempts + 1;
            if (typeof pc.restartIce === 'function') {
              try { pc.restartIce(); } catch (e) {}
            }
            if (typeof createAndSendP2POffer === 'function') {
              createAndSendP2POffer(remotePeerId, peerObj?.name || remoteName, { iceRestart: true }).catch(() => {});
            }
          }
          if (currentVideoMode === 'p2p' && (!peerObj || !peerObj._warnedUnstableP2P)) {
            if (peerObj) peerObj._warnedUnstableP2P = true;
            const msg = \`Conexión directa inestable con \${failedStudentName}; si persiste, puedes activar LiveKit SFU manualmente.\`;
            if (typeof showToast === 'function') {
              showToast(msg, 'warning');
            } else {
              console.warn('[P2P Notice]', msg);
            }
          }
        } else if (state === 'disconnected') {
          // Auto-recuperación P2P con pc.restartIce() (sin auto-switch a LiveKit SFU)
          const attempts = peerObj?.iceRestartAttempts || 0;
          if (attempts < 2) {
            if (peerObj) peerObj.iceRestartAttempts = attempts + 1;
            console.log(\`[P2P] Disparando pc.restartIce() (intento \${attempts + 1}/2) para \${peerObj?.name || remotePeerId} (\${state})...\`);
            if (typeof pc.restartIce === 'function') {
              try { pc.restartIce(); } catch (e) {}
            }
            if (typeof createAndSendP2POffer === 'function') {
              createAndSendP2POffer(remotePeerId, peerObj?.name || remoteName, { iceRestart: true }).catch(() => {});
            }
          }

          // Ventana de gracia de 4.5 segundos: reintentar oferta P2P y avisar discretamente sin cambiar de motor
          if (!peerObj?.disconnectTimer) {
            peerObj.disconnectTimer = setTimeout(() => {
              if (peerObj) peerObj.disconnectTimer = null;
              if (webrtcPeers[remotePeerId] && webrtcPeers[remotePeerId].pc === pc) {
                if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed' || pc.connectionState === 'closed') {
                  const failedStudentName = peerObj?.name || remoteName || 'un alumno';
                  console.warn(\`[P2P] Conexión directa inestable con \${failedStudentName} (\${remotePeerId}) tras 4.5s.\`);
                  if (currentVideoMode === 'p2p' && pc.connectionState !== 'closed') {
                    if (typeof pc.restartIce === 'function') {
                      try { pc.restartIce(); } catch (e) {}
                    }
                    if (typeof createAndSendP2POffer === 'function') {
                      createAndSendP2POffer(remotePeerId, peerObj?.name || remoteName, { iceRestart: true }).catch(() => {});
                    }
                  }
                  if (currentVideoMode === 'p2p' && (!peerObj || !peerObj._warnedUnstableP2P)) {
                    if (peerObj) peerObj._warnedUnstableP2P = true;
                    const msg = \`Conexión directa inestable con \${failedStudentName}; si persiste, puedes activar LiveKit SFU manualmente.\`;
                    if (typeof showToast === 'function') {
                      showToast(msg, 'warning');
                    } else {
                      console.warn('[P2P Notice]', msg);
                    }
                  }
                  if (pc.connectionState === 'closed') {
                    removeRemotePeerCard(remotePeerId, webrtcPeers[remotePeerId]?.name);
                    syncHostScreenShareStage();
                    refreshAllP2PBitrateProfiles();
                  }
                }
              }
            }, 4500);
          }
        }`,
    'host disable auto-switch to LiveKit on ICE failed/disconnected',
    filename
  );

  const finalOut = usesCRLF ? content.replace(/\n/g, '\r\n') : content;
  fs.writeFileSync(filePath, finalOut, 'utf8');
  console.log(`[OK] Patched ${filename} (${finalOut.length} bytes)`);
}

patchHostHtml();

// Verify SHA-256 parity across student.html and ELT LIVE WEB copies
const srcStudent = path.join(ROOT, 'student.html');
const webStudent = path.join(ROOT, 'ELT LIVE WEB', 'student.html');
const webIndex = path.join(ROOT, 'ELT LIVE WEB', 'index.html');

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
