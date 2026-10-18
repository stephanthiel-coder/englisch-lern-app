import { useMemo } from 'react';
import { formatDate, parseDateKey } from '../../domain/dates';
import { computeStats } from '../../domain/stats';
import { ProgressBar } from '../components';
import { navigate, useApp } from '../store';

export function Stats() {
  const { items, logs, today } = useApp();
  const s = useMemo(() => computeStats(items, logs, today), [items, logs, today]);
  const fmt = (n: number) => n.toLocaleString('de-DE');

  return (
    <div className="page stats">
      <header className="page-head">
        <h1>Mein Englisch</h1>
      </header>

      <section className="stat-hero card">
        <div className="streak">
          <span className="streak-num">{s.streak}</span>
          <span className="streak-label">{s.streak === 1 ? 'Tag' : 'Tage'} Lernserie</span>
          <span className="muted small">Rekord: {s.longestStreak}</span>
        </div>
        <div className="hero-grid">
          <Stat n={fmt(s.learned)} label="gelernte Wörter" hint="aktiv in einer Lerneinheit bearbeitet" />
          <Stat n={fmt(s.mastered)} label="sicher beherrscht" hint="von dir ausdrücklich markiert" onClick={() => navigate('dictionary', 'mastered')} />
          <Stat n={fmt(s.inReview)} label="in Wiederholung" onClick={() => navigate('dictionary', 'learning')} />
          <Stat n={fmt(s.difficult)} label="schwierige Wörter" onClick={() => navigate('dictionary', 'difficult')} />
        </div>
      </section>

      <section className="card">
        <h2>Wortschatz</h2>
        <div className="stat-grid">
          <Stat n={fmt(s.verbsLearned)} label="Verben gelernt" />
          <Stat n={fmt(s.phrasesLearned)} label="Redewendungen & Kombinationen" />
          <Stat n={fmt(s.customTotal)} label="eigene Vokabeln" hint={`${s.customLearned} davon gelernt`} onClick={() => navigate('dictionary', 'custom')} />
          <Stat n={fmt(s.seen)} label="gesehen" hint="mindestens einmal angezeigt" />
          <Stat n={fmt(s.dueToday)} label="heute fällig" />
          <Stat n={fmt(s.newRemaining)} label="noch neu" hint={`von ${fmt(s.total)} Einträgen`} />
        </div>
      </section>

      {s.levels.some((l) => l.total > 0) && (
        <section className="card">
          <h2>Wortschatz nach Stufe</h2>
          {s.levels.map((l) => (
            <button key={l.level} className="level-row" onClick={() => navigate('dictionary', l.level.toLowerCase())}>
              <span className={`level level-${l.level}`}>{l.level}</span>
              <span className="level-text">
                <strong>{fmt(l.learned)}</strong> von {fmt(l.total)} gelernt · {fmt(l.mastered)} sicher
              </span>
              <ProgressBar value={l.learned} max={l.total} />
            </button>
          ))}
        </section>
      )}

      <section className="card">
        <h2>Gelernte Wörter pro Woche</h2>
        <BarChart data={s.weekly.map((w) => ({ label: weekLabel(w.week), a: w.learned, b: w.mastered }))} legendA="neu gelernt" legendB="sicher markiert" />
      </section>

      <section className="card">
        <h2>Fortschritt über Zeit</h2>
        <LineChart data={s.growth.map((g) => ({ label: weekLabel(g.week), a: g.learned, b: g.mastered }))} legendA="gelernt (gesamt)" legendB="sicher beherrscht (gesamt)" />
      </section>

      <section className="card">
        <h2>Lernzeit</h2>
        <div className="stat-grid">
          <Stat n={`${s.todayMinutes} min`} label="heute" />
          <Stat n={`${s.avgMinutesLast7} min`} label="Ø pro Tag (7 Tage)" />
          <Stat n={fmt(s.reviewsTotal)} label="Abfragen insgesamt" />
        </div>
        <BarChart data={s.daily.map((d) => ({ label: parseDateKey(d.date).toLocaleDateString('de-DE', { weekday: 'short' }).slice(0, 2), a: d.minutes }))} legendA="Minuten" unit="min" />
        <p className="muted small">Gemessen wird die aktive Zeit auf den Lernkarten (max. 2 Minuten pro Karte, pausiert bei verstecktem Fenster).</p>
      </section>
    </div>
  );
}

function weekLabel(week: string) {
  return formatDate(week).slice(0, 6);
}

function Stat({ n, label, hint, onClick }: { n: string; label: string; hint?: string; onClick?: () => void }) {
  const C = onClick ? 'button' : 'div';
  return (
    <C className={`stat ${onClick ? 'clickable' : ''}`} onClick={onClick}>
      <span className="stat-num">{n}</span>
      <span className="stat-label">{label}</span>
      {hint && <span className="stat-hint">{hint}</span>}
    </C>
  );
}

interface Datum {
  label: string;
  a: number;
  b?: number;
}

function BarChart({ data, legendA, legendB, unit }: { data: Datum[]; legendA: string; legendB?: string; unit?: string }) {
  const max = Math.max(1, ...data.map((d) => Math.max(d.a, d.b ?? 0)));
  return (
    <div className="chart">
      <div className="bars">
        {data.map((d, i) => (
          <div className="bar-col" key={i} title={`${d.label}: ${d.a}${unit ? ' ' + unit : ''}${d.b != null ? ` / ${d.b}` : ''}`}>
            <div className="bar-pair">
              <div className="bar bar-a" style={{ height: `${(d.a / max) * 100}%` }} />
              {d.b != null && <div className="bar bar-b" style={{ height: `${(d.b / max) * 100}%` }} />}
            </div>
            <span className="bar-label">{d.label}</span>
          </div>
        ))}
      </div>
      <Legend a={legendA} b={legendB} />
    </div>
  );
}

function LineChart({ data, legendA, legendB }: { data: Datum[]; legendA: string; legendB: string }) {
  const W = 600;
  const H = 160;
  const max = Math.max(1, ...data.map((d) => d.a));
  const x = (i: number) => (data.length < 2 ? W / 2 : (i / (data.length - 1)) * (W - 20) + 10);
  const y = (v: number) => H - 10 - (v / max) * (H - 30);
  const path = (k: 'a' | 'b') => data.map((d, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(d[k] ?? 0).toFixed(1)}`).join(' ');
  const last = data[data.length - 1];
  return (
    <div className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="line-chart" role="img" aria-label="Fortschritt über Zeit">
        <line x1="10" x2={W - 10} y1={H - 10} y2={H - 10} className="axis" />
        <path d={path('a')} className="line line-a" />
        <path d={path('b')} className="line line-b" />
        {last && (
          <>
            <text x={W - 12} y={y(last.a) - 6} textAnchor="end" className="line-val">
              {last.a}
            </text>
            <text x={W - 12} y={y(last.b ?? 0) + 16} textAnchor="end" className="line-val">
              {last.b}
            </text>
          </>
        )}
      </svg>
      <div className="axis-labels">
        <span>{data[0]?.label}</span>
        <span>{last?.label}</span>
      </div>
      <Legend a={legendA} b={legendB} />
    </div>
  );
}

function Legend({ a, b }: { a: string; b?: string }) {
  return (
    <div className="legend">
      <span>
        <i className="sw sw-a" /> {a}
      </span>
      {b && (
        <span>
          <i className="sw sw-b" /> {b}
        </span>
      )}
    </div>
  );
}
