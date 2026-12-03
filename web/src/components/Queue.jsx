import { memo, useMemo, useState } from 'react';
import { api } from '../api.js';
import Icon from './Icon.jsx';
import { GroupCard, ItemRow, SingleCard } from './DownloadCards.jsx';
import { groupItems, countStatuses } from '../grouping.js';

const STATUS_ICON = {
  queued: 'clock',
  running: 'download',
  done: 'check',
  warning: 'alert',
  error: 'error',
  canceled: 'ban',
};

const isActive = (j) => j.status === 'queued' || j.status === 'running';

function CopyLogButton({ job }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      const text = await api.log(job.id);
      await navigator.clipboard.writeText(`Downme - ${job.title}\n${job.url}\n\n${text || '(sem log)'}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return <button className="link" onClick={copy}>{copied ? 'Copiado!' : 'Copiar log'}</button>;
}

// Rows and cards are memoized: a progress event replaces one job object, so only that row
// and its card re-render, not the whole list.
const JobRow = memo(function JobRow({ job, inGroup }) {
  const pct = Math.round((job.progress || 0) * 100);
  const actions = (
    <>
      {isActive(job) && <button className="link" onClick={() => api.cancel(job.id)}>Cancelar</button>}
      {!inGroup && (job.status === 'done' || job.status === 'warning') && (
        <button className="link" onClick={() => api.openFolder(job.id)}>Abrir pasta</button>
      )}
      {(job.status === 'error' || job.status === 'canceled') && (
        <button className="link" onClick={() => api.retry(job.id)}>Tentar de novo</button>
      )}
      {(job.status === 'error' || job.status === 'warning') && <CopyLogButton job={job} />}
    </>
  );
  return (
    <ItemRow
      status={job.status}
      icon={<Icon name={STATUS_ICON[job.status]} />}
      title={job.title}
      trackNumber={inGroup ? job.trackNumber : null}
      actions={actions}
    >
      {job.status === 'running' && (
        <div className="progress" aria-label={`${pct}%`}>
          <div className="progress-bar" style={{ width: `${pct}%` }} />
        </div>
      )}
      <div className="job-phase muted">
        {job.phase}
        {job.status === 'running' && job.progress > 0 ? ` · ${pct}%` : ''}
      </div>
      {job.status === 'error' && job.error && (
        <div className="job-error-msg">
          <strong>{job.error.message}</strong> {job.error.action}
        </div>
      )}
      {job.status === 'warning' && (
        <div className="job-warning-msg">
          <strong>Atenção:</strong> o arquivo foi salvo, mas pode não tocar em todo aparelho.
          <ul>
            {job.issues.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      )}
    </ItemRow>
  );
});

const cardStatus = (active, hasError) => (active ? 'is-active' : hasError ? 'has-error' : 'is-done');

const sameItems = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

const QueueGroup = memo(function QueueGroup({ card }) {
  const items = card.items;
  const c = countStatuses(items);
  const finishedOk = c.done + c.warning;
  const active = c.running + c.queued;
  const [open, setOpen] = useState(items.length <= 12);
  const progress = items.reduce((sum, j) => sum + (isActive(j) ? j.progress || 0 : 1), 0) / items.length;
  const pct = Math.round(progress * 100);
  const firstSaved = items.find((j) => j.output);
  const running = items.find((j) => j.status === 'running');

  return (
    <GroupCard
      status={cardStatus(active, c.error)}
      title={card.title}
      mode={items[0].mode}
      presetName={items[0].presetName}
      summary={
        <>
          {finishedOk} de {items.length} prontas
          {c.warning ? ` · ${c.warning} com atenção` : ''}
          {c.error ? ` · ${c.error} com erro` : ''}
          {c.canceled ? ` · ${c.canceled} canceladas` : ''}
        </>
      }
      extra={
        active > 0 && (
          <>
            <div className="progress big" aria-label={`${pct}%`}>
              <div className="progress-bar" style={{ width: `${pct}%` }} />
            </div>
            {running && <div className="muted small dl-now">Agora: {running.title} · {running.phase}</div>}
          </>
        )
      }
      actions={
        <>
          {firstSaved && <button className="link" onClick={() => api.openFolder(firstSaved.id)}>Abrir pasta</button>}
          {active > 0 && (
            <button className="link" onClick={() => items.filter(isActive).forEach((j) => api.cancel(j.id))}>Cancelar restantes</button>
          )}
          {c.error + c.canceled > 0 && active === 0 && (
            <button className="link" onClick={() => items.filter((j) => j.status === 'error' || j.status === 'canceled').forEach((j) => api.retry(j.id))}>
              Tentar as que falharam
            </button>
          )}
        </>
      }
      open={open}
      onToggle={() => setOpen((o) => !o)}
      count={items.length}
    >
      {items.map((job) => (
        <JobRow key={job.id} job={job} inGroup />
      ))}
    </GroupCard>
  );
}, (prev, next) => prev.card.title === next.card.title && sameItems(prev.card.items, next.card.items));

const QueueSingle = memo(function QueueSingle({ job }) {
  return (
    <SingleCard status={cardStatus(isActive(job), job.status === 'error')} mode={job.mode} presetName={job.presetName}>
      <JobRow job={job} />
    </SingleCard>
  );
});

export default function Queue({ jobs }) {
  const cards = useMemo(() => groupItems(jobs).reverse(), [jobs]); // newest batch on top
  const pending = useMemo(() => jobs.filter(isActive).length, [jobs]);

  if (!jobs.length) {
    return (
      <section className="card empty-state">
        <Icon name="inbox" size={40} className="empty-icon" />
        <p>Cole um link acima e clique em Baixar. Os downloads aparecem aqui.</p>
        <button className="secondary with-icon" onClick={() => api.openFolder()}><Icon name="folder" size={16} /> Abrir pasta de downloads</button>
      </section>
    );
  }
  const hasFinished = pending < jobs.length;

  return (
    <section className="queue">
      <div className="queue-head">
        <h2>
          Downloads de agora {pending ? <span className="muted">· {pending} na fila</span> : null}
        </h2>
        <div className="queue-actions">
          <button className="secondary with-icon" onClick={() => api.openFolder()}><Icon name="folder" size={16} /> Abrir pasta</button>
          {hasFinished && <button className="secondary" onClick={() => api.clear()}>Limpar concluídos</button>}
        </div>
      </div>
      <div className="dl-cards">
        {cards.map((card) => (card.type === 'group' ? <QueueGroup key={card.id} card={card} /> : <QueueSingle key={card.id} job={card.item} />))}
      </div>
    </section>
  );
}
