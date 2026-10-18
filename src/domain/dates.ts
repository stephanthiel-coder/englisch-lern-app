// All scheduling works on local calendar days (YYYY-MM-DD), so a review that is
// "due tomorrow" is due from midnight on, regardless of the time it was rated.

export function dateKey(d: Date | number = new Date()): string {
  const date = typeof d === 'number' ? new Date(d) : d;
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(key: string, days: number): string {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return dateKey(d);
}

export function diffDays(from: string, to: string): number {
  const a = parseDateKey(from).getTime();
  const b = parseDateKey(to).getTime();
  return Math.round((b - a) / 86_400_000);
}

/** Monday-based week start for a date key */
export function weekStart(key: string): string {
  const d = parseDateKey(key);
  const dow = (d.getDay() + 6) % 7; // 0 = Monday
  d.setDate(d.getDate() - dow);
  return dateKey(d);
}

export function formatDate(key: string): string {
  return parseDateKey(key).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function formatRelativeDue(key: string | undefined, today: string): string {
  if (!key) return '–';
  const diff = diffDays(today, key);
  if (diff < 0) return `überfällig (${formatDate(key)})`;
  if (diff === 0) return 'heute';
  if (diff === 1) return 'morgen';
  return `in ${diff} Tagen (${formatDate(key)})`;
}
