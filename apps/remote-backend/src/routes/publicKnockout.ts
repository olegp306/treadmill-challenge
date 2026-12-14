import type { FastifyInstance } from 'fastify';
import { getLocalBaseUrl } from '../local/localClient.js';

/**
 * Public 1K Knockout data for the web dashboard (`/knockout` on the public site): a read-only proxy of the
 * store console's public endpoints (names and m:ss times only, no phones). Responses are cached briefly so
 * many visitors cause at most one request to the store per CACHE_MS; when the store is unreachable the last
 * good snapshot is served (`stale: true` header), or 503 before the first one.
 *
 *   GET /api/remote/knockout/bracket  → local GET /knockout/api/bracket
 *   GET /api/remote/knockout/order    → local GET /knockout/api/order
 */
const CACHE_MS = 2000;
const TIMEOUT_MS = 4000;
const ENDPOINTS = { bracket: '/knockout/api/bracket', order: '/knockout/api/order' } as const;
type Kind = keyof typeof ENDPOINTS;

type Entry = { at: number; body: unknown; pending: Promise<void> | null };
const cache: Record<Kind, Entry> = {
  bracket: { at: 0, body: null, pending: null },
  order: { at: 0, body: null, pending: null },
};

async function refresh(kind: Kind, fetchImpl: typeof fetch): Promise<void> {
  const base = getLocalBaseUrl();
  if (!base) throw new Error('LOCAL_BACKEND_BASE_URL is not configured');
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(`${base}${ENDPOINTS[kind]}`, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    cache[kind].body = await res.json();
    cache[kind].at = Date.now();
  } finally {
    clearTimeout(t);
  }
}

export async function registerPublicKnockoutRoutes(app: FastifyInstance, fetchImpl: typeof fetch = fetch): Promise<void> {
  for (const kind of Object.keys(ENDPOINTS) as Kind[]) {
    app.get(`/api/remote/knockout/${kind}`, async (_request, reply) => {
      const entry = cache[kind];
      let stale = false;
      if (Date.now() - entry.at > CACHE_MS) {
        entry.pending ??= refresh(kind, fetchImpl).finally(() => {
          entry.pending = null;
        });
        try {
          await entry.pending;
        } catch (err) {
          stale = true;
          app.log.warn({ kind, err: (err as Error).message }, 'knockout proxy: store unreachable');
        }
      }
      reply.header('Cache-Control', 'no-store');
      if (entry.body == null) return reply.status(503).send({ error: 'Данные турнира пока недоступны' });
      if (stale) reply.header('X-Knockout-Stale', '1');
      return reply.send(entry.body);
    });
  }
}

/** Test hook. */
export function resetKnockoutProxyCache(): void {
  for (const e of Object.values(cache)) Object.assign(e, { at: 0, body: null, pending: null });
}
