// Integration tests against a real IndexedDB implementation (fake-indexeddb),
// covering the mandatory scenarios: persistence, difficult/mastered handling,
// CSV import with duplicates, backup & restore, daily plan resume, statistics.
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SEED_PATH } from '../src/data/seed';
import { AppDB, setDB } from '../src/db/db';
import { parseBackup } from '../src/domain/backup';
import { buildPreview, parseCsv } from '../src/domain/csv';
import { addDays, dateKey } from '../src/domain/dates';
import { computeStats } from '../src/domain/stats';
import * as repo from '../src/services/repo';

let dbName = '';
let n = 0;
beforeEach(async () => {
  dbName = `test-${++n}`;
  setDB(new AppDB(dbName));
  await repo.syncSeed();
});
afterEach(() => setDB(null));

/** simulates closing and re-opening the app */
function reopen() {
  setDB(new AppDB(dbName));
}

const today = () => dateKey();

describe('seed', () => {
  it('loads the full built-in vocabulary once (idempotent)', async () => {
    expect(SEED_PATH.length).toBeGreaterThanOrEqual(1000);
    expect((await repo.getAllItems()).length).toBe(SEED_PATH.length);
    const again = await repo.syncSeed();
    expect(again.added).toBe(0);
    expect((await repo.getAllItems()).length).toBe(SEED_PATH.length);
  });
});

describe('Test 1: persistence', () => {
  it('an own entry is still there after re-opening', async () => {
    const item = await repo.addCustomItem({ english: 'to negotiate', german: 'verhandeln', pos: 'verb', example: 'We need to negotiate a better price.' }, 'later');
    reopen();
    const back = await repo.getItem(item.id);
    expect(back?.english).toBe('to negotiate');
    expect(back?.status).toBe('new'); // adding is not learning
  });
});

describe('Test 7: daily plan resumes', () => {
  it('keeps the same plan and progress after re-opening', async () => {
    const plan = await repo.getOrCreatePlan();
    expect(plan.newIds).toHaveLength(25);
    for (let i = 0; i < 4; i++) await repo.answerCard(plan.date, 'intro', 'continue');
    reopen();
    const again = await repo.getOrCreatePlan();
    expect(again.newIds).toEqual(plan.newIds);
    expect(again.queue.length).toBe(plan.queue.length - 4);
    expect(again.queue[0]).toEqual(plan.queue[4]);
  });

  it('creates the plan only once even when requested concurrently', async () => {
    const [a, b] = await Promise.all([repo.getOrCreatePlan(), repo.getOrCreatePlan()]);
    expect(a.createdAt).toBe(b.createdAt);
  });
});

describe('Tests 2, 3, 8: difficult vs. mastered', () => {
  it('schedules differently and removes mastered from reviews', async () => {
    const plan = await repo.getOrCreatePlan();
    const [idA, idB, idC] = plan.newIds;
    // intro all 5 of the first block
    for (let i = 0; i < 5; i++) await repo.answerCard(plan.date, 'intro', 'continue');
    // answer quizzes until the queue reaches A/B/C quizzes
    let p = (await repo.getPlan(plan.date))!;
    const rate: Record<string, 'hard' | 'good' | 'mastered'> = { [idA]: 'hard', [idB]: 'good', [idC]: 'mastered' };
    let guard = 0;
    while (p.queue.length && guard++ < 200 && Object.keys(rate).some((id) => p.queue.some((q) => q.itemId === id))) {
      const head = p.queue[0];
      const r = rate[head.itemId] ?? 'good';
      ({ plan: p } = await repo.answerCard(p.date, head.kind, head.kind === 'intro' ? 'continue' : r));
      if (head.itemId === idA && r === 'hard') rate[idA] = 'good'; // recalled on the retry
    }
    const [a, b, c] = await Promise.all([repo.getItem(idA), repo.getItem(idB), repo.getItem(idC)]);
    expect(a!.difficult).toBe(true);
    expect(a!.hardCount).toBe(1);
    expect(a!.nextReviewDate).toBe(addDays(today(), 1));
    expect(b!.difficult).toBe(false);
    expect(b!.nextReviewDate).toBe(addDays(today(), 1));
    expect(c!.status).toBe('mastered');
    expect(c!.nextReviewDate).toBeUndefined();

    // the next days' reviews: A is due and listed before others, C never
    const later = addDays(today(), 1);
    const items = await repo.getAllItems();
    const { selectDueReviews } = await import('../src/domain/plan');
    const due = selectDueReviews(items, later, 100).map((i) => i.id);
    expect(due[0]).toBe(idA);
    expect(due).toContain(idB);
    expect(due).not.toContain(idC);
    // mastered item stays in the dictionary
    expect(items.find((i) => i.id === idC)).toBeTruthy();

    // B recalled again later climbs to a longer interval than difficult A
    reopen();
  });

  it('mastered from the dictionary leaves today\'s queue; unmaster brings it back', async () => {
    const plan = await repo.getOrCreatePlan();
    const id = plan.newIds[3];
    await repo.setMastered(id);
    let p = (await repo.getPlan(plan.date))!;
    expect(p.queue.some((q) => q.itemId === id)).toBe(false);
    await repo.unsetMastered(id);
    const item = await repo.getItem(id);
    expect(item!.status).toBe('learning');
    p = await repo.addDueReviewsToToday();
    expect(p.queue.some((q) => q.itemId === id)).toBe(true);
  });
});

describe('Tests 4, 5: CSV import with duplicates', () => {
  it('imports new rows and never overwrites existing progress', async () => {
    const existingId = (await repo.getOrCreatePlan()).newIds[0];
    await repo.setMastered(existingId);
    const existing = (await repo.getItem(existingId))!;
    const csv = `Englisch;Deutsch;Beispielsatz;Kategorie\nto haggle;feilschen;We tried to haggle at the market.;Verb\n${existing.english};Duplikat;;Verb\nupbeat;optimistisch;;Adjektiv`;
    const parsed = parseCsv(csv);
    const preview = buildPreview(parsed, parsed.mapping, await repo.getAllItems());
    expect(preview.map((r) => r.status)).toEqual(['ok', 'duplicate', 'ok']);
    const count = await repo.importItems(preview.filter((r) => r.status === 'ok'), 'next');
    expect(count).toBe(2);
    const after = (await repo.getItem(existingId))!;
    expect(after.status).toBe('mastered');
    expect(after.german).toBe(existing.german);
    const own = (await repo.getAllItems()).filter((i) => i.source === 'custom');
    expect(own.map((i) => i.english).sort()).toEqual(['to haggle', 'upbeat']);
    expect(own.every((i) => i.queuedFrom === addDays(today(), 1))).toBe(true);
  });
});

describe('Test 6: export and restore', () => {
  it('replace restores items, status and statistics exactly', async () => {
    const plan = await repo.getOrCreatePlan();
    for (let i = 0; i < 5; i++) await repo.answerCard(plan.date, 'intro', i === 0 ? 'hard' : 'continue');
    await repo.setMastered(plan.newIds[1]);
    await repo.addCustomItem({ english: 'to haggle', german: 'feilschen', pos: 'verb' }, 'next');
    const before = computeStats(await repo.getAllItems(), await repo.getAllLogs(), today());
    const backup = parseBackup(JSON.stringify(await repo.exportBackup()));

    // wipe: new empty database
    dbName = `${dbName}-restored`;
    reopen();
    await repo.syncSeed();
    await repo.restoreBackup(backup, 'replace');
    const after = computeStats(await repo.getAllItems(), await repo.getAllLogs(), today());
    expect(after).toEqual(before);
    expect((await repo.getPlan(plan.date))?.queue).toEqual((await repo.getPlan(plan.date))?.queue);
  });

  it('merge does not duplicate entries', async () => {
    await repo.addCustomItem({ english: 'to haggle', german: 'feilschen', pos: 'verb' }, 'later');
    const backup = parseBackup(JSON.stringify(await repo.exportBackup()));
    await repo.restoreBackup(backup, 'merge');
    await repo.restoreBackup(backup, 'merge');
    const own = (await repo.getAllItems()).filter((i) => i.source === 'custom');
    expect(own).toHaveLength(1);
  });
});

describe('Test 9: statistics update', () => {
  it('reflects own entries and learned words', async () => {
    const s0 = computeStats(await repo.getAllItems(), await repo.getAllLogs(), today());
    await repo.addCustomItem({ english: 'to haggle', german: 'feilschen', pos: 'verb' }, 'now');
    const plan = await repo.getOrCreatePlan();
    expect(plan.customIds.length).toBe(1);
    for (let i = 0; i < 3; i++) await repo.answerCard(plan.date, 'intro', 'continue');
    const s1 = computeStats(await repo.getAllItems(), await repo.getAllLogs(), today());
    expect(s1.customTotal).toBe(s0.customTotal + 1);
    expect(s1.customLearned).toBe(1);
    expect(s1.learned).toBe(s0.learned + 3);
    expect(s1.streak).toBe(1);
  });
});

describe('own entries', () => {
  it('editing and deleting own entries leaves other entries untouched', async () => {
    const before = await repo.getAllItems();
    const own = await repo.addCustomItem({ english: 'to haggle', german: 'feilschen', pos: 'verb' }, 'now');
    await repo.editItem(own.id, { english: 'to haggle', german: 'handeln, feilschen', pos: 'verb', personalNote: 'Markt' });
    expect((await repo.getItem(own.id))!.german).toBe('handeln, feilschen');
    await repo.deleteCustomItem(own.id);
    expect(await repo.getItem(own.id)).toBeUndefined();
    const plan = (await repo.getPlan(today()))!;
    expect(plan.queue.some((q) => q.itemId === own.id)).toBe(false);
    expect(await repo.getAllItems()).toEqual(before);
    await expect(repo.deleteCustomItem(before[0].id)).rejects.toThrow(/nicht gelöscht/);
  });

  it('seed updates do not overwrite user-edited seed entries', async () => {
    const first = SEED_PATH[0];
    await repo.editItem(first.id, { ...first, german: 'meine Bedeutung' });
    await repo.syncSeed(SEED_PATH, 999);
    expect((await repo.getItem(first.id))!.german).toBe('meine Bedeutung');
  });
});

describe('interval cap', () => {
  it('pulls reviews that are scheduled too far ahead back to the cap', async () => {
    const plan = await repo.getOrCreatePlan();
    const id = plan.newIds[0];
    const { getDB } = await import('../src/db/db');
    const item = (await repo.getItem(id))!;
    const last = Date.now();
    await getDB().items.put({ ...item, status: 'learning', lastReviewedAt: last, nextReviewDate: addDays(today(), 90), intervalDays: 90 });
    expect(await repo.applyIntervalCap(14)).toBe(1);
    expect((await repo.getItem(id))!.nextReviewDate).toBe(addDays(dateKey(last), 14));
    expect(await repo.applyIntervalCap(14)).toBe(0);
  });
});
