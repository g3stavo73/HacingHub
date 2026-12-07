const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');

let serverProcess = null;
let mainWindow = null;
let quitting = false;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close(() => (port ? resolve(port) : reject(new Error('Could not allocate a local port'))));
    });
  });
}

async function waitForServer(url, child) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`The local server exited with code ${child.exitCode}`);
    try {
      const response = await fetch(`${url}/healthz`);
      if (response.ok) return;
    } catch {
      /* server is still starting */
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The local server did not become ready in time');
}

async function startServer() {
  const port = await freePort();
  const dataDir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const log = fs.createWriteStream(path.join(app.getPath('userData'), 'server.log'), { flags: 'a' });
  const serverPath = path.join(__dirname, 'build', 'server.cjs');
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'development',
    HACINGHUB_HOST: '127.0.0.1',
    PORT: String(port),
    HACINGHUB_DATA_DIR: dataDir,
    HACINGHUB_WEB_DIST: path.join(__dirname, 'build', 'web'),
    HACINGHUB_POLICY_ENGINE_URL: 'disabled',
    HACINGHUB_RUN_WORKERS: '0',
    HACINGHUB_LOG_LEVEL: 'info',
  };
  serverProcess = spawn(process.execPath, [serverPath], {
    cwd: path.dirname(serverPath),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  serverProcess.stdout.pipe(log);
  serverProcess.stderr.pipe(log);
  serverProcess.on('exit', (code) => {
    if (!quitting && code !== 0) {
      dialog.showErrorBox('HacingHub server stopped', `The local server exited with code ${code}. See ${path.join(app.getPath('userData'), 'server.log')}.`);
    }
  });
  await waitForServer(`http://127.0.0.1:${port}`, serverProcess);
  return `http://127.0.0.1:${port}`;
}

function createWindow(url) {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b0e14',
    title: 'HacingHub',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith('http://127.0.0.1') || target.startsWith('http://localhost')) return { action: 'allow' };
    void shell.openExternal(target);
    return { action: 'deny' };
  });
  mainWindow.webContents.on('will-navigate', (event, target) => {
    if (!target.startsWith(url)) {
      event.preventDefault();
      void shell.openExternal(target);
    }
  });
  mainWindow.webContents.once('did-finish-load', async () => {
    if (process.env.HACINGHUB_SMOKE_TEST !== '1') return;
    const title = await mainWindow.webContents.executeJavaScript('document.title');
    const target = process.env.HACINGHUB_SMOKE_OUT;
    if (target) fs.writeFileSync(target, JSON.stringify({ ok: true, title, url }));
    app.quit();
  });
  void mainWindow.loadURL(url);
}

function installMenu() {
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      {
        label: 'File',
        submenu: [{ role: 'quit' }],
      },
      {
        label: 'View',
        submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
      },
      {
        label: 'Help',
        submenu: [
          {
            label: 'Open HacingHub repository',
            click: () => void shell.openExternal('https://github.com/g3stavo73/HacingHub'),
          },
        ],
      },
    ]),
  );
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => mainWindow?.focus());
  app.whenReady().then(async () => {
    installMenu();
    try {
      const url = await startServer();
      createWindow(url);
    } catch (error) {
      dialog.showErrorBox('HacingHub could not start', error instanceof Error ? error.message : String(error));
      app.quit();
    }
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0 && mainWindow) mainWindow.show();
    });
  });

  app.on('before-quit', () => {
    quitting = true;
    serverProcess?.kill('SIGTERM');
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
