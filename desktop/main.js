const path = require('path');
const fs = require('fs');
const http = require('http');
const { app, BrowserWindow, ipcMain, desktopCapturer, session } = require('electron');
const InputController = require('./inputController');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon'
};

const ALLOWED_ACTIONS = new Set([
  'move', 'mousemove', 'mousedown', 'mouseup',
  'click', 'rightclick', 'dblclick',
  'scroll', 'wheel', 'keydown', 'keyup', 'type'
]);

const inputController = new InputController();
let localServer = null;

function resolveFrontendDir() {
  // Packaged inside resources/frontend via electron-builder extraResources, or ../frontend in dev
  const packaged = path.join(process.resourcesPath || '', 'frontend');
  if (fs.existsSync(packaged)) return packaged;
  return path.resolve(__dirname, '..', 'frontend');
}

function startLocalStaticServer() {
  const frontendDir = resolveFrontendDir();
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = (req.url || '/').split('?')[0];
      const rel = reqUrl === '/' ? 'index.html' : reqUrl.replace(/^\/+/, '');
      const fullPath = path.resolve(frontendDir, rel);

      if (!fullPath.startsWith(frontendDir) || !fs.existsSync(fullPath) || fs.statSync(fullPath).isDirectory()) {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(fullPath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(fullPath).pipe(res);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, url: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function createWindow(appUrl) {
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

  // Enable getDisplayMedia() inside Electron without browser extension prompts
  session.defaultSession.setDisplayMediaRequestHandler((_request, callback) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then((sources) => {
      callback({ video: sources[0] });
    }).catch(() => callback({}));
  });

  win.loadURL(appUrl);

  win.on('closed', () => {
    inputController.setEnabled(false);
    inputController.releaseAll();
  });
}

app.whenReady().then(async () => {
  await inputController.init();
  const started = await startLocalStaticServer();
  localServer = started.server;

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
    const act = event.action || event.type;
    if (!ALLOWED_ACTIONS.has(act)) return;
    inputController.handleEvent(event);
  });

  createWindow(process.env.NEXCONNECT_URL || started.url);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow(process.env.NEXCONNECT_URL || started.url);
    }
  });
});

app.on('window-all-closed', () => {
  inputController.destroy();
  if (localServer) {
    try { localServer.close(); } catch { /* ignore */ }
  }
  if (process.platform !== 'darwin') app.quit();
});
