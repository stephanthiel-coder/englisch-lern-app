// Repository: the only place that reads/writes the database. Combines the pure domain
// logic with storage; every operation is a single transaction, so the stored state stays
// consistent even if the page is closed mid-session.

import { CEFR_DATA_VERSION, fetchCefrData, type CefrData } from '../data/cefr';
import { SEED_PATH, SEED_VERSION, type SeedEntry } from '../data/seed';
import { getDB, type AppDB } from '../db/db';
import { createBackup, planMerge, type Backup, type MergePlan } from '../domain/backup';
import { addDays, dateKey } from '../domain/dates';
import { normalizeKey } from '../domain/normalize';
import { guessCloze } from '../domain/quiz';
import { createDailyPlan, extendPlan, selectDueReviews, selectNewSeedItems } from '../domain/plan';
import { answerIntro, answerQuiz, type IntroAction } from '../domain/session';
import { applyRating, initialLearningState, resetToNew, unmaster } from '../domain/srs';
import {
  DEFAULT_SETTINGS,
  type CardKind,
  type DailyPlan,
  type Item,
  type ItemContent,
  type QuizType,
  type Rating,
  type ReviewLog,
  type Settings,
} from '../domain/types';

const db = (): AppDB => getDB();
const today = () => dateKey();

// ---------- settings & meta ----------

export async function getSettings(): Promise<Settings> {
  const row = await db().meta.get('settings');
  return { ...DEFAULT_SETTINGS, ...((row?.value as Partial<Settings>) ?? {}) };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await db().meta.put({ key: 'settings', value: next });
  // lets device sync decide which settings are newer
  await db().meta.put({ key: 'settingsUpdatedAt', value: Date.now() });
  return next;
}

// ---------- seed ----------

const CONTENT_KEYS: (keyof ItemContent)[] = ['english', 'german', 'pos', 'example', 'exampleDe', 'cloze', 'usage', 'collocations', 'note', 'variant'];

function pickContent(src: Partial<ItemContent>): ItemContent {
  const out: Record<string, unknown> = {};
  for (const k of CONTENT_KEYS) if (src[k] !== undefined && src[k] !== '') out[k] = src[k];
  // gap-fill word: given, or found in the example sentence
  if (out.example && (!out.cloze || !(out.example as string).includes(out.cloze as string))) {
    const guess = guessCloze(String(out.english ?? ''), out.example as string);
    if (guess) out.cloze = guess;
    else delete out.cloze;
  }
  return out as unknown as ItemContent;
}

/**
 * Inserts missing seed items and keeps the learning path order current. Learning state is
 * never touched; content is refreshed only on a seed version bump and only for items the
 * user did not edit.
 */
export async function syncSeed(path: SeedEntry[] = SEED_PATH, version = SEED_VERSION): Promise<{ added: number }> {
  return db().transaction('rw', db().items, db().meta, async () => {
    const stored = (await db().meta.get('seedVersion'))?.value as number | undefined;
    const existing = new Map((await db().items.where('source').equals('seed').toArray()).map((i) => [i.id, i]));
    const now = Date.now();
    const toPut: Item[] = [];
    let added = 0;
    path.forEach((entry, pathIndex) => {
      const cur = existing.get(entry.id);
      const content = pickContent(entry);
      if (!cur) {
        added++;
        toPut.push({ ...content, ...initialLearningState(), id: entry.id, source: 'seed', key: normalizeKey(entry.english), pathIndex, createdAt: now, updatedAt: now });
      } else if (cur.pathIndex !== pathIndex || (stored !== version && !cur.userEdited)) {
        const refreshed = stored !== version && !cur.userEdited ? { ...stripContent(cur), ...content, key: normalizeKey(entry.english) } : cur;
        toPut.push({ ...refreshed, pathIndex });
      }
    });
    if (toPut.length) await db().items.bulkPut(toPut);
    if (stored !== version) await db().meta.put({ key: 'seedVersion', value: version });
    return { added };
  });
}

/**
 * Loads the B1/B2 dictionary into the database (once per data version). New words are appended
 * to the learning path after the curated entries; curated entries get their CEFR level.
 * Learning state and user edits are never touched.
 */
export async function syncCefrData(data: CefrData): Promise<{ added: number }> {
  return db().transaction('rw', db().items, db().meta, async () => {
    const all = await db().items.toArray();
    const byId = new Map(all.map((i) => [i.id, i]));
    const offset = SEED_PATH.length;
    const now = Date.now();
    const toPut: Item[] = [];
    let added = 0;
    for (const [id, level] of Object.entries(data.levels)) {
      const cur = byId.get(id);
      if (cur && cur.cefr !== level) toPut.push({ ...cur, cefr: level });
    }
    data.entries.forEach((entry, i) => {
      const cur = byId.get(entry.id);
      const content = pickContent(entry);
      if (!cur) {
        added++;
        toPut.push({ ...content, ...initialLearningState(), id: entry.id, source: 'seed', key: normalizeKey(entry.english), cefr: entry.level, pathIndex: offset + i, createdAt: now, updatedAt: now });
      } else {
        const base = cur.userEdited ? cur : { ...stripContent(cur), ...content, key: normalizeKey(entry.english) };
        toPut.push({ ...base, cefr: entry.level, pathIndex: offset + i });
      }
    });
    if (toPut.length) await db().items.bulkPut(toPut);
    await db().meta.put({ key: 'cefrVersion', value: data.version });
    return { added };
  });
}

/** Loads the B1/B2 dictionary if this data version is not in the database yet. */
export async function syncCefr(): Promise<{ added: number } | null> {
  const stored = (await db().meta.get('cefrVersion'))?.value;
  if (stored === CEFR_DATA_VERSION) return null;
  return syncCefrData(await fetchCefrData());
}

function stripContent(item: Item): Item {
  const copy = { ...item } as Record<string, unknown>;
  for (const k of CONTENT_KEYS) delete copy[k];
  return copy as unknown as Item;
}

export async function requestPersistentStorage(): Promise<boolean | null> {
  try {
    if (!navigator.storage?.persist) return null;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}

export async function isStoragePersistent(): Promise<boolean | null> {
  try {
    return navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  } catch {
    return null;
  }
}

// ---------- reads ----------

export const getAllItems = () => db().items.toArray();
export const getItem = (id: string) => db().items.get(id);
export const getAllLogs = () => db().logs.toArray();
export const getPlan = (date: string) => db().plans.get(date);

// ---------- daily plan ----------

/** Returns today's plan, creating it exactly once per day (transaction-safe). */
export async function getOrCreatePlan(date = today()): Promise<DailyPlan> {
  const settings = await getSettings();
  return db().transaction('rw', db().plans, db().items, db().meta, async () => {
    const existing = await db().plans.get(date);
    if (existing) return existing;
    const items = await db().items.toArray();
    const plan = createDailyPlan({ today: date, now: Date.now(), items, settings });
    await db().plans.put(plan);
    return plan;
  });
}

async function log(entry: Omit<ReviewLog, 'id' | 'date' | 'ts'> & { ts?: number }) {
  const ts = entry.ts ?? Date.now();
  await db().logs.add({ ...entry, ts, date: dateKey(ts) });
}

const MAX_CARD_MS = 120_000;

export async function answerCard(
  date: string,
  kind: CardKind,
  answer: IntroAction | Rating,
  opts: { durationMs?: number; quizType?: QuizType } = {},
): Promise<{ plan: DailyPlan; item: Item }> {
  const { maxIntervalDays } = await getSettings();
  return db().transaction('rw', db().plans, db().items, db().logs, async () => {
    const plan = await db().plans.get(date);
    if (!plan || !plan.queue.length) throw new Error('Kein offener Lernschritt vorhanden.');
    const head = plan.queue[0];
    const item = await db().items.get(head.itemId);
    const now = Date.now();
    if (!item) {
      // item was deleted meanwhile – just drop the card
      const next = { ...plan, queue: plan.queue.filter((q) => q.itemId !== head.itemId) };
      await db().plans.put(next);
      throw new Error('Dieser Eintrag existiert nicht mehr.');
    }
    const result =
      kind === 'intro'
        ? answerIntro(plan, item, answer as IntroAction, date, now)
        : answerQuiz(plan, item, answer as Rating, date, now, maxIntervalDays);
    await db().items.put(result.item);
    await db().plans.put(result.plan);
    await log({
      itemId: item.id,
      kind,
      quizType: opts.quizType,
      rating: kind === 'intro' ? (answer === 'continue' ? 'seen' : (answer as Rating)) : (answer as Rating),
      durationMs: Math.min(opts.durationMs ?? 0, MAX_CARD_MS),
      ts: now,
    });
    return result;
  });
}

/**
 * Caps review gaps that are longer than the setting (e.g. after lowering it): a known word is
 * then due at most maxIntervalDays after its last review.
 */
export async function applyIntervalCap(maxIntervalDays?: number): Promise<number> {
  const cap = maxIntervalDays ?? (await getSettings()).maxIntervalDays;
  return db().transaction('rw', db().items, async () => {
    const learning = await db().items.where('status').equals('learning').toArray();
    const changed = learning
      .filter((i) => i.nextReviewDate && i.lastReviewedAt && i.nextReviewDate > addDays(dateKey(i.lastReviewedAt), cap))
      .map((i) => ({ ...i, nextReviewDate: addDays(dateKey(i.lastReviewedAt!), cap), intervalDays: Math.min(i.intervalDays, cap) }));
    if (changed.length) await db().items.bulkPut(changed);
    return changed.length;
  });
}

/** Extra practice outside the plan: "hard"/"mastered" are applied, "good" only logged. */
export async function practiceRate(itemId: string, rating: Rating, durationMs = 0, quizType?: QuizType): Promise<Item> {
  return db().transaction('rw', db().items, db().logs, async () => {
    const item = await db().items.get(itemId);
    if (!item) throw new Error('Eintrag nicht gefunden.');
    const now = Date.now();
    let next = item;
    if (rating === 'hard' || rating === 'mastered') next = { ...item, ...applyRating(item, rating, { today: today(), now }), updatedAt: now };
    else next = { ...item, successStreak: item.successStreak + 1, lastReviewedAt: now, updatedAt: now };
    await db().items.put(next);
    await log({ itemId, kind: 'practice', rating, quizType, durationMs: Math.min(durationMs, MAX_CARD_MS), ts: now });
    return next;
  });
}

export async function addMoreNewToToday(count: number): Promise<DailyPlan> {
  return db().transaction('rw', db().plans, db().items, db().meta, async () => {
    const plan = await getOrCreatePlan();
    const items = await db().items.toArray();
    const exclude = new Set([...plan.newIds, ...plan.customIds]);
    const settings = await getSettings();
    const fresh = selectNewSeedItems(items, count, exclude, settings.levelFocus).map((i) => i.id);
    const next = extendPlan(plan, { newIds: fresh });
    await db().plans.put(next);
    return next;
  });
}

/**
 * Changes level or pace and applies it to today right away: new words of today's plan that were
 * not started yet are swapped for words matching the new setting. Started words, reviews and own
 * entries stay untouched.
 */
export async function changeLearningFocus(patch: Partial<Pick<Settings, 'levelFocus' | 'newPerDay'>>): Promise<DailyPlan> {
  const settings = await saveSettings(patch);
  return db().transaction('rw', db().plans, db().items, db().meta, async () => {
    const plan = await getOrCreatePlan();
    const items = await db().items.toArray();
    const byId = new Map(items.map((i) => [i.id, i]));
    const notStarted = new Set(
      plan.newIds.filter((id) => byId.get(id)?.status === 'new' && plan.queue.some((q) => q.itemId === id && q.kind === 'intro')),
    );
    const kept = plan.newIds.filter((id) => !notStarted.has(id));
    const base: DailyPlan = { ...plan, newIds: kept, queue: plan.queue.filter((q) => !notStarted.has(q.itemId)) };
    const need = Math.max(0, settings.newPerDay - kept.length);
    const fresh = selectNewSeedItems(items, need, new Set([...kept, ...plan.customIds]), settings.levelFocus).map((i) => i.id);
    const next = extendPlan(base, { newIds: fresh });
    await db().plans.put(next);
    return next;
  });
}

/** Adds reviews that became due after the plan was created (e.g. unmastered items). */
export async function addDueReviewsToToday(): Promise<DailyPlan> {
  return db().transaction('rw', db().plans, db().items, db().meta, async () => {
    const plan = await getOrCreatePlan();
    const settings = await getSettings();
    const items = await db().items.toArray();
    const inQueue = new Set(plan.queue.map((q) => q.itemId));
    const inPlan = new Set([...plan.reviewIds, ...plan.newIds, ...plan.customIds]);
    // due but not in today's queue: never planned, or due again after being finished (e.g. un-mastered).
    // Items answered today are scheduled for tomorrow or later, so they never match.
    const due = selectDueReviews(items, plan.date, settings.maxReviewsPerDay).filter((i) => !inQueue.has(i.id));
    if (!due.length) return plan;
    const ids = due.map((i) => i.id);
    const next: DailyPlan = {
      ...plan,
      reviewIds: [...plan.reviewIds, ...ids.filter((id) => !inPlan.has(id))],
      doneIds: plan.doneIds.filter((id) => !ids.includes(id)),
      queue: [...plan.queue, ...ids.map((itemId) => ({ itemId, kind: 'quiz' as CardKind }))],
    };
    await db().plans.put(next);
    return next;
  });
}

// ---------- status changes from dictionary ----------

async function updateItem(id: string, fn: (item: Item) => Item): Promise<Item> {
  return db().transaction('rw', db().items, async () => {
    const item = await db().items.get(id);
    if (!item) throw new Error('Eintrag nicht gefunden.');
    const next = { ...fn(item), updatedAt: Date.now() };
    await db().items.put(next);
    return next;
  });
}

export async function setMastered(id: string): Promise<Item> {
  const now = Date.now();
  const item = await updateItem(id, (i) => ({ ...i, ...applyRating(i, 'mastered', { today: today(), now }), firstLearnedAt: i.firstLearnedAt, reps: i.reps }));
  await db().transaction('rw', db().plans, async () => {
    const plan = await db().plans.get(today());
    if (plan && plan.queue.some((q) => q.itemId === id)) {
      await db().plans.put({ ...plan, queue: plan.queue.filter((q) => q.itemId !== id), doneIds: plan.doneIds.includes(id) ? plan.doneIds : [...plan.doneIds, id] });
    }
  });
  await log({ itemId: id, kind: 'manual', rating: 'mastered' });
  return item;
}

export async function unsetMastered(id: string): Promise<Item> {
  const item = await updateItem(id, (i) => ({ ...i, ...unmaster(i, today()) }));
  await log({ itemId: id, kind: 'manual', rating: 'unmastered' });
  return item;
}

export async function setDifficult(id: string, difficult: boolean): Promise<Item> {
  return updateItem(id, (i) => ({
    ...i,
    difficult,
    hardCount: difficult ? i.hardCount + 1 : i.hardCount,
    // a learning item marked difficult comes back tomorrow at the latest
    nextReviewDate: difficult && i.status === 'learning' ? minDate(i.nextReviewDate, addDays(today(), 1)) : i.nextReviewDate,
    level: difficult ? 0 : i.level,
  }));
}

function minDate(a: string | undefined, b: string): string {
  return a && a < b ? a : b;
}

export async function resetItem(id: string): Promise<Item> {
  return updateItem(id, (i) => ({ ...i, ...resetToNew(i) }));
}

export type PlanMode = 'now' | 'next' | 'later';

/** Queue an item: now = into today's session, next = next learning day, later = not planned. */
export async function scheduleItem(id: string, mode: PlanMode): Promise<Item> {
  const t = today();
  const item = await updateItem(id, (i) => ({ ...i, queuedFrom: mode === 'later' ? undefined : mode === 'now' ? t : addDays(t, 1) }));
  if (mode === 'now') {
    await db().transaction('rw', db().plans, db().items, db().meta, async () => {
      const plan = await getOrCreatePlan(t);
      const cur = await db().items.get(id);
      if (!cur) return;
      const next =
        cur.status === 'learning'
          ? extendPlan(plan, { reviewIds: [id] })
          : cur.status === 'new'
            ? extendPlan(plan, cur.source === 'custom' ? { customIds: [id] } : { newIds: [id] })
            : plan;
      await db().plans.put(next);
    });
  }
  return item;
}

// ---------- own entries ----------

export interface NewItemInput extends ItemContent {
  personalNote?: string;
  distinctMeaning?: boolean;
}

function newCustomId() {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function addCustomItem(input: NewItemInput, mode: PlanMode): Promise<Item> {
  const now = Date.now();
  const t = today();
  const item: Item = {
    ...pickContent(input),
    ...initialLearningState(),
    id: newCustomId(),
    source: 'custom',
    key: normalizeKey(input.english),
    personalNote: input.personalNote?.trim() || undefined,
    distinctMeaning: input.distinctMeaning || undefined,
    queuedFrom: mode === 'later' ? undefined : mode === 'now' ? t : addDays(t, 1),
    createdAt: now,
    updatedAt: now,
  };
  await db().items.add(item);
  if (mode === 'now') await scheduleItem(item.id, 'now');
  return item;
}

/** Edits content and note. For seed items this marks them as user-edited. */
export async function editItem(id: string, input: NewItemInput): Promise<Item> {
  return updateItem(id, (i) => {
    const base = stripContent(i);
    return {
      ...base,
      ...pickContent(input),
      key: normalizeKey(input.english),
      personalNote: input.personalNote?.trim() || undefined,
      userEdited: i.source === 'seed' ? true : undefined,
    };
  });
}

/** Deletes an own entry (seed items cannot be deleted). Other entries stay untouched. */
export async function deleteCustomItem(id: string): Promise<void> {
  await db().transaction('rw', db().items, db().plans, db().logs, async () => {
    const item = await db().items.get(id);
    if (!item) return;
    if (item.source !== 'custom') throw new Error('Einträge aus dem App-Wortschatz können nicht gelöscht werden.');
    await db().items.delete(id);
    await db().logs.where('itemId').equals(id).delete();
    const plans = await db().plans.toArray();
    for (const p of plans) {
      if (p.queue.some((q) => q.itemId === id) || p.customIds.includes(id)) {
        await db().plans.put({ ...p, queue: p.queue.filter((q) => q.itemId !== id), customIds: p.customIds.filter((x) => x !== id) });
      }
    }
  });
}

export async function importItems(rows: NewItemInput[], mode: Exclude<PlanMode, 'now'>): Promise<number> {
  const now = Date.now();
  const t = today();
  const items: Item[] = rows.map((r, idx) => ({
    ...pickContent(r),
    ...initialLearningState(),
    id: newCustomId() + idx,
    source: 'custom',
    key: normalizeKey(r.english),
    personalNote: r.personalNote?.trim() || undefined,
    queuedFrom: mode === 'later' ? undefined : addDays(t, 1),
    createdAt: now + idx, // keeps file order for the plan
    updatedAt: now,
  }));
  await db().items.bulkAdd(items);
  return items.length;
}

// ---------- backup ----------

export async function exportBackup(): Promise<Backup> {
  const [items, plans, logs, settings] = await Promise.all([db().items.toArray(), db().plans.toArray(), db().logs.toArray(), getSettings()]);
  return createBackup(items, plans, logs, settings);
}

export async function previewMerge(b: Backup): Promise<MergePlan> {
  const [items, logs, plans] = await Promise.all([db().items.toArray(), db().logs.toArray(), db().plans.toArray()]);
  return planMerge(items, logs, plans, b);
}

export async function restoreBackup(b: Backup, mode: 'merge' | 'replace'): Promise<void> {
  const current = await getSettings();
  await db().transaction('rw', db().items, db().plans, db().logs, db().meta, async () => {
    if (mode === 'replace') {
      await Promise.all([db().items.clear(), db().plans.clear(), db().logs.clear()]);
      await db().items.bulkPut(b.items);
      await db().plans.bulkPut(b.plans);
      await db().logs.bulkAdd(b.logs.map(({ id: _id, ...l }) => l));
      // keep the local API key; it is never part of a backup
      await db().meta.put({ key: 'settings', value: { ...DEFAULT_SETTINGS, ...b.settings, anthropicApiKey: current.anthropicApiKey } });
    } else {
      const merge = planMerge(await db().items.toArray(), await db().logs.toArray(), await db().plans.toArray(), b);
      await db().items.bulkPut([...merge.add, ...merge.update]);
      await db().logs.bulkAdd(merge.logs);
      await db().plans.bulkPut(merge.plans);
    }
  });
  // seed items missing from an old backup are added again (as new)
  await syncSeed();
  await db().meta.delete('cefrVersion');
  try {
    await syncCefr();
  } catch (e) {
    console.warn(e);
  }
}
