const path = require('path');
const { app, BrowserWindow, ipcMain, desktopCapturer, session } = require('electron');
const InputController = require('../desktop-agent/src/inputController');

const APP_URL = process.env.NEXCONNECT_URL || 'http://localhost:5000';
const inputController = new InputController({ dryRun: false });

const ALLOWED_INPUT_TYPES = new Set([
  'mousemove',
  'mousedown',
  'mouseup',
  'dblclick',
  'wheel',
  'keydown',
  'keyup'
]);

function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0B132B',
    title: 'NexConnect Desktop',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Enable getDisplayMedia() inside Electron without needing an external extension
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
      callback({ video: sources[0] });
    }).catch(() => callback({}));
  });

  win.loadURL(APP_URL);

  win.on('closed', () => {
    inputController.setEnabled(false);
    inputController.releaseAll();
  });
}

app.whenReady().then(async () => {
  await inputController.init();

  ipcMain.handle('nex:set-control-enabled', (_evt, enabled) => {
    inputController.setEnabled(Boolean(enabled));
    return { enabled: inputController.enabled };
  });

  ipcMain.handle('nex:release-all', async () => {
    await inputController.releaseAll();
    return { ok: true };
  });

  ipcMain.on('nex:remote-input', (_evt, event) => {
    if (!inputController.enabled || !event || typeof event !== 'object') return;
    if (!ALLOWED_INPUT_TYPES.has(event.type)) return;
    inputController.handleEvent(event);
  });

  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  inputController.destroy();
  if (process.platform !== 'darwin') app.quit();
});
