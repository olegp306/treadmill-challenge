import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as engine from './knockout/engine.js';
import { KnockoutService, contestView, tdTable } from './knockout/service.js';

const venueCsv = [
  'Фамилия;Имя',
  ...Array.from({ length: 16 }, (_, i) => `Бегун${i + 1};Имя${i + 1}`),
].join('\n');

function expireCountdown(svc: KnockoutService) {
  svc.state.since -= svc.state.countdown + 1;
  return svc.read();
}

function act(svc: KnockoutService, cmd: string, extra: Record<string, unknown> = {}) {
  return svc.dispatch({ cmd, rev: svc.state.rev, ...extra });
}

/** Runs the current called pair: first runner `a` seconds, second `b` seconds. */
function runPair(svc: KnockoutService, a: number, b: number) {
  for (const sec of [a, b]) {
    act(svc, 'start');
    const v = expireCountdown(svc);
    assert.equal(v.phase, 'running');
    assert.deepEqual(svc.runResult({ runSessionId: v.attempt, resultTime: sec, distance: 1000.3 }), { accepted: true });
    act(svc, 'result');
  }
  assert.equal(svc.state.phase, 'compare');
  act(svc, 'ko');
  return act(svc, 'winner');
}

test('venue CSV "Фамилия;Имя" + male division → 16 runners, 8 pairs of 1/8, no preliminaries', () => {
  const svc = new KnockoutService(null);
  const v = act(svc, 'csv', { csv: '﻿' + venueCsv, division: 'male' });
  assert.equal(v.roster.length, 16);
  assert.equal(v.roster[0].last, 'Бегун1');
  assert.equal(v.roster[0].first, 'Имя1');
  assert.ok(v.roster.every((p) => p.g === 'male'));
  const d = act(svc, 'draw', { bronze: true, countdown: 15 });
  assert.equal(d.phase, 'draft');
  const r16 = d.matches.filter((m) => m.stage === '16');
  assert.equal(r16.length, 8);
  assert.equal(d.matches.filter((m) => m.stage === 'pre').length, 0);
  assert.deepEqual(
    d.matches.map((m) => m.stage),
    ['16', '16', '16', '16', '16', '16', '16', '16', '8', '8', '8', '8', '4', '4', 'bronze', '2']
  );
  const everyone = new Set(r16.flatMap((m) => m.people));
  assert.equal(everyone.size, 16);
});

test('reference CSV format with division column and 20 women → 4 preliminary pairs', () => {
  const rows = ['participantId,firstName,lastName,division,status'];
  for (let i = 1; i <= 20; i++) rows.push(`w${i},Имя,Фамилия ${i},female,ready`);
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: rows.join('\r\n') });
  const v = act(svc, 'draw', {});
  assert.equal(v.matches.filter((m) => m.stage === 'pre').length, 4);
  assert.equal(v.direct.female?.length, 12);
});

test('any available pair can be called; full pair cycle with TD run-result and duplicates', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'female' });
  act(svc, 'draw', {});
  act(svc, 'lock');
  const pick = svc.read().matches.filter((m) => m.available)[5];
  let v = act(svc, 'call', { id: pick.id });
  assert.equal(v.phase, 'ready');
  assert.equal(v.current, pick.id);
  assert.equal(v.nextParticipantId, pick.people[0]);

  v = act(svc, 'start');
  assert.equal(v.phase, 'countdown');
  assert.equal(v.activeParticipantId, pick.people[0]);
  const attempt = v.attempt!;
  assert.throws(() => svc.runResult({ runSessionId: attempt, resultTime: 250, distance: 1000 }), /Попытка/);
  v = expireCountdown(svc);
  assert.equal(v.phase, 'running');
  assert.ok(svc.ownsRunSession(attempt));
  assert.throws(() => svc.runResult({ runSessionId: attempt, resultTime: 250, distance: 999 }), /Дистанция/);
  assert.deepEqual(svc.runResult({ runSessionId: attempt, resultTime: 261.35, distance: 1000.2 }), { accepted: true });
  assert.deepEqual(svc.runResult({ runSessionId: attempt, resultTime: 261.35, distance: 1000.2 }), {
    accepted: true,
    duplicate: true,
  });
  v = act(svc, 'result');
  assert.equal(v.phase, 'first');
  act(svc, 'start');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 252, distance: 1000 });
  v = act(svc, 'result');
  assert.equal(v.phase, 'compare');
  v = act(svc, 'winner');
  assert.equal(v.phase, 'winner');
  const m = v.matches.find((x) => x.id === pick.id)!;
  assert.equal(m.winner, pick.people[1]);
  assert.deepEqual(m.times, [261350, 252000]);

  const table = tdTable(v, 'http://x/knockout/');
  assert.equal(table.state, 'winner');
  assert.equal(table.division, 'female');
  assert.equal(table.round, '16');
  assert.equal(table.winnerId, pick.people[1]);
  assert.equal(table.runner1TimeMs, 261350);
  const contest = contestView(v);
  assert.equal(contest.phase, 'pair_result');
  assert.equal(contest.currentMatch?.round, 'r16');
  assert.equal(contest.currentMatch?.slots[1].resultTime, 252);
  assert.ok(contest.currentMatch?.winnerNextMatchId?.startsWith('female-8-'));
});

test('stale revision is rejected; tie blocks winner until restart', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', {});
  assert.throws(() => svc.dispatch({ cmd: 'lock', rev: svc.state.rev - 1 }), /Состояние изменилось/);
  act(svc, 'lock');
  act(svc, 'call');
  for (let k = 0; k < 2; k++) {
    act(svc, 'start');
    const v = expireCountdown(svc);
    act(svc, 'finish', { attempt: v.attempt, seconds: 250 });
    act(svc, 'result');
  }
  assert.throws(() => act(svc, 'winner'), /равном времени/);
  const v = act(svc, 'restart', { slot: 1 });
  assert.equal(v.phase, 'countdown');
  assert.equal(v.matches.find((m) => m.id === v.current)!.times[0], 250000);
});

test('no-show of the first runner lets the second win alone', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', {});
  act(svc, 'lock');
  act(svc, 'call');
  let v = act(svc, 'dns');
  assert.equal(v.phase, 'first');
  act(svc, 'start');
  v = expireCountdown(svc);
  act(svc, 'finish', { attempt: v.attempt, seconds: 240 });
  act(svc, 'result');
  v = act(svc, 'winner');
  const m = v.matches.find((x) => x.id === v.current)!;
  assert.equal(m.winner, m.people[1]);
});

test('whole 16-runner tournament reaches podium and end; state persists and restores', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ko-'));
  const file = path.join(dir, 'session.json');
  const svc = new KnockoutService(file);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', { bronze: true, countdown: 30 });
  act(svc, 'lock');
  let guard = 0;
  while (guard++ < 20) {
    const v = svc.read();
    if (!v.matches.some((m) => m.available && !m.done)) break;
    act(svc, 'call');
    runPair(svc, 200 + guard, 300);
  }
  let v = svc.read();
  assert.equal(v.matches.filter((m) => m.done).length, 16);
  v = act(svc, 'podium');
  const contest = contestView(v);
  assert.equal(contest.podium.length, 3);
  v = act(svc, 'end');
  assert.equal(v.phase, 'end');

  const saved = JSON.parse(readFileSync(file, 'utf8')) as engine.State;
  assert.equal(saved.rev, v.rev);
  const restored = new KnockoutService(file);
  assert.equal(restored.read().phase, 'end');
});

test('interrupted attempt is returned to the start gate after restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ko-'));
  const file = path.join(dir, 'session.json');
  const svc = new KnockoutService(file);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', {});
  act(svc, 'lock');
  act(svc, 'call');
  act(svc, 'start');
  const restored = new KnockoutService(file);
  const v = restored.read();
  assert.equal(v.phase, 'ready');
  assert.equal(v.attempt, null);
});
