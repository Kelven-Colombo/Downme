// Electron main process: starts the local server and opens a window pointing at it.
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, shell } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from '../server/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

let server = null;
let win = null;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(start);
}

async function start() {
  const binDir = app.isPackaged ? path.join(process.resourcesPath, 'bin') : path.join(root, 'bin');
  try {
    server = await createServer({
      host: '127.0.0.1',
      port: 0,
      dataDir: app.getPath('userData'),
      binDir,
      webDir: path.join(root, 'web', 'dist'),
    });
  } catch (err) {
    dialog.showErrorBox('Downme', `Não foi possível iniciar o Downme.\n\n${err.message}`);
    app.quit();
    return;
  }

  ipcMain.handle('pick-folder', async (_e, current) => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Escolha a pasta de downloads',
      defaultPath: typeof current === 'string' ? current : undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : res.filePaths[0];
  });

  win = new BrowserWindow({
    width: 900,
    height: 760,
    minWidth: 420,
    minHeight: 500,
    title: 'Downme',
    autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0a101d' : '#f4f6fb',
    webPreferences: {
      preload: path.join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  });

  // Links that try to open a new window go to the real browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(server.url)) e.preventDefault();
  });

  console.log(`Downme server em ${server.url}`);
  win.loadURL(server.url);
}

app.on('window-all-closed', () => app.quit());

app.on('before-quit', async (e) => {
  if (!server) return;
  e.preventDefault();
  const s = server;
  server = null;
  await s.close().catch(() => {});
  app.quit();
});
