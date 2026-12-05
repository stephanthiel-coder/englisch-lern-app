// Settings section: keep several devices on the same learning state with a sync code.

import { useEffect, useState } from 'react';
import { dateKey, formatDate } from '../../domain/dates';
import { disableSync, enableSync, generateSyncCode, getSyncState, normalizeSyncCode, SYNC_URL, type SyncState } from '../../services/sync';
import { useApp } from '../store';

export function SyncSettings() {
  const { sync, refresh, toast } = useApp();
  const [state, setState] = useState<SyncState | null>(null);
  const [input, setInput] = useState('');
  const [showCode, setShowCode] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);

  useEffect(() => {
    void getSyncState().then(setState);
  }, [sync.status]);

  async function connect(code: string, isNew: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await enableSync(code);
      setState(await getSyncState());
      await refresh();
      setShowCode(isNew);
      toast(isNew ? 'Sync eingerichtet – Code auf dem anderen Gerät eingeben' : r.pulled ? 'Verbunden – Lernstand übernommen' : 'Verbunden');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Verbindung fehlgeschlagen');
      if (!isNew) await disableSync();
      setState(await getSyncState());
    } finally {
      setBusy(false);
    }
  }

  if (!SYNC_URL) {
    return (
      <section className="card">
        <h2>Geräte synchronisieren</h2>
        <p className="muted small">Der Sync-Server ist in dieser Version noch nicht eingerichtet.</p>
      </section>
    );
  }

  const when = (ts?: number) => (ts ? `${formatDate(dateKey(ts))}, ${new Date(ts).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '–');

  return (
    <section className="card">
      <h2>Geräte synchronisieren</h2>
      <p className="muted small">
        Gleicher Lernstand auf Handy, Tablet und Computer: Lerne auf einem Gerät weiter, wo du auf dem anderen aufgehört hast. Die Daten werden vor dem Hochladen auf
        diesem Gerät verschlüsselt – lesbar nur mit deinem Sync-Code. Ohne Internet lernst du ganz normal weiter; abgeglichen wird, sobald wieder Verbindung besteht.
      </p>

      {!state ? (
        <div className="sync-setup">
          <div>
            <p className="label">Erstes Gerät</p>
            <button className="btn btn-primary" disabled={busy} onClick={() => connect(generateSyncCode(), true)}>
              Sync einrichten
            </button>
          </div>
          <div>
            <p className="label">Weiteres Gerät – Code eingeben</p>
            <div className="sync-join">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="XXXX-XXXX-XXXX-XXXX"
                autoCapitalize="characters"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                aria-label="Sync-Code"
              />
              <button
                className="btn"
                disabled={busy || !input.trim()}
                onClick={() => {
                  const code = normalizeSyncCode(input);
                  if (!code) setError('Der Code hat 16 Zeichen (Buchstaben und Ziffern 2–9), z. B. K7QM-2XPA-9DFR-H3TW.');
                  else void connect(code, false);
                }}
              >
                Verbinden
              </button>
            </div>
            <p className="muted small">Der Lernstand dieses Geräts wird mit dem der anderen Geräte zusammengeführt – es geht nichts verloren.</p>
          </div>
        </div>
      ) : (
        <div className="sync-on">
          <p className={`sync-status ${sync.status.state}`}>
            {sync.status.state === 'syncing'
              ? 'Synchronisiere …'
              : sync.status.state === 'error'
                ? `⚠ ${sync.status.error}`
                : `✓ Aktiv · zuletzt abgeglichen: ${when(state.lastSyncAt)}`}
          </p>
          <p className="label">Dein Sync-Code</p>
          <div className="sync-code-row">
            <code className="sync-code">{showCode ? state.code : '••••-••••-••••-••••'}</code>
            <button className="btn btn-small" onClick={() => setShowCode((s) => !s)}>
              {showCode ? 'Verbergen' : 'Anzeigen'}
            </button>
            {showCode && (
              <button
                className="btn btn-small"
                onClick={() => navigator.clipboard?.writeText(state.code).then(() => toast('Code kopiert'), () => toast('Kopieren nicht möglich'))}
              >
                Kopieren
              </button>
            )}
          </div>
          <p className="muted small">
            Auf dem anderen Gerät: Einstellungen → Geräte synchronisieren → Code eingeben. Bewahre den Code gut auf (z. B. im Passwort-Manager) – wer ihn kennt, kann den
            Lernstand sehen. Er ist zugleich deine Online-Sicherung: Auch ein neues Handy holt sich damit den kompletten Lernstand.
          </p>
          <div className="row-actions">
            <button className="btn" disabled={sync.status.state === 'syncing'} onClick={() => void sync.syncNow()}>
              Jetzt synchronisieren
            </button>
            {confirmOff ? (
              <span className="confirm">
                Sync auf diesem Gerät beenden? Der Lernstand bleibt hier und online erhalten.{' '}
                <button
                  className="btn btn-small"
                  onClick={async () => {
                    await disableSync();
                    setState(null);
                    setConfirmOff(false);
                  }}
                >
                  Ja, beenden
                </button>{' '}
                <button className="btn btn-small" onClick={() => setConfirmOff(false)}>
                  Abbrechen
                </button>
              </span>
            ) : (
              <button className="btn btn-ghost" onClick={() => setConfirmOff(true)}>
                Sync auf diesem Gerät beenden
              </button>
            )}
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
