const fs = require('fs');

function replaceOrThrow(content, target, replacement, label) {
  const tCRLF = target.replace(/\r?\n/g, '\r\n');
  const rCRLF = replacement.replace(/\r?\n/g, '\r\n');
  if (content.includes(tCRLF)) return content.replace(tCRLF, rCRLF);
  const tLF = target.replace(/\r?\n/g, '\n');
  const rLF = replacement.replace(/\r?\n/g, '\n');
  if (content.includes(tLF)) return content.replace(tLF, rLF);
  throw new Error(`[harden_annotate_overlay_escape] Anchor not found: ${label}`);
}

function patchMainElectron(filePath) {
  let c = fs.readFileSync(filePath, 'utf8');

  // 1a. Import globalShortcut from 'electron'
  c = replaceOrThrow(
    c,
    `const { app, BrowserWindow, session, ipcMain, desktopCapturer, shell, screen } = require('electron');`,
    `const { app, BrowserWindow, session, ipcMain, desktopCapturer, shell, screen, globalShortcut } = require('electron');`,
    `${filePath} import globalShortcut`
  );

  // 1b. Replace hideAnnotateOverlayWindow with closeAnnotateOverlay (unregister Escape + destroy)
  c = replaceOrThrow(
    c,
    `function hideAnnotateOverlayWindow() {
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    try { annotateOverlayWindow.destroy(); } catch (e) {}
  }
  annotateOverlayWindow = null;
}
const hideAnnotatePaletteWindow = hideAnnotateOverlayWindow;`,
    `function closeAnnotateOverlay() {
  try { globalShortcut.unregister('Escape'); } catch (e) {}
  if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
    try { annotateOverlayWindow.destroy(); } catch (e) {}
  }
  annotateOverlayWindow = null;
}
const hideAnnotateOverlayWindow = closeAnnotateOverlay;
const hideAnnotatePaletteWindow = closeAnnotateOverlay;`,
    `${filePath} closeAnnotateOverlay with globalShortcut.unregister`
  );

  // 2a. Z-order 'pop-up-menu' (below floatingShareBarWindow 'screen-saver')
  c = replaceOrThrow(
    c,
    `    annotateOverlayWindow.setAlwaysOnTop(true, 'screen-saver');`,
    `    annotateOverlayWindow.setAlwaysOnTop(true, 'pop-up-menu');`,
    `${filePath} annotateOverlayWindow Z-level pop-up-menu (init)`
  );

  // 2b. Prominent red "✕ Salir (Esc)" button at the top of #saToolbar + Escape keydown listener inside overlay HTML
  c = replaceOrThrow(
    c,
    `  <div id="saToolbar">
    <div class="grid2">`,
    `  <div id="saToolbar">
    <button id="btnTopExitEsc" title="Salir de anotación (Esc)" style="width:100%;border:1px solid #f87171;background:#dc2626;color:#fff;border-radius:9px;padding:6px 4px;font-size:10px;font-weight:800;cursor:pointer;line-height:1.15;box-shadow:0 4px 12px rgba(220,38,38,0.45);">✕ Salir<br>(Esc)</button>
    <div class="sep"></div>
    <div class="grid2">`,
    `${filePath} red top Exit (Esc) button`
  );

  c = replaceOrThrow(
    c,
    `  document.getElementById('btnClose').addEventListener('click', () => {
    window.electronAPI?.sendFloatingBarAction?.('annotate:close');
  });`,
    `  const closeOverlayNow = () => window.electronAPI?.sendFloatingBarAction?.('annotate:close');
  document.getElementById('btnClose').addEventListener('click', closeOverlayNow);
  document.getElementById('btnTopExitEsc').addEventListener('click', closeOverlayNow);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !activeEditor) {
      e.preventDefault();
      closeOverlayNow();
    }
  });`,
    `${filePath} overlay HTML Escape keydown + btnTopExitEsc`
  );

  // 1c + 2c. Register globalShortcut('Escape') on show + ensure pop-up-menu below floatingShareBarWindow + unregister on closed
  c = replaceOrThrow(
    c,
    `    annotateOverlayWindow.once('ready-to-show', () => {
      if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
        annotateOverlayWindow.show();
        annotateOverlayWindow.setAlwaysOnTop(true, 'screen-saver');
        pushStateToFloatingBar();
      }
    });
    annotateOverlayWindow.on('closed', () => {
      annotateOverlayWindow = null;
    });`,
    `    annotateOverlayWindow.once('ready-to-show', () => {
      if (annotateOverlayWindow && !annotateOverlayWindow.isDestroyed()) {
        annotateOverlayWindow.show();
        annotateOverlayWindow.setAlwaysOnTop(true, 'pop-up-menu');
        if (floatingShareBarWindow && !floatingShareBarWindow.isDestroyed()) {
          floatingShareBarWindow.setAlwaysOnTop(true, 'screen-saver');
          floatingShareBarWindow.moveTop();
        }
        try {
          globalShortcut.unregister('Escape');
          globalShortcut.register('Escape', () => closeAnnotateOverlay());
        } catch (e) {}
        pushStateToFloatingBar();
      }
    });
    annotateOverlayWindow.on('closed', () => {
      try { globalShortcut.unregister('Escape'); } catch (e) {}
      annotateOverlayWindow = null;
    });`,
    `${filePath} ready-to-show pop-up-menu + globalShortcut Escape`
  );

  // 2d. Ensure closeAnnotateOverlay() is explicitly called in exitFloatingShareMode, mainWindow closed, and app will-quit
  c = replaceOrThrow(
    c,
    `  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  hideAnnotatePaletteWindow();
  if (mainWindow && !mainWindow.isDestroyed()) {`,
    `  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  closeAnnotateOverlay();
  if (mainWindow && !mainWindow.isDestroyed()) {`,
    `${filePath} exitFloatingShareMode closeAnnotateOverlay`
  );

  c = replaceOrThrow(
    c,
    `  mainWindow.on('closed', () => {
    hideShareBorderWindow();
    hideFloatingShareBar();
    hideFloatingParticipantsOverlay();
    hideAnnotatePaletteWindow();
    mainWindow = null;
  });`,
    `  mainWindow.on('closed', () => {
    hideShareBorderWindow();
    hideFloatingShareBar();
    hideFloatingParticipantsOverlay();
    closeAnnotateOverlay();
    mainWindow = null;
  });`,
    `${filePath} mainWindow closed closeAnnotateOverlay`
  );

  c = replaceOrThrow(
    c,
    `app.on('before-quit', () => {
  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  hideAnnotatePaletteWindow();
});`,
    `app.on('before-quit', () => {
  hideShareBorderWindow();
  hideFloatingShareBar();
  hideFloatingParticipantsOverlay();
  closeAnnotateOverlay();
});

app.on('will-quit', () => {
  try { globalShortcut.unregister('Escape'); } catch (e) {}
});`,
    `${filePath} app will-quit unregister Escape`
  );

  fs.writeFileSync(filePath, c, 'utf8');
  console.log(`[${filePath}] Hardened with global Escape + pop-up-menu Z-order + red Exit button.`);
}

patchMainElectron('main-host.js');
patchMainElectron('main-student.js');
console.log('HARDEN ANNOTATE OVERLAY ESCAPE COMPLETE.');
