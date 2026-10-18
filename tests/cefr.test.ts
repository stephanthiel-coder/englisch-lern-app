// B1/B2 dictionary: data file integrity and integration into the learning system.
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CEFR_DATA_VERSION, type CefrData } from '../src/data/cefr';
import { SEED_PATH } from '../src/data/seed';
import { AppDB, setDB } from '../src/db/db';
import { createDailyPlan } from '../src/domain/plan';
import { dateKey } from '../src/domain/dates';
import * as repo from '../src/services/repo';

const data = JSON.parse(readFileSync(new URL('../public/data/cefr.json', import.meta.url), 'utf8')) as CefrData;

describe('cefr.json', () => {
  it('matches the data version expected by the app', () => {
    expect(data.version).toBe(CEFR_DATA_VERSION);
  });

  it('contains thousands of B1 and B2 entries with German meanings', () => {
    const b1 = data.entries.filter((e) => e.level === 'B1').length;
    const b2 = data.entries.filter((e) => e.level === 'B2').length;
    expect(b1).toBeGreaterThan(2000);
    expect(b2).toBeGreaterThan(2400);
    for (const e of data.entries) {
      expect(e.english.trim()).not.toBe('');
      expect(e.german.trim()).not.toBe('');
      if (e.cloze) expect(e.example).toContain(e.cloze);
    }
  });

  it('has unique ids that do not collide with curated entries', () => {
    const ids = new Set(SEED_PATH.map((e) => e.id));
    for (const e of data.entries) {
      expect(ids.has(e.id)).toBe(false);
      ids.add(e.id);
    }
    for (const id of Object.keys(data.levels)) expect(SEED_PATH.some((e) => e.id === id)).toBe(true);
  });
});

describe('sync into the database', { timeout: 120_000 }, () => {
  let n = 0;
  beforeEach(async () => {
    setDB(new AppDB(`cefr-${++n}`));
    await repo.syncSeed();
  });
  afterEach(() => setDB(null));

  it('adds entries once, tags curated ones and keeps learning progress', async () => {
    const first = await repo.syncCefrData(data);
    expect(first.added).toBe(data.entries.length);
    const all = await repo.getAllItems();
    expect(all.length).toBe(SEED_PATH.length + data.entries.length);
    const [taggedId, lvl] = Object.entries(data.levels)[0];
    expect(all.find((i) => i.id === taggedId)?.cefr).toBe(lvl);

    // learn one B1 word, then re-sync: progress stays, nothing duplicated
    const b1 = all.find((i) => i.cefr === 'B1' && i.id.startsWith('cefr-'))!;
    await repo.setMastered(b1.id);
    const again = await repo.syncCefrData(data);
    expect(again.added).toBe(0);
    expect((await repo.getItem(b1.id))!.status).toBe('mastered');
    expect((await repo.getAllItems()).length).toBe(all.length);
  });

  it('B1 entries follow the curated path; focus settings restrict new words to a level', async () => {
    await repo.syncCefrData(data);
    const items = await repo.getAllItems();
    const settings = { newPerDay: 25, customPerDay: 0, maxReviewsPerDay: 100 };
    const path = createDailyPlan({ today: dateKey(), now: 0, items, settings });
    expect(path.newIds.every((id) => !id.startsWith('cefr-'))).toBe(true); // curated path first

    const b2 = createDailyPlan({ today: dateKey(), now: 0, items, settings: { ...settings, levelFocus: 'B2' } });
    const byId = new Map(items.map((i) => [i.id, i]));
    expect(b2.newIds).toHaveLength(25);
    expect(b2.newIds.every((id) => byId.get(id)!.cefr === 'B2')).toBe(true);
  });
});
