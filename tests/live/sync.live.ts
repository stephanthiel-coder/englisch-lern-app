// Live check against the deployed sync server (not part of `npm test`).
// Run: SYNC_URL=https://… npx vitest run --config vitest.live.config.ts
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { AppDB, setDB } from '../../src/db/db';
import * as repo from '../../src/services/repo';
import { enableSync, generateSyncCode, httpTransport, storageId, syncNow } from '../../src/services/sync';

const t = httpTransport(process.env.SYNC_URL!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

it('two devices continue at the same card through the real server', { timeout: 300_000 }, async () => {
  const code = generateSyncCode();
  console.log('STORAGE_ID', await storageId(code));
  const phone = new AppDB('live-phone');
  const tablet = new AppDB('live-tablet');

  setDB(phone);
  await repo.syncSeed();
  await enableSync(code, t);
  const plan = await repo.getOrCreatePlan();
  for (let i = 0; i < 5; i++) await repo.answerCard(plan.date, 'intro', 'continue');
  await syncNow(t);
  const expected = (await repo.getPlan(plan.date))!.queue;

  // how long until the second device sees the phone's latest progress?
  setDB(tablet);
  await repo.syncSeed();
  const start = Date.now();
  await enableSync(code, t);
  for (;;) {
    const p = await repo.getPlan(plan.date);
    if (p && JSON.stringify(p.queue) === JSON.stringify(expected)) break;
    if (Date.now() - start > 150_000) throw new Error('progress did not arrive within 150 s');
    await wait(5000);
    await syncNow(t);
  }
  console.log('DELAY_PHONE_TO_TABLET_S', Math.round((Date.now() - start) / 1000));
  expect((await repo.getPlan(plan.date))!.queue).toEqual(expected);
});
