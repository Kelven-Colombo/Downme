import { useCallback, useEffect, useState } from 'react';
import { api, subscribeJobs } from './api.js';
import DownloadForm from './components/DownloadForm.jsx';
import Queue from './components/Queue.jsx';
import History from './components/History.jsx';
import Settings from './components/Settings.jsx';

const TABS = [
  { id: 'main', label: 'Baixar', icon: '↓' },
  { id: 'history', label: 'Histórico', icon: '🕘' },
  { id: 'settings', label: 'Configurações', icon: '⚙' },
];

export default function App() {
  const [view, setView] = useState('main');
  const [presets, setPresets] = useState([]);
  const [settings, setSettings] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [health, setHealth] = useState(null);
  const [historyVersion, setHistoryVersion] = useState(0);

  const loadPresets = useCallback(() => api.presets().then(setPresets).catch(() => {}), []);

  useEffect(() => {
    loadPresets();
    api.settings().then(setSettings).catch(() => {});
    api.health().then(setHealth).catch(() => {});
    return subscribeJobs({
      onSnapshot: setJobs,
      onJob: (job) =>
        setJobs((prev) => {
          const i = prev.findIndex((j) => j.id === job.id);
          if (i === -1) return [...prev, job];
          const next = prev.slice();
          next[i] = job;
          return next;
        }),
      onRemoved: (ids) => setJobs((prev) => prev.filter((j) => !ids.includes(j.id))),
      onHistory: () => setHistoryVersion((v) => v + 1),
    });
  }, [loadPresets]);

  const missing = health && Object.entries(health.bins || {}).filter(([, ok]) => !ok).map(([k]) => k);
  const pending = jobs.filter((j) => j.status === 'queued' || j.status === 'running').length;

  return (
    <>
      <header className="topbar">
        <div className="topbar-inner">
          <h1 className="brand">
            <span className="brand-mark" aria-hidden>↓</span> Downme
          </h1>
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={view === t.id} className={`tab ${view === t.id ? 'active' : ''}`} onClick={() => setView(t.id)}>
                <span aria-hidden>{t.icon}</span> {t.label}
                {t.id === 'main' && pending > 0 && view !== 'main' && <span className="tab-count">{pending}</span>}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <div className="app">
        {missing?.length > 0 && (
          <div className="banner warn">
            Faltam componentes: {missing.join(', ')}. Reinstale o Downme
            <span className="muted"> (em desenvolvimento: rode <code>npm run fetch-bins</code>)</span>.
          </div>
        )}

        {view === 'main' && (
          <main className="main">
            {settings && <DownloadForm presets={presets} settings={settings} />}
            <Queue jobs={jobs} />
          </main>
        )}
        {view === 'history' && (
          <main className="main">
            <History version={historyVersion} />
          </main>
        )}
        {view === 'settings' && settings && (
          <Settings settings={settings} presets={presets} onSettings={setSettings} onPresetsChanged={loadPresets} />
        )}
      </div>
    </>
  );
}
