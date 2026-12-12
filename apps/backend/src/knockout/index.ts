/**
 * Process-wide 1K Knockout console instance + TouchDesigner notifications.
 *
 * - Every new revision → OSC `/treadmill/contestChanged tournamentId revision` (TD_INTEGRATION.md §3).
 *   Disable with KNOCKOUT_OSC_NOTIFY=0, rename with KNOCKOUT_OSC_CONTEST_ADDRESS.
 * - When the operator toggle "Старт на дорожку" is on, each new attempt sends the standard
 *   `/treadmill/runSession` (golden_km) with runSessionId = attempt id, so ExtRun measures the kilometre
 *   and posts the finish to POST /api/run-result, which is routed back here.
 */
import path from 'node:path';
import { RUN_TYPES } from '@treadmill-challenge/shared';
import { KnockoutService } from './service.js';
import { touchDesignerAdapter } from '../integrations/touchdesigner/adapter.js';
import { sendRawOscToTouchDesigner } from '../integrations/touchdesigner/oscTouchDesignerAdapter.js';

const dataFile =
  process.env.KNOCKOUT_DATA_PATH ??
  path.join(path.dirname(process.env.DB_PATH ?? path.join(process.cwd(), 'data', 'treadmill.db')), 'knockout-session.json');

const oscEnabled = (process.env.TD_ADAPTER || 'mock').toLowerCase() === 'osc';
const notifyEnabled = process.env.KNOCKOUT_OSC_NOTIFY !== '0';
export const contestChangedAddress = process.env.KNOCKOUT_OSC_CONTEST_ADDRESS || '/treadmill/contestChanged';

export const knockout = new KnockoutService(process.env.NODE_ENV === 'test' ? null : dataFile);

knockout.onChange((v, previous) => {
  if (notifyEnabled) {
    const args = [
      { type: 's' as const, value: v.tournamentId ?? 'event-01' },
      { type: 'i' as const, value: v.rev },
    ];
    if (oscEnabled) {
      try {
        sendRawOscToTouchDesigner(contestChangedAddress, args);
      } catch (e) {
        console.warn('[knockout] contestChanged OSC failed', e);
      }
    } else {
      console.log(`[knockout] ${contestChangedAddress} ${v.tournamentId} ${v.rev} phase=${v.phase} (TD_ADAPTER=mock)`);
    }
  }

  const issued = v.phase === 'countdown' && v.attempt && v.attempt !== previous?.attempt;
  if (issued && v.treadmill) {
    const m = v.matches.find((x) => x.id === v.current);
    const pid = m?.people[v.slot];
    const p = v.roster.find((x) => x.id === pid);
    const runType = RUN_TYPES[1];
    if (p) {
      void Promise.resolve(
        touchDesignerAdapter.sendRunSessionStarted({
          runSessionId: v.attempt!,
          participantId: p.id,
          firstName: p.first,
          lastName: p.last,
          phone: p.phone ?? '',
          runTypeId: runType.id,
          runTypeName: runType.name,
          runTypeKey: runType.key,
        })
      ).catch((e) => console.warn('[knockout] runSession OSC failed', e));
    }
  }
});

/** Lets the countdown expire (→ running) and notify TD even when nobody polls the state. */
const ticker = setInterval(() => {
  try {
    knockout.read();
  } catch (e) {
    console.warn('[knockout] tick failed', e);
  }
}, 250);
ticker.unref();

export { KnockoutService } from './service.js';
