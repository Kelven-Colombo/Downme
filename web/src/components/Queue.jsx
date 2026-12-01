import { useState } from 'react';
import { api } from '../api.js';
import { groupItems, countStatuses } from '../grouping.js';

const STATUS_ICON = {
  queued: '⏳',
  running: '⬇',
  done: '✔',
  warning: '⚠',
  error: '✖',
  canceled: '⦸',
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

function JobRow({ job, inGroup }) {
  const pct = Math.round((job.progress || 0) * 100);
  return (
    <li className={`job job-${job.status}`}>
      <div className="job-icon" aria-hidden>{STATUS_ICON[job.status]}</div>
      <div className="job-body">
        <div className="job-title" title={job.title}>
          {inGroup && job.trackNumber ? <span className="muted">{job.trackNumber}. </span> : null}
          {job.title}
        </div>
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
          <div className="job-error">
            <strong>{job.error.message}</strong> {job.error.action}
          </div>
        )}
        {job.status === 'warning' && (
          <div className="job-warning">
            <strong>Atenção:</strong> o arquivo foi salvo, mas pode não tocar em todo aparelho.
            <ul>
              {job.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="job-actions">
        {isActive(job) && <button className="link" onClick={() => api.cancel(job.id)}>Cancelar</button>}
        {!inGroup && (job.status === 'done' || job.status === 'warning') && (
          <button className="link" onClick={() => api.openFolder(job.id)}>Abrir pasta</button>
        )}
        {(job.status === 'error' || job.status === 'canceled') && (
          <button className="link" onClick={() => api.retry(job.id)}>Tentar de novo</button>
        )}
        {(job.status === 'error' || job.status === 'warning') && <CopyLogButton job={job} />}
      </div>
    </li>
  );
}

function ModeBadge({ mode, presetName }) {
  return (
    <span className={`badge badge-${mode}`}>
      {mode === 'video' ? '🎬 Vídeo' : '🎵 Áudio'}
      {presetName ? ` · ${presetName}` : ''}
    </span>
  );
}

function GroupCard({ card }) {
  const items = card.items;
  const c = countStatuses(items);
  const finishedOk = c.done + c.warning;
  const active = c.running + c.queued;
  const [open, setOpen] = useState(items.length <= 12);
  const progress = items.reduce((sum, j) => sum + (isActive(j) ? j.progress || 0 : 1), 0) / items.length;
  const firstSaved = items.find((j) => j.output);
  const running = items.find((j) => j.status === 'running');

  return (
    <article className={`dl-card dl-group ${active ? 'is-active' : c.error ? 'has-error' : 'is-done'}`}>
      <header className="dl-head">
        <div className="dl-icon" aria-hidden>☰</div>
        <div className="dl-head-text">
          <div className="dl-title" title={card.title}>{card.title}</div>
          <div className="dl-meta">
            <ModeBadge mode={items[0].mode} presetName={items[0].presetName} />
            <span className="muted">
              {finishedOk} de {items.length} prontas
              {c.warning ? ` · ${c.warning} com atenção` : ''}
              {c.error ? ` · ${c.error} com erro` : ''}
              {c.canceled ? ` · ${c.canceled} canceladas` : ''}
            </span>
          </div>
        </div>
      </header>

      {active > 0 && (
        <>
          <div className="progress big" aria-label={`${Math.round(progress * 100)}%`}>
            <div className="progress-bar" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          {running && <div className="muted small dl-now">Agora: {running.title} · {running.phase}</div>}
        </>
      )}

      <div className="dl-actions">
        {firstSaved && <button className="link" onClick={() => api.openFolder(firstSaved.id)}>Abrir pasta</button>}
        {active > 0 && (
          <button className="link" onClick={() => items.filter(isActive).forEach((j) => api.cancel(j.id))}>Cancelar restantes</button>
        )}
        {c.error + c.canceled > 0 && active === 0 && (
          <button className="link" onClick={() => items.filter((j) => j.status === 'error' || j.status === 'canceled').forEach((j) => api.retry(j.id))}>
            Tentar as que falharam
          </button>
        )}
        <button className="link" onClick={() => setOpen((o) => !o)}>{open ? 'Esconder faixas' : `Ver ${items.length} faixas`}</button>
      </div>

      {open && (
        <ul className="jobs">
          {items.map((job) => (
            <JobRow key={job.id} job={job} inGroup />
          ))}
        </ul>
      )}
    </article>
  );
}

function SingleCard({ job }) {
  return (
    <article className={`dl-card dl-single ${isActive(job) ? 'is-active' : job.status === 'error' ? 'has-error' : 'is-done'}`}>
      <div className="dl-meta single-meta">
        <ModeBadge mode={job.mode} presetName={job.presetName} />
      </div>
      <ul className="jobs">
        <JobRow job={job} />
      </ul>
    </article>
  );
}

export default function Queue({ jobs }) {
  if (!jobs.length) {
    return (
      <section className="card queue empty">
        <p className="muted">Os downloads aparecem aqui.</p>
        <button className="secondary" onClick={() => api.openFolder()}>Abrir pasta de downloads</button>
      </section>
    );
  }
  const cards = groupItems(jobs).reverse(); // newest batch on top
  const pending = jobs.filter(isActive).length;
  const hasFinished = jobs.some((j) => !isActive(j));

  return (
    <section className="queue">
      <div className="queue-head">
        <h2>
          Downloads de agora {pending ? <span className="muted">· {pending} na fila</span> : null}
        </h2>
        <div className="queue-actions">
          <button className="secondary" onClick={() => api.openFolder()}>Abrir pasta</button>
          {hasFinished && <button className="secondary" onClick={() => api.clear()}>Limpar concluídos</button>}
        </div>
      </div>
      <div className="dl-cards">
        {cards.map((card) => (card.type === 'group' ? <GroupCard key={card.id} card={card} /> : <SingleCard key={card.id} job={card.item} />))}
      </div>
    </section>
  );
}
