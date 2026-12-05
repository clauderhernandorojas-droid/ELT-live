const { app, BrowserWindow, session, ipcMain, desktopCapturer, dialog } = require('electron');
const path = require('path');

let mainWindow = null;
let isForceClosing = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'ELT Live — Centro de Mando',
    backgroundColor: '#090d16',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false
    }
  });

  // Cargar por defecto host.html
  mainWindow.loadFile(path.join(__dirname, 'host.html'));

  // Habilitar captura de pantalla para Chromium/Electron en la ventana principal
  mainWindow.webContents.session.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const enableAudio = request.audioRequested ? 'loopback' : null;
      // Si el usuario seleccionó una fuente específica previamente
      if (global.__selectedDesktopSourceId) {
        const found = sources.find(s => s.id === global.__selectedDesktopSourceId);
        if (found) {
          callback({ video: found, audio: enableAudio });
          return;
        }
      }
      // Por defecto seleccionar la pantalla completa principal
      if (sources.length > 0) {
        callback({ video: sources[0], audio: enableAudio });
      } else {
        callback({});
      }
    } catch (err) {
      console.error('Error al capturar pantalla en Electron:', err);
      callback({});
    }
  });

  // Manejo de eventos de ventana para IPC
  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:stateChange', 'maximized');
  });

  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:stateChange', 'restored');
  });

  mainWindow.on('close', (e) => {
    if (isForceClosing || !mainWindow || mainWindow.isDestroyed()) return;
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'question',
      buttons: ['Cancelar', 'Cerrar aplicación'],
      defaultId: 0,
      cancelId: 0,
      title: 'Cerrar ELT Live',
      message: '¿Cerrar ELT Live?',
      detail: 'Si tienes una clase o sala en curso, se desconectará para todos los participantes.'
    });
    if (choice === 1) {
      isForceClosing = true;
      mainWindow.destroy();
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Configurar permisos automáticos de medios (cámara, micrófono, pantalla, notificaciones, audio)
function configureMediaPermissions() {
  const ses = session.defaultSession;

  // Manejar solicitudes dinámicas de permisos (getUserMedia, getDisplayMedia, notifications, etc.)
  ses.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const allowedPermissions = [
      'media',
      'mediaKeySystem',
      'geolocation',
      'notifications',
      'fullscreen',
      'pointerLock',
      'display-capture'
    ];

    if (allowedPermissions.includes(permission)) {
      return callback(true);
    }
    callback(true);
  });

  // Verificación de permisos sincrónica
  ses.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    return true;
  });

  // Conceder acceso a dispositivos de hardware (cámaras, micrófonos, etc.)
  ses.setDevicePermissionHandler((details) => {
    return true;
  });

  // Selección automática de fuente de pantalla para getDisplayMedia si Electron lo solicita
  ses.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      // Por defecto seleccionar la pantalla principal con audio loopback
      if (sources.length > 0) {
        callback({ video: sources[0], audio: 'loopback' });
      } else {
        callback({});
      }
    } catch (err) {
      console.error('Error al obtener fuentes de pantalla:', err);
      callback({});
    }
  });
}

// Handlers IPC para control de ventana y capturas
function setupIPCHandlers() {
  ipcMain.handle('window:minimize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.minimize();
    }
  });

  ipcMain.handle('window:maximize', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMaximized()) {
        mainWindow.unmaximize();
      } else {
        mainWindow.maximize();
      }
      return mainWindow.isMaximized();
    }
    return false;
  });

  ipcMain.handle('window:close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.close();
    }
  });

  ipcMain.handle('window:isMaximized', () => {
    return mainWindow && !mainWindow.isDestroyed() ? mainWindow.isMaximized() : false;
  });

  // Listar ventanas y pantallas con miniaturas para el selector del Host
  ipcMain.handle('get-desktop-sources', async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true
      });
      return sources.map(s => ({
        id: s.id,
        name: s.name,
        thumbnail: s.thumbnail.toDataURL()
      }));
    } catch (err) {
      console.error('Error obteniendo fuentes en main.js:', err);
      return [];
    }
  });

  // Registrar la fuente elegida para alimentar setDisplayMediaRequestHandler
  ipcMain.handle('set-selected-desktop-source', (event, sourceId) => {
    global.__selectedDesktopSourceId = sourceId || null;
    return true;
  });

  ipcMain.handle('screen:getSources', async (event, opts) => {
    const options = Object.assign({ types: ['window', 'screen'] }, opts || {});
    return await desktopCapturer.getSources(options);
  });
}

// Ciclo de vida de la aplicación
app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    callback(true);
  });
  configureMediaPermissions();
  setupIPCHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});


// Bloqueo de deep linking y protocolos externos como jitsi-meet://
app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (navEvent, url) => {
    if (typeof url === 'string' && url.startsWith('jitsi-meet://')) {
      navEvent.preventDefault();
    }
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (typeof url === 'string' && url.startsWith('jitsi-meet://')) {
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
});
