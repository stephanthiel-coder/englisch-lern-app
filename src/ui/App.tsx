import { useCallback, useEffect, useState } from 'react';
import { AppDataProvider, navigate, useApp, useRoute, type Route } from './store';
import { Dictionary } from './views/Dictionary';
import { ItemDetail } from './views/ItemDetail';
import { ItemForm } from './views/ItemForm';
import { Learn } from './views/Learn';
import { Practice } from './views/Practice';
import { Settings } from './views/Settings';
import { Stats } from './views/Stats';
import { Today } from './views/Today';

export function App() {
  return (
    <AppDataProvider>
      <Shell />
    </AppDataProvider>
  );
}

const NAV: { route: Route; label: string; icon: string }[] = [
  { route: 'today', label: 'Heute', icon: '☀' },
  { route: 'dictionary', label: 'Wörterbuch', icon: '📖' },
  { route: 'stats', label: 'Statistik', icon: '📈' },
  { route: 'settings', label: 'Einstellungen', icon: '⚙' },
];

type Overlay = { kind: 'detail'; id: string } | { kind: 'form'; editId?: string; prefill?: string } | null;

function Shell() {
  const { ready, error, toastMsg } = useApp();
  const { route, param } = useRoute();
  const [overlay, setOverlay] = useState<Overlay>(null);
  const [online, setOnline] = useState(navigator.onLine);

  const openDetail = useCallback((id: string) => setOverlay({ kind: 'detail', id }), []);
  const openForm = useCallback((prefill?: string) => setOverlay({ kind: 'form', prefill }), []);
  const close = useCallback(() => setOverlay(null), []);

  useEffect(() => {
    const on = () => setOnline(navigator.onLine);
    const edit = (e: Event) => setOverlay({ kind: 'form', editId: (e as CustomEvent<string>).detail });
    window.addEventListener('online', on);
    window.addEventListener('offline', on);
    window.addEventListener('edit-item', edit);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', on);
      window.removeEventListener('edit-item', edit);
    };
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [route]);

  if (error && !ready) {
    return (
      <div className="fatal">
        <h1>Die Daten konnten nicht geladen werden</h1>
        <p>{error}</p>
        <p className="muted">Möglicherweise blockiert der Browser die lokale Speicherung (z. B. im privaten Modus). Bitte in einem normalen Fenster öffnen.</p>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          Neu laden
        </button>
      </div>
    );
  }
  if (!ready) return <div className="loading">Lade deinen Lernstand …</div>;

  const focusMode = route === 'learn' || route === 'practice';

  return (
    <div className={`app ${focusMode ? 'focus' : ''}`}>
      <nav className="nav" aria-label="Hauptnavigation">
        <a className="brand" href="#/today">
          <span className="brand-mark">E</span>
          <span className="brand-name">My English</span>
        </a>
        <ul>
          {NAV.map((n) => (
            <li key={n.route}>
              <a href={`#/${n.route}`} className={route === n.route || (n.route === 'today' && focusMode) ? 'active' : ''} aria-current={route === n.route ? 'page' : undefined}>
                <span className="nav-icon" aria-hidden>
                  {n.icon}
                </span>
                <span className="nav-label">{n.label}</span>
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {!online && <div className="offline-bar">Offline – alle Lernfunktionen bleiben verfügbar, nur die KI-Ergänzung nicht.</div>}
      {error && <div className="error-bar">{error}</div>}
      <main className="main">
        {route === 'today' && <Today onAdd={() => openForm()} />}
        {route === 'learn' && <Learn />}
        {route === 'practice' && <Practice mode={param} />}
        {route === 'dictionary' && <Dictionary key={param ?? 'all'} initialFilter={param} onOpen={openDetail} onAdd={openForm} />}
        {route === 'stats' && <Stats />}
        {route === 'settings' && <Settings />}
      </main>
      {overlay?.kind === 'detail' && <ItemDetail key={overlay.id} id={overlay.id} onClose={close} onOpen={openDetail} onEdit={(id) => setOverlay({ kind: 'form', editId: id })} />}
      {overlay?.kind === 'form' && <ItemForm editId={overlay.editId} prefill={overlay.prefill} onClose={close} onOpen={openDetail} />}
      {toastMsg && (
        <div className="toast" role="status">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export { navigate };
