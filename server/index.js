// Local HTTP server. Electron loads the UI from here; the same API will serve a PWA later.
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Settings, BROWSERS } from './lib/settings.js';
import { PresetStore } from './lib/presets.js';
import { OPTIONS } from './lib/presetSchema.js';
import { resolveBins } from './lib/bins.js';
import { YtDlp } from './lib/ytdlp.js';
import { DownloadQueue } from './lib/queue.js';
import { History } from './lib/history.js';
import { parseYouTubeUrl } from './lib/url.js';
import { translateError } from './lib/errors.js';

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

  api.get('/health', (req, res) => {
    res.json({ ok: true, bins: bins.found, ytdlp: ytdlp.status });
  });

  api.post('/inspect', async (req, res) => {
    const parsed = parseYouTubeUrl(req.body?.url);
    if (!parsed.ok) return res.status(400).json({ error: { message: parsed.error } });

    // "only" lets the user pick just the video out of a playlist/mix link.
    const only = req.body?.only === 'video' && parsed.videoUrl;
    const kind = only ? 'video' : parsed.kind;
    const url = only ? parsed.videoUrl : parsed.url;
    const mixLimit = Math.min(200, Math.max(1, Number(req.body?.mixLimit) || settings.get().mixLimit));

    const ctl = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) ctl.abort();
    });
    try {
      const info = await ytdlp.inspect(url, { kind, mixLimit, signal: ctl.signal });
      // inspect() reports 'video' when YouTube returns a single video (e.g. no Mix exists for it).
      const finalKind = info.kind === 'video' ? 'video' : kind;
      res.json({ ...info, kind: finalKind, link: parsed, mixLimit: finalKind === 'mix' ? mixLimit : null });
    } catch (err) {
      if (err.canceled) return;
      if (err.timedOut) {
        return res.status(504).json({
          error: {
            code: 'timeout',
            message: 'O YouTube demorou demais para responder.',
            action: 'Confira a internet e tente de novo.',
          },
        });
      }
      res.status(502).json({ error: translateError(`${err.stderr}\n${err.message}`) });
    }
  });

  api.get('/presets', (req, res) => res.json(presets.list()));
  api.get('/preset-options', (req, res) => res.json(OPTIONS));

  const notFound = (res) => res.status(404).json({ error: { message: 'Preset não encontrado' } });

  api.post('/presets', (req, res) => res.json(presets.create(req.body || {})));
  api.post('/presets/:id/duplicate', (req, res) => {
    const p = presets.duplicate(req.params.id);
    return p ? res.json(p) : notFound(res);
  });
  api.put('/presets/:id', (req, res) => {
    if (presets.get(req.params.id)?.factory) {
      return res.status(403).json({ error: { message: 'Presets de fábrica não podem ser editados. Use "Duplicar".' } });
    }
    const p = presets.update(req.params.id, req.body || {});
    return p ? res.json(p) : notFound(res);
  });
  api.delete('/presets/:id', (req, res) => {
    if (presets.get(req.params.id)?.factory) {
      return res.status(403).json({ error: { message: 'Presets de fábrica não podem ser excluídos.' } });
    }
    if (!presets.remove(req.params.id)) return notFound(res);
    // If it was a default, fall back to the factory compat preset.
    const s = settings.get();
    if (s.defaultAudioPreset === req.params.id) settings.update({ defaultAudioPreset: 'audio-compat' });
    if (s.defaultVideoPreset === req.params.id) settings.update({ defaultVideoPreset: 'video-compat' });
    res.json({ ok: true });
  });

  api.patch('/presets/:id', (req, res) => {
    if (typeof req.body?.coverEmbed !== 'boolean') return res.status(400).json({ error: { message: 'coverEmbed inválido' } });
    const p = presets.setCoverEmbed(req.params.id, req.body.coverEmbed);
    if (!p) return res.status(404).json({ error: { message: 'Preset não encontrado' } });
    res.json(p);
  });

  api.post('/presets/:id/reset', (req, res) => {
    const p = presets.reset(req.params.id);
    if (!p) return res.status(404).json({ error: { message: 'Preset não encontrado' } });
    res.json(p);
  });

  api.post('/downloads', (req, res) => {
    const { mode, presetId, items, group } = req.body || {};
    if (!['audio', 'video'].includes(mode)) return res.status(400).json({ error: { message: 'Escolha Áudio ou Vídeo.' } });
    const preset = presets.get(presetId);
    if (!preset || preset.kind !== mode) return res.status(400).json({ error: { message: 'Preset inválido.' } });
    if (!Array.isArray(items) || items.length === 0 || items.length > 5000) {
      return res.status(400).json({ error: { message: 'Nada para baixar.' } });
    }
    const clean = [];
    for (const item of items) {
      const parsed = parseYouTubeUrl(item?.url);
      if (!parsed.ok || parsed.kind !== 'video') return res.status(400).json({ error: { message: 'Item com link inválido.' } });
      clean.push({
        url: parsed.url,
        videoId: parsed.videoId,
        title: typeof item.title === 'string' ? item.title.slice(0, 300) : parsed.url,
        trackNumber: Number.isInteger(item.trackNumber) ? item.trackNumber : undefined,
      });
    }
    const g = group && typeof group.title === 'string'
      ? { id: String(group.id || Date.now()), title: group.title.slice(0, 200), size: clean.length }
      : null;
    res.json(queue.add(clean, { mode, preset, group: g }));
  });

  api.get('/jobs', (req, res) => res.json(queue.list()));
  api.post('/jobs/:id/cancel', (req, res) => res.json({ ok: queue.cancel(req.params.id) }));
  api.post('/jobs/:id/retry', (req, res) => res.json({ ok: queue.retry(req.params.id) }));
  api.post('/jobs/clear', (req, res) => res.json({ removed: queue.clearFinished() }));
  api.get('/jobs/:id/log', (req, res) => {
    const text = queue.logText(req.params.id);
    if (text === null) return res.status(404).send('');
    res.type('text/plain').send(text);
  });

  // Server-Sent Events: live queue updates for the UI.
  api.get('/events', (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    const send = (event, data) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    send('snapshot', queue.list());
    const onJob = (j) => send('job', j);
    const onRemoved = (ids) => send('removed', ids);
    const onHistory = () => send('history', {});
    queue.on('job', onJob);
    queue.on('removed', onRemoved);
    history.on('changed', onHistory);
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => {
      clearInterval(ping);
      queue.off('job', onJob);
      queue.off('removed', onRemoved);
      history.off('changed', onHistory);
    });
  });

  api.get('/history', (req, res) => res.json(history.list()));
  api.post('/history/remove', (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter((x) => typeof x === 'string') : [];
    res.json({ removed: history.remove(ids) });
  });
  api.post('/history/clear', (req, res) => res.json({ removed: history.clear() }));

  // "Baixar de novo": same link, same preset (the current version if it still exists).
  // Entries from the same playlist go back to the queue as one group.
  api.post('/history/redownload', (req, res) => {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const entries = ids.map((id) => history.get(id)).filter(Boolean);
    if (!entries.length) return res.status(404).json({ error: { message: 'Nada para baixar.' } });

    const batches = new Map();
    for (const e of entries) {
      const preset = presets.get(e.presetId) || e.preset;
      if (!preset) continue;
      const key = `${e.groupId || e.id}|${preset.id}`;
      if (!batches.has(key)) batches.set(key, { mode: e.mode, preset, groupTitle: e.groupTitle, items: [] });
      batches.get(key).items.push({ url: e.url, videoId: e.videoId, title: e.title, trackNumber: e.trackNumber ?? undefined });
    }
    const created = [];
    for (const b of batches.values()) {
      b.items.sort((x, y) => (x.trackNumber || 0) - (y.trackNumber || 0));
      const group = b.groupTitle ? { id: `redo-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: b.groupTitle, size: b.items.length } : null;
      created.push(...queue.add(b.items, { mode: b.mode, preset: b.preset, group }));
    }
    res.json(created);
  });

  api.get('/settings', (req, res) => res.json({ ...settings.get(), browsers: BROWSERS.filter(Boolean) }));
  api.put('/settings', (req, res) => res.json(settings.update(req.body || {})));

  // Opens the output folder, or the folder of one finished download. Never an arbitrary path.
  api.post('/open-folder', (req, res) => {
    let dir = settings.get().outputDir;
    const { jobId, historyId } = req.body || {};
    if (jobId || historyId) {
      const output = jobId ? queue.get(jobId)?.output : history.get(historyId)?.output;
      if (!output) return res.status(404).json({ error: { message: 'Arquivo não encontrado.' } });
      dir = path.dirname(output);
      if (!fs.existsSync(dir)) return res.status(404).json({ error: { message: 'A pasta não existe mais.' } });
    }
    fs.mkdirSync(dir, { recursive: true });
    if (process.platform === 'win32') spawn('explorer.exe', [dir], { detached: true, stdio: 'ignore' }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [dir], { detached: true, stdio: 'ignore' }).unref();
    res.json({ ok: true });
  });

  api.get('/ytdlp', async (req, res) => {
    if (!ytdlp.status.version) await ytdlp.version().catch(() => {});
    res.json({ ...ytdlp.status, updating: !!ytdlp.updating, found: bins.found });
  });
  api.post('/ytdlp/update', async (req, res) => {
    const running = queue.list().some((j) => j.status === 'running');
    if (running) return res.status(409).json({ error: { message: 'Espere os downloads terminarem para atualizar.' } });
    res.json(await ytdlp.update());
  });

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
