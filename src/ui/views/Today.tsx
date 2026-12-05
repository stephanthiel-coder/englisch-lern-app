import { useState } from 'react';
import { formatDate } from '../../domain/dates';
import { planProgress } from '../../domain/plan';
import { dailySummary } from '../../domain/stats';
import { LEVEL_OPTIONS, PACE_OPTIONS, type LevelFocus } from '../../domain/types';
import * as repo from '../../services/repo';
import { ProgressBar } from '../components';
import { navigate, useApp } from '../store';

export function Today({ onAdd }: { onAdd: () => void }) {
  const { plan, byId, items, logs, settings, refresh, setPlan, toast, today } = useApp();
  const [busy, setBusy] = useState(false);
  if (!plan) return null;

  const progress = planProgress(plan);
  const open = new Set(plan.queue.map((q) => q.itemId));
  const countOpen = (ids: string[]) => ids.filter((id) => open.has(id)).length;
  const difficultToday = plan.reviewIds.filter((id) => byId.get(id)?.difficult).length;
  const difficultTotal = items.filter((i) => i.difficult && i.status !== 'mastered').length;
  const mastered = items.filter((i) => i.status === 'mastered').length;
  const summary = dailySummary(items, logs, today);
  const activeToday = summary.newLearned + summary.known + summary.hard + summary.mastered > 0;
  const newLeft = items.filter((i) => i.source === 'seed' && i.status === 'new').length;
  const started = progress.done > 0 || plan.queue.length < plan.newIds.length * 2 + plan.customIds.length * 2 + plan.reviewIds.length;
  const queuedOwn = items.filter((i) => i.source === 'custom' && i.status === 'new' && i.queuedFrom && i.queuedFrom > today).length;

  async function changeFocus(patch: { levelFocus?: LevelFocus; newPerDay?: number }) {
    setBusy(true);
    try {
      setPlan(await repo.changeLearningFocus(patch));
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  const levelHint = LEVEL_OPTIONS.find((o) => o.value === settings.levelFocus)?.hint ?? 'B1 und B2';
  const levelLeft = (focus: LevelFocus) =>
    items.filter((i) => i.source === 'seed' && i.status === 'new' && (focus === 'path' ? true : focus === 'B1B2' ? i.cefr === 'B1' || i.cefr === 'B2' : i.cefr === focus)).length;

  async function more(n: number) {
    setBusy(true);
    try {
      setPlan(await repo.addMoreNewToToday(n));
      await refresh();
      toast(`${n} weitere neue Lerninhalte hinzugefügt`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="page today">
      <header className="page-head">
        <p className="eyebrow">{formatDate(today)}</p>
        <h1>Today's English</h1>
      </header>

      <section className="card level-card" aria-label="Lernstufe und Tempo">
        <div className="level-head">
          <span className="label">Niveau</span>
          <span className="muted small">{levelHint}</span>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Niveau">
          {LEVEL_OPTIONS.map((o) => (
            <button
              key={o.value}
              role="radio"
              aria-checked={settings.levelFocus === o.value}
              className={`seg ${settings.levelFocus === o.value ? 'active' : ''}`}
              disabled={busy}
              onClick={() => settings.levelFocus !== o.value && changeFocus({ levelFocus: o.value })}
              title={`${o.hint} – noch ${levelLeft(o.value)} neue Wörter`}
            >
              {o.label}
            </button>
          ))}
        </div>
        <div className="level-head pace-head">
          <span className="label">Tempo</span>
          <span className="muted small">neue Wörter pro Tag</span>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Neue Wörter pro Tag">
          {PACE_OPTIONS.map((n) => (
            <button
              key={n}
              role="radio"
              aria-checked={settings.newPerDay === n}
              className={`seg ${settings.newPerDay === n ? 'active' : ''}`}
              disabled={busy}
              onClick={() => settings.newPerDay !== n && changeFocus({ newPerDay: n })}
            >
              {n}
            </button>
          ))}
        </div>
      </section>

      <section className="card plan-card">
        <ul className="plan-list">
          <PlanRow label="Neue Lerninhalte" total={plan.newIds.length} open={countOpen(plan.newIds)} />
          <PlanRow label="Fällige Wiederholungen" total={plan.reviewIds.length} open={countOpen(plan.reviewIds)} />
          <PlanRow label="davon besonders schwierig" total={difficultToday} open={plan.reviewIds.filter((id) => open.has(id) && byId.get(id)?.difficult).length} sub />
          <PlanRow label="Eigene Vokabeln für heute" total={plan.customIds.length} open={countOpen(plan.customIds)} />
        </ul>

        <div className="plan-progress">
          <div className="plan-progress-label">
            <span>Fortschritt</span>
            <strong>
              {progress.done} von {progress.total} Lernschritten
            </strong>
          </div>
          <ProgressBar value={progress.done} max={progress.total} />
        </div>

        {progress.complete ? (
          <div className="done-box">
            <div className="done-icon" aria-hidden>
              ✓
            </div>
            <div>
              <strong>Tageslernplan abgeschlossen!</strong>
              <p className="muted">Stark. Morgen geht es mit den nächsten Inhalten weiter.</p>
            </div>
          </div>
        ) : (
          <button className="btn btn-primary btn-big" onClick={() => navigate('learn')}>
            {started ? 'Weiterlernen' : 'Jetzt lernen'} <span aria-hidden>→</span>
          </button>
        )}

        {progress.complete && (
          <div className="row-actions">
            {newLeft > 0 && (
              <button className="btn" disabled={busy} onClick={() => more(10)}>
                + 10 weitere neue Inhalte
              </button>
            )}
            {difficultTotal > 0 && (
              <button className="btn" onClick={() => navigate('practice', 'difficult')}>
                Schwierige Wörter üben ({difficultTotal})
              </button>
            )}
          </div>
        )}
      </section>

      {activeToday && (
        <section className="card summary-card">
          <h2>Tagesauswertung</h2>
          <div className="summary-grid">
            <div className="summary-cell">
              <span className="summary-num">{summary.newLearned}</span>
              <span className="summary-label">neu gelernt</span>
            </div>
            <div className="summary-cell good">
              <span className="summary-num">{summary.known}</span>
              <span className="summary-label">gewusst → bleiben in Wiederholung</span>
            </div>
            <div className="summary-cell hard">
              <span className="summary-num">{summary.hard}</span>
              <span className="summary-label">fielen schwer</span>
            </div>
            <div className="summary-cell mastered">
              <span className="summary-num">{summary.mastered}</span>
              <span className="summary-label">sicher beherrscht</span>
            </div>
          </div>
        </section>
      )}

      <section className="tiles">
        <button className="tile" onClick={() => navigate('dictionary', 'learning')}>
          <span className="tile-num">{summary.inReview}</span>
          <span className="tile-label">In Wiederholung</span>
        </button>
        <button className="tile" onClick={() => navigate('dictionary', 'difficult')}>
          <span className="tile-num">{difficultTotal}</span>
          <span className="tile-label">Schwierige Wörter</span>
        </button>
        <button className="tile" onClick={() => navigate('dictionary', 'mastered')}>
          <span className="tile-num">{mastered}</span>
          <span className="tile-label">Sicher beherrscht</span>
        </button>
        <button className="tile" onClick={() => navigate('dictionary', 'custom')}>
          <span className="tile-num">{items.filter((i) => i.source === 'custom').length}</span>
          <span className="tile-label">Eigene Vokabeln</span>
        </button>
      </section>
      {summary.inReview > 0 && summary.dueNow === 0 && progress.complete && (
        <p className="muted small center">Alle {summary.inReview} Wörter in Wiederholung kommen an den nächsten Tagen wieder dran – bis du sie als „sicher“ markierst.</p>
      )}

      <button className="btn btn-add" onClick={onAdd}>
        + Eigene Vokabel hinzufügen
      </button>
      {queuedOwn > 0 && <p className="muted center small">{queuedOwn} eigene Vokabel(n) für die nächsten Lerntage vorgemerkt.</p>}
    </div>
  );
}

function PlanRow({ label, total, open, sub }: { label: string; total: number; open: number; sub?: boolean }) {
  const done = total - open;
  return (
    <li className={`plan-row ${sub ? 'sub' : ''} ${total > 0 && open === 0 ? 'is-done' : ''}`}>
      <span className="plan-num">{total}</span>
      <span className="plan-label">{label}</span>
      {total > 0 && <span className="plan-state">{open === 0 ? '✓ erledigt' : done > 0 ? `${done} erledigt` : ''}</span>}
    </li>
  );
}
