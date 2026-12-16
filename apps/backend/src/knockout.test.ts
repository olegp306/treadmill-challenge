import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as engine from './knockout/engine.js';
import { KnockoutService, bracketView, contestView, orderView, tdTable } from './knockout/service.js';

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
    ['16', '16', '16', '16', '16', '16', '16', '16', '8', '8', '8', '8', '4', '4', '2']
  );
  const everyone = new Set(r16.flatMap((m) => m.people));
  assert.equal(everyone.size, 16);
});

test('reference CSV format; 20 registered women must be cut to exactly 16 before the draw', () => {
  const rows = ['participantId,firstName,lastName,division,status'];
  for (let i = 1; i <= 20; i++) rows.push(`w${i},Имя,Фамилия ${i},female,ready`);
  const svc = new KnockoutService(null);
  let v = act(svc, 'csv', { csv: rows.join('\r\n') });
  assert.match(v.fieldProblem ?? '', /Уберите 4/);
  assert.throws(() => act(svc, 'draw', {}), /Уберите 4/);
  for (const id of ['w17', 'w18']) act(svc, 'status', { id, status: 'reserve' });
  for (const id of ['w19', 'w20']) act(svc, 'status', { id, status: 'out' });
  v = svc.read();
  assert.equal(v.fieldProblem, null);
  v = act(svc, 'draw', {});
  assert.equal(v.matches.filter((m) => m.stage === 'pre').length, 0);
  assert.equal(v.matches.filter((m) => m.stage === '16').length, 8);
  assert.ok(!v.matches.some((m) => m.refs.some((r) => ['w17', 'w18', 'w19', 'w20'].includes(r[1]))));
});

test('fewer than 16 ready runners blocks the draw with an "add" hint', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv.split('\n').slice(0, 15).join('\n'), division: 'male' });
  assert.throws(() => act(svc, 'draw', {}), /Отметьте «Готов» ещё у 2/);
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
  assert.equal(v.matches.filter((m) => m.done).length, 15);
  assert.equal(v.matches.filter((m) => m.stage === 'bronze').length, 0);
  v = act(svc, 'podium');
  const contest = contestView(v);
  assert.equal(contest.podium.length, 2);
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

function lockedMale16() {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', {});
  act(svc, 'lock');
  return svc;
}

test('second runner of any pair can start first (swap after lock, before any start)', () => {
  const svc = lockedMale16();
  const pick = svc.read().matches.filter((m) => m.available)[6];
  act(svc, 'call', { id: pick.id });
  let v = act(svc, 'swap', { id: pick.id });
  assert.equal(v.phase, 'ready');
  const m = v.matches.find((x) => x.id === pick.id)!;
  assert.deepEqual(m.people, [pick.people[1], pick.people[0]]);
  assert.equal(v.nextParticipantId, pick.people[1]);
  v = act(svc, 'start');
  assert.equal(v.activeParticipantId, pick.people[1]);
  assert.equal(tdTable(v, '').runner1Id, pick.people[1]); // TD: runner1 = who starts first
  assert.throws(() => act(svc, 'swap', { id: pick.id }), /до первого старта/);
});

test('abort cancels one runner attempt; late TD finish is acknowledged but not counted', () => {
  const svc = lockedMale16();
  act(svc, 'call');
  act(svc, 'start');
  let v = expireCountdown(svc);
  const old = v.attempt!;
  v = act(svc, 'abort');
  assert.equal(v.phase, 'ready');
  assert.equal(v.attempt, null);
  assert.ok(svc.ownsRunSession(old));
  assert.deepEqual(svc.runResult({ runSessionId: old, resultTime: 200, distance: 1000 }), { accepted: true, ignored: true });
  assert.deepEqual(svc.read().matches.find((m) => m.id === v.current)!.times, [null, null]);

  // first runner finishes, second aborts after a recorded finish → only second result is removed
  act(svc, 'start');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 230, distance: 1000 });
  act(svc, 'result');
  act(svc, 'start');
  v = expireCountdown(svc);
  const second = v.attempt!;
  svc.runResult({ runSessionId: second, resultTime: 231, distance: 1000 });
  v = act(svc, 'abort');
  assert.equal(v.phase, 'first');
  assert.deepEqual(v.matches.find((m) => m.id === v.current)!.times, [230000, null]);
  assert.deepEqual(svc.runResult({ runSessionId: second, resultTime: 231, distance: 1000 }), { accepted: true, ignored: true });
  // run again → pair completes normally
  act(svc, 'start');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 225, distance: 1000 });
  act(svc, 'result');
  v = act(svc, 'winner');
  const m = v.matches.find((x) => x.id === v.current)!;
  assert.equal(m.winner, m.people[1]);
});

test('abort from prepare simply returns to the start gate', () => {
  const svc = lockedMale16();
  act(svc, 'call');
  act(svc, 'prepare');
  const v = act(svc, 'abort');
  assert.equal(v.phase, 'ready');
});

test('cancel_pair returns the pair to the queue with clean results; another pair can be called', () => {
  const svc = lockedMale16();
  const [a, b] = svc.read().matches.filter((m) => m.available);
  act(svc, 'call', { id: b.id });
  act(svc, 'start');
  let v = expireCountdown(svc);
  const first = v.attempt!;
  svc.runResult({ runSessionId: first, resultTime: 240, distance: 1000 });
  act(svc, 'result');
  act(svc, 'start');
  v = expireCountdown(svc);
  const running = v.attempt!;
  v = act(svc, 'cancel_pair');
  assert.equal(v.phase, 'queue');
  assert.equal(v.current, null);
  assert.equal(v.attempt, null);
  const mb = v.matches.find((m) => m.id === b.id)!;
  assert.deepEqual(mb.times, [null, null]);
  assert.equal(mb.done, false);
  assert.ok(mb.available);
  for (const id of [first, running]) {
    assert.deepEqual(svc.runResult({ runSessionId: id, resultTime: 1, distance: 1000 }), { accepted: true, ignored: true });
  }
  v = act(svc, 'call', { id: a.id });
  assert.equal(v.current, a.id);
  assert.equal(v.phase, 'ready');
  // cancelled pair can be called again later
  act(svc, 'cancel_pair');
  v = act(svc, 'call', { id: b.id });
  assert.equal(v.phase, 'ready');
});

test('restart retires the superseded attempt', () => {
  const svc = lockedMale16();
  act(svc, 'call');
  act(svc, 'start');
  const v = expireCountdown(svc);
  const old = v.attempt!;
  act(svc, 'restart');
  assert.deepEqual(svc.runResult({ runSessionId: old, resultTime: 1, distance: 1000 }), { accepted: true, ignored: true });
});

test('legacy statuses collapse to Готов / Не готов, including restored sessions', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ko-'));
  const file = path.join(dir, 'session.json');
  const svc = new KnockoutService(file);
  act(svc, 'csv', {
    csv: 'firstName,lastName,division,status\nА,Один,male,ready\nБ,Два,male,reserve\nВ,Три,male,absent\nГ,Четыре,male,out\nД,Пять,male,',
  });
  assert.deepEqual(svc.read().roster.map((p) => p.status), ['ready', 'out', 'out', 'out', 'ready']);
  // simulate an old saved file with legacy statuses
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  raw.roster[0].status = 'reserve';
  writeFileSync(file, JSON.stringify(raw));
  const restored = new KnockoutService(file);
  assert.equal(restored.read().roster[0].status, 'out');
  act(restored, 'status', { id: restored.state.roster[1].id, status: 'ready' });
  assert.equal(restored.read().roster[1].status, 'ready');
});

test('meeting flow: Idle between runners, «Приготовить участника 2» from Idle, «Завершить забег пары» → Idle → next pair', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', { bronze: true, countdown: 15 });
  act(svc, 'lock');
  act(svc, 'call');
  act(svc, 'prepare');
  assert.equal(svc.state.phase, 'prepare');
  act(svc, 'start');
  let v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 250, distance: 1000 });
  act(svc, 'result');
  assert.equal(svc.state.phase, 'first');
  act(svc, 'standby');
  assert.equal(svc.state.phase, 'standby');
  act(svc, 'prepare');
  assert.equal(svc.state.phase, 'prepare');
  assert.equal(svc.state.slot, 1);
  assert.equal(svc.state.previous, null);
  act(svc, 'start');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 260, distance: 1000 });
  act(svc, 'result');
  assert.equal(svc.state.phase, 'compare');
  act(svc, 'winner');
  const first = svc.state.current;
  act(svc, 'close_pair');
  assert.equal(svc.state.phase, 'standby');
  assert.throws(() => act(svc, 'prepare'));
  act(svc, 'call');
  assert.equal(svc.state.phase, 'ready');
  assert.notEqual(svc.state.current, first);
  assert.equal(svc.state.previous, null);
});

test('meeting 12.12: one alternating М/Ж queue per stage; board flips in standby and by «Сменить М/Ж»', () => {
  const svc = new KnockoutService(null);
  const rows = ['Фамилия;Имя;Пол'];
  for (let i = 1; i <= 16; i++) rows.push(`М${i};И;М`, `Ж${i};И;Ж`);
  act(svc, 'csv', { csv: rows.join('\n') });
  const d = act(svc, 'draw', { bronze: true, countdown: 15 });
  const r16 = d.matches.filter((m) => m.stage === '16');
  assert.equal(r16.length, 16);
  assert.deepEqual(
    r16.map((m) => m.g),
    Array.from({ length: 16 }, (_, k) => (k % 2 ? 'male' : 'female'))
  );
  let v = act(svc, 'lock');
  assert.equal(v.matches.filter((m) => m.available).length, 16);
  // moving a pair keeps the alternation: it swaps with the next pair of the same division
  // (only in draft, so check move on a fresh draw)
  act(svc, 'call');
  assert.equal(svc.read().matches.find((m) => m.id === svc.state.current)!.g, 'female', 'remarks 15.12: women first');
  assert.equal(svc.read().board, 'female');
  runPair(svc, 250, 260);
  act(svc, 'close_pair');
  v = act(svc, 'call');
  assert.equal(v.matches.find((m) => m.id === v.current)!.g, 'male');
  assert.equal(v.board, 'male');
  act(svc, 'standby');
  assert.equal(svc.read().board, 'male', 'idle between runners keeps the pair division');
  svc.state.since -= engine.BOARD_SECONDS * 3;
  assert.equal(svc.read().board, 'male');
  act(svc, 'resume');
  runPair(svc, 250, 260);
  act(svc, 'close_pair');
  const b0 = svc.read().board;
  svc.state.since -= engine.BOARD_SECONDS;
  assert.notEqual(svc.read().board, b0);
  const b1 = svc.read().board;
  act(svc, 'board');
  assert.equal(svc.read().board, b0);
  assert.notEqual(b0, b1);
});

test('move in draft swaps with the neighbour of the same division and stage', () => {
  const svc = new KnockoutService(null);
  const rows = ['Фамилия;Имя;Пол'];
  for (let i = 1; i <= 16; i++) rows.push(`М${i};И;М`, `Ж${i};И;Ж`);
  act(svc, 'csv', { csv: rows.join('\n') });
  const d = act(svc, 'draw', { bronze: true, countdown: 15 });
  const [m1, , m2] = d.matches;
  act(svc, 'move', { id: m1.id, delta: 1 });
  const ids = svc.state.matches.map((m) => m.id);
  assert.equal(ids[0], m2.id);
  assert.equal(ids[2], m1.id);
  assert.deepEqual(
    svc.state.matches.slice(0, 16).map((m) => m.g),
    Array.from({ length: 16 }, (_, k) => (k % 2 ? 'male' : 'female'))
  );
});

test('CSV with an optional phone column; phone kept per runner and absent when empty', () => {
  const svc = new KnockoutService(null);
  const csv = ['Фамилия;Имя;Пол;Телефон', 'Иванов;Пётр;М;+7 (900) 123-45-67', 'Петрова;Анна;Ж;', 'Сидоров;Олег;М;нет'].join('\n');
  const v = act(svc, 'csv', { csv });
  assert.equal(v.roster[0].phone, '+7 (900) 123-45-67');
  assert.equal(v.roster[1].phone, undefined);
  assert.equal(v.roster[2].phone, undefined);
  const w = act(svc, 'add', { first: 'Мария', last: 'Кузнецова', g: 'female', phone: '8-912-000-11-22' });
  assert.equal(w.roster.at(-1)!.phone, '8-912-000-11-22');
});

test('a command sent from the countdown screen survives the automatic countdown → running step', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', { bronze: true, countdown: 15 });
  act(svc, 'lock');
  act(svc, 'call');
  const v = act(svc, 'start');
  const staleRev = v.rev;
  svc.state.since -= svc.state.countdown + 1;
  assert.equal(svc.read().phase, 'running');
  const after = svc.dispatch({ cmd: 'abort', rev: staleRev });
  assert.equal(after.phase, 'ready');
  // older revisions are still rejected
  assert.throws(() => svc.dispatch({ cmd: 'call', rev: staleRev - 1 }));
});

test('TD AbortRun (pass_time 9999 or short distance) is a technical outcome: 200, attempt cancelled, back to start', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  const d = act(svc, 'draw', { countdown: 5 });
  assert.equal(d.countdown, 5);
  assert.equal(d.bronze, false);
  act(svc, 'lock');
  act(svc, 'call');
  act(svc, 'start');
  let v = expireCountdown(svc);
  const attempt = v.attempt!;
  assert.deepEqual(svc.runResult({ runSessionId: attempt, resultTime: 9999, distance: 640 }), { accepted: true, aborted: true });
  v = svc.read();
  assert.equal(v.phase, 'ready');
  assert.equal(v.attempt, null);
  // the same abort repeated, or a late finish of it, is acknowledged and ignored
  assert.deepEqual(svc.runResult({ runSessionId: attempt, resultTime: 9999, distance: 640 }), { accepted: true, ignored: true });
  act(svc, 'start');
  v = expireCountdown(svc);
  assert.deepEqual(svc.runResult({ runSessionId: v.attempt, resultTime: 250, distance: 999 }), { accepted: true, aborted: true });
});

test('public running order: current stage pairs in М/Ж queue order, names only, statuses', () => {
  const svc = new KnockoutService(null);
  const rows = ['Фамилия;Имя;Пол;Телефон'];
  for (let i = 1; i <= 16; i++) rows.push(`М${i};И;М;+7 900 000-00-0${i % 10}`, `Ж${i};И;Ж;`);
  act(svc, 'csv', { csv: rows.join('\n') });
  act(svc, 'draw', { countdown: 5 });
  assert.equal(orderView(svc.read()).pairs.length, 0, 'hidden until the bracket is locked');
  act(svc, 'lock');
  let o = orderView(svc.read());
  assert.equal(o.stageLabel, '1/8 финала');
  assert.equal(o.pairs.length, 16);
  assert.deepEqual(o.pairs.slice(0, 4).map((p) => p.gender), ['female', 'male', 'female', 'male']);
  assert.equal(o.pairs[0].status, 'next');
  assert.ok(!JSON.stringify(o).includes('+7'), 'no phones in the public order');
  act(svc, 'call');
  runPair(svc, 250, 260);
  o = orderView(svc.read());
  assert.equal(o.pairs[0].status, 'done');
  assert.equal(o.pairs[0].winnerIndex, 0);
  assert.equal(o.pairs[1].status, 'next');
});

test('«Показать победителя» after the 2nd runner: compare for COMPARE_SECONDS, then winner automatically; tie waits', () => {
  const svc = new KnockoutService(null);
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', { countdown: 5 });
  act(svc, 'lock');
  act(svc, 'call');
  for (const [k, sec] of [[0, 250], [1, 260]] as const) {
    act(svc, 'start');
    const v = expireCountdown(svc);
    svc.runResult({ runSessionId: v.attempt, resultTime: sec, distance: 1000 });
    if (k === 0) act(svc, 'result');
  }
  let v = act(svc, 'result', { auto: true });
  assert.equal(v.phase, 'compare');
  assert.equal(svc.read().phase, 'compare');
  svc.state.since -= engine.COMPARE_SECONDS;
  v = svc.read();
  assert.equal(v.phase, 'winner');
  assert.equal(v.autoWinner, false);
  // tie: stays on compare for the operator
  act(svc, 'close_pair');
  act(svc, 'call');
  for (const k of [0, 1]) {
    act(svc, 'start');
    const w = expireCountdown(svc);
    svc.runResult({ runSessionId: w.attempt, resultTime: 255, distance: 1000 });
    if (k === 0) act(svc, 'result');
  }
  act(svc, 'result', { auto: true });
  svc.state.since -= engine.COMPARE_SECONDS;
  v = svc.read();
  assert.equal(v.phase, 'compare');
  assert.equal(v.autoWinner, false);
});

test('public bracket for the big screen: both divisions, «Далее» only on the next race’s board, times m:ss, no phones', () => {
  const svc = new KnockoutService(null);
  const rows = ['Фамилия;Имя;Пол;Телефон'];
  for (let i = 1; i <= 16; i++) rows.push(`М${i};И;М;+7 900 000-00-0${i % 10}`, `Ж${i};И;Ж;`);
  act(svc, 'csv', { csv: rows.join('\n') });
  act(svc, 'draw', { countdown: 5 });
  assert.equal(bracketView(svc.read()).divisions.length, 0, 'hidden until the bracket is locked');
  act(svc, 'lock');
  let b = bracketView(svc.read());
  assert.deepEqual(b.divisions.map((d) => d.gender), ['female', 'male']);
  const men = () => b.divisions.find((d) => d.gender === 'male')!;
  const women = () => b.divisions.find((d) => d.gender === 'female')!;
  assert.deepEqual(men().stages.map((s) => [s.label, s.matches.length]), [
    ['1/8 финала', 8],
    ['1/4 финала', 4],
    ['1/2 финала', 2],
    ['Финал', 1],
  ]);
  assert.equal(women().subtitle, 'Сетка зафиксирована / старт 1/8 финала');
  assert.equal(women().stages[0].matches[0].status, 'next', 'the queue opens with Ж1');
  assert.equal(men().stages[0].matches[0].status, 'waiting', '«Далее» only on the board of the next race');
  assert.ok(!JSON.stringify(b).includes('+7'), 'no phones on the public screen');

  act(svc, 'call', { id: svc.read().matches.find((m) => m.g === 'male' && m.available)!.id });
  act(svc, 'start');
  b = bracketView(svc.read());
  assert.equal(b.board, 'male', 'the running pair’s division is shown');
  assert.equal(men().stages[0].matches[0].status, 'current');
  assert.equal(men().subtitle, '1/8 финала / Мужчины / пара 1 из 8');
  assert.equal(b.live?.label, 'Мужчины / 1/8 / пара 1');
  assert.equal(b.live?.mode, 'now');
  assert.deepEqual(b.live?.runners.map((r) => [r.state, r.caption]), [
    ['start', 'На старте'],
    ['waiting', 'Бежит вторым'],
  ]);
  assert.equal(b.live?.next?.label, 'Женщины / 1/8 / пара 1', 'next pair of the shared М/Ж queue');

  svc.state.phase = 'countdown';
  const v = expireCountdown(svc);
  assert.equal(bracketView(v).live?.runners[0].caption, 'Бежит сейчас');
  svc.runResult({ runSessionId: v.attempt, resultTime: 261.4, distance: 1000 });
  act(svc, 'result');
  assert.deepEqual(
    bracketView(svc.read()).live?.runners.map((r) => [r.caption, r.time]),
    [['Финишировал первым', '4:21'], ['Бежит вторым', null]]
  );
  act(svc, 'start');
  const v2 = expireCountdown(svc);
  svc.runResult({ runSessionId: v2.attempt, resultTime: 275, distance: 1000 });
  act(svc, 'result');
  act(svc, 'ko');
  act(svc, 'winner');
  b = bracketView(svc.read());
  const first = men().stages[0].matches[0];
  assert.equal(first.status, 'done');
  assert.equal(first.winnerIndex, 0);
  assert.deepEqual(first.runners.map((r) => r.time), ['4:21', '4:35']);
  assert.equal(men().stages[1].matches[0].runners[0].lastName, first.runners[0].lastName, 'winner advances to 1/4');
  assert.equal(women().stages[0].matches[0].status, 'next', 'next race of the queue is Ж1');
  assert.equal(men().stages[0].matches[1].status, 'waiting', 'no «Далее» on the men’s board');
  assert.equal(men().subtitle, '1/8 финала / Мужчины / пара 2 из 8');
  assert.equal(b.live?.done, true, 'the finished pair stays in the widget until the operator moves on');
  assert.equal(b.live?.runners[0].caption, 'Победил в паре');
  act(svc, 'standby');
  b = bracketView(svc.read());
  assert.equal(b.live?.mode, 'next', 'between pairs the widget shows the next pair of the queue');
  assert.equal(b.live?.label, 'Женщины / 1/8 / пара 1');
  assert.equal(b.live?.runners[1].caption, 'Стартует второй');
  assert.equal(b.live?.next?.label, 'Женщины / 1/8 / пара 2', 'queue Ж1 → М1 → Ж2 → М2: after Ж1 comes Ж2 (М1 already played)');
  assert.equal(bracketView(svc.read()).scene, null);
  (svc.state as unknown as { finale: string }).finale = 'winner-female';
  b = bracketView(svc.read());
  assert.equal(b.scene, 'winner-female');
  assert.equal(b.board, 'female');
  assert.equal(b.live, null);
});

test('big screen «Далее»: exactly one marker across both boards, alternating Ж → М → Ж → М', () => {
  const svc = new KnockoutService(null);
  const rows = ['Фамилия;Имя;Пол'];
  for (let i = 1; i <= 16; i++) rows.push(`М${i};И;М`, `Ж${i};И;Ж`);
  act(svc, 'csv', { csv: rows.join('\n') });
  act(svc, 'draw', { countdown: 5 });
  act(svc, 'lock');
  const marked = () =>
    bracketView(svc.read()).divisions.flatMap((d) =>
      d.stages.flatMap((s) => s.matches.filter((m) => m.status === 'next').map((m) => `${d.gender === 'female' ? 'Ж' : 'М'}${m.number}`))
    );
  const seen: string[] = [];
  for (let i = 0; i < 4; i++) {
    const before = marked();
    assert.equal(before.length, 1, `one «Далее» in total, got ${before.join(',')}`);
    seen.push(before[0]);
    act(svc, 'call');
    act(svc, 'start');
    // While this pair runs, the marker sits on the other board (the race after it), never on both.
    const during = marked();
    assert.equal(during.length, 1);
    assert.notEqual(during[0][0], before[0][0], `while ${before[0]} runs «Далее» is on the other board`);
    assert.equal(bracketView(svc.read()).board, before[0][0] === 'Ж' ? 'female' : 'male', 'the running pair’s board is shown');
    for (let k = 0; k < 2; k++) {
      if (k) act(svc, 'start');
      const v = expireCountdown(svc);
      svc.runResult({ runSessionId: v.attempt, resultTime: 250 + k * 10, distance: 1000 });
      act(svc, 'result');
    }
    act(svc, 'winner');
    assert.deepEqual(marked(), during, 'after the pair the marker stays on the next race');
    act(svc, 'standby');
    const idle = bracketView(svc.read());
    assert.deepEqual(marked(), during, 'Idle after the pair keeps the marker on the next race');
    assert.ok(
      !idle.divisions.some((d) => d.stages.some((s) => s.matches.some((m) => m.status === 'current'))),
      'Idle after a finished pair shows no «Сейчас»'
    );
    act(svc, 'resume');
  }
  assert.deepEqual(seen, ['Ж1', 'М1', 'Ж2', 'М2']);
});

test('event finale: winner Ж / winner М after each final (women’s final first), event-end idle after all races; cleared by new tournament', () => {
  const svc = new KnockoutService(null);
  const rows = ['Фамилия;Имя;Пол'];
  for (let i = 1; i <= 16; i++) rows.push(`М${i};И;М`, `Ж${i};И;Ж`);
  act(svc, 'csv', { csv: rows.join('\n') });
  act(svc, 'draw', { countdown: 5 });
  act(svc, 'lock');
  assert.throws(() => act(svc, 'finale', { scene: 'winner-female' }), /женщин/);
  let guard = 0;
  while (guard++ < 40) {
    const v = svc.read();
    if (!v.matches.some((m) => m.available && !m.done)) break;
    if (v.phase === 'winner' && v.matches.find((m) => m.id === v.current)!.stage !== '2') act(svc, 'close_pair');
    act(svc, 'call');
    runPair(svc, 200 + guard, 300);
    // after the women's final (men's still pending) the women's winner scene is available
    const cur = svc.read().matches.find((m) => m.id === svc.state.current)!;
    if (cur.stage === '2' && cur.g === 'female') {
      assert.equal(svc.read().racesFinished, false);
      assert.throws(() => act(svc, 'finale', { scene: 'end' }), /пары/);
      assert.throws(() => act(svc, 'finale', { scene: 'winner-male' }), /мужчин/);
      const w = act(svc, 'finale', { scene: 'winner-female' });
      assert.equal(w.phase, 'podium');
      assert.equal(w.finale, 'winner-female');
      assert.equal(orderView(w).finale, 'winner-female');
    }
  }
  let v = svc.read();
  assert.equal(v.racesFinished, true);
  assert.equal(orderView(v).racesFinished, true);
  v = act(svc, 'finale', { scene: 'winner-female' });
  assert.equal(v.finale, 'winner-female');
  assert.equal(v.matches.find((m) => m.id === v.current)!.g, 'female');
  v = act(svc, 'finale', { scene: 'end' });
  assert.equal(v.phase, 'end');
  assert.equal(v.finale, 'end');
  assert.equal(contestView(v).finale, 'end');
  const td = tdTable(v, '');
  assert.equal(td.finale, 'end');
  assert.equal(td.eventMode, 'final');
  assert.equal(td.racesFinished, 1);
  const finalM = v.matches.find((m) => m.g === 'male' && m.stage === '2')!;
  assert.equal(td.championMaleId, finalM.winner);
  assert.equal(td.championMaleTimeMs, finalM.times[finalM.people.indexOf(finalM.winner!)]);
  assert.ok(String(td.championFemale).length > 0);
  v = act(svc, 'finale', { scene: 'winner-male' });
  assert.equal(tdTable(v, '').division, 'male');
  assert.equal(tdTable(v, '').eventMode, 'live');
  assert.equal(v.finale, 'winner-male');
  act(svc, 'finale', { scene: 'end' });
  v = act(svc, 'new');
  assert.equal(v.finale, null);
  assert.equal(v.racesFinished, false);
});

test('remarks 15.12: «Участник выбыл» before the start and during the run, without going back to the start', () => {
  // runner 1 withdraws during his run → the attempt is retired, runner 2 is next
  let svc = lockedMale16();
  act(svc, 'call');
  act(svc, 'start');
  let v = expireCountdown(svc);
  assert.equal(v.phase, 'running');
  const late = v.attempt!;
  v = act(svc, 'withdraw', { slot: 0 });
  assert.equal(v.phase, 'first');
  assert.equal(v.attempt, null);
  let m = v.matches.find((x) => x.id === v.current)!;
  assert.deepEqual(m.dns, [true, false]);
  assert.deepEqual(svc.runResult({ runSessionId: late, resultTime: 250, distance: 1000 }), { accepted: true, ignored: true });
  act(svc, 'start');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 260, distance: 1000 });
  act(svc, 'result');
  v = act(svc, 'winner');
  m = v.matches.find((x) => x.id === v.current)!;
  assert.equal(m.winner, m.people[1]);

  // runner 2 withdraws while runner 1 is in the countdown → runner 1 goes on, then straight to the result
  svc = lockedMale16();
  act(svc, 'call');
  act(svc, 'start');
  v = act(svc, 'withdraw', { slot: 1 });
  assert.equal(v.phase, 'countdown', 'runner 1 keeps running');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 255, distance: 1000 });
  v = act(svc, 'result');
  assert.equal(v.phase, 'compare', 'no second run');
  m = v.matches.find((x) => x.id === v.current)!;
  assert.equal(act(svc, 'winner').matches.find((x) => x.id === m.id)!.winner, m.people[0]);

  // before the start of runner 2 («Между забегами»)
  svc = lockedMale16();
  act(svc, 'call');
  act(svc, 'start');
  v = expireCountdown(svc);
  svc.runResult({ runSessionId: v.attempt, resultTime: 255, distance: 1000 });
  act(svc, 'result');
  assert.throws(() => act(svc, 'withdraw', { slot: 0 }), /пробежал/);
  assert.equal(act(svc, 'withdraw', { slot: 1 }).phase, 'compare');
});

test('remarks 15.12: Idle is available in any phase; the run goes on underneath and «Вернуться» restores it', () => {
  const svc = new KnockoutService(null);
  let v = act(svc, 'standby');
  assert.equal(v.phase, 'standby');
  assert.equal(act(svc, 'resume').phase, 'registration');
  act(svc, 'csv', { csv: venueCsv, division: 'male' });
  act(svc, 'draw', {});
  assert.equal(act(svc, 'standby').phase, 'standby');
  assert.equal(act(svc, 'resume').phase, 'draft');
  act(svc, 'lock');
  act(svc, 'call');
  act(svc, 'start');
  v = act(svc, 'standby');
  assert.equal(v.previous, 'countdown');
  assert.equal(v.board, 'male', 'idle during a pair shows the pair division');
  svc.state.previousSince! -= svc.state.countdown + 1;
  v = svc.read();
  assert.equal(v.previous, 'running', 'the countdown ends underneath Idle');
  assert.deepEqual(svc.runResult({ runSessionId: v.attempt, resultTime: 250, distance: 1000 }), { accepted: true });
  v = svc.read();
  assert.equal(v.phase, 'standby');
  assert.equal(v.previous, 'finish');
  v = act(svc, 'resume');
  assert.equal(v.phase, 'finish');
  assert.equal(v.matches.find((x) => x.id === v.current)!.times[0], 250000);
  // Idle during the run, «Вернуться» keeps the run clock
  act(svc, 'result');
  act(svc, 'start');
  v = expireCountdown(svc);
  const since = v.since;
  act(svc, 'standby');
  v = act(svc, 'resume');
  assert.equal(v.phase, 'running');
  assert.equal(v.since, since);
  // Idle → withdraw underneath → «Вернуться» shows the result
  act(svc, 'standby');
  v = act(svc, 'withdraw', { slot: 1 });
  assert.equal(v.phase, 'standby');
  assert.equal(v.previous, 'compare');
  assert.equal(act(svc, 'resume').phase, 'compare');
  assert.equal(act(svc, 'standby').phase, 'standby');
  assert.throws(() => act(svc, 'standby'), /уже/);
});

test('16.12: «Перезабег из истории» — a finished pair runs again; old attempts ignored; winner recomputed', () => {
  const svc = lockedMale16();
  const [a, b] = svc.read().matches.filter((m) => m.available);
  act(svc, 'call', { id: a.id });
  const firstAttempts: string[] = [];
  for (const sec of [240, 250]) {
    act(svc, 'start');
    const v = expireCountdown(svc);
    firstAttempts.push(v.attempt!);
    svc.runResult({ runSessionId: v.attempt, resultTime: sec, distance: 1000 });
    act(svc, 'result');
  }
  let v = act(svc, 'winner');
  let ma = v.matches.find((m) => m.id === a.id)!;
  assert.equal(ma.winner, a.people[0]);
  assert.ok(ma.doneAt);

  // Not while another pair is on the start gate / running.
  act(svc, 'call', { id: b.id });
  assert.throws(() => act(svc, 'rerun', { id: a.id }), /между парами/);
  runPair(svc, 230, 220);
  // Unfinished pair cannot be rerun.
  const c = svc.read().matches.find((m) => m.available && !m.done)!;
  assert.throws(() => act(svc, 'rerun', { id: c.id }), /не завершена/);

  // From Idle after the pair too.
  act(svc, 'close_pair');
  v = act(svc, 'rerun', { id: a.id });
  assert.equal(v.phase, 'ready');
  assert.equal(v.current, a.id);
  assert.equal(v.previous, null);
  ma = v.matches.find((m) => m.id === a.id)!;
  assert.deepEqual(ma.times, [null, null]);
  assert.equal(ma.done, false);
  assert.equal(ma.winner, null);
  for (const id of firstAttempts) {
    assert.deepEqual(svc.runResult({ runSessionId: id, resultTime: 1, distance: 1000 }), { accepted: true, ignored: true });
  }
  v = runPair(svc, 260, 245);
  ma = v.matches.find((m) => m.id === a.id)!;
  assert.equal(ma.winner, a.people[1]);
  assert.deepEqual(ma.times, [260000, 245000]);
  // The 1/4 pair fed by this one now has the new winner.
  const next = v.matches.find((m) => m.refs.some((r) => r[0] === 'w' && r[1] === a.id))!;
  assert.ok(next.people.includes(a.people[1]));
  assert.ok(!next.people.includes(a.people[0]));
});

test('16.12: rerun only runner 2 keeps runner 1 time; blocked once the winner already ran further', () => {
  const svc = lockedMale16();
  const r16 = svc.read().matches.filter((m) => m.available);
  for (const m of r16) {
    act(svc, 'call', { id: m.id });
    runPair(svc, 240, 250);
  }
  const p = r16[0];
  let v = act(svc, 'rerun', { id: p.id, slot: 1 });
  assert.equal(v.phase, 'first');
  let mp = v.matches.find((m) => m.id === p.id)!;
  assert.deepEqual(mp.times, [240000, null]);
  act(svc, 'start');
  v = expireCountdown(svc);
  assert.equal(v.activeParticipantId, p.people[1]);
  svc.runResult({ runSessionId: v.attempt, resultTime: 230, distance: 1000 });
  act(svc, 'result');
  v = act(svc, 'winner');
  mp = v.matches.find((m) => m.id === p.id)!;
  assert.equal(mp.winner, p.people[1]);

  // Run the 1/4 pair that contains this winner; then the 1/8 pair is locked.
  const qf = v.matches.find((m) => m.refs.some((r) => r[1] === p.id))!;
  act(svc, 'call', { id: qf.id });
  runPair(svc, 240, 250);
  assert.throws(() => act(svc, 'rerun', { id: p.id }), /уже бежал дальше.*1\/4 финала/);
  // Rerun the later pair first, then the earlier one is free again.
  act(svc, 'rerun', { id: qf.id });
  act(svc, 'cancel_pair');
  v = act(svc, 'rerun', { id: p.id });
  assert.equal(v.current, p.id);
});
