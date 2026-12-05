// Sync between devices with a personal sync code.
//
// - The code (e.g. "K7QM-2XPA-9DFR-H3TW") is created on the first device and typed in on the others.
// - Everything is encrypted in the browser (AES-GCM, key derived from the code) before it is sent;
//   the server only stores an unreadable blob under a hash of the code. Without the code nobody –
//   not even the server operator – can read the learning data.
// - Each sync: download → merge into the local database (nothing is deleted) → upload the result.
// - The app keeps working fully offline; sync simply catches up when there is a connection.

import { getDB } from '../db/db';
import { mergeRemote, isSyncRelevant, SNAPSHOT_VERSION, snapshotFingerprint, type Snapshot } from '../domain/syncMerge';
import { addDays, dateKey } from '../domain/dates';
import type { Settings } from '../domain/types';

export const SYNC_URL: string = (import.meta.env?.VITE_SYNC_URL as string | undefined) ?? '';

export interface SyncState {
  code: string;
  device: string;
  lastSyncAt?: number;
  lastFingerprint?: string;
  remoteVersion?: number;
  lastError?: string;
}

const db = () => getDB();

// ---------- code & crypto ----------

const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // no 0/O, 1/I – easy to type

export function generateSyncCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const chars = Array.from(bytes, (b) => ALPHABET[b % 32]);
  return [0, 4, 8, 12].map((i) => chars.slice(i, i + 4).join('')).join('-');
}

/** Accepts lower case, spaces and missing dashes. Returns null for an invalid code. */
export function normalizeSyncCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[\s-]/g, '');
  if (raw.length !== 16 || ![...raw].every((c) => ALPHABET.includes(c))) return null;
  return [0, 4, 8, 12].map((i) => raw.slice(i, i + 4)).join('-');
}

const enc = new TextEncoder();

async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function storageId(code: string): Promise<string> {
  return sha256Hex(`my-english-sync:id:${code}`);
}

async function deriveKey(code: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(code), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: enc.encode('my-english-sync:key:v1'), iterations: 150_000, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function gzip(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

export async function encryptSnapshot(code: string, snapshot: Snapshot): Promise<string> {
  const key = await deriveKey(code);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = await gzip(enc.encode(JSON.stringify(snapshot)));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain));
  const out = new Uint8Array(iv.length + cipher.length);
  out.set(iv);
  out.set(cipher, iv.length);
  return `v1.${toBase64(out)}`;
}

export async function decryptSnapshot(code: string, blob: string): Promise<Snapshot> {
  if (!blob.startsWith('v1.')) throw new Error('Unbekanntes Sync-Format.');
  const bytes = fromBase64(blob.slice(3));
  const key = await deriveKey(code);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.subarray(0, 12) }, key, bytes.subarray(12));
  } catch {
    throw new Error('Die Sync-Daten passen nicht zu diesem Code.');
  }
  return JSON.parse(new TextDecoder().decode(await gunzip(new Uint8Array(plain)))) as Snapshot;
}

// ---------- local state ----------

export async function getSyncState(): Promise<SyncState | null> {
  return ((await db().meta.get('sync'))?.value as SyncState | undefined) ?? null;
}

async function putSyncState(state: SyncState | null) {
  if (state) await db().meta.put({ key: 'sync', value: state });
  else await db().meta.delete('sync');
}

async function settingsUpdatedAt(): Promise<number> {
  return ((await db().meta.get('settingsUpdatedAt'))?.value as number | undefined) ?? 0;
}

export async function buildSnapshot(device: string): Promise<Snapshot> {
  const [items, logs, plans, settingsRow, sAt] = await Promise.all([
    db().items.toArray(),
    db().logs.toArray(),
    db().plans.toArray(),
    db().meta.get('settings'),
    settingsUpdatedAt(),
  ]);
  const since = addDays(dateKey(), -3);
  // the API key is a secret of this device and never leaves it
  const { anthropicApiKey: _secret, ...settings } = (settingsRow?.value as Partial<Settings> | undefined) ?? {};
  return {
    v: SNAPSHOT_VERSION,
    device,
    at: Date.now(),
    items: items.filter(isSyncRelevant),
    // sorted, so two devices with the same history produce the same snapshot
    logs: logs.map(({ id: _id, ...l }) => l).sort((a, b) => a.ts - b.ts || a.itemId.localeCompare(b.itemId)),
    plans: plans.filter((p) => p.date >= since),
    settings,
    settingsUpdatedAt: sAt,
  };
}

/** Applies remote data locally. Returns whether anything changed. */
export async function applySnapshot(remote: Snapshot): Promise<boolean> {
  return db().transaction('rw', db().items, db().logs, db().plans, db().meta, async () => {
    const [items, logs, plans, sAt] = await Promise.all([db().items.toArray(), db().logs.toArray(), db().plans.toArray(), settingsUpdatedAt()]);
    const m = mergeRemote({ items, logs, plans, settingsUpdatedAt: sAt }, remote);
    if (m.items.length) await db().items.bulkPut(m.items);
    if (m.logs.length) await db().logs.bulkAdd(m.logs);
    if (m.plans.length) await db().plans.bulkPut(m.plans);
    if (m.settings) {
      const cur = ((await db().meta.get('settings'))?.value as Partial<Settings> | undefined) ?? {};
      // keep this device's own API key
      await db().meta.put({ key: 'settings', value: { ...m.settings, anthropicApiKey: cur.anthropicApiKey } });
      await db().meta.put({ key: 'settingsUpdatedAt', value: m.settingsUpdatedAt });
    }
    return m.changed;
  });
}

// ---------- server ----------

export interface Transport {
  get(id: string): Promise<{ version: number; data: string } | null>;
  put(id: string, data: string, baseVersion: number): Promise<{ ok: true; version: number } | { ok: false; conflict: true }>;
}

export function httpTransport(baseUrl = SYNC_URL): Transport {
  if (!baseUrl) throw new Error('Kein Sync-Server konfiguriert.');
  const url = (id: string) => `${baseUrl.replace(/\/$/, '')}/v1/store/${id}`;
  return {
    async get(id) {
      const res = await fetch(url(id), { cache: 'no-store' });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`Sync-Server antwortet nicht (${res.status}).`);
      return (await res.json()) as { version: number; data: string };
    },
    async put(id, data, baseVersion) {
      const res = await fetch(url(id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion, data }) });
      if (res.status === 409) return { ok: false, conflict: true };
      if (!res.ok) throw new Error(`Hochladen fehlgeschlagen (${res.status}).`);
      return { ok: true, version: ((await res.json()) as { version: number }).version };
    },
  };
}

export interface SyncResult {
  pulled: boolean;
  pushed: boolean;
  at: number;
}

let running: Promise<SyncResult> | null = null;

/** One full sync round. Concurrent calls share the same round. */
export function syncNow(transport?: Transport): Promise<SyncResult> {
  running ??= doSync(transport).finally(() => {
    running = null;
  });
  return running;
}

async function doSync(transport?: Transport): Promise<SyncResult> {
  const state = await getSyncState();
  if (!state) throw new Error('Sync ist auf diesem Gerät nicht eingerichtet.');
  const t = transport ?? httpTransport();
  const id = await storageId(state.code);
  let pulled = false;
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      const remote = await t.get(id);
      let remoteSnap: Snapshot | null = null;
      if (remote) {
        remoteSnap = await decryptSnapshot(state.code, remote.data);
        pulled = (await applySnapshot(remoteSnap)) || pulled;
      }
      const local = await buildSnapshot(state.device);
      const fp = snapshotFingerprint(local);
      if (remoteSnap && snapshotFingerprint(remoteSnap) === fp) {
        await putSyncState({ ...state, lastSyncAt: Date.now(), lastFingerprint: fp, remoteVersion: remote!.version, lastError: undefined });
        return { pulled, pushed: false, at: Date.now() };
      }
      const res = await t.put(id, await encryptSnapshot(state.code, local), remote?.version ?? 0);
      if (res.ok) {
        await putSyncState({ ...state, lastSyncAt: Date.now(), lastFingerprint: fp, remoteVersion: res.version, lastError: undefined });
        return { pulled, pushed: true, at: Date.now() };
      }
      // another device uploaded in between: merge its data too and try again
    }
    throw new Error('Andere Geräte synchronisieren gerade – bitte gleich noch einmal versuchen.');
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await putSyncState({ ...state, lastError: msg });
    throw e;
  }
}

/** Sets up sync on this device: with a new code (first device) or an existing one (further devices). */
export async function enableSync(code: string, transport?: Transport): Promise<SyncResult> {
  const device = (await getSyncState())?.device ?? crypto.randomUUID();
  await putSyncState({ code, device });
  return syncNow(transport);
}

export async function disableSync(): Promise<void> {
  await putSyncState(null);
}

/** True if local data changed since the last successful sync. */
export async function hasLocalChanges(): Promise<boolean> {
  const state = await getSyncState();
  if (!state) return false;
  return snapshotFingerprint(await buildSnapshot(state.device)) !== state.lastFingerprint;
}
