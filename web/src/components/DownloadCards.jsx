// Card building blocks shared by the queue ("Downloads de agora") and the history:
// one card per playlist (GroupCard) or per single track (SingleCard), each with item rows.
import Icon from './Icon.jsx';

export function ModeBadge({ mode, presetName }) {
  const video = mode === 'video';
  return (
    <span className={`badge badge-${mode}`}>
      <Icon name={video ? 'video' : 'music'} size={13} /> {video ? 'Vídeo' : 'Áudio'}
      {presetName ? ` · ${presetName}` : ''}
    </span>
  );
}

/** status: 'is-active' | 'is-done' | 'has-error'. `actions` come before the show/hide button, `trailing` after it. */
export function GroupCard({ status, title, mode, presetName, summary, extra, actions, trailing, open, onToggle, count, children }) {
  return (
    <article className={`dl-card dl-group ${status}`}>
      <header className="dl-head">
        <div className="dl-icon"><Icon name="playlist" size={20} /></div>
        <div className="dl-head-text">
          <div className="dl-title" title={title}>{title}</div>
          <div className="dl-meta">
            <ModeBadge mode={mode} presetName={presetName} />
            <span className="muted">{summary}</span>
          </div>
        </div>
      </header>
      {extra}
      <div className="dl-actions">
        {actions}
        <button className="link" onClick={onToggle}>{open ? 'Esconder faixas' : `Ver ${count} faixas`}</button>
        {trailing}
      </div>
      {open && <ul className="jobs">{children}</ul>}
    </article>
  );
}

export function SingleCard({ status, mode, presetName, children }) {
  return (
    <article className={`dl-card dl-single ${status}`}>
      <div className="dl-meta single-meta">
        <ModeBadge mode={mode} presetName={presetName} />
      </div>
      <ul className="jobs">{children}</ul>
    </article>
  );
}

/** One track. `children` go under the title (progress, phase, messages). */
export function ItemRow({ status, icon, title, trackNumber, actions, children }) {
  return (
    <li className={`job job-${status}`}>
      <div className="job-icon" aria-hidden>{icon}</div>
      <div className="job-body">
        <div className="job-title" title={title}>
          {trackNumber ? <span className="muted">{trackNumber}. </span> : null}
          {title}
        </div>
        {children}
      </div>
      <div className="job-actions">{actions}</div>
    </li>
  );
}
