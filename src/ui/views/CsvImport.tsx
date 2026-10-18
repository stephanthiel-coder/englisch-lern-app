import { useMemo, useState } from 'react';
import { buildPreview, CSV_FIELD_LABELS, parseCsv, type CsvField, type ParsedCsv, type RowStatus } from '../../domain/csv';
import { POS_LABELS } from '../../domain/types';
import * as repo from '../../services/repo';
import { Modal, readFile } from '../components';
import { useApp } from '../store';

const STATUS_TEXT: Record<RowStatus, string> = {
  ok: 'wird importiert',
  incomplete: 'unvollständig',
  duplicate: 'bereits vorhanden',
  'duplicate-in-file': 'doppelt in Datei',
};

export function CsvImport({ onClose }: { onClose: () => void }) {
  const { items, refresh, toast } = useApp();
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [mapping, setMapping] = useState<CsvField[]>([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<'next' | 'later'>('later');
  const [busy, setBusy] = useState(false);

  const preview = useMemo(() => (parsed ? buildPreview(parsed, mapping, items) : []), [parsed, mapping, items]);
  const ok = preview.filter((r) => r.status === 'ok');
  const missingRequired = parsed && (!mapping.includes('english') || !mapping.includes('german'));

  async function onFile(file: File) {
    setError(null);
    setFileName(file.name);
    if (!/\.(csv|txt|tsv)$/i.test(file.name)) {
      setError('Bitte eine CSV-Datei wählen. Tipp: In Excel „Speichern unter → CSV UTF-8“.');
      return;
    }
    try {
      const p = parseCsv(await readFile(file));
      if (!p.rows.length) {
        setError(p.errors[0] ?? 'Die Datei enthält keine Datenzeilen.');
        return;
      }
      setParsed(p);
      setMapping(p.mapping);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Die Datei konnte nicht gelesen werden.');
    }
  }

  async function doImport() {
    setBusy(true);
    try {
      const n = await repo.importItems(
        ok.map((r) => ({ english: r.english, german: r.german, example: r.example, exampleDe: r.exampleDe, pos: r.pos, personalNote: r.personalNote })),
        mode,
      );
      await refresh();
      toast(`${n} Vokabeln importiert`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Import fehlgeschlagen');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Eigene Vokabeln importieren (CSV)" onClose={onClose} wide>
      {!parsed ? (
        <div className="csv-start">
          <p>
            Erwartete Spalten (Reihenfolge egal, Kopfzeile empfohlen): <strong>Englisch</strong>, <strong>Deutsch</strong>, Beispielsatz, Übersetzung Beispielsatz, Kategorie, Notiz.
            Trennzeichen Semikolon, Komma oder Tab werden erkannt.
          </p>
          <pre className="csv-example">Englisch;Deutsch;Beispielsatz;Kategorie{'\n'}to negotiate;verhandeln;We need to negotiate a better price.;Verb{'\n'}reliable;zuverlässig;She is very reliable.;Adjektiv</pre>
          <label className="btn btn-primary file-btn">
            Datei auswählen …
            <input type="file" accept=".csv,.txt,.tsv,text/csv" hidden onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
          </label>
          {fileName && <p className="muted small">{fileName}</p>}
          {error && <p className="error">{error}</p>}
        </div>
      ) : (
        <div className="csv-preview">
          <p className="muted small">
            {fileName} · {parsed.rows.length} Zeilen · Trennzeichen „{parsed.delimiter === '\t' ? 'Tab' : parsed.delimiter}“ · {parsed.hasHeader ? 'mit Kopfzeile' : 'ohne Kopfzeile'}
          </p>
          {parsed.errors.length > 0 && <p className="error small">Hinweise beim Lesen: {parsed.errors.join('; ')}</p>}
          <p className="label">Spaltenzuordnung prüfen</p>
          <div className="mapping">
            {parsed.headers.map((h, i) => (
              <label key={i}>
                <span>{h}</span>
                <select value={mapping[i]} onChange={(e) => setMapping((m) => m.map((x, j) => (j === i ? (e.target.value as CsvField) : x === e.target.value && e.target.value !== 'ignore' ? 'ignore' : x)))}>
                  {Object.entries(CSV_FIELD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {missingRequired && <p className="error">Bitte Spalten für „Englisch“ und „Deutsch“ zuordnen.</p>}

          <div className="csv-summary">
            <span className="pill ok">{ok.length} werden importiert</span>
            <span className="pill warn">{preview.filter((r) => r.status === 'incomplete').length} unvollständig</span>
            <span className="pill dup">{preview.filter((r) => r.status === 'duplicate' || r.status === 'duplicate-in-file').length} Duplikate (werden übersprungen, Lernstände bleiben unverändert)</span>
          </div>

          <div className="table-wrap">
            <table className="preview-table">
              <thead>
                <tr>
                  <th>Zeile</th>
                  <th>Englisch</th>
                  <th>Deutsch</th>
                  <th>Beispielsatz</th>
                  <th>Kategorie</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {preview.slice(0, 300).map((r) => (
                  <tr key={r.line} className={`row-${r.status}`}>
                    <td>{r.line}</td>
                    <td lang="en">{r.english || <em>fehlt</em>}</td>
                    <td>{r.german || <em>fehlt</em>}</td>
                    <td className="muted" lang="en">{r.example}</td>
                    <td>{POS_LABELS[r.pos]}</td>
                    <td>
                      <span className={`pill ${r.status === 'ok' ? 'ok' : r.status === 'incomplete' ? 'warn' : 'dup'}`}>{STATUS_TEXT[r.status]}</span>
                      {r.message && <div className="small muted">{r.message}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.length > 300 && <p className="muted small">… und {preview.length - 300} weitere Zeilen</p>}
          </div>

          <fieldset className="plan-mode">
            <legend>Importierte Vokabeln</legend>
            <label className="radio">
              <input type="radio" checked={mode === 'later'} onChange={() => setMode('later')} /> Für später speichern (nur Wörterbuch)
            </label>
            <label className="radio">
              <input type="radio" checked={mode === 'next'} onChange={() => setMode('next')} /> Ab dem nächsten Lerntag einplanen (gemäß „eigene Vokabeln pro Tag“)
            </label>
          </fieldset>
          {error && <p className="error">{error}</p>}
          <div className="form-actions">
            <button className="btn" onClick={() => setParsed(null)}>
              Andere Datei
            </button>
            <button className="btn btn-primary" disabled={busy || !ok.length || !!missingRequired} onClick={doImport}>
              {ok.length} Vokabeln importieren
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
