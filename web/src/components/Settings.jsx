import { useEffect, useState } from 'react';
import { api } from '../api.js';
import PresetManager from './PresetManager.jsx';
import Icon from './Icon.jsx';

const BROWSER_LABEL = {
  '': 'Nenhum',
  firefox: 'Firefox (recomendado)',
  chrome: 'Google Chrome',
  edge: 'Microsoft Edge',
  brave: 'Brave',
  opera: 'Opera',
  vivaldi: 'Vivaldi',
};

export default function Settings({ settings, presets, onSettings, onPresetsChanged }) {
  const [form, setForm] = useState(settings);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);
  const [yt, setYt] = useState(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    api.ytdlp().then(setYt).catch(() => {});
  }, []);

  const set = (key, value) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  };

  async function save() {
    setError(null);
    try {
      const next = await api.saveSettings(form);
      onSettings({ ...form, ...next });
      setForm((f) => ({ ...f, ...next }));
      setSaved(true);
    } catch (err) {
      setError(err.info?.message || 'Não foi possível salvar.');
    }
  }

  async function pickFolder() {
    const dir = await window.downme?.pickFolder?.(form.outputDir);
    if (dir) set('outputDir', dir);
  }

  async function updateNow() {
    setUpdating(true);
    try {
      await api.updateYtdlp();
    } catch (err) {
      setError(err.info?.message);
    }
    setYt(await api.ytdlp().catch(() => yt));
    setUpdating(false);
  }

  const audio = presets.filter((p) => p.kind === 'audio');
  const video = presets.filter((p) => p.kind === 'video');

  return (
    <main className="settings">
      <section className="card">
        <h2>Pasta de downloads</h2>
        <div className="url-row">
          <input className="url-input" value={form.outputDir} onChange={(e) => set('outputDir', e.target.value)} spellCheck={false} />
          {window.downme?.pickFolder && <button className="secondary" onClick={pickFolder}>Escolher…</button>}
        </div>
        <label className="check">
          <input type="checkbox" checked={form.trackNumberPrefix} onChange={(e) => set('trackNumberPrefix', e.target.checked)} />
          Em playlists, colocar o número da faixa no começo do nome (01 - Artista - Música)
        </label>
        <label className="check">
          <input type="checkbox" checked={form.folderPerPlaylist} onChange={(e) => set('folderPerPlaylist', e.target.checked)} />
          Criar uma pasta para cada playlist
        </label>
      </section>

      <section className="card">
        <h2>Presets padrão</h2>
        <div className="grid2">
          <label>
            Áudio
            <select value={form.defaultAudioPreset} onChange={(e) => set('defaultAudioPreset', e.target.value)}>
              {audio.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>
            Vídeo
            <select value={form.defaultVideoPreset} onChange={(e) => set('defaultVideoPreset', e.target.value)}>
              {video.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>
            Abrir com
            <select value={form.defaultMode} onChange={(e) => set('defaultMode', e.target.value)}>
              <option value="audio">Áudio</option>
              <option value="video">Vídeo</option>
            </select>
          </label>
        </div>
      </section>

      <PresetManager presets={presets} onChanged={onPresetsChanged} />

      <section className="card">
        <h2>Navegador (cookies)</h2>
        <p className="muted small">
          Se aparecer o erro "o YouTube pediu confirmação de que você não é um robô", escolha o navegador em que você
          usa o YouTube. O Downme usa o login dele só para baixar. No Chrome e no Edge pode ser preciso fechar o navegador
          antes; o Firefox costuma funcionar melhor.
        </p>
        <select value={form.cookiesBrowser} onChange={(e) => set('cookiesBrowser', e.target.value)}>
          {['', ...(settings.browsers || [])].map((b) => (
            <option key={b} value={b}>{BROWSER_LABEL[b] || b}</option>
          ))}
        </select>
      </section>

      <section className="card">
        <h2>Ritmo dos downloads</h2>
        <p className="muted small">
          A pausa entre faixas evita que o YouTube bloqueie os downloads, e a conversão de uma faixa já acontece durante a
          pausa da próxima. Recomendado: 1 download por vez e pausa de 3 a 8 segundos.
        </p>
        <div className="grid2">
          <label>
            Downloads ao mesmo tempo
            <input type="number" min={1} max={3} value={form.concurrency} onChange={(e) => set('concurrency', Number(e.target.value))} />
          </label>
          <label>
            Pausa mínima (s)
            <input type="number" min={0} max={120} value={form.pauseMinSec} onChange={(e) => set('pauseMinSec', Number(e.target.value))} />
          </label>
          <label>
            Pausa máxima (s)
            <input type="number" min={0} max={300} value={form.pauseMaxSec} onChange={(e) => set('pauseMaxSec', Number(e.target.value))} />
          </label>
          <label>
            Itens de um Mix
            <input type="number" min={1} max={200} value={form.mixLimit} onChange={(e) => set('mixLimit', Number(e.target.value))} />
          </label>
        </div>
      </section>

      <section className="card">
        <h2>Atualização</h2>
        <p className="muted small">
          O YouTube muda com frequência. O Downme atualiza o componente de download (yt-dlp) sozinho ao abrir.
        </p>
        <div className="status-line">
          Versão: <strong>{yt?.version || '—'}</strong>
          {yt?.lastResult === 'up-to-date' && <span className="muted">· atualizado</span>}
          {yt?.lastResult === 'updated' && <span className="muted">· acabou de ser atualizado</span>}
          {yt?.lastResult === 'error' && <span className="warn-text">· não foi possível verificar</span>}
          <button className="secondary with-icon" disabled={updating || yt?.updating} onClick={updateNow}>
            <Icon name="refresh" size={16} />
            {updating || yt?.updating ? 'Atualizando…' : 'Atualizar agora'}
          </button>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.autoUpdateYtdlp} onChange={(e) => set('autoUpdateYtdlp', e.target.checked)} />
          Atualizar sozinho ao abrir
        </label>
      </section>

      <div className="save-bar">
        {error && <span className="warn-text">{error}</span>}
        {saved && <span className="muted">Salvo.</span>}
        <button className="primary" onClick={save}>Salvar configurações</button>
      </div>
    </main>
  );
}
