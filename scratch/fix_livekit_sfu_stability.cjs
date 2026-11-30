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

function patchCommonLiveKit(content, filename) {
  // 2A & 3A. LivekitClient.Room options: adaptiveStream: false, dynacast: false, Opus HD 64k, dtx: false, red: true
  content = replaceExact(
    content,
`        const room = new LivekitClient.Room({
          adaptiveStream: true,
          dynacast: true
        });`,
`        const room = new LivekitClient.Room({
          adaptiveStream: false,
          dynacast: false,
          audioCaptureDefaults: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
            sampleRate: 48000
          },
          publishDefaults: {
            dtx: false,
            red: true,
            audioPreset: { maxBitrate: 64000 }
          }
        });`,
    'new LivekitClient.Room options',
    filename
  );

  // 3B. Safe permission probe: skip temporary getUserMedia if livekitRoom already has active local tracks
  content = replaceExact(
    content,
`          const isMicLive = Boolean(p2pLocalStream && p2pLocalStream.getAudioTracks().some(t => t.readyState === 'live'));`,
`          const isLiveKitLive = Boolean(
            typeof livekitRoom !== 'undefined' && livekitRoom &&
            livekitRoom.localParticipant &&
            livekitRoom.localParticipant.trackPublications &&
            livekitRoom.localParticipant.trackPublications.size > 0
          );
          const isMicLive = Boolean((p2pLocalStream && p2pLocalStream.getAudioTracks().some(t => t.readyState === 'live')) || isLiveKitLive);`,
    'ensureMediaPermissionsBeforeEnumeration skip probe when LiveKit active',
    filename
  );

  return content;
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

  content = patchCommonLiveKit(content, filename);

  // 1. Set webrtcVideoEnabled = nextState BEFORE setCameraEnabled(nextState) in LiveKit toggleLocalVideo
  content = replaceExact(
    content,
`        if (currentVideoMode === 'livekit' && livekitRoom) {
          try {
            await livekitRoom.localParticipant.setCameraEnabled(nextState);
            handleLocalCameraTrack();
            webrtcVideoEnabled = nextState;
          } catch (err) {
            console.warn('[LiveKit] Error alternando cámara:', err);
            throw err;
          }`,
`        if (currentVideoMode === 'livekit' && livekitRoom) {
          webrtcVideoEnabled = nextState;
          try {
            await livekitRoom.localParticipant.setCameraEnabled(nextState);
            handleLocalCameraTrack();
          } catch (err) {
            webrtcVideoEnabled = !nextState;
            handleLocalCameraTrack();
            console.warn('[LiveKit] Error alternando cámara:', err);
            throw err;
          }`,
    'host toggleLocalVideo LiveKit set webrtcVideoEnabled before setCameraEnabled',
    filename
  );

  // 2B. Filter TrackMuted / TrackUnmuted by Source.Camera in host.html
  content = replaceExact(
    content,
`        if (publication.kind === 'audio') {
          const muteEl = document.getElementById(\`webrtc_mute_\${pId}\`);
          if (muteEl) muteEl.classList.remove('hidden');
          if (webrtcPeers[pId]) webrtcPeers[pId].audioEnabled = false;
        } else if (publication.kind === 'video') {
          const vidEl = document.getElementById(\`webrtc_video_\${pId}\`);`,
`        if (publication.kind === 'audio') {
          const muteEl = document.getElementById(\`webrtc_mute_\${pId}\`);
          if (muteEl) muteEl.classList.remove('hidden');
          if (webrtcPeers[pId]) webrtcPeers[pId].audioEnabled = false;
        } else if (publication.kind === 'video' && publication.source === LivekitClient.Track.Source.Camera) {
          const vidEl = document.getElementById(\`webrtc_video_\${pId}\`);`,
    'host TrackMuted filter Source.Camera',
    filename
  );

  content = replaceExact(
    content,
`        if (publication.kind === 'audio') {
          const muteEl = document.getElementById(\`webrtc_mute_\${pId}\`);
          if (muteEl) muteEl.classList.add('hidden');
          if (webrtcPeers[pId]) webrtcPeers[pId].audioEnabled = true;
        } else if (publication.kind === 'video') {
          const vidEl = document.getElementById(\`webrtc_video_\${pId}\`);`,
`        if (publication.kind === 'audio') {
          const muteEl = document.getElementById(\`webrtc_mute_\${pId}\`);
          if (muteEl) muteEl.classList.add('hidden');
          if (webrtcPeers[pId]) webrtcPeers[pId].audioEnabled = true;
        } else if (publication.kind === 'video' && publication.source === LivekitClient.Track.Source.Camera) {
          const vidEl = document.getElementById(\`webrtc_video_\${pId}\`);`,
    'host TrackUnmuted filter Source.Camera',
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

  content = patchCommonLiveKit(content, filename);

  // 2B. Filter TrackMuted / TrackUnmuted by Source.Camera in student.html
  content = replaceExact(
    content,
`        if (publication.kind === 'audio') {
          if (entry.micIconEl) entry.micIconEl.classList.remove('hidden');
          entry.audioEnabled = false;
        } else if (publication.kind === 'video') {
          if (entry.videoEl) entry.videoEl.classList.add('hidden');`,
`        if (publication.kind === 'audio') {
          if (entry.micIconEl) entry.micIconEl.classList.remove('hidden');
          entry.audioEnabled = false;
        } else if (publication.kind === 'video' && publication.source === LivekitClient.Track.Source.Camera) {
          if (entry.videoEl) entry.videoEl.classList.add('hidden');`,
    'student TrackMuted filter Source.Camera',
    filename
  );

  content = replaceExact(
    content,
`        if (publication.kind === 'audio') {
          if (entry.micIconEl) entry.micIconEl.classList.add('hidden');
          entry.audioEnabled = true;
        } else if (publication.kind === 'video') {
          if (entry.videoEl) {`,
`        if (publication.kind === 'audio') {
          if (entry.micIconEl) entry.micIconEl.classList.add('hidden');
          entry.audioEnabled = true;
        } else if (publication.kind === 'video' && publication.source === LivekitClient.Track.Source.Camera) {
          if (entry.videoEl) {`,
    'student TrackUnmuted filter Source.Camera',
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
