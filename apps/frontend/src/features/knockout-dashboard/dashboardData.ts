import { useEffect, useState } from 'react';
import type { Bracket, BracketDivision, BracketMatch, Gender } from '../big-screen/bracketData';
import type { KnockoutOrder, KnockoutOrderPair } from '../leaderboard/KnockoutOrderBoard';

/**
 * Data for the 1K Knockout dashboard (iPad `/leaderboard/knockout` and the public web page `/knockout`).
 * Both read the same two public endpoints of the console: the bracket (names, m:ss times, phase, eventMode)
 * and the running order of the current stage (М/Ж alternating queue).
 */
export type EventMode = 'live' | 'final';

export type DashboardSources = {
  /** Default `/knockout/api/bracket` (store LAN); the public site passes `/api/remote/knockout/bracket`. */
  bracketUrl: string;
  /** Default `/knockout/api/order`. */
  orderUrl: string;
};

export const LOCAL_SOURCES: DashboardSources = {
  bracketUrl: '/knockout/api/bracket',
  orderUrl: '/knockout/api/order',
};

/** Console fields newer than the base bracket type (console / big-screen contracts, all optional). */
export type DashboardBracket = Bracket & { eventMode?: 'live' | 'final'; racesFinished?: boolean };

export type DashboardData = { bracket: DashboardBracket | null; order: KnockoutOrder | null };

async function getJson<T>(url: string): Promise<T | null> {
  try {
    const r = await fetch(url, { cache: 'no-store' });
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
}

/** Polls bracket + order together. Keeps the last good snapshot when the console is unreachable. */
export function useKnockoutDashboard(sources: DashboardSources, pollMs = 2500, enabled = true): DashboardData {
  const [data, setData] = useState<DashboardData>({ bracket: null, order: null });
  const { bracketUrl, orderUrl } = sources;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = async () => {
      const [bracket, order] = await Promise.all([getJson<DashboardBracket>(bracketUrl), getJson<KnockoutOrder>(orderUrl)]);
      if (!alive) return;
      setData((prev) => ({ bracket: bracket ?? prev.bracket, order: order ?? prev.order }));
    };
    void load();
    const t = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [bracketUrl, orderUrl, pollMs, enabled]);
  return data;
}

/**
 * Which dashboard to show. Order of precedence:
 *   1. `?mode=final|live` in the URL (manual override for setup and rehearsal);
 *   2. `eventMode` from the console (`GET /knockout/api/order`, button «Idle завершения ивента»,
 *      command `{cmd:'finale', scene:'end'}`); the bracket endpoint may carry it too;
 *   3. fallback for consoles without `eventMode`: the tournament is over (`phase === 'end'`).
 */
export function resolveEventMode(bracket: DashboardBracket | null, order: KnockoutOrder | null, override: string | null): EventMode {
  if (override === 'final' || override === 'live') return override;
  const fromConsole = order?.eventMode ?? bracket?.eventMode;
  if (fromConsole === 'final' || fromConsole === 'live') return fromConsole;
  return bracket?.phase === 'end' ? 'final' : 'live';
}

// ---------------------------------------------------------------- derived view model

export const STAGES = ['16', '8', '4', '2'] as const;
export type StageCode = (typeof STAGES)[number];
export const STAGE_SHORT: Record<StageCode, string> = { '16': '1/8', '8': '1/4', '4': '1/2', '2': 'Финал' };

export type Runner = { firstName: string | null; lastName: string | null; time: string | null };

/** The pair on the treadmill now (or between its two runners). */
export type LivePair = {
  gender: Gender;
  stage: StageCode;
  number: number;
  runners: Runner[];
  /** Index of the runner on the track / about to start, null when both have finished. */
  activeIndex: number | null;
  winnerIndex: number | null;
};

export function findLivePair(bracket: Bracket | null): LivePair | null {
  if (!bracket) return null;
  for (const d of bracket.divisions) {
    for (const s of d.stages) {
      const m = s.matches.find((x) => x.status === 'current');
      if (m) {
        const firstOpen = m.runners.findIndex((r) => !r.time);
        return {
          gender: d.gender,
          stage: s.stage,
          number: m.number,
          runners: m.runners,
          activeIndex: firstOpen >= 0 ? firstOpen : null,
          winnerIndex: m.winnerIndex,
        };
      }
    }
  }
  return null;
}

/** Stage of the tournament: the first stage that still has unfinished pairs; all done → final. */
export function currentStage(bracket: Bracket | null, order: KnockoutOrder | null): StageCode | null {
  const fromOrder = order?.stage;
  if (fromOrder && (STAGES as readonly string[]).includes(fromOrder)) return fromOrder as StageCode;
  if (!bracket?.divisions.length) return null;
  for (const st of STAGES) {
    const open = bracket.divisions.some((d) => d.stages.some((s) => s.stage === st && s.matches.some((m) => !m.done)));
    if (open) return st;
  }
  return '2';
}

/** All races are over: the widget «Сейчас бежит» and the queue are no longer needed. */
export function racesFinished(bracket: DashboardBracket | null, order: KnockoutOrder | null): boolean {
  const flag = order?.racesFinished ?? bracket?.racesFinished;
  if (typeof flag === 'boolean') return flag;
  return Boolean(bracket?.divisions.length) && bracket!.divisions.every((d) => d.stages.every((s) => s.matches.every((m) => m.done)));
}

/** Match of the bracket for an order row (order rows carry no times; the bracket does). */
export function matchForPair(bracket: Bracket | null, p: KnockoutOrderPair): BracketMatch | null {
  const d = bracket?.divisions.find((x) => x.gender === p.gender);
  const s = d?.stages.find((x) => x.stage === p.stage);
  return s?.matches.find((m) => m.number === p.matchNumber) ?? null;
}

// ---------------------------------------------------------------- demo (?demo=1 | ?demo=final)

const WOMEN = ['Ковалева', 'Орлова', 'Петрова', 'Смирнова', 'Волкова', 'Соколова', 'Морозова', 'Лебедева', 'Новикова', 'Егорова', 'Павлова', 'Семенова', 'Андреева', 'Федорова', 'Кузнецова', 'Александрова'];
const MEN = ['Иванов', 'Петров', 'Смирнов', 'Козлов', 'Волков', 'Соколов', 'Морозов', 'Лебедев', 'Новиков', 'Егоров', 'Павлов', 'Семенов', 'Орлов', 'Андреев', 'Федоров', 'Александров'];
const FIRST_F = ['Анна', 'Ольга', 'Ирина', 'Мария', 'Елена', 'Мария', 'Дарья', 'Алина', 'Юлия', 'Ксения', 'Вера', 'Нина', 'Софья', 'Ева', 'Полина', 'Яна'];
const FIRST_M = ['Иван', 'Пётр', 'Сергей', 'Олег', 'Игорь', 'Дмитрий', 'Павел', 'Артём', 'Максим', 'Роман', 'Глеб', 'Илья', 'Лев', 'Марк', 'Егор', 'Кирилл'];

/** Demo division: `progress` — 1/8 pairs 1–2 done, pair 3 next; `final` — everything done, champion = runner 1. */
function demoDivision(gender: Gender, mode: 'progress' | 'final'): BracketDivision {
  const last = (gender === 'female' ? WOMEN : MEN).map((x) => x.toUpperCase());
  const first = gender === 'female' ? FIRST_F : FIRST_M;
  const who = (k: number, time: string | null = null) => ({ firstName: first[k], lastName: last[k], time });
  const empty = () => [{ firstName: null, lastName: null, time: null }, { firstName: null, lastName: null, time: null }];
  const match = (st: string, n: number, runners: BracketMatch['runners']): BracketMatch => ({
    id: `${gender}-${st}-${n}`,
    number: n,
    done: false,
    status: 'waiting',
    winnerIndex: null,
    runners,
  });
  const done = (m: BracketMatch, w: number) => Object.assign(m, { done: true, status: 'done', winnerIndex: w });
  const r16 = Array.from({ length: 8 }, (_, i) => match('16', i + 1, [who(2 * i), who(2 * i + 1)]));
  const r8 = Array.from({ length: 4 }, (_, i) => match('8', i + 1, empty()));
  const r4 = Array.from({ length: 2 }, (_, i) => match('4', i + 1, empty()));
  const r2 = [match('2', 1, empty())];
  let champion: BracketDivision['champion'] = null;
  if (mode === 'progress') {
    done(r16[0], 0).runners = [who(0, '4:21'), who(1, '4:35')];
    done(r16[1], 1).runners = [who(2, '4:18'), who(3, '4:12')];
    r8[0].runners = [who(0), who(3)];
    r16[2].status = 'next';
  } else {
    const times = ['4:02', '4:11', '3:58', '4:20', '4:05', '4:15', '4:09', '4:01'];
    r16.forEach((m, i) => (done(m, 0).runners = [who(2 * i, times[i]), who(2 * i + 1, '4:30')]));
    r8.forEach((m, i) => (done(m, 0).runners = [who(4 * i, '4:00'), who(4 * i + 2, '4:06')]));
    r4.forEach((m, i) => (done(m, 0).runners = [who(8 * i, '3:57'), who(8 * i + 4, '4:03')]));
    done(r2[0], 0).runners = [who(0, '3:54'), who(8, '3:59')];
    champion = { firstName: first[0], lastName: last[0] };
  }
  return {
    gender,
    label: gender === 'female' ? 'Женщины' : 'Мужчины',
    subtitle: '',
    champion,
    stages: [
      { stage: '16', label: '1/8 финала', matches: r16 },
      { stage: '8', label: '1/4 финала', matches: r8 },
      { stage: '4', label: '1/2 финала', matches: r4 },
      { stage: '2', label: 'Финал', matches: r2 },
    ],
  };
}

/** `?demo=1` — Figma «Айпад до определения победителя»: women pair 3 on the track, first runner finished 4:21. */
export function demoDashboard(kind: string): DashboardData {
  if (kind === 'final') {
    const divisions = (['female', 'male'] as Gender[]).map((g) => demoDivision(g, 'final'));
    return {
      bracket: { revision: 1, locked: true, phase: 'end', board: 'male', boardInterval: 10, eventMode: 'final', divisions },
      order: { revision: 1, locked: true, stage: null, stageLabel: null, pairs: [], eventMode: 'final', racesFinished: true },
    };
  }
  const divisions = (['female', 'male'] as Gender[]).map((g) => demoDivision(g, 'progress'));
  const [female, male] = divisions;
  const f16 = female.stages[0].matches;
  f16[2].status = 'current';
  f16[2].runners[0].time = '4:21';
  f16[3].status = 'next';
  // Women bracket of the Figma mock: pair 1 Ковалева wins 4:14, pair 2 Смирнова wins 4:26.
  f16[0].runners[0].time = '4:14';
  f16[0].runners[1].time = '4:31';
  f16[1].runners[0].time = '4:44';
  f16[1].runners[1].time = '4:26';
  const pairs: KnockoutOrderPair[] = [];
  for (let n = 1; n <= 8; n++) {
    for (const d of [female, male]) {
      const m = d.stages[0].matches[n - 1];
      pairs.push({
        order: pairs.length + 1,
        gender: d.gender,
        stage: '16',
        stageLabel: '1/8 финала',
        matchNumber: n,
        runners: m.runners.map((r) => (r.lastName ? { firstName: r.firstName ?? '', lastName: r.lastName } : null)),
        status: m.done ? 'done' : m.status === 'current' ? 'current' : d.gender === 'male' && n === 3 ? 'next' : 'waiting',
        winnerIndex: m.winnerIndex,
      });
    }
  }
  return {
    bracket: { revision: 1, locked: true, phase: 'running', board: 'female', boardInterval: 10, eventMode: 'live', divisions },
    order: { revision: 1, locked: true, stage: '16', stageLabel: '1/8 финала', pairs, eventMode: 'live', racesFinished: false },
  };
}
