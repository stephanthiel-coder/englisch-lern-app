// Sync server for "My English": stores one encrypted blob per sync code.
// The app encrypts everything in the browser; this Worker never sees readable learning data.
//
//   GET /v1/store/:id  → { version, data }  or 404
//   PUT /v1/store/:id  body { baseVersion, data } → { version }  or 409 if another device was faster
//
// :id is a SHA-256 hash of the sync code (64 hex characters).

const ALLOWED_ORIGINS = ['https://stephanthiel-coder.github.io', 'http://localhost:4173', 'http://localhost:5173'];
const MAX_BYTES = 10 * 1024 * 1024;

function cors(request) {
  const origin = request.headers.get('origin');
  return {
    'access-control-allow-origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
    'access-control-allow-methods': 'GET, PUT, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(request, status, body) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...cors(request) } });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(request) });
    const match = new URL(request.url).pathname.match(/^\/v1\/store\/([0-9a-f]{64})$/);
    if (!match) return json(request, 404, { error: 'not found' });
    const id = match[1];

    if (request.method === 'GET') {
      const { value, metadata } = await env.STORE.getWithMetadata(id);
      if (value === null) return json(request, 404, { error: 'empty' });
      return json(request, 200, { version: metadata?.version ?? 1, data: value });
    }

    if (request.method === 'PUT') {
      const length = Number(request.headers.get('content-length') ?? 0);
      if (length > MAX_BYTES) return json(request, 413, { error: 'too large' });
      let body;
      try {
        body = await request.json();
      } catch {
        return json(request, 400, { error: 'invalid json' });
      }
      if (typeof body?.data !== 'string' || !body.data.startsWith('v1.') || body.data.length > MAX_BYTES || !Number.isInteger(body.baseVersion)) {
        return json(request, 400, { error: 'invalid body' });
      }
      const { metadata } = await env.STORE.getWithMetadata(id);
      const current = metadata?.version ?? 0;
      if (current !== body.baseVersion) return json(request, 409, { error: 'conflict', version: current });
      const version = current + 1;
      await env.STORE.put(id, body.data, { metadata: { version, updatedAt: Date.now() } });
      return json(request, 200, { version });
    }

    return json(request, 405, { error: 'method not allowed' });
  },
};
