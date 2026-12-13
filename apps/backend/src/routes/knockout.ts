/**
 * 1K Knockout operator console — HTTP contract of the TouchDesigner reference (docs/WEB_API.md),
 * mounted under BASE = /knockout on the main backend port.
 *
 *   GET  /knockout/                 console page (session key injected)
 *   GET  /knockout/api/state        full snapshot (same fields as the reference)
 *   POST /knockout/api/action       {cmd, rev, ...} + X-Console-Key
 *   POST /knockout/api/run-result   {runSessionId, resultTime, distance}
 *   GET  /knockout/preview.jpg      last TD frame (503 until TD posts one)
 *   POST /knockout/api/preview      image/jpeg body from TD
 *   GET  /knockout/api/td           flat table of integration/state.py (JSON, ?format=tsv)
 *   GET  /knockout/api/contest      `contest` block (TD_INTEGRATION.md §3)
 *   GET  /knockout/api/order        public running order of the current stage
 *   GET  /knockout/api/bracket      public bracket of both divisions for the big screen (/leaderboard/screen)
 *   GET  /knockout/api/info         LAN URLs for TD / iPad
 */
import os from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { knockout, contestChangedAddress } from '../knockout/index.js';
import { KnockoutError } from '../knockout/engine.js';
import { bracketView, contestView, orderView, screensFor, tdTable } from '../knockout/service.js';
import { getAppVersion } from '../version.js';

export const KNOCKOUT_BASE = '/knockout';
const LIVE_FRAME_MS = 10_000;
const screenCache = new Map<string, Buffer | null>();

/** Reference TD screens (cropped from 1K-Knockout-Web/references 13,14,17–22) shown until TD posts live frames. */
function loadScreen(name: string): Buffer | null {
  if (!screenCache.has(name)) {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const file = [path.join(here, '../knockout/screens', `${name}.jpg`), path.join(here, '../../src/knockout/screens', `${name}.jpg`)].find(
      (f) => existsSync(f)
    );
    screenCache.set(name, file ? readFileSync(file) : null);
  }
  return screenCache.get(name) ?? null;
}
const consoleKey = process.env.KNOCKOUT_CONSOLE_KEY?.trim() || randomBytes(18).toString('base64url');

function loadConsoleHtml(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.join(here, '../knockout/console.html'),
    path.join(here, '../../src/knockout/console.html'),
  ];
  const file = candidates.find((f) => existsSync(f));
  if (!file) throw new Error('knockout console.html not found');
  return readFileSync(file, 'utf8');
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function hasConsoleKey(request: FastifyRequest): boolean {
  const k = request.headers['x-console-key'];
  return typeof k === 'string' && same(k, consoleKey);
}

/** Same policy as the standard TD callback: X-TD-Token / Bearer when TD_CALLBACK_TOKEN is set. */
function hasTdToken(request: FastifyRequest): boolean {
  const expected = process.env.TD_CALLBACK_TOKEN?.trim() ?? '';
  if (!expected) return true;
  const h = request.headers['x-td-token'];
  const auth = request.headers.authorization;
  const provided = typeof h === 'string' ? h.trim() : typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return Boolean(provided) && same(provided, expected);
}

function lanAddresses(): string[] {
  const out: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) if (net.family === 'IPv4' && !net.internal) out.push(net.address);
  }
  return out;
}

function fail(reply: FastifyReply, err: unknown) {
  if (err instanceof KnockoutError || err instanceof TypeError || err instanceof SyntaxError) {
    return reply.status(409).send({ error: (err as Error).message });
  }
  const code = (err as { code?: string })?.code;
  if (code === 'EACCES' || code === 'ENOSPC' || code === 'EROFS') {
    return reply.status(500).send({ error: `Ошибка сохранения: ${(err as Error).message}` });
  }
  throw err;
}

function toTsv(rows: Record<string, string | number>): string {
  const clean = (x: string | number) => String(x).replace(/[\t\r\n]+/g, ' ');
  return Object.entries(rows)
    .map(([k, v]) => `${k}\t${clean(v)}`)
    .join('\n') + '\n';
}

export default async function knockoutRoutes(app: FastifyInstance): Promise<void> {
  const html = loadConsoleHtml()
    .replace('__SESSION_KEY__', consoleKey)
    .replace('__BASE_PATH__', KNOCKOUT_BASE)
    .replace('__APP_VERSION__', getAppVersion());

  app.addContentTypeParser(['image/jpeg', 'application/octet-stream'], { parseAs: 'buffer' }, (_req, body, done) =>
    done(null, body)
  );

  const port = () => {
    const addr = app.server.address();
    return typeof addr === 'object' && addr ? addr.port : Number(process.env.BACKEND_PORT ?? process.env.PORT ?? 3001);
  };
  const consoleURL = (request: FastifyRequest) => `http://${request.headers.host ?? `127.0.0.1:${port()}`}${KNOCKOUT_BASE}/`;

  app.get(KNOCKOUT_BASE, async (_request, reply) => reply.redirect(`${KNOCKOUT_BASE}/`));
  app.get(`${KNOCKOUT_BASE}/`, async (_request, reply) =>
    reply.header('Cache-Control', 'no-store').type('text/html; charset=utf-8').send(html)
  );

  app.get(`${KNOCKOUT_BASE}/api/state`, async (_request, reply) =>
    reply.header('Cache-Control', 'no-store').send(knockout.read())
  );

  app.get(`${KNOCKOUT_BASE}/api/td`, async (request, reply) => {
    const rows = tdTable(knockout.read(), consoleURL(request));
    const q = request.query as { format?: string };
    reply.header('Cache-Control', 'no-store');
    if (q.format === 'tsv') return reply.type('text/tab-separated-values; charset=utf-8').send(toTsv(rows));
    return reply.send(rows);
  });

  app.get(`${KNOCKOUT_BASE}/api/contest`, async (_request, reply) =>
    reply.header('Cache-Control', 'no-store').send({ entries: [], contest: contestView(knockout.read()) })
  );

  // Public: running order for the audience leaderboard (switch «Порядок забегов»).
  app.get(`${KNOCKOUT_BASE}/api/order`, async (_request, reply) =>
    reply.header('Cache-Control', 'no-store').send(orderView(knockout.read()))
  );

  // Public: full bracket of both divisions for the big immersive screen (`/leaderboard/screen`). Names and times only.
  app.get(`${KNOCKOUT_BASE}/api/bracket`, async (_request, reply) =>
    reply.header('Cache-Control', 'no-store').send(bracketView(knockout.read()))
  );

  app.get(`${KNOCKOUT_BASE}/api/info`, async () => {
    const p = port();
    const hosts = [...lanAddresses(), '127.0.0.1'];
    return {
      consoleUrls: hosts.map((h) => `http://${h}:${p}${KNOCKOUT_BASE}/`),
      baseUrls: hosts.map((h) => `http://${h}:${p}${KNOCKOUT_BASE}`),
      osc:
        (process.env.TD_ADAPTER || 'mock').toLowerCase() === 'osc'
          ? `${contestChangedAddress} → ${process.env.TD_OSC_HOST || '127.0.0.1'}:${process.env.TD_OSC_PORT || 7000}`
          : 'выключен (TD_ADAPTER=mock), только журнал',
    };
  });

  app.post(`${KNOCKOUT_BASE}/api/action`, async (request, reply) => {
    if (!hasConsoleKey(request)) return reply.status(403).send({ error: 'Нет ключа пульта.' });
    try {
      const body = (request.body ?? {}) as Record<string, unknown>;
      return reply.send(knockout.dispatch(body));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post(`${KNOCKOUT_BASE}/api/run-result`, async (request, reply) => {
    if (!hasConsoleKey(request) && !hasTdToken(request)) return reply.status(403).send({ error: 'Unauthorized TD callback' });
    try {
      return reply.send(knockout.runResult((request.body ?? {}) as Record<string, unknown>));
    } catch (err) {
      return fail(reply, err);
    }
  });

  app.post(`${KNOCKOUT_BASE}/api/preview`, async (request, reply) => {
    if (!hasConsoleKey(request) && !hasTdToken(request)) return reply.status(403).send({ error: 'Unauthorized' });
    const body = request.body;
    if (!Buffer.isBuffer(body) || body.length < 4) return reply.status(400).send({ error: 'Ожидается JPEG.' });
    knockout.picture = body;
    knockout.pictureAt = Date.now();
    return reply.send({ ok: true, bytes: body.length });
  });

  app.get(`${KNOCKOUT_BASE}/preview.jpg`, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store').type('image/jpeg');
    // Live frame from TD while it keeps posting; otherwise the reference TD screen for the current phase.
    if (knockout.picture && Date.now() - knockout.pictureAt < LIVE_FRAME_MS) {
      return reply.header('X-Preview', 'live').send(knockout.picture);
    }
    const name = screensFor(knockout.read()).find((n) => loadScreen(n)) ?? 'title';
    const img = loadScreen(name);
    if (!img) return reply.status(503).send(Buffer.alloc(0));
    return reply.header('X-Preview', `mock:${name}`).send(img);
  });
}
