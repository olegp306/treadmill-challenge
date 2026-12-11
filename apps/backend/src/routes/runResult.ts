import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { generateDemoMetrics, type RunSessionResultDto } from '@treadmill-challenge/shared';
import { adminSettings, getDb, runSessions } from '../db/index.js';
import { touchDesignerAdapter } from '../integrations/touchdesigner/index.js';
import {
  ensurePromoteAfterDuplicateFinishIfIdle,
  getExistingResultByRunSessionId,
  submitRunSessionResult,
} from '../services/runResultService.js';
import { validateRunSessionResultBody } from '../utils/validation.js';
import { knockout } from '../knockout/index.js';
import { KnockoutError } from '../knockout/engine.js';

function readTdTokenFromRequest(request: FastifyRequest): string {
  const fromHeader = request.headers['x-td-token'];
  if (typeof fromHeader === 'string' && fromHeader.trim()) return fromHeader.trim();
  const auth = request.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return '';
}

function assertTdCallbackAuth(request: FastifyRequest, reply: FastifyReply): boolean {
  const expected = process.env.TD_CALLBACK_TOKEN?.trim() ?? '';
  if (!expected) return true;
  const provided = readTdTokenFromRequest(request);
  if (!provided || provided !== expected) {
    void reply.status(401).send({ error: 'Unauthorized TD callback' });
    return false;
  }
  return true;
}

export default async function runResultRoutes(app: FastifyInstance): Promise<void> {
  const handleRunResult = async (
    request: FastifyRequest,
    reply: FastifyReply,
    opts: { source: 'public' | 'touchdesigner'; requiresTdAuth: boolean }
  ) => {
    if (opts.requiresTdAuth && !assertTdCallbackAuth(request, reply)) {
      return;
    }
    const bodyObj = request.body && typeof request.body === 'object' ? (request.body as Record<string, unknown>) : null;
    const hasVerificationPhoto = Boolean(
      (typeof bodyObj?.verificationPhotoBase64 === 'string' && bodyObj.verificationPhotoBase64.trim()) ||
        (typeof bodyObj?.imageBase64 === 'string' && bodyObj.imageBase64.trim()) ||
        (bodyObj?.verificationPhoto &&
          typeof bodyObj.verificationPhoto === 'object' &&
          (() => {
            const v = bodyObj.verificationPhoto as Record<string, unknown>;
            return (typeof v.imageBase64 === 'string' && v.imageBase64.trim()) ||
              (typeof v.verificationPhotoBase64 === 'string' && v.verificationPhotoBase64.trim());
          })())
    );
    request.log.info({
      msg: 'run_result_request',
      source: opts.source,
      contentType: request.headers['content-type'],
      hasVerificationPhoto,
      bodyPreview:
        bodyObj != null
          ? {
              runSessionId: bodyObj.runSessionId,
              resultTime: bodyObj.resultTime,
              distance: bodyObj.distance,
              result: bodyObj.result,
              participant: bodyObj.participant,
              run: bodyObj.run,
            }
          : typeof request.body,
    });

    // 1K Knockout: attempts issued by the knockout console are not DB run sessions.
    if (bodyObj && knockout.ownsRunSession(bodyObj.runSessionId)) {
      try {
        const res = knockout.runResult(bodyObj);
        request.log.info({ msg: 'knockout_run_result', runSessionId: bodyObj.runSessionId, ...res });
        return reply.status(200).send({ runSessionId: bodyObj.runSessionId, ...res });
      } catch (err) {
        if (err instanceof KnockoutError) return reply.status(409).send({ error: err.message });
        throw err;
      }
    }

    const validation = validateRunSessionResultBody(request.body);
    if (!validation.success) {
      request.log.warn({ msg: 'run_result_validation_failed', message: validation.message });
      return reply.status(400).send({ error: validation.message });
    }

    const db = getDb();
    let data: RunSessionResultDto = validation.data;
    const demoMode = adminSettings.getTdDemoMode(db);

    if (demoMode) {
      const session = runSessions.getRunSessionById(db, data.runSessionId);
      if (session) {
        const demo = generateDemoMetrics(session.runTypeId, session.id);
        request.log.info({
          msg: 'run_result_td_demo_mode',
          runSessionId: data.runSessionId,
          runTypeId: session.runTypeId,
          clientResultTime: data.resultTime,
          clientDistance: data.distance,
          appliedResultTime: demo.resultTime,
          appliedDistance: demo.distance,
        });
        data = { ...data, resultTime: demo.resultTime, distance: demo.distance };
      } else {
        request.log.warn({ msg: 'run_result_td_demo_mode_no_session', runSessionId: data.runSessionId });
      }
    }

    try {
      const result = await submitRunSessionResult(data, touchDesignerAdapter, {
        info: (o) => request.log.info(o),
        warn: (o) => request.log.warn(o),
        error: (o) => request.log.error(o),
      });
      request.log.info({
        msg: 'run_result_saved',
        runId: result.runId,
        runSessionId: result.runSessionId,
        participantId: result.participantId,
        resultTime: data.resultTime,
        distance: data.distance,
        rank: result.rank,
        tdDemoMode: demoMode,
        verificationPhotoInRequest: hasVerificationPhoto,
      });
      return reply.status(201).send(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to submit run result';
      if (message === 'Run session already finished') {
        const existing = getExistingResultByRunSessionId(data.runSessionId);
        if (existing) {
          if (hasVerificationPhoto) {
            request.log.warn({
              msg: 'run_result_duplicate_photo_ignored',
              source: opts.source,
              runSessionId: existing.runSessionId,
              runId: existing.runId,
            });
          }
          request.log.info({
            msg: 'run_result_duplicate_finish_accepted',
            source: opts.source,
            runSessionId: existing.runSessionId,
            runId: existing.runId,
          });
          await ensurePromoteAfterDuplicateFinishIfIdle(existing.runSessionId, touchDesignerAdapter, {
            info: (o) => request.log.info(o),
            warn: (o) => request.log.warn(o),
            error: (o) => request.log.error(o),
          });
          return reply.status(200).send({ ...existing, duplicate: true });
        }
      }
      if (message === 'Run session not found' || message === 'Participant not found') {
        return reply.status(404).send({ error: message });
      }
      request.log.error(err);
      return reply.status(500).send({ error: 'Failed to submit run result' });
    }
  };

  app.post('/api/run-result', async (request: FastifyRequest, reply: FastifyReply) =>
    handleRunResult(request, reply, { source: 'public', requiresTdAuth: false })
  );

  app.post('/api/touchdesigner/run-result', async (request: FastifyRequest, reply: FastifyReply) =>
    handleRunResult(request, reply, { source: 'touchdesigner', requiresTdAuth: true })
  );
}
