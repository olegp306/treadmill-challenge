import os from 'node:os';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import { backupImportFileTooLargeMessage, parseBackupImportMaxBytes, resolveFastifyBodyLimitBytes } from '@treadmill-challenge/shared';
import { ensureDb, getDb } from './db/index.js';
import registerRoutes from './routes/register.js';
import leaderboardRoutes from './routes/leaderboard.js';
import participantRoutes from './routes/participants.js';
import runResultRoutes from './routes/runResult.js';
import touchdesignerRoutes from './routes/touchdesigner.js';
import runRoutes from './routes/run.js';
import adminRoutes from './routes/admin.js';
import eventsRoutes from './routes/events.js';
import devQueueControlRoutes from './routes/devQueueControl.js';
import healthStatusRoutes from './routes/healthStatus.js';
import knockoutRoutes from './routes/knockout.js';
import { knockout } from './knockout/index.js';
import { getAppVersion } from './version.js';
import { registerTouchDesignerOscRunResultHandler } from './integrations/touchdesigner/oscTouchDesignerAck.js';
import { touchDesignerAdapter } from './integrations/touchdesigner/adapter.js';
import { submitRunSessionResult } from './services/runResultService.js';
import { startDataSnapshotBackupScheduler } from './services/dataSnapshotBackup.js';
import { startHealthPushScheduler } from './services/healthPushScheduler.js';
import * as eventLogs from './db/events.js';

const PORT = Number(process.env.BACKEND_PORT ?? process.env.PORT) || 3001;
const HOST = process.env.HOST || '0.0.0.0';

function listLanIPv4Addresses(): string[] {
  const nets = os.networkInterfaces();
  const out: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] ?? []) {
      if (net.family === 'IPv4' && !net.internal) {
        out.push(net.address);
      }
    }
  }
  return out;
}

async function main() {
  await ensureDb();

  registerTouchDesignerOscRunResultHandler(async (dto) => {
    if (knockout.ownsRunSession(dto.runSessionId)) {
      console.log('[knockout] OSC run result', knockout.runResult(dto));
      return;
    }
    await submitRunSessionResult(dto, touchDesignerAdapter, {
      info: (o) => console.log(o),
      warn: (o) => console.warn(o),
      error: (o) => console.error(o),
    });
  });

  const backupImportBytes = parseBackupImportMaxBytes(process.env.BACKUP_IMPORT_MAX_BYTES);
  const app = Fastify({
    logger: true,
    /** TouchDesigner run-result photos + JSON backup import (`BACKUP_IMPORT_MAX_BYTES`, default 50 MiB). */
    bodyLimit: resolveFastifyBodyLimitBytes(process.env.BACKUP_IMPORT_MAX_BYTES),
  });

  app.setErrorHandler((error, _request, reply) => {
    const err = error as { statusCode?: number; code?: string };
    if (err.statusCode === 413 || err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.status(413).send({ error: backupImportFileTooLargeMessage(backupImportBytes) });
    }
    void reply.send(error);
  });

  const corsOrigin =
    process.env.NODE_ENV === 'production'
      ? process.env.FRONTEND_ORIGIN ?? 'http://localhost:5173'
      : true;

  await app.register(cors, {
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Admin-Pin', 'X-Console-Key', 'X-TD-Token'],
  });

  await app.register(registerRoutes);
  await app.register(leaderboardRoutes);
  await app.register(participantRoutes);
  await app.register(runResultRoutes);
  await app.register(touchdesignerRoutes);
  await app.register(runRoutes);
  await app.register(eventsRoutes);
  await app.register(healthStatusRoutes);
  await app.register(adminRoutes);
  await app.register(devQueueControlRoutes);
  await app.register(knockoutRoutes);

  const backupScheduler = startDataSnapshotBackupScheduler({
    info: (o) => app.log.info(o),
    warn: (o) => app.log.warn(o),
    error: (o) => app.log.error(o),
  });
  app.addHook('onClose', async () => {
    backupScheduler.stop();
  });

  const healthPushScheduler = startHealthPushScheduler({
    info: (o) => app.log.info(o),
    warn: (o) => app.log.warn(o),
    error: (o) => app.log.error(o),
  });
  app.addHook('onClose', async () => {
    healthPushScheduler.stop();
  });

  const pruneEvents = () => {
    try {
      const res = eventLogs.pruneEventsRetention(getDb());
      if (res.deletedByAge > 0 || res.deletedByLimit > 0) {
        app.log.info({
          msg: 'events_retention_pruned',
          deletedByAge: res.deletedByAge,
          deletedByLimit: res.deletedByLimit,
          remaining: res.remaining,
        });
      }
    } catch (e) {
      app.log.warn({
        msg: 'events_retention_failed',
        error: e instanceof Error ? e.message : String(e),
      });
    }
  };
  pruneEvents();
  const eventsRetentionTimer = setInterval(pruneEvents, 60 * 60 * 1000);
  app.addHook('onClose', async () => {
    clearInterval(eventsRetentionTimer);
  });

  app.get('/health', async () => ({ status: 'ok' }));
  app.get('/api/version', async () => ({
    name: 'treadmill-challenge',
    version: getAppVersion(),
  }));

  await app.listen({ port: PORT, host: HOST });

  const fePort = Number(process.env.VITE_DEV_PORT) || 5173;
  console.log('');
  console.log('Backend (API)');
  console.log(`  Local:   http://127.0.0.1:${PORT}`);
  for (const ip of listLanIPv4Addresses()) {
    console.log(`  Network: http://${ip}:${PORT}`);
  }
  console.log('');
  console.log('1K Knockout — пульт и URL для TouchDesigner (BASE):');
  console.log(`  Local:   http://127.0.0.1:${PORT}/knockout/`);
  for (const ip of listLanIPv4Addresses()) {
    console.log(`  Network: http://${ip}:${PORT}/knockout/   (TD: http://${ip}:${PORT}/knockout/api/state)`);
  }
  console.log('');
  console.log('Frontend (Vite) — откройте в браузере телефона в той же Wi‑Fi сети:');
  console.log(`  Local:   http://127.0.0.1:${fePort}`);
  for (const ip of listLanIPv4Addresses()) {
    console.log(`  Network: http://${ip}:${fePort}`);
  }
  console.log('');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
