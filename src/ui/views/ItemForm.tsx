// Add / edit an entry. Includes duplicate detection, offline suggestions from the built-in
// vocabulary and optional AI suggestions (Claude API, only with the user's own key).

import { useMemo, useState, type FormEvent } from 'react';
import { findDuplicates } from '../../domain/normalize';
import { POS_LABELS, STATUS_LABELS, type Item, type Pos } from '../../domain/types';
import { aiSuggestion, localSuggestion, type Suggestion } from '../../services/autofill';
import * as repo from '../../services/repo';
import { Modal } from '../components';
import { useApp } from '../store';

interface FormState {
  english: string;
  german: string;
  example: string;
  exampleDe: string;
  pos: Pos;
  personalNote: string;
  usage: string;
  collocations: string;
  cloze: string;
  note: string;
}

function fromItem(i?: Item, prefill = ''): FormState {
  return {
    english: i?.english ?? prefill,
    german: i?.german ?? '',
    example: i?.example ?? '',
    exampleDe: i?.exampleDe ?? '',
    pos: i?.pos ?? 'verb',
    personalNote: i?.personalNote ?? '',
    usage: i?.usage ?? '',
    collocations: (i?.collocations ?? []).join('\n'),
    cloze: i?.cloze ?? '',
    note: i?.note ?? '',
  };
}

export function ItemForm({ editId, prefill, onClose, onOpen }: { editId?: string; prefill?: string; onClose: () => void; onOpen: (id: string) => void }) {
  const { byId, items, settings, refresh, toast } = useApp();
  const editing = editId ? byId.get(editId) : undefined;
  const [f, setF] = useState<FormState>(() => fromItem(editing, prefill));
  const [mode, setMode] = useState<repo.PlanMode>('next');
  const [distinct, setDistinct] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showMore, setShowMore] = useState(!!(editing && (editing.usage || editing.collocations?.length || editing.note)));

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const dups = useMemo(() => (f.english.trim().length > 1 ? findDuplicates(f.english, items, editId) : []), [f.english, items, editId]);
  const exactDup = dups.find((d) => d.exact);
  const local = useMemo(() => (!editing && f.english.trim().length > 1 ? localSuggestion(f.english, items) : null), [f.english, items, editing]);

  function apply(s: Suggestion) {
    setF((cur) => ({
      ...cur,
      english: s.english ?? cur.english,
      german: s.german ?? cur.german,
      example: s.example ?? cur.example,
      exampleDe: s.exampleDe ?? cur.exampleDe,
      pos: s.pos ?? cur.pos,
      usage: s.usage ?? cur.usage,
      cloze: s.cloze ?? cur.cloze,
      note: s.note ?? cur.note,
      collocations: s.collocations ? s.collocations.join('\n') : cur.collocations,
    }));
    if (s.usage || s.collocations?.length) setShowMore(true);
    setSuggestion(null);
  }

  async function askAi() {
    if (!settings.anthropicApiKey) return;
    setAiBusy(true);
    setAiError(null);
    try {
      setSuggestion(await aiSuggestion(f.english.trim(), settings.anthropicApiKey, settings.anthropicModel));
    } catch (e) {
      setAiError(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setAiBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!f.english.trim() || !f.german.trim()) {
      setError('Bitte Englisch und Deutsch ausfüllen.');
      return;
    }
    if (!editing && exactDup && !distinct) {
      setError('Dieser Eintrag existiert bereits. Wähle unten, wie du vorgehen möchtest.');
      return;
    }
    if (f.cloze.trim() && f.example.trim() && !f.example.includes(f.cloze.trim())) {
      setError('Das Lückentext-Wort muss genau so im Beispielsatz vorkommen.');
      return;
    }
    const example = f.example.trim();
    const input: repo.NewItemInput = {
      english: f.english.trim().replace(/\s+/g, ' '),
      german: f.german.trim(),
      pos: f.pos,
      example: example || undefined,
      exampleDe: f.exampleDe.trim() || undefined,
      cloze: f.cloze.trim() || undefined,
      usage: f.usage.trim() || undefined,
      note: f.note.trim() || undefined,
      collocations: f.collocations.split('\n').map((c) => c.trim()).filter(Boolean),
      personalNote: f.personalNote,
      distinctMeaning: distinct,
    };
    if (!input.collocations?.length) delete input.collocations;
    setSaving(true);
    try {
      if (editing) {
        await repo.editItem(editing.id, input);
        toast('Gespeichert');
      } else {
        await repo.addCustomItem(input, mode);
        toast(mode === 'now' ? 'Gespeichert und zur heutigen Lerneinheit hinzugefügt' : mode === 'next' ? 'Gespeichert – für den nächsten Lerntag vorgemerkt' : 'Gespeichert – für später im Wörterbuch');
      }
      await refresh();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Speichern fehlgeschlagen');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={editing ? 'Eintrag bearbeiten' : 'Eigene Vokabel hinzufügen'} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        {editing?.source === 'seed' && <p className="info">Dieser Eintrag stammt aus dem App-Wortschatz. Deine Änderungen werden bei künftigen Inhalts-Updates nicht überschrieben.</p>}
        <label>
          <span>Englisches Wort oder Ausdruck *</span>
          <input autoFocus value={f.english} onChange={(e) => set('english', e.target.value)} placeholder="z. B. to figure out" lang="en" required />
        </label>

        {!editing && f.english.trim().length > 1 && (
          <div className="assist">
            {local && !exactDup && (
              <button type="button" className="btn btn-small" onClick={() => apply(local)}>
                ⤓ Vorschlag aus dem App-Wortschatz übernehmen
              </button>
            )}
            {settings.anthropicApiKey ? (
              <button type="button" className="btn btn-small" onClick={askAi} disabled={aiBusy}>
                {aiBusy ? 'KI ergänzt …' : '✨ Mit KI ergänzen (online)'}
              </button>
            ) : (
              <span className="muted small">KI-Ergänzung: in den Einstellungen mit eigenem API-Schlüssel aktivierbar.</span>
            )}
          </div>
        )}
        {aiError && <p className="error">{aiError}</p>}
        {suggestion && (
          <div className="suggestion">
            <p className="label">{suggestion.source === 'ai' ? 'KI-Vorschlag – bitte prüfen' : 'Vorschlag'}</p>
            <p>
              <strong lang="en">{suggestion.english}</strong> – {suggestion.german} <span className="muted">({POS_LABELS[suggestion.pos ?? 'other']})</span>
            </p>
            {suggestion.example && (
              <p className="small">
                <span lang="en">{suggestion.example}</span>
                <br />
                <span className="muted">{suggestion.exampleDe}</span>
              </p>
            )}
            <div className="row-actions">
              <button type="button" className="btn btn-primary btn-small" onClick={() => apply(suggestion)}>
                Übernehmen (danach bearbeitbar)
              </button>
              <button type="button" className="btn btn-small" onClick={() => setSuggestion(null)}>
                Verwerfen
              </button>
            </div>
          </div>
        )}

        {dups.length > 0 && (
          <div className={`dup-box ${exactDup ? 'exact' : ''}`}>
            <p>
              <strong>{exactDup ? 'Möglicher doppelter Eintrag:' : 'Ähnliche Einträge vorhanden:'}</strong>
            </p>
            <ul>
              {dups.slice(0, 4).map((d) => (
                <li key={d.item.id}>
                  <span lang="en">{d.item.english}</span> – {d.item.german} <span className="muted">({STATUS_LABELS[d.item.status]}{d.item.source === 'custom' ? ', eigene' : ''})</span>{' '}
                  <button type="button" className="link-btn" onClick={() => onOpen(d.item.id)}>
                    öffnen
                  </button>
                </li>
              ))}
            </ul>
            {exactDup && !editing && (
              <>
                <p className="small muted">Der Lernstand des vorhandenen Eintrags bleibt in jedem Fall unverändert.</p>
                <div className="row-actions">
                  <button type="button" className="btn btn-small" onClick={() => onOpen(exactDup.item.id)}>
                    Vorhandenen Eintrag öffnen
                  </button>
                  <EditExisting id={exactDup.item.id} />
                </div>
                <label className="check">
                  <input type="checkbox" checked={distinct} onChange={(e) => setDistinct(e.target.checked)} />
                  Trotzdem separaten Eintrag anlegen (andere Bedeutung oder Verwendung)
                </label>
              </>
            )}
          </div>
        )}

        <label>
          <span>Deutsche Bedeutung *</span>
          <input value={f.german} onChange={(e) => set('german', e.target.value)} placeholder="z. B. herausfinden, verstehen" required />
        </label>
        <label>
          <span>Englischer Beispielsatz</span>
          <input value={f.example} onChange={(e) => set('example', e.target.value)} placeholder="I finally figured out how it works." lang="en" />
        </label>
        <label>
          <span>Deutsche Übersetzung des Beispielsatzes</span>
          <input value={f.exampleDe} onChange={(e) => set('exampleDe', e.target.value)} />
        </label>
        <div className="form-row">
          <label>
            <span>Kategorie</span>
            <select value={f.pos} onChange={(e) => set('pos', e.target.value as Pos)}>
              {Object.entries(POS_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label>
          <span>Persönliche Notiz</span>
          <textarea rows={2} value={f.personalNote} onChange={(e) => set('personalNote', e.target.value)} placeholder="z. B. wo du das Wort gehört hast" />
        </label>

        <button type="button" className="link-btn" onClick={() => setShowMore((s) => !s)}>
          {showMore ? '▾' : '▸'} Weitere Angaben (Verwendung, Kombinationen, Lückentext)
        </button>
        {showMore && (
          <>
            <label>
              <span>Typische Verwendung</span>
              <input value={f.usage} onChange={(e) => set('usage', e.target.value)} placeholder="figure sth out / figure out + wie/was" />
            </label>
            <label>
              <span>Typische Kombinationen (eine pro Zeile, „englisch – deutsch“)</span>
              <textarea rows={3} value={f.collocations} onChange={(e) => set('collocations', e.target.value)} placeholder="make a decision – eine Entscheidung treffen" />
            </label>
            <label>
              <span>Lückentext-Wort (genau wie im Beispielsatz)</span>
              <input value={f.cloze} onChange={(e) => set('cloze', e.target.value)} placeholder="automatisch, wenn leer" lang="en" />
            </label>
            <label>
              <span>Hinweis</span>
              <input value={f.note} onChange={(e) => set('note', e.target.value)} />
            </label>
          </>
        )}

        {!editing && (
          <fieldset className="plan-mode">
            <legend>Wann lernen?</legend>
            <label className="radio">
              <input type="radio" checked={mode === 'now'} onChange={() => setMode('now')} /> Sofort lernen <span className="muted">– heute in die Lerneinheit</span>
            </label>
            <label className="radio">
              <input type="radio" checked={mode === 'next'} onChange={() => setMode('next')} /> Zum nächsten Lerntag hinzufügen
            </label>
            <label className="radio">
              <input type="radio" checked={mode === 'later'} onChange={() => setMode('later')} /> Für später speichern <span className="muted">– nur im Wörterbuch</span>
            </label>
          </fieldset>
        )}

        {error && <p className="error">{error}</p>}
        <div className="form-actions">
          <button type="button" className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Speichert …' : 'Speichern'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function EditExisting({ id }: { id: string }) {
  // opens the edit form of the existing entry (to add information to it)
  return (
    <button type="button" className="btn btn-small" onClick={() => window.dispatchEvent(new CustomEvent('edit-item', { detail: id }))}>
      Vorhandenen Eintrag bearbeiten / ergänzen
    </button>
  );
}
