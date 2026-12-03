// Presets: list, create, duplicate, edit, delete, cover toggle, reset.
import { OPTIONS } from '../lib/presetSchema.js';

const notFound = (res) => res.status(404).json({ error: { message: 'Preset não encontrado' } });

export function presetRoutes(api, { presets, settings }) {
  api.get('/presets', (req, res) => res.json(presets.list()));
  api.get('/preset-options', (req, res) => res.json(OPTIONS));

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
    return p ? res.json(p) : notFound(res);
  });

  api.post('/presets/:id/reset', (req, res) => {
    const p = presets.reset(req.params.id);
    return p ? res.json(p) : notFound(res);
  });
}
