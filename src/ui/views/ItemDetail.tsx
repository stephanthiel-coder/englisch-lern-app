import { useState } from 'react';
import { formatDate, formatRelativeDue, dateKey } from '../../domain/dates';
import { baseKey } from '../../domain/normalize';
import type { Item } from '../../domain/types';
import * as repo from '../../services/repo';
import { ItemView, Modal, StatusBadge } from '../components';
import { useApp } from '../store';

/** Other entries sharing a word with this one, e.g. "find" → "find out". */
function related(item: Item, items: Item[]): Item[] {
  const words = baseKey(item.english).split(' ').filter((w) => w.length > 2 && !['the', 'you', 'your', 'someone', 'something', 'sth', 'and'].includes(w));
  if (!words.length) return [];
  const head = words[0];
  return items
    .filter((i) => i.id !== item.id && baseKey(i.english).split(' ').includes(head))
    .sort((a, b) => a.english.length - b.english.length)
    .slice(0, 8);
}

export function ItemDetail({ id, onClose, onEdit, onOpen }: { id: string; onClose: () => void; onEdit: (id: string) => void; onOpen: (id: string) => void }) {
  const { byId, items, refresh, toast, today } = useApp();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const item = byId.get(id);
  if (!item) return null;

  async function run(fn: () => Promise<unknown>, msg: string) {
    setBusy(true);
    try {
      await fn();
      await refresh();
      toast(msg);
    } catch (e) {
      toast(e instanceof Error ? e.message : 'Fehler');
    } finally {
      setBusy(false);
    }
  }

  const rel = related(item, items);
  const queuedLabel = item.queuedFrom ? (item.queuedFrom <= today ? 'für heute eingeplant' : `vorgemerkt ab ${formatDate(item.queuedFrom)}`) : null;

  return (
    <Modal title="Eintrag" onClose={onClose}>
      <div className="detail">
        <StatusBadge item={item} />
        <ItemView item={item} />

        <div className="status-actions">
          {item.status !== 'mastered' ? (
            <button className="btn btn-mastered" disabled={busy} onClick={() => run(() => repo.setMastered(id), 'Als sicher beherrscht markiert')}>
              ✓ Dieses Wort kann ich bereits sicher
            </button>
          ) : (
            <button className="btn" disabled={busy} onClick={() => run(() => repo.unsetMastered(id), 'Wieder in den Lernbestand aufgenommen – heute fällig')}>
              ↺ Wieder lernen
            </button>
          )}
          {item.status !== 'mastered' &&
            (item.difficult ? (
              <button className="btn" disabled={busy} onClick={() => run(() => repo.setDifficult(id, false), 'Nicht mehr als schwierig markiert')}>
                Nicht mehr schwierig
              </button>
            ) : (
              <button className="btn btn-hard" disabled={busy} onClick={() => run(() => repo.setDifficult(id, true), 'Als schwierig markiert – wird häufiger wiederholt')}>
                ✗ Dieses Wort fällt mir schwer
              </button>
            ))}
        </div>

        {item.status === 'new' && (
          <div className="schedule-box">
            <p className="label">In den Lernplan aufnehmen {queuedLabel && <span className="muted">({queuedLabel})</span>}</p>
            <div className="row-actions">
              <button className="btn btn-small" disabled={busy} onClick={() => run(() => repo.scheduleItem(id, 'now'), 'Zur heutigen Lerneinheit hinzugefügt')}>
                Sofort lernen
              </button>
              <button className="btn btn-small" disabled={busy} onClick={() => run(() => repo.scheduleItem(id, 'next'), 'Für den nächsten Lerntag vorgemerkt')}>
                Zum nächsten Lerntag
              </button>
              {item.source === 'custom' && item.queuedFrom && (
                <button className="btn btn-small" disabled={busy} onClick={() => run(() => repo.scheduleItem(id, 'later'), 'Für später gespeichert')}>
                  Für später
                </button>
              )}
            </div>
          </div>
        )}

        <dl className="history">
          <div>
            <dt>Status</dt>
            <dd>
              {item.status === 'mastered' && item.masteredAt ? `sicher seit ${formatDate(dateKey(item.masteredAt))}` : item.status === 'learning' ? 'in Wiederholung' : 'noch nicht gelernt'}
            </dd>
          </div>
          {item.status === 'learning' && (
            <div>
              <dt>Nächste Wiederholung</dt>
              <dd>{formatRelativeDue(item.nextReviewDate, today)}</dd>
            </div>
          )}
          <div>
            <dt>Zuerst gelernt</dt>
            <dd>{item.firstLearnedAt ? formatDate(dateKey(item.firstLearnedAt)) : '–'}</dd>
          </div>
          <div>
            <dt>Zuletzt geübt</dt>
            <dd>{item.lastReviewedAt ? formatDate(dateKey(item.lastReviewedAt)) : '–'}</dd>
          </div>
          <div>
            <dt>Wiederholungen</dt>
            <dd>{item.reps}</dd>
          </div>
          <div>
            <dt>„Fällt mir schwer“</dt>
            <dd>{item.hardCount}×</dd>
          </div>
          {item.status === 'learning' && (
            <div>
              <dt>Abstand</dt>
              <dd>{item.intervalDays} Tag(e)</dd>
            </div>
          )}
          <div>
            <dt>Quelle</dt>
            <dd>{item.source === 'custom' ? `eigene Vokabel (${formatDate(dateKey(item.createdAt))})` : item.userEdited ? 'App-Wortschatz (bearbeitet)' : 'App-Wortschatz'}</dd>
          </div>
        </dl>

        {rel.length > 0 && (
          <div className="related">
            <p className="label">Verwandte Ausdrücke</p>
            <ul>
              {rel.map((r) => (
                <li key={r.id}>
                  <button className="link-btn" onClick={() => onOpen(r.id)}>
                    <span lang="en">{r.english}</span>
                  </button>{' '}
                  <span className="muted">– {r.german}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="detail-footer">
          <button className="btn" onClick={() => onEdit(id)}>
            Bearbeiten / Notiz
          </button>
          {item.status !== 'new' && (
            <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => repo.resetItem(id), 'Auf „Neu“ zurückgesetzt')}>
              Von vorn lernen
            </button>
          )}
          {item.source === 'custom' &&
            (confirmDelete ? (
              <span className="confirm">
                Wirklich löschen?{' '}
                <button
                  className="btn btn-danger btn-small"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      await repo.deleteCustomItem(id);
                      onClose();
                    }, 'Eintrag gelöscht')
                  }
                >
                  Ja, löschen
                </button>{' '}
                <button className="btn btn-small" onClick={() => setConfirmDelete(false)}>
                  Abbrechen
                </button>
              </span>
            ) : (
              <button className="btn btn-ghost danger" onClick={() => setConfirmDelete(true)}>
                Löschen
              </button>
            ))}
        </div>
      </div>
    </Modal>
  );
}
