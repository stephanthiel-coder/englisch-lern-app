import { useEffect, useRef, type ReactNode } from 'react';
import { POS_LABELS, STATUS_LABELS, type Item } from '../domain/types';

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    // keep autofocus of a field inside the dialog; otherwise focus the dialog itself
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Schließen">
            ✕
          </button>
        </header>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

export function StatusBadge({ item }: { item: Item }) {
  return (
    <span className="badges">
      <span className={`badge badge-${item.status}`}>{STATUS_LABELS[item.status]}</span>
      {item.difficult && item.status !== 'mastered' && <span className="badge badge-hard">Schwierig</span>}
      {item.source === 'custom' && <span className="badge badge-own">Eigene</span>}
    </span>
  );
}

export function PosTag({ item }: { item: Item }) {
  return (
    <span className="pos">
      {item.cefr && <span className={`level level-${item.cefr}`}>{item.cefr}</span>}
      {POS_LABELS[item.pos]}
      {item.variant && <span className="variant"> · {item.variant === 'US' ? 'amerikanisch' : 'britisch'}</span>}
    </span>
  );
}

/** Full information about an entry in context – used on intro cards, solutions and detail view. */
export function ItemView({ item, compact }: { item: Item; compact?: boolean }) {
  return (
    <div className={`item-view ${compact ? 'compact' : ''}`}>
      <div className="item-headline">
        <PosTag item={item} />
      </div>
      <div className="item-english" lang="en">
        {item.english}
      </div>
      <div className="item-german">{item.german}</div>
      {item.example && (
        <blockquote className="example">
          <p lang="en">{highlight(item.example, item.cloze)}</p>
          {item.exampleDe && <p className="example-de">{item.exampleDe}</p>}
        </blockquote>
      )}
      {item.usage && (
        <p className="usage">
          <span className="label">Verwendung</span> <span lang="en">{item.usage}</span>
        </p>
      )}
      {item.collocations && item.collocations.length > 0 && (
        <div className="collocations">
          <span className="label">Typische Kombinationen</span>
          <ul>
            {item.collocations.map((c) => {
              const [en, de] = c.split(/\s+[–-]\s+/);
              return (
                <li key={c}>
                  <span lang="en">{en}</span>
                  {de && <span className="muted"> – {de}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {item.note && <p className="note">💡 {item.note}</p>}
      {item.personalNote && <p className="note personal">📝 {item.personalNote}</p>}
    </div>
  );
}

export function highlight(text: string, part?: string): ReactNode {
  if (!part || !text.includes(part)) return text;
  const i = text.indexOf(part);
  return (
    <>
      {text.slice(0, i)}
      <mark>{part}</mark>
      {text.slice(i + part.length)}
    </>
  );
}

export function ProgressBar({ value, max }: { value: number; max: number }) {
  const pct = max ? Math.round((value / max) * 100) : 0;
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <div className="progress-fill" style={{ width: `${pct}%` }} />
    </div>
  );
}

export function downloadFile(name: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result ?? ''));
    r.onerror = () => reject(new Error('Die Datei konnte nicht gelesen werden.'));
    r.readAsText(file, 'utf-8');
  });
}
