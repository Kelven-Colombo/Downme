import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import { groupItems, formatDate } from '../grouping.js';

const PAGE = 40;

function Badge({ entry }) {
  return (
    <span className={`badge badge-${entry.mode}`}>
      {entry.mode === 'video' ? '🎬 Vídeo' : '🎵 Áudio'}
      {entry.presetName ? ` · ${entry.presetName}` : ''}
    </span>
  );
}

function useFlash() {
  const [msg, setMsg] = useState(null);
  const flash = (text) => {
    setMsg(text);
    setTimeout(() => setMsg(null), 2500);
  };
  return [msg, flash];
}

function EntryRow({ entry, inGroup, onFlash }) {
  return (
    <li className={`job job-${entry.status}`}>
      <div className="job-icon" aria-hidden>{entry.status === 'warning' ? '⚠' : '✔'}</div>
      <div className="job-body">
        <div className="job-title" title={entry.title}>
          {inGroup && entry.trackNumber ? <span className="muted">{entry.trackNumber}. </span> : null}
          {entry.title}
        </div>
        <div className="job-phase muted">
          {!entry.exists && <span className="warn-text">Arquivo não está mais na pasta · </span>}
          {entry.status === 'warning' && <span className="warn-text">Salvo com atenção · </span>}
          {!inGroup && formatDate(entry.finishedAt)}
        </div>
      </div>
      <div className="job-actions">
        <button
          className="link"
          onClick={async () => {
            await api.redownload([entry.id]);
            onFlash('Adicionado à fila.');
          }}
        >
          Baixar de novo
        </button>
        {entry.exists && <button className="link" onClick={() => api.openHistoryFolder(entry.id)}>Abrir pasta</button>}
        <button className="link subtle" onClick={() => api.removeHistory([entry.id])}>Remover</button>
      </div>
    </li>
  );
}

function GroupCard({ card, onFlash }) {
  const [open, setOpen] = useState(false);
  const items = card.items;
  const first = items[0];
  const newest = items.reduce((max, e) => (e.finishedAt > max ? e.finishedAt : max), first.finishedAt);
  const warnings = items.filter((e) => e.status === 'warning').length;
  const missing = items.filter((e) => !e.exists).length;
  const anyOnDisk = items.find((e) => e.exists);

  return (
    <article className="dl-card dl-group is-done">
      <header className="dl-head">
        <div className="dl-icon" aria-hidden>☰</div>
        <div className="dl-head-text">
          <div className="dl-title" title={card.title}>{card.title}</div>
          <div className="dl-meta">
            <Badge entry={first} />
            <span className="muted">
              {items.length} {items.length === 1 ? 'faixa' : 'faixas'} · {formatDate(newest)}
              {warnings ? ` · ${warnings} com atenção` : ''}
              {missing ? ` · ${missing} fora da pasta` : ''}
            </span>
          </div>
        </div>
      </header>
      <div className="dl-actions">
        <button
          className="link"
          onClick={async () => {
            await api.redownload(items.map((e) => e.id));
            onFlash(`${items.length} faixas adicionadas à fila.`);
          }}
        >
          Baixar tudo de novo
        </button>
        {anyOnDisk && <button className="link" onClick={() => api.openHistoryFolder(anyOnDisk.id)}>Abrir pasta</button>}
        <button className="link" onClick={() => setOpen((o) => !o)}>{open ? 'Esconder faixas' : `Ver ${items.length} faixas`}</button>
        <button className="link subtle" onClick={() => api.removeHistory(items.map((e) => e.id))}>Remover do histórico</button>
      </div>
      {open && (
        <ul className="jobs">
          {items.map((e) => (
            <EntryRow key={e.id} entry={e} inGroup onFlash={onFlash} />
          ))}
        </ul>
      )}
    </article>
  );
}

function SingleCard({ entry, onFlash }) {
  return (
    <article className="dl-card dl-single is-done">
      <div className="dl-meta single-meta">
        <Badge entry={entry} />
      </div>
      <ul className="jobs">
        <EntryRow entry={entry} onFlash={onFlash} />
      </ul>
    </article>
  );
}

export default function History({ version }) {
  const [entries, setEntries] = useState(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [confirmClear, setConfirmClear] = useState(false);
  const [flashMsg, flash] = useFlash();

  // Reload whenever the server says the history changed.
  useEffect(() => {
    api.history().then(setEntries).catch(() => setEntries([]));
  }, [version]);

  const cards = useMemo(() => {
    if (!entries) return [];
    const q = query.trim().toLowerCase();
    const filtered = q
      ? entries.filter((e) => e.title?.toLowerCase().includes(q) || e.groupTitle?.toLowerCase().includes(q))
      : entries;
    return groupItems(filtered); // entries are newest first already
  }, [entries, query]);

  if (!entries) return <section className="card"><p className="muted">Carregando…</p></section>;

  if (!entries.length) {
    return (
      <section className="card queue empty">
        <p className="muted">Nada baixado ainda. Tudo o que você baixar fica guardado aqui.</p>
      </section>
    );
  }

  return (
    <section className="queue history">
      <div className="queue-head">
        <h2>
          Histórico <span className="muted">· {entries.length} {entries.length === 1 ? 'arquivo' : 'arquivos'}</span>
        </h2>
        <div className="queue-actions">
          {confirmClear ? (
            <>
              <span className="muted small">Apagar todo o histórico? Os arquivos baixados não são apagados.</span>
              <button
                className="danger-btn"
                onClick={async () => {
                  await api.clearHistory();
                  setConfirmClear(false);
                }}
              >
                Apagar
              </button>
              <button className="secondary" onClick={() => setConfirmClear(false)}>Não</button>
            </>
          ) : (
            <button className="secondary" onClick={() => setConfirmClear(true)}>Limpar histórico</button>
          )}
        </div>
      </div>

      <input className="search" placeholder="Buscar por música ou playlist" value={query} onChange={(e) => setQuery(e.target.value)} />
      {flashMsg && <div className="notice">{flashMsg}</div>}

      <div className="dl-cards">
        {cards.slice(0, limit).map((card) =>
          card.type === 'group' ? (
            <GroupCard key={card.id} card={card} onFlash={flash} />
          ) : (
            <SingleCard key={card.id} entry={card.item} onFlash={flash} />
          ),
        )}
      </div>
      {cards.length === 0 && <p className="muted">Nada encontrado.</p>}
      {cards.length > limit && (
        <button className="secondary more" onClick={() => setLimit((l) => l + PAGE)}>Mostrar mais</button>
      )}
    </section>
  );
}
