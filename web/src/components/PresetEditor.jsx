import { useEffect, useState } from 'react';
import Icon from './Icon.jsx';
import {
  FORMAT_LABEL,
  rateLabel,
  heightLabel,
  fpsLabel,
  coverSizeLabel,
  qualityLabel,
  templateLabel,
  presetWarnings,
} from '../presetText.js';

const COVER_FORMATS = ['mp3', 'm4a', 'flac'];

// <select> values are strings; null becomes "orig".
const enc = (v) => (v === null || v === undefined ? 'orig' : String(v));
const dec = (s) => (s === 'orig' ? null : Number(s));

function Row({ label, hint, children }) {
  return (
    <div className="ed-row">
      <div className="ed-label">
        {label}
        {hint && <div className="muted small">{hint}</div>}
      </div>
      <div className="ed-value">{children}</div>
    </div>
  );
}

function Select({ value, options, label, onChange }) {
  return (
    <select value={enc(value)} onChange={(e) => onChange(dec(e.target.value))}>
      {options.map((o) => (
        <option key={enc(o)} value={enc(o)}>{label(o)}</option>
      ))}
    </select>
  );
}

/**
 * Edits a draft preset. The server validates and normalizes on save, so this only has to offer
 * valid choices and hide the ones that don't apply.
 */
export default function PresetEditor({ initial, options, onSave, onCancel }) {
  const [p, setP] = useState(() => structuredClone(initial));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const set = (path, value) =>
    setP((prev) => {
      const next = structuredClone(prev);
      const keys = path.split('.');
      let o = next;
      for (const k of keys.slice(0, -1)) o = o[k] ??= {};
      o[keys.at(-1)] = value;
      return next;
    });

  async function save() {
    setSaving(true);
    setError(null);
    try {
      await onSave(p);
    } catch (err) {
      setError(err.info?.message || 'Não foi possível salvar.');
      setSaving(false);
    }
  }

  // Esc closes the window, like the X and the Cancelar button.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  const a = p.audio || {};
  const v = p.video || {};
  const fmt = a.format || 'mp3';
  const warnings = presetWarnings(p);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="ed-title">
        <div className="modal-head">
          <h2 id="ed-title">{p.kind === 'audio' ? 'Preset de áudio' : 'Preset de vídeo'}</h2>
          <button className="close-btn" onClick={onCancel} aria-label="Fechar" title="Fechar">
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="ed-table">
          <Row label="Nome">
            <input value={p.name} maxLength={40} onChange={(e) => set('name', e.target.value)} />
          </Row>

          {p.kind === 'audio' ? (
            <>
              <Row label="Formato">
                <select value={fmt} onChange={(e) => set('audio.format', e.target.value)}>
                  {options.audioFormats.map((f) => (
                    <option key={f} value={f}>{FORMAT_LABEL[f]}</option>
                  ))}
                </select>
              </Row>

              {fmt === 'mp3' && (
                <Row label="Bitrate" hint="Constante (CBR) toca em qualquer aparelho.">
                  <div className="ed-inline">
                    <select value={a.mode || 'cbr'} onChange={(e) => set('audio.mode', e.target.value)}>
                      <option value="cbr">Constante (CBR)</option>
                      <option value="vbr">Variável (VBR)</option>
                    </select>
                    {a.mode === 'vbr' ? (
                      <Select
                        value={a.vbrQuality ?? 2}
                        options={options.vbrQualities}
                        label={(q) => `V${q}${q === 0 ? ' (melhor)' : q === 6 ? ' (menor arquivo)' : ''}`}
                        onChange={(q) => set('audio.vbrQuality', q)}
                      />
                    ) : (
                      <Select value={a.bitrateKbps ?? 192} options={options.mp3Bitrates} label={(b) => `${b} kbps`} onChange={(b) => set('audio.bitrateKbps', b)} />
                    )}
                  </div>
                </Row>
              )}
              {(fmt === 'm4a' || fmt === 'opus') && (
                <Row label="Bitrate">
                  <Select
                    value={a.bitrateKbps ?? 160}
                    options={fmt === 'm4a' ? options.aacBitrates : options.opusBitrates}
                    label={(b) => `${b} kbps`}
                    onChange={(b) => set('audio.bitrateKbps', b)}
                  />
                  {fmt === 'opus' && <div className="muted small">Só é usado se for preciso reconverter. Normalmente o Opus do YouTube é salvo sem mexer.</div>}
                </Row>
              )}

              {fmt !== 'opus' && (
                <Row label="Taxa de amostragem">
                  <Select value={a.sampleRate ?? null} options={options.sampleRates} label={rateLabel} onChange={(r) => set('audio.sampleRate', r)} />
                </Row>
              )}

              <Row label="Canais">
                <Select value={a.channels ?? 2} options={options.channels} label={(c) => (c === 2 ? 'Estéreo' : 'Mono')} onChange={(c) => set('audio.channels', c)} />
              </Row>

              <Row label="Normalizar volume" hint="Deixa as músicas com volume parecido, sem precisar mexer no som a cada faixa.">
                <label className="switch">
                  <input type="checkbox" checked={!!a.normalize} onChange={(e) => set('audio.normalize', e.target.checked)} />
                  {a.normalize ? 'Ligado' : 'Desligado'}
                </label>
              </Row>

              {COVER_FORMATS.includes(fmt) && (
                <Row label="Capa">
                  <div className="ed-inline">
                    <label className="switch">
                      <input
                        type="checkbox"
                        checked={!!p.cover?.embed}
                        onChange={(e) => set('cover', { ...(p.cover || {}), embed: e.target.checked, size: p.cover?.size ?? 300 })}
                      />
                      Baixar capa
                    </label>
                    {p.cover?.embed && (
                      <Select value={p.cover.size ?? null} options={options.coverSizes} label={coverSizeLabel} onChange={(s) => set('cover.size', s)} />
                    )}
                  </div>
                </Row>
              )}

              {fmt === 'mp3' && (
                <Row label="Tag (título e artista)">
                  <div className="ed-inline">
                    <select value={String(a.id3Version ?? 3)} onChange={(e) => set('audio.id3Version', Number(e.target.value))}>
                      <option value="3">ID3v2.3 (mais compatível)</option>
                      <option value="4">ID3v2.4</option>
                    </select>
                    <label className="switch">
                      <input type="checkbox" checked={a.id3v1 ?? true} onChange={(e) => set('audio.id3v1', e.target.checked)} />
                      + ID3v1 (rádios bem antigos)
                    </label>
                  </div>
                </Row>
              )}
            </>
          ) : (
            <>
              <Row label="Modo">
                <select value={v.reencode === false ? 'copy' : 'h264'} onChange={(e) => set('video.reencode', e.target.value === 'h264')}>
                  <option value="h264">Converter para H.264 (abre em qualquer aparelho)</option>
                  <option value="copy">Manter o original (mais rápido)</option>
                </select>
              </Row>
              <Row label="Resolução máxima">
                <Select value={v.maxHeight ?? null} options={options.videoHeights} label={heightLabel} onChange={(h) => set('video.maxHeight', h)} />
              </Row>
              <Row label="FPS máximo">
                <Select value={v.maxFps ?? null} options={options.videoFps} label={fpsLabel} onChange={(f) => set('video.maxFps', f)} />
              </Row>
              {v.reencode !== false && (
                <>
                  <Row label="Qualidade da imagem">
                    <Select value={v.crf ?? 21} options={options.videoQualities} label={(q) => qualityLabel[q]} onChange={(q) => set('video.crf', q)} />
                  </Row>
                  <Row label="Formato do arquivo">
                    <select value={v.container === 'mkv' ? 'mkv' : 'mp4'} onChange={(e) => set('video.container', e.target.value)}>
                      <option value="mp4">MP4 (mais compatível)</option>
                      <option value="mkv">MKV</option>
                    </select>
                  </Row>
                  <Row label="Perfil compatível" hint="Garante que TVs e centrais antigas abram o vídeo.">
                    <label className="switch">
                      <input type="checkbox" checked={v.compatProfile ?? true} onChange={(e) => set('video.compatProfile', e.target.checked)} />
                      {v.compatProfile ?? true ? 'Ligado' : 'Desligado'}
                    </label>
                  </Row>
                  <Row label="Áudio do vídeo">
                    <div className="ed-inline">
                      <Select value={p.audio?.bitrateKbps ?? 128} options={options.aacBitrates} label={(b) => `AAC ${b} kbps`} onChange={(b) => set('audio.bitrateKbps', b)} />
                      <Select
                        value={p.audio?.sampleRate === undefined ? 44100 : p.audio.sampleRate}
                        options={options.sampleRates}
                        label={rateLabel}
                        onChange={(r) => set('audio.sampleRate', r)}
                      />
                    </div>
                  </Row>
                </>
              )}
            </>
          )}

          <Row label="Nome do arquivo">
            <div className="ed-inline">
              <select value={p.filename?.template || '{artist} - {title}'} onChange={(e) => set('filename.template', e.target.value)}>
                {options.templates.map((t) => (
                  <option key={t} value={t}>{templateLabel[t]}</option>
                ))}
              </select>
              <label className="switch">
                <input type="checkbox" checked={!!p.filename?.keepAccents} onChange={(e) => set('filename.keepAccents', e.target.checked)} />
                Manter acentos
              </label>
            </div>
          </Row>
        </div>

        {warnings.length > 0 && (
          <ul className="ed-warnings">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}

        <div className="modal-actions">
          {error && <span className="warn-text">{error}</span>}
          <button className="ghost" onClick={onCancel}>Cancelar</button>
          <button className="primary" disabled={saving || !p.name?.trim()} onClick={save}>Salvar preset</button>
        </div>
      </div>
    </div>
  );
}
