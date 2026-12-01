import { useState } from 'react';

function formatDuration(sec) {
  if (!sec) return '';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Checkbox list of playlist tracks, with "all / none / first N" shortcuts. */
export default function TrackPicker({ items, selected, onChange }) {
  const [firstN, setFirstN] = useState(Math.min(10, items.length));
  const [open, setOpen] = useState(items.length <= 30);
  const count = selected.size;

  const toggle = (i) => {
    const next = new Set(selected);
    if (next.has(i)) next.delete(i);
    else next.add(i);
    onChange(next);
  };
  const selectRange = (n) => onChange(new Set(items.slice(0, n).map((_, i) => i)));

  return (
    <div className="picker">
      <div className="picker-bar">
        <strong>
          {count} de {items.length} {items.length === 1 ? 'faixa' : 'faixas'}
        </strong>
        <div className="picker-actions">
          <button className="link" onClick={() => selectRange(items.length)}>Todas</button>
          <button className="link" onClick={() => onChange(new Set())}>Nenhuma</button>
          <span className="picker-first">
            Só as primeiras
            <input
              type="number"
              className="small-number"
              min={1}
              max={items.length}
              value={firstN}
              onChange={(e) => setFirstN(Math.max(1, Math.min(items.length, Number(e.target.value) || 1)))}
            />
            <button className="secondary small-btn" onClick={() => selectRange(firstN)}>Aplicar</button>
          </span>
          <button className="link" onClick={() => setOpen((o) => !o)}>{open ? 'Esconder lista' : 'Escolher faixas'}</button>
        </div>
      </div>
      {open && (
        <ul className="track-list">
          {items.map((it, i) => (
            <li key={`${it.id}-${i}`}>
              <label className="track">
                <input type="checkbox" checked={selected.has(i)} onChange={() => toggle(i)} />
                <span className="track-num muted">{i + 1}.</span>
                <span className="track-title" title={it.title}>{it.title}</span>
                <span className="track-dur muted">{formatDuration(it.duration)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
