// App-level routes: health, settings, opening folders and yt-dlp updates.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BROWSERS } from '../lib/settings.js';

function openInFileManager(dir) {
  const cmd = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [dir], { detached: true, stdio: 'ignore' }).unref();
}

export function systemRoutes(api, { bins, ytdlp, settings, queue, history }) {
  api.get('/health', (req, res) => {
    res.json({ ok: true, bins: bins.found, ytdlp: ytdlp.status });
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
    openInFileManager(dir);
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
}
