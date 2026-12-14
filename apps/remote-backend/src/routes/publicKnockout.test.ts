import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import Fastify from 'fastify';
import os from 'node:os';
import path from 'node:path';
import { registerPublicKnockoutRoutes, resetKnockoutProxyCache } from './publicKnockout.js';

describe('GET /api/remote/knockout/*', () => {
  const app = Fastify({ logger: false });
  const calls: string[] = [];
  let online = true;
  const fakeFetch = (async (url: string) => {
    calls.push(String(url));
    if (!online) throw new Error('ECONNREFUSED');
    const body = String(url).endsWith('/order') ? { pairs: [], eventMode: 'final' } : { divisions: [], phase: 'end' };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;

  beforeAll(async () => {
    process.env.REMOTE_RUNTIME_DIR = path.join(os.tmpdir(), `knockout-proxy-${Date.now()}`);
    process.env.LOCAL_BACKEND_BASE_URL = 'http://store.test:3001';
    await registerPublicKnockoutRoutes(app, fakeFetch);
    await app.ready();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(() => {
    resetKnockoutProxyCache();
    calls.length = 0;
    online = true;
  });

  it('proxies the store order and bracket', async () => {
    const order = await app.inject({ method: 'GET', url: '/api/remote/knockout/order' });
    expect(order.statusCode).toBe(200);
    expect(order.json()).toEqual({ pairs: [], eventMode: 'final' });
    const bracket = await app.inject({ method: 'GET', url: '/api/remote/knockout/bracket' });
    expect(bracket.json()).toEqual({ divisions: [], phase: 'end' });
    expect(calls).toEqual(['http://store.test:3001/knockout/api/order', 'http://store.test:3001/knockout/api/bracket']);
  });

  it('caches for a short time', async () => {
    await app.inject({ method: 'GET', url: '/api/remote/knockout/order' });
    await app.inject({ method: 'GET', url: '/api/remote/knockout/order' });
    expect(calls.length).toBe(1);
  });

  it('503 before the first snapshot when the store is offline', async () => {
    online = false;
    const res = await app.inject({ method: 'GET', url: '/api/remote/knockout/order' });
    expect(res.statusCode).toBe(503);
  });
});
