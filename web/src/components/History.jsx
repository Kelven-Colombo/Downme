import { useEffect, useMemo, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { GroupCard, ItemRow, SingleCard } from './DownloadCards.jsx';
import { groupItems, formatDate } from '../grouping.js';

const PAGE = 40;

function useFlash() {
  const [msg, setMsg] = useState(null);
  const flash = (text) => {
    setMsg(text);
    setTimeout(() => setMsg(null), 4000);
  };
  return [msg, flash];
}

function EntryRow({ entry, inGroup, onFlash }) {
  return (
    <ItemRow
      status={entry.status}
      icon={<Icon name={entry.status === 'warning' ? 'alert' : 'check'} />}
      title={entry.title}
      trackNumber={inGroup ? entry.trackNumber : null}
      actions={
        <>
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
        </>
      }
    >
      <div className="job-phase muted">
        {!entry.exists && <span className="warn-text">Arquivo não está mais na pasta · </span>}
        {entry.status === 'warning' && <span className="warn-text">Salvo com atenção · </span>}
        {!inGroup && formatDate(entry.finishedAt)}
      </div>
    </ItemRow>
  );
}

function HistoryGroup({ card, onFlash }) {
  const [open, setOpen] = useState(false);
  const items = card.items;
  const first = items[0];
  const newest = items.reduce((max, e) => (e.finishedAt > max ? e.finishedAt : max), first.finishedAt);
  const warnings = items.filter((e) => e.status === 'warning').length;
  const missing = items.filter((e) => !e.exists).length;
  const anyOnDisk = items.find((e) => e.exists);

  return (
    <GroupCard
      status="is-done"
      title={card.title}
      mode={first.mode}
      presetName={first.presetName}
      summary={
        <>
          {items.length} {items.length === 1 ? 'faixa' : 'faixas'} · {formatDate(newest)}
          {warnings ? ` · ${warnings} com atenção` : ''}
          {missing ? ` · ${missing} fora da pasta` : ''}
        </>
      }
      actions={
        <>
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
        </>
      }
      trailing={<button className="link subtle" onClick={() => api.removeHistory(items.map((e) => e.id))}>Remover do histórico</button>}
      open={open}
      onToggle={() => setOpen((o) => !o)}
      count={items.length}
    >
      {items.map((e) => (
        <EntryRow key={e.id} entry={e} inGroup onFlash={onFlash} />
      ))}
    </GroupCard>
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

  if (!entries) {
    return (
      <section className="card empty-state">
        <span className="spinner" aria-hidden />
        <p>Carregando o histórico…</p>
      </section>
    );
  }

  if (!entries.length) {
    return (
      <section className="card empty-state">
        <Icon name="history" size={40} className="empty-icon" />
        <p>Nada baixado ainda. Tudo o que você baixar fica guardado aqui.</p>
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

      <label className="search-field">
        <Icon name="search" size={18} />
        <input type="search" placeholder="Buscar por música ou playlist" aria-label="Buscar no histórico" value={query} onChange={(e) => setQuery(e.target.value)} />
      </label>
      {flashMsg && <div className="toast" role="status">{flashMsg}</div>}

      <div className="dl-cards">
        {cards.slice(0, limit).map((card) =>
          card.type === 'group' ? (
            <HistoryGroup key={card.id} card={card} onFlash={flash} />
          ) : (
            <SingleCard key={card.id} status="is-done" mode={card.item.mode} presetName={card.item.presetName}>
              <EntryRow entry={card.item} onFlash={flash} />
            </SingleCard>
          ),
        )}
      </div>
      {cards.length === 0 && <p className="muted empty-search">Nada encontrado para “{query.trim()}”.</p>}
      {cards.length > limit && (
        <button className="secondary more" onClick={() => setLimit((l) => l + PAGE)}>Mostrar mais</button>
      )}
    </section>
  );
}
