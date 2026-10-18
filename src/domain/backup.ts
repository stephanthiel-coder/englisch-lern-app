// Full JSON backup and restore (merge or replace).

import { normalizeKey } from './normalize';
import type { DailyPlan, Item, ReviewLog, Settings } from './types';

export const BACKUP_FORMAT = 'englisch-lern-app-backup';
export const BACKUP_VERSION = 1;

export interface Backup {
  format: typeof BACKUP_FORMAT;
  version: number;
  exportedAt: string;
  items: Item[];
  plans: DailyPlan[];
  logs: ReviewLog[];
  settings?: Partial<Settings>;
}

export function createBackup(items: Item[], plans: DailyPlan[], logs: ReviewLog[], settings: Settings): Backup {
  // API keys are secrets – never written into a backup file
  const { anthropicApiKey: _omit, ...safeSettings } = settings;
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    items,
    plans,
    logs: logs.map(({ id: _id, ...l }) => l),
    settings: safeSettings,
  };
}

export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist keine gültige JSON-Datei.');
  }
  const b = data as Partial<Backup>;
  if (!b || b.format !== BACKUP_FORMAT) throw new Error('Diese Datei ist keine Sicherung dieser App.');
  if ((b.version ?? 0) > BACKUP_VERSION) throw new Error('Die Sicherung stammt aus einer neueren App-Version.');
  if (!Array.isArray(b.items)) throw new Error('Die Sicherung enthält keine Vokabeln.');
  const bad = b.items.find((i) => !i || typeof i.id !== 'string' || typeof i.english !== 'string' || typeof i.german !== 'string');
  if (bad) throw new Error('Die Sicherung enthält fehlerhafte Einträge.');
  return {
    format: BACKUP_FORMAT,
    version: b.version ?? 1,
    exportedAt: b.exportedAt ?? '',
    items: b.items.map((i) => ({ ...i, key: normalizeKey(i.english) })),
    plans: Array.isArray(b.plans) ? b.plans : [],
    logs: Array.isArray(b.logs) ? b.logs : [],
    settings: b.settings,
  };
}

export interface BackupSummary {
  items: number;
  custom: number;
  learned: number;
  mastered: number;
  difficult: number;
  logs: number;
  plans: number;
  exportedAt: string;
}

export function summarizeBackup(b: Backup): BackupSummary {
  return {
    items: b.items.length,
    custom: b.items.filter((i) => i.source === 'custom').length,
    learned: b.items.filter((i) => i.firstLearnedAt != null || i.status === 'learning').length,
    mastered: b.items.filter((i) => i.status === 'mastered').length,
    difficult: b.items.filter((i) => i.difficult && i.status !== 'mastered').length,
    logs: b.logs.length,
    plans: b.plans.length,
    exportedAt: b.exportedAt,
  };
}

export interface MergePlan {
  add: Item[];
  update: Item[];
  /** imported custom entries whose word already exists under another id – skipped */
  skippedDuplicates: Item[];
  unchanged: number;
  logs: ReviewLog[];
  plans: DailyPlan[];
}

/**
 * Merge: for items present in both, the more recently updated version wins (no silent
 * loss of newer local progress). Custom items whose word already exists locally under a
 * different id are skipped and reported. Logs are de-duplicated by (itemId, ts).
 */
export function planMerge(local: Item[], localLogs: ReviewLog[], localPlans: DailyPlan[], b: Backup): MergePlan {
  const byId = new Map(local.map((i) => [i.id, i]));
  const keys = new Map(local.map((i) => [i.key, i]));
  const add: Item[] = [];
  const update: Item[] = [];
  const skippedDuplicates: Item[] = [];
  let unchanged = 0;
  for (const inc of b.items) {
    const cur = byId.get(inc.id);
    if (cur) {
      if ((inc.updatedAt ?? 0) > (cur.updatedAt ?? 0)) update.push(inc);
      else unchanged++;
    } else if (inc.source === 'custom' && keys.has(inc.key) && !inc.distinctMeaning) {
      skippedDuplicates.push(inc);
    } else {
      add.push(inc);
      keys.set(inc.key, inc);
    }
  }
  const logKeys = new Set(localLogs.map((l) => `${l.itemId}|${l.ts}`));
  const logs = b.logs.filter((l) => !logKeys.has(`${l.itemId}|${l.ts}`)).map(({ id: _id, ...l }) => l);
  const planDates = new Set(localPlans.map((p) => p.date));
  const plans = b.plans.filter((p) => !planDates.has(p.date));
  return { add, update, skippedDuplicates, unchanged, logs, plans };
}
