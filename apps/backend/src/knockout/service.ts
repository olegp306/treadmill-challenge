/**
 * State holder for the 1K Knockout console. Port of `1K-Knockout-Web/src/service.py` (Service class):
 * revision check, countdown auto-advance, atomic save, restore of an interrupted attempt,
 * idempotent run-result.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as engine from './engine.js';
import type { State, View, Match } from './engine.js';

export type ChangeListener = (view: View, previous: State | null) => void;

export interface RunResultInput {
  runSessionId?: unknown;
  resultTime?: unknown;
  distance?: unknown;
}

export class KnockoutService {
  state: State;
  picture: Buffer | null = null;
  pictureAt = 0;
  private listeners: ChangeListener[] = [];

  constructor(
    private readonly file: string | null,
    roster: engine.Person[] = []
  ) {
    this.state = engine.initial(roster);
    if (file && existsSync(file)) {
      this.state = JSON.parse(readFileSync(file, 'utf8')) as State;
      // A fresh process cannot attest to the start of an interrupted attempt.
      if (this.state.phase === 'countdown' || this.state.phase === 'running') {
        this.state.phase = this.state.slot ? 'first' : 'ready';
        this.state.attempt = null;
        this.state.rev += 1;
        this.save(this.state);
      }
      if (this.state.phase === 'standby' && ['countdown', 'running'].includes(this.state.previous ?? '')) {
        this.state.previous = this.state.slot ? 'first' : 'ready';
        this.state.attempt = null;
        this.state.rev += 1;
        this.save(this.state);
      }
    }
    this.state.tournamentId ??= `ko-${engine.uid()}`;
    // Migrate legacy statuses (absent / reserve / out) to the two-state model.
    for (const p of this.state.roster) p.status = engine.normalizeStatus(p.status);
  }

  onChange(fn: ChangeListener): void {
    this.listeners.push(fn);
  }

  private save(s: State): void {
    if (!this.file) return;
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(s), 'utf8');
    renameSync(tmp, this.file);
  }

  private commit(next: State): View {
    const previous = this.state;
    this.autoAdvancedFrom = null;
    next.rev += 1;
    this.save(next);
    this.state = next;
    const v = engine.view(next);
    for (const fn of this.listeners) {
      try {
        fn(v, previous);
      } catch (e) {
        console.warn('[knockout] listener failed', e);
      }
    }
    return v;
  }

  read(): View {
    const s = this.state;
    if (
      s.phase === 'countdown' ||
      (s.phase === 'compare' && s.autoWinner) ||
      (s.phase === 'standby' && s.previous === 'countdown')
    ) {
      const next = structuredClone(this.state);
      if (engine.advance(next)) {
        const from = this.state.rev;
        const v = this.commit(next);
        this.autoAdvancedFrom = from;
        return v;
      }
    }
    return engine.view(this.state);
  }

  /** Revision right before the automatic countdown → running step (the only change made without the operator). */
  private autoAdvancedFrom: number | null = null;

  dispatch(body: Record<string, unknown>): View {
    this.read();
    // A console that has not polled yet still shows the countdown: its rev is one behind only because of the
    // automatic countdown → running step. Commands from that screen stay valid (abort / restart / cancel pair).
    const justAdvanced = this.autoAdvancedFrom !== null && body.rev === this.autoAdvancedFrom && this.state.rev === this.autoAdvancedFrom + 1;
    engine.require(
      body.rev === this.state.rev || justAdvanced,
      'Состояние изменилось. Повторите действие на обновлённом экране.'
    );
    const next = structuredClone(this.state);
    engine.action(next, String(body.cmd ?? ''), body);
    return this.commit(next);
  }

  /** True when this id was issued by the knockout (active attempt or already accepted). */
  ownsRunSession(id: unknown): boolean {
    if (typeof id !== 'string' || !id) return false;
    return id === this.state.attempt || Boolean(this.state.accepted?.[id]) || Boolean(this.state.cancelled?.[id]);
  }

  /** POST /api/run-result semantics from the reference handler. */
  runResult(data: RunResultInput): { accepted: true; duplicate?: true; ignored?: true; aborted?: true } {
    const s = this.read();
    const rid = data.runSessionId;
    engine.require(typeof rid === 'string' && rid, 'Нет runSessionId.');
    if (s.accepted?.[rid]) return { accepted: true, duplicate: true };
    // Late finish of an attempt the operator cancelled: confirm to TD, do not count (TD_INTEGRATION.md §4.5).
    if (s.cancelled?.[rid]) return { accepted: true, ignored: true };
    // TD_INTEGRATION.md §6: AbortRun may send pass_time 9999 and the real (short) distance. That is a technical
    // outcome, not an error: the attempt is cancelled and the runner goes back to the start gate.
    const technical = Number(data.resultTime) >= 9999 || Number(data.distance ?? 0) < 1000;
    if (technical) {
      const phase = s.phase === 'standby' ? s.previous : s.phase;
      engine.require(rid === s.attempt && ['countdown', 'running'].includes(phase ?? ''), 'Попытка уже сменилась.');
      this.dispatch({ cmd: 'abort', rev: s.rev });
      return { accepted: true, aborted: true };
    }
    this.dispatch({ cmd: 'finish', rev: s.rev, attempt: rid, seconds: data.resultTime });
    return { accepted: true };
  }
}

// ---------------------------------------------------------------- views for TouchDesigner

const ROUND_KEY: Record<string, string> = {
  pre: 'preliminary',
  '16': 'r16',
  '8': 'quarterfinal',
  '4': 'semifinal',
  bronze: 'bronze',
  '2': 'final',
};

/** Flat key/value rows — exactly the table produced by the reference `integration/state.py`. */
export function tdTable(v: View, consoleURL: string): Record<string, string | number> {
  const m = v.matches.find((x) => x.id === v.current);
  const people = new Map(v.roster.map((p) => [p.id, p]));
  const rows: Record<string, string | number | null | undefined> = {
    state: v.phase,
    revision: v.rev,
    consoleURL,
    round: m ? m.stage : '',
    division: m ? m.g : '',
    matchId: v.current,
    runSessionId: v.attempt,
    startOrder: m ? v.slot + 1 : '',
    winnerId: m ? m.winner : '',
    activeParticipantId: v.activeParticipantId,
    nextParticipantId: v.nextParticipantId,
    overlay: v.overlay,
    // Event finale (console «Финал мероприятия»): '' | winner-male | winner-female | end.
    finale: v.finale ?? '',
    eventMode: v.eventMode,
    racesFinished: v.racesFinished ? 1 : 0,
  };
  // Champions of each division once its final is done (for the winner / end scenes).
  for (const g of engine.GENDERS) {
    const final = v.matches.find((x) => x.g === g && x.stage === '2' && x.done);
    const key = g === 'male' ? 'championMale' : 'championFemale';
    const p = final?.winner ? people.get(final.winner) : undefined;
    const i = final && final.winner ? final.people.indexOf(final.winner) : -1;
    rows[`${key}Id`] = final?.winner ?? '';
    rows[key] = p ? `${p.first} ${p.last}`.trim() : '';
    rows[`${key}TimeMs`] = final && i >= 0 ? final.times[i] : '';
  }
  if (m) {
    m.people.forEach((pid, i) => {
      const prefix = `runner${i + 1}`;
      const p = pid ? people.get(pid) : undefined;
      rows[`${prefix}Id`] = pid;
      rows[prefix] = p ? `${p.first} ${p.last}`.trim() : '';
      rows[`${prefix}TimeMs`] = m.times[i];
    });
  }
  const out: Record<string, string | number> = {};
  for (const [k, val] of Object.entries(rows)) out[k] = val == null ? '' : val;
  return out;
}

const CONTEST_PHASE: Record<string, string> = {
  registration: 'standby',
  draft: 'standby',
  queue: 'standby',
  standby: 'standby',
  ready: 'pair_ready',
  prepare: 'pair_ready',
  countdown: 'attempt_issued',
  running: 'attempt_issued',
  finish: 'attempt_issued',
  first: 'first_result',
  compare: 'awaiting_decision',
  ko: 'awaiting_decision',
  winner: 'pair_result',
  podium: 'division_complete',
  end: 'tournament_complete',
};

/** `contest` block proposed in TD_INTEGRATION.md §3 (read-only, for scene authors). */
export function contestView(v: View) {
  const people = new Map(v.roster.map((p) => [p.id, p]));
  const matchView = (m: (typeof v.matches)[number] | undefined, current: boolean) => {
    if (!m) return null;
    const next = v.matches.find((x) => x.refs.some((r) => r[0] === 'w' && r[1] === m.id));
    return {
      competitionId: m.g,
      gender: m.g,
      round: ROUND_KEY[m.stage],
      stage: m.stage,
      matchId: m.id,
      matchNumber: m.n,
      slots: m.people.map((pid, i) => {
        const p = pid ? people.get(pid) : undefined;
        const issued = current && v.slot === i && ['countdown', 'running', 'finish'].includes(v.phase);
        let status = 'waiting';
        if (m.dns[i]) status = 'dns';
        else if (m.times[i] != null) status = 'finished';
        else if (issued) status = 'issued';
        else if (pid) status = 'ready';
        return {
          startOrder: i + 1,
          participantId: pid,
          firstName: p?.first ?? null,
          lastName: p?.last ?? null,
          runSessionId: issued ? v.attempt : null,
          status,
          resultTime: m.times[i] == null ? null : (m.times[i] as number) / 1000,
        };
      }),
      winnerParticipantId: m.winner,
      winnerNextMatchId: m.done && next ? next.id : null,
      winnerNextRound: m.done && next ? ROUND_KEY[next.stage] : null,
    };
  };
  const current = v.matches.find((x) => x.id === v.current);
  const nextMatch = v.matches.find((x) => x.available && !x.done && x.id !== v.current);
  const podium: unknown[] = [];
  for (const g of engine.GENDERS) {
    const final = v.matches.find((x) => x.g === g && x.stage === '2' && x.done);
    if (!final) continue;
    const add = (place: number, pid: string | null | undefined, m: Match) => {
      if (!pid) return;
      const p = people.get(pid);
      const i = (v.matches.find((x) => x.id === m.id)?.people ?? []).indexOf(pid);
      podium.push({
        competitionId: g,
        gender: g,
        place,
        participantId: pid,
        firstName: p?.first ?? null,
        lastName: p?.last ?? null,
        resultTime: i >= 0 && m.times[i] != null ? (m.times[i] as number) / 1000 : null,
      });
    };
    const fp = v.matches.find((x) => x.id === final.id)!.people;
    add(1, final.winner, final);
    add(2, fp.find((x) => x && x !== final.winner), final);
    const bronze = v.matches.find((x) => x.g === g && x.stage === 'bronze' && x.done);
    if (bronze) add(3, bronze.winner, bronze);
  }
  return {
    tournamentId: v.tournamentId ?? 'event-01',
    title: '1K Knockout',
    format: '1k_knockout',
    revision: v.rev,
    phase: CONTEST_PHASE[v.phase] ?? v.phase,
    consolePhase: v.phase,
    overlay: v.overlay ?? null,
    countdown: v.countdown,
    since: v.since,
    currentMatch: matchView(current, true),
    nextMatch: matchView(nextMatch, false),
    board: v.board,
    boardInterval: v.boardInterval,
    finale: v.finale,
    racesFinished: v.racesFinished,
    podium,
  };
}

/**
 * Preview screens for the console, best first: the current Figma flow (screens/figma, «1K KNOCKOUT | Новый флоу»),
 * then the older reference TD crops as a fallback for screens not exported yet.
 */
export function screensFor(v: View): string[] {
  const m = v.matches.find((x) => x.id === v.current);
  const g = m?.g ?? v.roster[0]?.g ?? 'male';
  const final = m?.stage === '2';
  if (v.overlay === 'grid') return [`figma/grid-${g}`, `grid-${g}`];
  switch (v.phase) {
    case 'standby':
      if (!v.locked) return ['figma/idle', 'title'];
      // Between runners: the pair's bracket with the first runner's time in its cell (Figma B2).
      if (m && v.previous === 'first') return ['figma/idle-grid-result', `figma/grid-${v.board}`, `grid-${v.board}`];
      return [`figma/grid-${v.board}`, `grid-${v.board}`];
    case 'ready':
      return ['figma/vs-announce', 'vs-first'];
    case 'prepare':
      return v.slot ? ['figma/vs-ready-2', 'vs-second'] : ['figma/vs-ready-1', 'vs-first'];
    case 'countdown':
      return ['figma/countdown', 'countdown'];
    case 'running':
      return ['figma/run', v.slot ? 'run-second' : 'run-first'];
    case 'finish':
      return v.slot ? ['finish-second'] : ['finish-first'];
    case 'first':
      return ['figma/result-1', 'vs-second'];
    case 'compare':
      return ['figma/compare', 'compare'];
    case 'ko':
      return ['figma/ko', 'ko'];
    case 'winner':
      return final ? [`podium-${g}`] : ['figma/pair-winner', 'winner'];
    case 'podium':
      return [`podium-${g}`];
    case 'end':
      return ['figma/end', 'champions'];
    case 'queue':
      return [`figma/grid-${g}`, `grid-${g}`];
    default:
      return ['figma/idle', 'title'];
  }
}

/** First candidate name (kept for callers/tests that only need the label). */
export function screenFor(v: View): string {
  return screensFor(v)[0];
}

const STAGE_LABEL: Record<string, string> = {
  pre: 'Предварительный',
  '16': '1/8 финала',
  '8': '1/4 финала',
  '4': 'Полуфинал',
  bronze: 'За 3 место',
  '2': 'Финал',
};

/**
 * Public running order for the audience leaderboard: the pairs of the current stage in queue order
 * (М/Ж alternating). Names only — no phones or ids beyond what the screen needs.
 */
export function orderView(v: View) {
  const people = new Map(v.roster.map((p) => [p.id, p]));
  const unfinished = v.matches.find((m) => !m.done);
  const stage = unfinished?.stage ?? null;
  const nextId = v.matches.find((m) => m.available && !m.done && m.id !== v.current)?.id ?? null;
  const pairs = stage
    ? v.matches
        .filter((m) => m.stage === stage)
        .map((m, k) => ({
          order: k + 1,
          gender: m.g,
          stage: m.stage,
          stageLabel: STAGE_LABEL[m.stage] ?? m.stage,
          matchNumber: m.n,
          runners: m.people.map((pid) => {
            const p = pid ? people.get(pid) : undefined;
            return p ? { firstName: p.first, lastName: p.last } : null;
          }),
          status: m.done ? 'done' : m.id === v.current ? 'current' : m.id === nextId ? 'next' : 'waiting',
          winnerIndex: m.done && m.winner ? m.people.indexOf(m.winner) : null,
        }))
    : [];
  return {
    revision: v.rev,
    locked: v.locked,
    /** Brief 14.12: once every race is done the queue disappears; 'end' = event-end idle on all screens. */
    racesFinished: v.racesFinished,
    finale: v.finale,
    eventMode: v.eventMode,
    stage,
    stageLabel: stage ? STAGE_LABEL[stage] ?? stage : null,
    pairs: v.locked ? pairs : [],
  };
}

const STAGE_SCREEN: Record<string, string> = {
  '16': '1/8 финала',
  '8': '1/4 финала',
  '4': '1/2 финала',
  '2': 'Финал',
};
const STAGE_SHORT: Record<string, string> = { '16': '1/8', '8': '1/4', '4': '1/2', '2': 'Финал' };
const GENDER_SCREEN: Record<engine.Gender, string> = { female: 'Женщины', male: 'Мужчины' };

/**
 * Public bracket for the big immersive screen (`/leaderboard/screen`, Figma «Бриф Олег» C2/C3):
 * both divisions with names and m:ss times only (no phones), the pair running now and the next one,
 * the division to show (`board`) and the subtitle line. Preliminaries and the bronze match are not drawn.
 */
export function bracketView(v: View, nowMs = Date.now()) {
  const people = new Map(v.roster.map((p) => [p.id, p]));
  const current = v.matches.find((m) => m.id === v.current) ?? null;
  const queue = v.matches.filter((m) => m.available && !m.done && m.id !== v.current);
  // A finished pair is never «Сейчас»: also not in Idle switched on after it (phase 'standby', pair already done).
  const inPair = Boolean(current) && !current?.done && !['winner', 'podium', 'end', 'queue'].includes(v.phase);
  /** The next race of the shared М/Ж queue (the same pair the widget shows as «Далее» / «Следующая пара»). */
  const upcoming = queue[0] ?? null;

  // Which division to show: TD's own alternation in Idle, the running pair's division during a pair,
  // otherwise the screen alternates by itself every boardInterval seconds.
  let board: engine.Gender = v.board;
  if (v.phase !== 'standby') {
    if (inPair && current) board = current.g;
    else if (v.boardInterval) board = engine.GENDERS[Math.floor(nowMs / 1000 / v.boardInterval) % 2];
  }

  const fmt = (ms: number | null) => (ms == null ? null : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`);

  const divisions = engine.GENDERS.map((g) => {
    const mine = v.matches.filter((m) => m.g === g && m.stage in STAGE_SCREEN);
    if (!mine.length) return null;
    // This division's next pair in the shared М/Ж queue (for the subtitle «пара N из 8»).
    const next = queue.find((m) => m.g === g) ?? null;
    // «Далее» marks only the very next race of the shared queue, so it is drawn on one board only:
    // the division where that race really runs (races alternate Ж → М → Ж → М).
    const marked = upcoming?.g === g ? upcoming : null;
    const stages = ['16', '8', '4', '2']
      .map((st) => ({
        stage: st,
        label: STAGE_SCREEN[st],
        matches: mine
          .filter((m) => m.stage === st)
          .sort((a, b) => a.n - b.n)
          .map((m) => ({
            id: m.id,
            number: m.n,
            done: m.done,
            status: inPair && m.id === current?.id ? 'current' : m.id === marked?.id ? 'next' : m.done ? 'done' : 'waiting',
            winnerIndex: m.done && m.winner ? m.people.indexOf(m.winner) : null,
            runners: m.people.map((pid, i) => {
              const p = pid ? people.get(pid) : undefined;
              return {
                firstName: p?.first ?? null,
                lastName: p?.last ?? null,
                time: m.dns[i] ? 'н/я' : fmt(m.times[i]),
              };
            }),
          })),
      }))
      .filter((s) => s.matches.length);

    // Subtitle: «Сетка зафиксирована / старт 1/8 финала» → «1/8 финала / Мужчины / пара 3 из 8» → «Финал завершён».
    const open = mine.find((m) => !m.done);
    const final = mine.find((m) => m.stage === '2');
    let subtitle: string;
    let champion: { firstName: string; lastName: string } | null = null;
    if (!v.matches.some((m) => m.done) && !inPair) {
      subtitle = `Сетка зафиксирована / старт ${STAGE_SCREEN[mine[0].stage] ?? ''}`.trim();
    } else if (!open) {
      const p = final?.winner ? people.get(final.winner) : undefined;
      if (p) champion = { firstName: p.first, lastName: p.last };
      subtitle = p ? `${GENDER_SCREEN[g]} / победитель — ${p.first} ${p.last}` : `${GENDER_SCREEN[g]} / финал завершён`;
    } else {
      const inStage = mine.filter((m) => m.stage === open.stage);
      const focus =
        (inPair && current?.g === g && current.stage === open.stage ? current : null) ??
        (next?.stage === open.stage ? next : null) ??
        open;
      subtitle =
        inStage.length > 1
          ? `${STAGE_SCREEN[open.stage]} / ${GENDER_SCREEN[g]} / пара ${focus.n} из ${inStage.length}`
          : `${STAGE_SCREEN[open.stage]} / ${GENDER_SCREEN[g]}`;
    }
    return { gender: g, label: GENDER_SCREEN[g], subtitle, champion, stages };
  }).filter((d): d is NonNullable<typeof d> => d !== null);

  if (!divisions.some((d) => d.gender === board) && divisions.length) board = divisions[0].gender;

  // End-of-event scenes switched from the console (`finale`, console thread contract). Older states have none.
  const ext = v as View & { finale?: 'winner-male' | 'winner-female' | 'end' | null; racesFinished?: boolean };
  const allDone = ext.racesFinished ?? (v.matches.length > 0 && v.matches.every((m) => m.done));
  const scene = v.locked ? ext.finale ?? null : null;
  if (scene === 'winner-male') board = 'male';
  if (scene === 'winner-female') board = 'female';

  const name = (pid: string | null | undefined) => {
    const p = pid ? people.get(pid) : undefined;
    return p ? { firstName: p.first, lastName: p.last } : null;
  };
  const queueLine = (m: (typeof v.matches)[number] | null | undefined) =>
    m ? { gender: m.g, label: `${GENDER_SCREEN[m.g]} / ${STAGE_SHORT[m.stage] ?? m.stage} / пара ${m.n}`, runners: m.people.map(name) } : null;

  // Queue widget (Figma «Виджет | Сейчас бежит»), on screen for the whole race part of the event:
  // the called pair while it runs and until the operator closes it («Сейчас бежит»), otherwise the next pair
  // of the shared М/Ж queue («Далее»). Switched off once every race is over (Figma note) and during the finale scenes.
  const pairWidget = (m: (typeof v.matches)[number], mode: 'now' | 'next', after: (typeof v.matches)[number] | undefined) => {
    const female = m.g === 'female';
    const running = mode === 'now';
    return {
      mode,
      gender: m.g,
      label: queueLine(m)!.label,
      done: m.done,
      runners: m.people.map((pid, i) => {
        let state: 'waiting' | 'start' | 'running' | 'finished' | 'dns' = 'waiting';
        if (m.dns[i]) state = 'dns';
        else if (m.times[i] != null) state = 'finished';
        else if (running && v.slot === i && v.phase === 'countdown') state = 'start';
        else if (running && v.slot === i && (v.phase === 'running' || v.phase === 'finish')) state = 'running';
        const place = i === 0 ? (female ? 'первой' : 'первым') : female ? 'второй' : 'вторым';
        const caption = {
          waiting: i === 0 || !running ? `Стартует ${place}` : `Бежит ${place}`,
          start: 'На старте',
          running: 'Бежит сейчас',
          finished: `${female ? 'Финишировала' : 'Финишировал'} ${place}`,
          dns: female ? 'Не вышла на старт' : 'Не вышел на старт',
        }[state];
        return {
          ...(name(pid) ?? { firstName: null, lastName: null }),
          state,
          caption: m.done && m.winner === pid ? (female ? 'Победила в паре' : 'Победил в паре') : caption,
          time: fmt(m.times[i]),
          winner: m.done && m.winner === pid,
        };
      }),
      next: queueLine(after),
    };
  };
  let live = null;
  if (v.locked && !allDone && !scene) {
    if (current && v.phase !== 'standby' && (inPair || v.phase === 'winner')) live = pairWidget(current, 'now', queue[0]);
    else if (queue[0]) live = pairWidget(queue[0], 'next', queue[1]);
  }

  // Champion card for the winner scenes and the end idle.
  const champions = engine.GENDERS.map((g) => {
    const final = v.matches.find((m) => m.g === g && m.stage === '2' && m.done);
    if (!final?.winner) return null;
    const i = final.people.indexOf(final.winner);
    const other = final.people.find((x, k) => k !== i && x) ?? null;
    return {
      gender: g,
      label: GENDER_SCREEN[g],
      winner: { ...name(final.winner)!, time: fmt(final.times[i]) },
      second: other ? { ...name(other)!, time: fmt(final.times[final.people.indexOf(other)]) } : null,
    };
  }).filter((c): c is NonNullable<typeof c> => c !== null);

  return {
    revision: v.rev,
    locked: v.locked,
    phase: v.phase,
    board,
    boardInterval: v.boardInterval,
    scene,
    racesFinished: allDone,
    live,
    champions,
    divisions: v.locked ? divisions : [],
  };
}
