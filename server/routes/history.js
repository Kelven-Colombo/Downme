// Download history: list, remove, clear and "Baixar de novo".
export function historyRoutes(api, { history, presets, queue }) {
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
}
