// Local HTTP server. Electron loads the UI from here; the same API will serve a PWA later.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Settings } from './lib/settings.js';
import { PresetStore } from './lib/presets.js';
import { resolveBins } from './lib/bins.js';
import { YtDlp } from './lib/ytdlp.js';
import { DownloadQueue } from './lib/queue.js';
import { History } from './lib/history.js';
import { systemRoutes } from './routes/system.js';
import { presetRoutes } from './routes/presets.js';
import { downloadRoutes } from './routes/downloads.js';
import { historyRoutes } from './routes/history.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function createServer({
  host = '127.0.0.1',
  port = 0,
  dataDir,
  binDir = path.join(ROOT, 'bin'),
  webDir = path.join(ROOT, 'web', 'dist'),
  extraOrigins = [],
} = {}) {
  fs.mkdirSync(dataDir, { recursive: true });
  const settings = new Settings(dataDir);
  const presets = new PresetStore(dataDir);
  const bins = resolveBins({ binDir, dataDir });
  const ytdlp = new YtDlp({ bins, getSettings: () => settings.get() });
  const queue = new DownloadQueue({ ytdlp, bins, settings, presets, dataDir });
  const history = new History(dataDir);
  queue.on('finished', (job, preset) => history.add(job, preset));

  const app = express();
  app.disable('x-powered-by');
  let actualPort = port;

  // Only our own UI may call the API: blocks other websites (CSRF / DNS rebinding) from
  // talking to this local server.
  app.use((req, res, next) => {
    const allowedHosts = new Set([`127.0.0.1:${actualPort}`, `localhost:${actualPort}`]);
    const allowedOrigins = new Set([...[...allowedHosts].map((h) => `http://${h}`), ...extraOrigins]);
    const hostOk = allowedHosts.has(req.headers.host) || extraOrigins.some((o) => o.endsWith(`//${req.headers.host}`));
    if (!hostOk) return res.status(403).send('Forbidden');
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.has(origin)) return res.status(403).send('Forbidden');
    next();
  });
  app.use(express.json({ limit: '1mb' }));

  const api = express.Router();
  const deps = { bins, ytdlp, queue, history, presets, settings };
  systemRoutes(api, deps);
  presetRoutes(api, deps);
  downloadRoutes(api, deps);
  historyRoutes(api, deps);

  app.use('/api', api);

  if (fs.existsSync(webDir)) {
    app.use((req, res, next) => {
      res.set(
        'Content-Security-Policy',
        "default-src 'self'; img-src 'self' data: https://*.ytimg.com https://*.ggpht.com https://*.googleusercontent.com; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; base-uri 'none'",
      );
      next();
    });
    app.use(express.static(webDir));
    app.get('/{*splat}', (req, res) => res.sendFile(path.join(webDir, 'index.html')));
  }

  const server = await new Promise((resolve, reject) => {
    const s = app.listen(port, host, () => resolve(s));
    s.on('error', reject);
  });
  actualPort = server.address().port;

  // Keep yt-dlp current: YouTube breaks old versions often.
  if (bins.found.ytdlp && settings.get().autoUpdateYtdlp) ytdlp.update();
  else ytdlp.version().catch(() => {});

  return {
    port: actualPort,
    url: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise((resolve) => {
        queue.cancelAll();
        history.flush();
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
