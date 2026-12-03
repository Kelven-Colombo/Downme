// Link inspection, the download queue and its live updates (SSE).
import { parseYouTubeUrl } from '../lib/url.js';
import { translateError } from '../lib/errors.js';

export function downloadRoutes(api, { ytdlp, queue, history, presets, settings }) {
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
}
