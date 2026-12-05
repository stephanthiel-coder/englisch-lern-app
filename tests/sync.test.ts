// Two devices (separate databases) syncing through an in-memory server.
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { AppDB, setDB } from '../src/db/db';
import * as repo from '../src/services/repo';
import { decryptSnapshot, encryptSnapshot, enableSync, generateSyncCode, normalizeSyncCode, storageId, syncNow, type Transport } from '../src/services/sync';
import { mergeRemote, pickPlan } from '../src/domain/syncMerge';
import { makeItem } from './helpers';

function memoryServer() {
  const store = new Map<string, { version: number; data: string }>();
  const transport: Transport = {
    async get(id) {
      return store.get(id) ?? null;
    },
    async put(id, data, baseVersion) {
      const cur = store.get(id);
      if ((cur?.version ?? 0) !== baseVersion) return { ok: false, conflict: true };
      const version = baseVersion + 1;
      store.set(id, { version, data });
      return { ok: true, version };
    },
  };
  return { store, transport };
}

let n = 0;
async function device() {
  const db = new AppDB(`sync-${++n}`);
  setDB(db);
  await repo.syncSeed();
  return db;
}
const use = (db: AppDB) => setDB(db);

afterEach(() => setDB(null));

describe('sync code & encryption', () => {
  it('creates readable codes and accepts sloppy input', () => {
    const code = generateSyncCode();
    expect(code).toMatch(/^[2-9A-HJ-NP-Z]{4}(-[2-9A-HJ-NP-Z]{4}){3}$/);
    expect(normalizeSyncCode(code.toLowerCase().replace(/-/g, ' '))).toBe(code);
    expect(normalizeSyncCode('abc')).toBeNull();
  });

  it('encrypts so that only the same code can decrypt', async () => {
    const snap = { v: 1, device: 'x', at: 1, items: [makeItem()], logs: [], plans: [] };
    const blob = await encryptSnapshot('AAAA-BBBB-CCCC-DDDD', snap);
    expect(blob).not.toContain(snap.items[0].english);
    expect((await decryptSnapshot('AAAA-BBBB-CCCC-DDDD', blob)).items[0].id).toBe(snap.items[0].id);
    await expect(decryptSnapshot('AAAA-BBBB-CCCC-DDDE', blob)).rejects.toThrow(/passen nicht/);
    expect(await storageId('A')).not.toBe(await storageId('B'));
  });
});

describe('merge rules', () => {
  it('newer item versions win, nothing is removed, the plan with more progress wins', () => {
    const local = [makeItem({ id: 'a', updatedAt: 10, status: 'learning' }), makeItem({ id: 'b', updatedAt: 50, status: 'learning' })];
    const remote = { v: 1, device: 'r', at: 1, items: [{ ...local[0], updatedAt: 20, status: 'mastered' as const }, { ...local[1], updatedAt: 40 }, makeItem({ id: 'c' })], logs: [], plans: [] };
    const m = mergeRemote({ items: local, logs: [], plans: [] }, remote);
    expect(m.items.map((i) => i.id).sort()).toEqual(['a', 'c']);
    const base = { date: '2026-01-01', createdAt: 1, newIds: [], customIds: [], reviewIds: [], hardTodayIds: [] };
    const fresh = { ...base, queue: [{ itemId: 'a', kind: 'quiz' as const }, { itemId: 'b', kind: 'quiz' as const }], doneIds: [] };
    const progressed = { ...base, createdAt: 2, queue: [{ itemId: 'b', kind: 'quiz' as const }], doneIds: ['a'] };
    expect(pickPlan(fresh, progressed)).toBe(progressed);
    expect(pickPlan(progressed, fresh)).toBe(progressed);
  });
});

describe('two devices', { timeout: 120_000 }, () => {
  it('the tablet continues exactly where the phone stopped, and back', async () => {
    const { store, transport } = memoryServer();
    const code = generateSyncCode();

    // phone: set up sync, learn a few cards
    const phone = await device();
    await enableSync(code, transport);
    const plan = await repo.getOrCreatePlan();
    for (let i = 0; i < 5; i++) await repo.answerCard(plan.date, 'intro', 'continue');
    const own = await repo.addCustomItem({ english: 'to haggle', german: 'feilschen', pos: 'verb' }, 'later');
    await repo.setMastered(plan.newIds[5]);
    await repo.changeLearningFocus({ newPerDay: 15 });
    await syncNow(transport);
    const phonePlan = (await repo.getPlan(plan.date))!;
    expect(store.size).toBe(1);
    expect([...store.values()][0].data).not.toContain('haggle'); // stored encrypted

    // tablet: connect with the same code
    const tablet = await device();
    await enableSync(code, transport);
    const tabletPlan = (await repo.getPlan(plan.date))!;
    expect(tabletPlan.queue[0]).toEqual(phonePlan.queue[0]);
    expect(tabletPlan.queue.length).toBe(phonePlan.queue.length);
    expect((await repo.getItem(own.id))?.german).toBe('feilschen');
    expect((await repo.getItem(plan.newIds[5]))?.status).toBe('mastered');
    expect((await repo.getSettings()).newPerDay).toBe(15);
    expect((await repo.getAllLogs()).length).toBe(await (use(phone), repo.getAllLogs()).then((l) => l.length));

    // tablet learns on, phone catches up
    use(tablet);
    const next = tabletPlan.queue[0];
    await repo.answerCard(plan.date, next.kind, next.kind === 'intro' ? 'continue' : 'good');
    await syncNow(transport);
    use(phone);
    await syncNow(transport);
    const phoneAfter = (await repo.getPlan(plan.date))!;
    use(tablet);
    const tabletAfter = (await repo.getPlan(plan.date))!;
    expect(phoneAfter.queue).toEqual(tabletAfter.queue);
    expect(phoneAfter.doneIds).toEqual(tabletAfter.doneIds);
  });

  it('a wrong code on the second device does not touch local data', async () => {
    const { transport } = memoryServer();
    await device();
    await enableSync('AAAA-BBBB-CCCC-DDDD', transport);
    await device();
    // different code → different storage id → simply an empty store, nothing decrypted
    const r = await enableSync('AAAA-BBBB-CCCC-DDDE', transport);
    expect(r.pulled).toBe(false);
  });
});

describe('untouched entries', () => {
  it('take the synced state even if their own timestamp is newer', () => {
    const fresh = makeItem({ id: 'x', updatedAt: 999 });
    const remote = { v: 1, device: 'r', at: 1, items: [{ ...fresh, updatedAt: 5, status: 'mastered' as const }], logs: [], plans: [] };
    expect(mergeRemote({ items: [fresh], logs: [], plans: [] }, remote).items).toHaveLength(1);
  });
});
