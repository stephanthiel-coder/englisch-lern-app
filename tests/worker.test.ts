// The sync Worker against an in-memory KV namespace.
import { describe, expect, it } from 'vitest';
// @ts-expect-error plain JS module without types
import worker from '../sync-worker/src/index.js';

function fakeKV() {
  const m = new Map<string, { value: string; metadata: unknown }>();
  return {
    async getWithMetadata(k: string) {
      const e = m.get(k);
      return { value: e?.value ?? null, metadata: e?.metadata ?? null };
    },
    async put(k: string, value: string, opts: { metadata: unknown }) {
      m.set(k, { value, metadata: opts.metadata });
    },
  };
}

const id = 'a'.repeat(64);
const url = `https://sync.example/v1/store/${id}`;
const origin = { origin: 'https://stephanthiel-coder.github.io' };

describe('sync worker', () => {
  it('stores versions and rejects stale writes', async () => {
    const env = { STORE: fakeKV() };
    expect((await worker.fetch(new Request(url, { headers: origin }), env)).status).toBe(404);
    const put = (baseVersion: number, data = 'v1.abc') =>
      worker.fetch(new Request(url, { method: 'PUT', headers: { ...origin, 'content-type': 'application/json' }, body: JSON.stringify({ baseVersion, data }) }), env);
    const first = await put(0);
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ version: 1 });
    expect((await put(0)).status).toBe(409);
    const get = await worker.fetch(new Request(url, { headers: origin }), env);
    expect(await get.json()).toEqual({ version: 1, data: 'v1.abc' });
    expect(get.headers.get('access-control-allow-origin')).toBe(origin.origin);
  });

  it('refuses invalid ids and bodies', async () => {
    const env = { STORE: fakeKV() };
    expect((await worker.fetch(new Request('https://sync.example/v1/store/xyz'), env)).status).toBe(404);
    const bad = await worker.fetch(new Request(url, { method: 'PUT', body: JSON.stringify({ baseVersion: 0, data: 'plain text' }) }), env);
    expect(bad.status).toBe(400);
  });
});
