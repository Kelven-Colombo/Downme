import { useCallback, useEffect, useState } from 'react';
import { api, subscribeJobs } from './api.js';
import DownloadForm from './components/DownloadForm.jsx';
import Queue from './components/Queue.jsx';
import History from './components/History.jsx';
import Settings from './components/Settings.jsx';
import { getThemeMode, nextThemeMode, setThemeMode } from './theme.js';

const ICON_PATHS = {
  download: 'M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 19h14',
  history: 'M3.5 12a8.5 8.5 0 1 0 2.5-6M3.5 4v4h4M12 8v4l3 2',
  settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM19.4 13.5l1.5 1.2-2 3.4-1.8-.7a7.4 7.4 0 0 1-2 1.2l-.3 1.9h-4l-.3-1.9a7.4 7.4 0 0 1-2-1.2l-1.8.7-2-3.4 1.5-1.2a7.6 7.6 0 0 1 0-3l-1.5-1.2 2-3.4 1.8.7a7.4 7.4 0 0 1 2-1.2l.3-1.9h4l.3 1.9a7.4 7.4 0 0 1 2 1.2l1.8-.7 2 3.4-1.5 1.2a7.6 7.6 0 0 1 0 3Z',
  sistema: 'M4 5h16v11H4zM9 20h6M12 16v4',
  claro: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  escuro: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z',
};

function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

const THEME_LABEL = { sistema: 'Tema: igual ao sistema', claro: 'Tema: claro', escuro: 'Tema: escuro' };

const TABS = [
  { id: 'main', label: 'Baixar', icon: 'download' },
  { id: 'history', label: 'Histórico', icon: 'history' },
  { id: 'settings', label: 'Configurações', icon: 'settings' },
];

export default function App() {
  const [view, setView] = useState('main');
  const [presets, setPresets] = useState([]);
  const [settings, setSettings] = useState(null);
  const [jobs, setJobs] = useState([]);
  const [health, setHealth] = useState(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const [themeMode, setThemeModeState] = useState(getThemeMode);

  const cycleTheme = () => {
    const next = nextThemeMode(themeMode);
    setThemeMode(next);
    setThemeModeState(next);
  };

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
            <span className="brand-mark" aria-hidden><Icon name="download" size={20} /></span> Downme
          </h1>
          <div className="top-right">
          <nav className="tabs" role="tablist">
            {TABS.map((t) => (
              <button key={t.id} role="tab" aria-selected={view === t.id} className={`tab ${view === t.id ? 'active' : ''}`} onClick={() => setView(t.id)}>
                <Icon name={t.icon} /> {t.label}
                {t.id === 'main' && pending > 0 && view !== 'main' && <span className="tab-count">{pending}</span>}
              </button>
            ))}
          </nav>
          <button className="icon-btn" onClick={cycleTheme} title={THEME_LABEL[themeMode]} aria-label={THEME_LABEL[themeMode]}>
            <Icon name={themeMode} />
          </button>
          </div>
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
