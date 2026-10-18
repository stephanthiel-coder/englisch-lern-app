// IndexedDB storage via Dexie. All learning data lives here – nothing important is kept
// only in memory. Every change is written immediately.

import Dexie, { type Table } from 'dexie';
import type { DailyPlan, Item, ReviewLog } from '../domain/types';

export interface MetaRow {
  key: string;
  value: unknown;
}

export class AppDB extends Dexie {
  items!: Table<Item, string>;
  plans!: Table<DailyPlan, string>;
  logs!: Table<ReviewLog, number>;
  meta!: Table<MetaRow, string>;

  constructor(name = 'englisch-lern-app') {
    super(name);
    this.version(1).stores({
      items: 'id, source, status, pos, key, nextReviewDate, pathIndex, difficult, updatedAt',
      plans: 'date',
      logs: '++id, itemId, date, ts',
      meta: 'key',
    });
  }
}

let instance: AppDB | null = null;

export function getDB(): AppDB {
  instance ??= new AppDB();
  return instance;
}

/** For tests: use a separate database instance. */
export function setDB(db: AppDB | null) {
  instance = db;
}
