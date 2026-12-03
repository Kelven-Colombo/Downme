import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { presetSummary } from '../presetText.js';
import PresetEditor from './PresetEditor.jsx';
import Icon from './Icon.jsx';

function PresetRow({ preset, onChanged, onEdit, onDuplicate }) {
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    try {
      await fn();
      await onChanged();
    } finally {
      setBusy(false);
    }
  };
  const coverEditable = preset.cover && !preset.cover.unsupported;

  return (
    <li className="preset-row">
      <div>
        <div className="preset-name">
          {preset.name}
          {preset.isDefault && <span className="tag">padrão</span>}
          {!preset.factory && <span className="tag alt">meu</span>}
          {preset.modified && <span className="tag alt">alterado</span>}
        </div>
        <div className="muted small">{presetSummary(preset)}</div>
        {preset.factory && <div className="muted small">{preset.description}</div>}
        {preset.id === 'audio-compat' && preset.cover?.embed && (
          <div className="small warn-text">Alguns rádios de carro antigos não tocam MP3 com capa.</div>
        )}
      </div>
      <div className="preset-controls">
        {coverEditable && (
          <label className="switch">
            <input type="checkbox" checked={preset.cover.embed} disabled={busy} onChange={(e) => run(() => api.setCover(preset.id, e.target.checked))} />
            Baixar capa
          </label>
        )}
        <div className="preset-buttons">
          {!preset.factory && <button className="link" disabled={busy} onClick={() => onEdit(preset)}>Editar</button>}
          <button className="link" disabled={busy} onClick={() => onDuplicate(preset)}>Duplicar</button>
          {preset.modified && (
            <button className="link" disabled={busy} onClick={() => run(() => api.resetPreset(preset.id))}>Restaurar padrão</button>
          )}
          {!preset.factory &&
            (confirmDelete ? (
              <>
                <button className="link danger" disabled={busy} onClick={() => run(() => api.deletePreset(preset.id))}>Confirmar exclusão</button>
                <button className="link" onClick={() => setConfirmDelete(false)}>Não</button>
              </>
            ) : (
              <button className="link" disabled={busy} onClick={() => setConfirmDelete(true)}>Excluir</button>
            ))}
        </div>
      </div>
    </li>
  );
}

export default function PresetManager({ presets, onChanged }) {
  const [options, setOptions] = useState(null);
  const [editing, setEditing] = useState(null); // { preset, isNew }

  useEffect(() => {
    api.presetOptions().then(setOptions).catch(() => {});
  }, []);

  function startNew(kind) {
    const base = presets.find((p) => p.kind === kind && p.isDefault) || presets.find((p) => p.kind === kind);
    const draft = structuredClone(base);
    draft.name = kind === 'audio' ? 'Meu preset de áudio' : 'Meu preset de vídeo';
    setEditing({ preset: draft, isNew: true });
  }

  // Duplicating opens the copy straight in the editor.
  async function duplicate(preset) {
    const copy = await api.duplicatePreset(preset.id);
    await onChanged();
    setEditing({ preset: copy, isNew: false });
  }

  async function save(p) {
    if (editing.isNew) await api.createPreset(p);
    else await api.updatePreset(p.id, p);
    await onChanged();
    setEditing(null);
  }

  const section = (kind, title) => (
    <>
      <div className="section-head">
        <h2>{title}</h2>
        <button className="secondary with-icon" disabled={!options} onClick={() => startNew(kind)}><Icon name="plus" size={16} /> Novo preset</button>
      </div>
      <ul className="preset-list">
        {presets
          .filter((p) => p.kind === kind)
          .map((p) => (
            <PresetRow
              key={p.id}
              preset={p}
              onChanged={onChanged}
              onEdit={(preset) => setEditing({ preset, isNew: false })}
              onDuplicate={duplicate}
            />
          ))}
      </ul>
    </>
  );

  return (
    <section className="card">
      <p className="muted small">
        Os 3 presets de fábrica não podem ser editados (só a capa). Para mudar algo, clique em "Duplicar" e edite a cópia,
        ou crie um "Novo preset".
      </p>
      {section('audio', 'Presets de áudio')}
      {section('video', 'Presets de vídeo')}
      {editing && options && (
        <PresetEditor initial={editing.preset} options={options} onSave={save} onCancel={() => setEditing(null)} />
      )}
    </section>
  );
}
