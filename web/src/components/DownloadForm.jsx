import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import TrackPicker from './TrackPicker.jsx';
import { presetSummary } from '../presetText.js';

const looksLikeLink = (s) => /(youtube\.com|youtu\.be)\//i.test(s);
const looksLikeMix = (s) => /[?&]list=RD(?!CLAK)/.test(s) && /[?&]v=|youtu\.be\//.test(s);

function formatDuration(sec) {
  if (!sec) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}

const KIND_LABEL = { video: 'Vídeo', playlist: 'Playlist', mix: 'Mix do YouTube' };

export default function DownloadForm({ presets, settings }) {
  const [url, setUrl] = useState('');
  const [only, setOnly] = useState(null); // 'video' | null (= everything)
  const [mixLimit, setMixLimit] = useState(settings.mixLimit || 25);
  const [info, setInfo] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [mode, setMode] = useState(settings.defaultMode || 'audio');
  const [presetId, setPresetId] = useState(null);
  const [notice, setNotice] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const ctlRef = useRef(null);

  // New list loaded: everything starts selected.
  useEffect(() => {
    setSelected(new Set((info?.items || []).map((_, i) => i)));
  }, [info]);

  const presetsOfMode = presets.filter((p) => p.kind === mode);
  const preset = presetsOfMode.find((p) => p.id === presetId) || null;

  // Pick the default preset whenever the mode changes.
  useEffect(() => {
    const def = mode === 'audio' ? settings.defaultAudioPreset : settings.defaultVideoPreset;
    const list = presets.filter((p) => p.kind === mode);
    setPresetId((list.find((p) => p.id === def) || list.find((p) => p.isDefault) || list[0])?.id || null);
  }, [mode, presets, settings]);

  function cancelInspect() {
    ctlRef.current?.abort();
    ctlRef.current = null;
    setLoading(false);
  }

  async function inspect(link, opts) {
    cancelInspect();
    if (!looksLikeLink(link)) {
      setInfo(null);
      setError(link.trim() ? { message: 'Cole um link do YouTube.' } : null);
      return;
    }
    const ctl = new AbortController();
    ctlRef.current = ctl;
    setLoading(true);
    setError(null);
    setInfo(null);
    try {
      const data = await api.inspect({ url: link, only: opts.only, mixLimit: opts.mixLimit }, ctl.signal);
      if (ctlRef.current === ctl) setInfo(data);
    } catch (err) {
      if (err.name !== 'AbortError' && ctlRef.current === ctl) setError(err.info);
    } finally {
      if (ctlRef.current === ctl) {
        ctlRef.current = null;
        setLoading(false);
      }
    }
  }

  // Debounced inspection while typing/pasting.
  useEffect(() => {
    const t = setTimeout(() => {
      if (url.trim()) inspect(url, { only, mixLimit });
      else {
        cancelInspect();
        setInfo(null);
        setError(null);
      }
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, only, mixLimit]);

  function onUrlChange(value) {
    setUrl(value);
    setNotice(null);
    // A Mix is endless: start with just the video, the user can widen it.
    setOnly(looksLikeMix(value) ? 'video' : null);
  }

  async function paste() {
    try {
      onUrlChange((await navigator.clipboard.readText()).trim());
    } catch {
      setError({ message: 'Não deu para colar. Use Ctrl+V no campo.' });
    }
  }

  async function download() {
    if (!info || !preset) return;
    const isGroup = info.kind !== 'video';
    // Keep the playlist position as the track number, even when only some tracks are picked.
    const items = info.items
      .map((it, i) => ({ url: it.url, title: it.title, trackNumber: i + 1 }))
      .filter((_, i) => !isGroup || selected.has(i));
    if (!items.length) return;
    try {
      const created = await api.download({
        mode,
        presetId: preset.id,
        items,
        group: isGroup ? { id: `${info.link.listId}-${Date.now()}`, title: info.title } : null,
      });
      setNotice(created.length === 1 ? 'Adicionado à fila.' : `${created.length} itens adicionados à fila.`);
      setUrl('');
      setInfo(null);
      setOnly(null);
    } catch (err) {
      setError(err.info);
    }
  }

  const link = info?.link;
  const showScopeChoice = link && link.videoId && (link.kind === 'playlist' || link.kind === 'mix');

  return (
    <section className="card form">
      <label className="field-label" htmlFor="url">Link do YouTube</label>
      <div className="url-row">
        <input
          id="url"
          className="url-input"
          placeholder="Cole aqui o link do vídeo ou da playlist"
          value={url}
          onChange={(e) => onUrlChange(e.target.value)}
          autoFocus
          spellCheck={false}
        />
        <button className="secondary with-icon" onClick={paste}><Icon name="paste" size={16} /> Colar</button>
      </div>

      {loading && (
        <div className="status-line">
          <span className="spinner" aria-hidden /> Buscando informações…
          <button className="link" onClick={cancelInspect}>Cancelar</button>
        </div>
      )}

      {error && (
        <div className="banner error" role="alert">
          <Icon name="error" className="banner-icon" />
          <div>
            <strong>{error.message}</strong>
            {error.action && <div>{error.action}</div>}
          </div>
        </div>
      )}

      {link?.kind === 'mix' && (
        <div className="banner info">
          <Icon name="info" className="banner-icon" />
          <div>
            Isso é um <strong>Mix do YouTube</strong>, não uma playlist. Ele não tem fim, então escolha quanto baixar.
          </div>
        </div>
      )}

      {showScopeChoice && (
        <div className="scope">
          <label className="radio">
            <input type="radio" checked={only === 'video'} onChange={() => setOnly('video')} />
            Só este vídeo
          </label>
          <label className="radio">
            <input type="radio" checked={only !== 'video'} onChange={() => setOnly(null)} />
            {link.kind === 'mix' ? (
              <>
                Os primeiros
                <input
                  type="number"
                  className="small-number"
                  min={1}
                  max={200}
                  value={mixLimit}
                  onChange={(e) => setMixLimit(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                  onFocus={() => setOnly(null)}
                />
                do Mix
              </>
            ) : (
              'A playlist inteira'
            )}
          </label>
        </div>
      )}

      {info && (
        <div className="preview">
          {info.thumbnail && <img className="thumb" src={info.thumbnail} alt="" referrerPolicy="no-referrer" />}
          <div className="preview-text">
            <span className={`kind kind-${info.kind}`}>{KIND_LABEL[info.kind]}</span>
            <div className="preview-title">{info.title}</div>
            <div className="muted">
              {info.kind === 'video'
                ? [info.uploader, formatDuration(info.duration)].filter(Boolean).join(' · ')
                : `${info.count} ${info.count === 1 ? 'item' : 'itens'}${info.skipped ? ` (${info.skipped} indisponíveis foram pulados)` : ''}`}
            </div>
          </div>
        </div>
      )}

      {info && info.kind !== 'video' && info.items.length > 0 && (
        <TrackPicker items={info.items} selected={selected} onChange={setSelected} />
      )}

      <div className="options">
        <div className="segmented" role="tablist">
          <button className={mode === 'audio' ? 'active' : ''} onClick={() => setMode('audio')}><Icon name="music" size={16} /> Áudio</button>
          <button className={mode === 'video' ? 'active' : ''} onClick={() => setMode('video')}><Icon name="video" size={16} /> Vídeo</button>
        </div>
        <select className="preset-select" value={presetId || ''} onChange={(e) => setPresetId(e.target.value)}>
          {presetsOfMode.filter((p) => p.factory).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.isDefault ? ' (recomendado)' : ''}
            </option>
          ))}
          {presetsOfMode.some((p) => !p.factory) && (
            <optgroup label="Meus presets">
              {presetsOfMode.filter((p) => !p.factory).map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </optgroup>
          )}
        </select>
      </div>
      {preset && (
        <p className="preset-desc muted">
          {preset.factory ? preset.description : presetSummary(preset)}
          {preset.factory && preset.cover && !preset.cover.unsupported && <> Capa: {preset.cover.embed ? 'sim' : 'não'}.</>}
        </p>
      )}

      {(() => {
        const n = info ? (info.kind === 'video' ? 1 : selected.size) : 0;
        return (
          <button className="primary big" disabled={!info || loading || !preset || n === 0} onClick={download}>
            <Icon name="download" size={20} />
            {info && info.kind !== 'video' && n === 0 ? 'Escolha ao menos uma faixa' : `Baixar${n > 1 ? ` ${n} itens` : ''}`}
          </button>
        );
      })()}
      {notice && <div className="notice">{notice}</div>}
    </section>
  );
}
