import { useEffect, useRef, useState } from 'react';
import { parseBackup, summarizeBackup, type Backup, type BackupSummary } from '../../domain/backup';
import { formatDate, dateKey } from '../../domain/dates';
import type { MergePlan } from '../../domain/backup';
import { exportCsv } from '../../domain/csv';
import { LEVEL_OPTIONS, type LevelFocus, type QuizType, type Settings as S } from '../../domain/types';
import * as repo from '../../services/repo';
import { downloadFile, Modal, readFile } from '../components';
import { useApp } from '../store';
import { CsvImport } from './CsvImport';
import { SyncSettings } from './SyncSettings';

export function Settings() {
  const { settings, items, refresh, toast } = useApp();
  const [draft, setDraft] = useState<S>(settings);
  const [persistent, setPersistent] = useState<boolean | null>(null);
  const [csvOpen, setCsvOpen] = useState(false);
  const [restore, setRestore] = useState<{ backup: Backup; summary: BackupSummary; merge: MergePlan } | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);
  useEffect(() => {
    void repo.isStoragePersistent().then(setPersistent);
  }, []);

  async function save(patch: Partial<S>) {
    const next = { ...draft, ...patch };
    setDraft(next);
    await repo.saveSettings(patch);
    await refresh();
  }

  function num(v: string, min: number, max: number) {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
  }

  async function exportJson() {
    const b = await repo.exportBackup();
    downloadFile(`englisch-lernstand-${dateKey()}.json`, JSON.stringify(b, null, 1), 'application/json');
    localStorageSet('lastBackup', String(Date.now()));
    toast('Lernstand exportiert');
  }

  async function onBackupFile(file: File) {
    setRestoreError(null);
    try {
      const backup = parseBackup(await readFile(file));
      setRestore({ backup, summary: summarizeBackup(backup), merge: await repo.previewMerge(backup) });
    } catch (e) {
      setRestoreError(e instanceof Error ? e.message : 'Die Datei konnte nicht gelesen werden.');
    }
  }

  const toggleType = (t: QuizType) => {
    const has = draft.quizTypes.includes(t);
    const next = has ? draft.quizTypes.filter((x) => x !== t) : [...draft.quizTypes, t];
    if (next.length) void save({ quizTypes: next });
  };

  const last = localStorageGet('lastBackup');

  return (
    <div className="page settings">
      <header className="page-head">
        <h1>Einstellungen</h1>
      </header>

      <section className="card">
        <h2>Tageslernplan</h2>
        <div className="settings-grid">
          <label>
            <span>Neue Lerninhalte pro Tag</span>
            <input type="number" min={0} max={100} value={draft.newPerDay} onChange={(e) => save({ newPerDay: num(e.target.value, 0, 100) })} />
          </label>
          <label>
            <span>Eigene neue Vokabeln pro Tag</span>
            <input type="number" min={0} max={50} value={draft.customPerDay} onChange={(e) => save({ customPerDay: num(e.target.value, 0, 50) })} />
          </label>
          <label>
            <span>Max. Wiederholungen pro Tag</span>
            <input type="number" min={10} max={500} value={draft.maxReviewsPerDay} onChange={(e) => save({ maxReviewsPerDay: num(e.target.value, 10, 500) })} />
          </label>
        </div>
        <label className="settings-full">
          <span className="label">Neue Wörter aus</span>
          <select
            value={draft.levelFocus}
            onChange={async (e) => {
              await repo.changeLearningFocus({ levelFocus: e.target.value as LevelFocus });
              await refresh();
            }}
          >
            {LEVEL_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label} – {o.hint}
              </option>
            ))}
            <option value="B1B2">B1 und B2 (erst B1, dann B2)</option>
          </select>
        </label>
        <label className="settings-full">
          <span className="label">Gewusste Wörter spätestens wiederholen nach</span>
          <select
            value={draft.maxIntervalDays}
            onChange={async (e) => {
              const days = Number(e.target.value);
              await save({ maxIntervalDays: days });
              const n = await repo.applyIntervalCap(days);
              if (n) toast(`${n} Wiederholungen vorgezogen`);
              await refresh();
            }}
          >
            <option value={7}>7 Tagen</option>
            <option value={14}>14 Tagen</option>
            <option value={30}>30 Tagen (empfohlen)</option>
            <option value={60}>60 Tagen</option>
          </select>
        </label>
        <p className="muted small">
          Gewusste Wörter bleiben „In Wiederholung“ und kommen mit wachsendem Abstand (1, 2, 4, 7, 14 … Tage, höchstens wie hier eingestellt) immer wieder – so lange, bis du sie
          als „Kann ich sicher“ markierst.
        </p>
        <p className="muted small">Stufe und Tempo kannst du auch direkt auf der Startseite wählen; sie gelten sofort für die heute noch nicht begonnenen neuen Wörter. Die übrigen Werte gelten ab dem nächsten Lerntag.</p>
        <p className="label">Abfragearten</p>
        <div className="row-actions">
          {(
            [
              ['de-en', 'Deutsch → Englisch'],
              ['en-de', 'Englisch → Deutsch'],
              ['cloze', 'Lückentext'],
            ] as [QuizType, string][]
          ).map(([t, l]) => (
            <label key={t} className="check">
              <input type="checkbox" checked={draft.quizTypes.includes(t)} onChange={() => toggleType(t)} /> {l}
            </label>
          ))}
        </div>
      </section>

      <SyncSettings />

      <section className="card">
        <h2>Daten sichern & importieren</h2>
        <div className="notice">
          <strong>Ohne Sync werden deine Daten ausschließlich lokal in diesem Browser gespeichert</strong> (IndexedDB). Mit eingerichtetem Sync liegt zusätzlich eine verschlüsselte Kopie online. Wenn Browserdaten gelöscht werden (z. B. „Verlauf/Websitedaten löschen“), ist der Lernstand ohne Export verloren. Exportiere deshalb regelmäßig eine
          Sicherung.
          <br />
          <span className="small">
            Dauerhafter Speicher: {persistent === true ? '✓ vom Browser zugesichert' : persistent === false ? 'nicht zugesichert (Browser darf bei Speichermangel löschen)' : 'unbekannt'}
            {last && <> · Letzte Sicherung: {formatDate(dateKey(Number(last)))}</>}
          </span>
        </div>
        <div className="io-grid">
          <div>
            <p className="label">Vollständiger Lernstand (JSON)</p>
            <p className="muted small">Alle Vokabeln, Status, Wiederholungsdaten, Notizen und Lernhistorie.</p>
            <div className="row-actions">
              <button className="btn btn-primary" onClick={exportJson}>
                Lernstand exportieren
              </button>
              <button className="btn" onClick={() => fileRef.current?.click()}>
                Lernstand wiederherstellen …
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onBackupFile(f);
                  e.target.value = '';
                }}
              />
            </div>
            {restoreError && <p className="error">{restoreError}</p>}
          </div>
          <div>
            <p className="label">Wortschatz als CSV</p>
            <p className="muted small">Für Excel & Co. (Semikolon-getrennt, UTF-8).</p>
            <div className="row-actions">
              <button className="btn" onClick={() => downloadFile(`englisch-wortschatz-${dateKey()}.csv`, exportCsv(items.filter((i) => i.status !== 'new' || i.source === 'custom')), 'text/csv;charset=utf-8')}>
                Gelernt + eigene exportieren
              </button>
              <button className="btn" onClick={() => downloadFile(`englisch-wortschatz-komplett-${dateKey()}.csv`, exportCsv(items), 'text/csv;charset=utf-8')}>
                Alles exportieren
              </button>
            </div>
          </div>
          <div>
            <p className="label">Eigene Vokabeln importieren (CSV)</p>
            <p className="muted small">Mit Vorschau, Spaltenzuordnung und Duplikatprüfung.</p>
            <button className="btn" onClick={() => setCsvOpen(true)}>
              CSV-Datei importieren …
            </button>
          </div>
        </div>
      </section>

      <section className="card">
        <h2>KI-Ergänzung (optional, online)</h2>
        <p className="muted small">
          Schlägt beim Hinzufügen eigener Vokabeln Bedeutung, Beispielsatz und Wortart vor. Nutzt die Claude API von Anthropic mit <strong>deinem eigenen API-Schlüssel</strong> (kostenpflichtig
          pro Anfrage, erhältlich unter console.anthropic.com). Der Schlüssel wird nur lokal in diesem Browser gespeichert, nie exportiert, und direkt an api.anthropic.com gesendet. Ohne Schlüssel
          funktioniert die App vollständig – Vorschläge kommen dann nur aus dem App-Wortschatz.
        </p>
        <div className="settings-grid">
          <label>
            <span>API-Schlüssel</span>
            <input
              type="password"
              autoComplete="off"
              placeholder="sk-ant-…"
              value={draft.anthropicApiKey ?? ''}
              onChange={(e) => setDraft({ ...draft, anthropicApiKey: e.target.value })}
              onBlur={() => save({ anthropicApiKey: draft.anthropicApiKey?.trim() || undefined })}
            />
          </label>
          <label>
            <span>Modell</span>
            <select value={draft.anthropicModel} onChange={(e) => save({ anthropicModel: e.target.value })}>
              <option value="claude-opus-5-5">Claude Opus 5.5 (beste Qualität)</option>
              <option value="claude-sonnet-5-5">Claude Sonnet 5.5</option>
              <option value="claude-haiku-5-5">Claude Haiku 5.5 (am günstigsten)</option>
            </select>
          </label>
        </div>
        <p className="small">{settings.anthropicApiKey ? '✓ Schlüssel hinterlegt – KI-Ergänzung ist im Eingabeformular verfügbar.' : 'Kein Schlüssel hinterlegt – KI-Ergänzung ist deaktiviert.'}</p>
      </section>

      <section className="card">
        <h2>Über diese App</h2>
        <p className="muted small">
          {items.filter((i) => i.source === 'seed').length} Lerninhalte im App-Wortschatz (davon {(['A1', 'A2', 'B1', 'B2'] as const).map((l) => `${items.filter((i) => i.cefr === l).length} ${l}`).join(', ')}) · {items.filter((i) => i.source === 'custom').length} eigene · Version 1.0 · funktioniert offline,
          installierbar als App (Browser-Menü „Installieren“ bzw. „Zum Dock/Home-Bildschirm hinzufügen“).
        </p>
      </section>

      <section className="card">
        <h2>Quellen des Stufen-Wörterbuchs (A1–B2)</h2>
        <p className="muted small">
          Ohne KI und ohne Internet erstellt (Skript <code>tools/build_cefr.py</code>) aus freien Daten: CEFR-J Wordlist 1.5 (Yukio Tono, Tokyo University of Foreign Studies) für die
          Stufen · Wiktionary (CC BY-SA 4.0, über kaikki.org) und Ding-Wörterbuch der TU Chemnitz (GPL) für Bedeutungen · Tatoeba (CC BY 2.0 FR) für Beispielsätze. Bedeutungen und
          Beispiele wurden automatisch ausgewählt – bei einzelnen Einträgen kann die Auswahl unpassend sein; jeder Eintrag ist bearbeitbar.
        </p>
      </section>

      {csvOpen && <CsvImport onClose={() => setCsvOpen(false)} />}
      {restore && <RestoreDialog data={restore} onClose={() => setRestore(null)} />}
    </div>
  );
}

function RestoreDialog({ data, onClose }: { data: { backup: Backup; summary: BackupSummary; merge: MergePlan }; onClose: () => void }) {
  const { items, refresh, toast } = useApp();
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const { summary: s, merge: m } = data;
  const hasData = items.some((i) => i.status !== 'new' || i.source === 'custom');

  async function run() {
    setBusy(true);
    try {
      await repo.restoreBackup(data.backup, mode);
      await refresh();
      toast(mode === 'replace' ? 'Lernstand vollständig wiederhergestellt' : 'Lernstand zusammengeführt');
      onClose();
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Wiederherstellung fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Lernstand wiederherstellen" onClose={onClose}>
      <p>
        Sicherung vom <strong>{s.exportedAt ? new Date(s.exportedAt).toLocaleString('de-DE') : 'unbekannt'}</strong> enthält:
      </p>
      <ul className="summary-list">
        <li>{s.items} Einträge, davon {s.custom} eigene</li>
        <li>{s.learned} gelernt · {s.mastered} sicher beherrscht · {s.difficult} schwierig</li>
        <li>{s.logs} Lernhistorie-Einträge · {s.plans} Tagespläne</li>
      </ul>
      <fieldset className="plan-mode">
        <legend>Wie übernehmen?</legend>
        <label className="radio">
          <input type="radio" checked={mode === 'merge'} onChange={() => setMode('merge')} /> <strong>Zusammenführen</strong> (empfohlen)
          <span className="muted small block">
            {m.add.length} neue Einträge, {m.update.length} mit neuerem Lernstand aktualisiert, {m.unchanged} unverändert (lokal neuer oder gleich)
            {m.skippedDuplicates.length > 0 && <>, {m.skippedDuplicates.length} doppelte eigene Einträge übersprungen</>}. Nichts wird gelöscht.
          </span>
        </label>
        <label className="radio">
          <input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> <strong>Vollständig ersetzen</strong>
          <span className="muted small block">Der aktuelle Lernstand auf diesem Gerät wird gelöscht und durch die Sicherung ersetzt.</span>
        </label>
      </fieldset>
      {mode === 'replace' && hasData && (
        <div className="dup-box exact">
          <p>
            Achtung: Dein aktueller Lernstand ({items.filter((i) => i.status !== 'new').length} gelernte, {items.filter((i) => i.source === 'custom').length} eigene Einträge) geht dabei verloren.
            Tippe <strong>ERSETZEN</strong> zur Bestätigung:
          </p>
          <input value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Bestätigung" />
        </div>
      )}
      <div className="form-actions">
        <button className="btn" onClick={onClose}>
          Abbrechen
        </button>
        <button className="btn btn-primary" disabled={busy || (mode === 'replace' && hasData && confirm.trim() !== 'ERSETZEN')} onClick={run}>
          {mode === 'replace' ? 'Ersetzen' : 'Zusammenführen'}
        </button>
      </div>
    </Modal>
  );
}

function localStorageGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function localStorageSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* not critical */
  }
}
