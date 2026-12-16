import { useEffect, useState } from 'react';

/** Public bracket from the 1K Knockout console (`GET /knockout/api/bracket`). Names and m:ss times only. */
export type BracketRunner = { firstName: string | null; lastName: string | null; time: string | null };
export type BracketMatch = {
  id: string;
  number: number;
  done: boolean;
  status: 'current' | 'next' | 'done' | 'waiting';
  winnerIndex: number | null;
  runners: BracketRunner[];
};
export type BracketStage = { stage: '16' | '8' | '4' | '2'; label: string; matches: BracketMatch[] };
export type Gender = 'female' | 'male';
export type BracketDivision = {
  gender: Gender;
  label: string;
  subtitle: string;
  champion: { firstName: string; lastName: string } | null;
  stages: BracketStage[];
};
export type Person = { firstName: string | null; lastName: string | null };
export type QueueLine = { gender: Gender; label: string; runners: (Person | null)[] };
export type LiveRunner = Person & {
  state: 'waiting' | 'start' | 'running' | 'finished' | 'dns';
  caption: string;
  time: string | null;
  winner: boolean;
};
/** Queue widget: the pair running now (`now`) or, between pairs, the next one (`next`); off once the races are over. */
export type LivePair = { mode?: 'now' | 'next'; gender: Gender; label: string; done: boolean; runners: LiveRunner[]; next: QueueLine | null };
export type Champion = {
  gender: Gender;
  label: string;
  winner: Person & { time: string | null };
  second: (Person & { time: string | null }) | null;
};
/** End-of-event scenes switched from the console. */
export type Scene = 'winner-male' | 'winner-female' | 'end' | null;
export type Bracket = {
  revision: number;
  locked: boolean;
  phase: string;
  board: Gender;
  boardInterval: number;
  scene?: Scene;
  racesFinished?: boolean;
  live?: LivePair | null;
  champions?: Champion[];
  divisions: BracketDivision[];
};

const BRACKET_URL = '/knockout/api/bracket';

/** Polls the bracket. Keeps the last good snapshot while the console is unreachable (the screen never blanks). */
export function useKnockoutBracket(pollMs = 2000, enabled = true): Bracket | null {
  const [data, setData] = useState<Bracket | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(BRACKET_URL, { cache: 'no-store' });
        if (!r.ok) return;
        const v = (await r.json()) as Bracket;
        if (alive) setData(v);
      } catch {
        /* console offline: keep the last snapshot */
      }
    };
    void load();
    const t = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pollMs, enabled]);
  return data;
}

// ---------------------------------------------------------------- demo (?demo=1): the two Figma states C2 / C3

const WOMEN = [
  'КОВАЛЕВА', 'ОРЛОВА', 'ПЕТРОВА', 'СМИРНОВА', 'ВОЛКОВА', 'СОКОЛОВА', 'МОРОЗОВА', 'ЛЕБЕДЕВА',
  'НОВИКОВА', 'ЕГОРОВА', 'ПАВЛОВА', 'СЕМЕНОВА', 'АНДРЕЕВА', 'ФЕДОРОВА', 'КУЗНЕЦОВА', 'АЛЕКСАНДРОВА',
];
const MEN = [
  'ИВАНОВ', 'ПЕТРОВ', 'СМИРНОВ', 'КОЗЛОВ', 'ВОЛКОВ', 'СОКОЛОВ', 'МОРОЗОВ', 'ЛЕБЕДЕВ',
  'НОВИКОВ', 'ЕГОРОВ', 'ПАВЛОВ', 'СЕМЕНОВ', 'ОРЛОВ', 'АНДРЕЕВ', 'ФЕДОРОВ', 'АЛЕКСАНДРОВ',
];

const DEMO_FIRST = ['Анна', 'Елена', 'Ирина', 'Мария', 'Ольга', 'Светлана', 'Татьяна', 'Дарья'];
const runner = (lastName: string | null, time: string | null = null): BracketRunner => ({
  firstName: lastName ? DEMO_FIRST[lastName.length % DEMO_FIRST.length] : null,
  lastName,
  time,
});
const empty = (): BracketRunner[] => [runner(null), runner(null)];

function demoDivision(gender: Gender, mode: 'fixed' | 'progress' | 'live' | 'final' | 'final-live'): BracketDivision {
  const names = gender === 'female' ? WOMEN : MEN;
  const r16: BracketMatch[] = Array.from({ length: 8 }, (_, i) => ({
    id: `${gender}-16-${i + 1}`,
    number: i + 1,
    done: false,
    status: 'waiting',
    winnerIndex: null,
    runners: [runner(names[2 * i]), runner(names[2 * i + 1])],
  }));
  const later = (stage: '8' | '4' | '2', count: number): BracketMatch[] =>
    Array.from({ length: count }, (_, i) => ({
      id: `${gender}-${stage}-${i + 1}`,
      number: i + 1,
      done: false,
      status: 'waiting',
      winnerIndex: null,
      runners: empty(),
    }));
  const r8 = later('8', 4);
  const r4 = later('4', 2);
  const r2 = later('2', 1);
  let subtitle = 'Сетка зафиксирована / старт 1/8 финала';
  let champion: BracketDivision['champion'] = null;
  if (mode === 'fixed') {
    r16[0].status = 'next';
  } else if (mode === 'progress' || mode === 'live') {
    Object.assign(r16[0], { done: true, status: 'done', winnerIndex: 0 });
    r16[0].runners = [runner(names[0], '4:21'), runner(names[1], '4:35')];
    Object.assign(r16[1], { done: true, status: 'done', winnerIndex: 1 });
    r16[1].runners = [runner(names[2], '4:18'), runner(names[3], '4:12')];
    r8[0].runners = [runner(names[0]), runner(names[3])];
    if (mode === 'live') {
      r16[2].status = 'current';
      r16[2].runners = [runner(names[4], '4:21'), runner(names[5])];
      r16[3].status = 'next';
    } else {
      r16[2].status = 'next';
    }
    subtitle = `1/8 финала / ${gender === 'female' ? 'Женщины' : 'Мужчины'} / пара 3 из 8`;
  } else {
    const times = ['4:02', '4:11', '3:58', '4:20', '4:05', '4:15', '4:09', '4:01'];
    r16.forEach((m, i) => {
      Object.assign(m, { done: true, status: 'done', winnerIndex: 0 });
      // Pair 6: the second runner did not start → «DNF».
      m.runners = [runner(names[2 * i], times[i]), runner(names[2 * i + 1], i === 5 ? 'н/я' : '4:30')];
    });
    r8.forEach((m, i) => {
      Object.assign(m, { done: true, status: 'done', winnerIndex: 0 });
      m.runners = [runner(names[4 * i], '4:00'), runner(names[4 * i + 2], '4:06')];
    });
    r4.forEach((m, i) => {
      Object.assign(m, { done: true, status: 'done', winnerIndex: 0 });
      m.runners = [runner(names[8 * i], '3:57'), runner(names[8 * i + 4], '4:03')];
    });
    if (mode === 'final-live') {
      Object.assign(r2[0], { status: 'current' });
      r2[0].runners = [{ ...full(gender, 0, names[0]), time: '4:20' }, { ...full(gender, 1, names[8]), time: null }];
      return {
        gender,
        label: gender === 'female' ? 'Женщины' : 'Мужчины',
        subtitle: `Финал / ${gender === 'female' ? 'Женщины' : 'Мужчины'}`,
        champion: null,
        stages: [
          { stage: '16', label: '1/8 финала', matches: r16 },
          { stage: '8', label: '1/4 финала', matches: r8 },
          { stage: '4', label: '1/2 финала', matches: r4 },
          { stage: '2', label: 'Финал', matches: r2 },
        ],
      };
    }
    Object.assign(r2[0], { done: true, status: 'done', winnerIndex: 0 });
    r2[0].runners = [{ ...full(gender, 0, names[0]), time: '3:54' }, { ...full(gender, 1, names[8]), time: '3:59' }];
    champion = { firstName: FIRST[gender][0], lastName: names[0] };
    subtitle = `${gender === 'female' ? 'Женщины' : 'Мужчины'} / победитель — ${FIRST[gender][0]} ${names[0]}`;
  }
  return {
    gender,
    label: gender === 'female' ? 'Женщины' : 'Мужчины',
    subtitle,
    champion,
    stages: [
      { stage: '16', label: '1/8 финала', matches: r16 },
      { stage: '8', label: '1/4 финала', matches: r8 },
      { stage: '4', label: '1/2 финала', matches: r4 },
      { stage: '2', label: 'Финал', matches: r2 },
    ],
  };
}

const FIRST: Record<Gender, string[]> = {
  female: ['Елена', 'Мария', 'Анна', 'Ольга'],
  male: ['Игорь', 'Дмитрий', 'Алексей', 'Павел'],
};
const full = (g: Gender, k: number, last: string): Person => ({ firstName: FIRST[g][k % 4], lastName: last });

/**
 * Demo data (no console): `1` Figma C2/C3, `live` pair 3 on the treadmill with the «Сейчас бежит» widget,
 * `next` between pairs (widget shows the next pair), `final` all races over, `winner-male` / `winner-female` / `end` the finale scenes, `idle` the logo only.
 */
export function demoBracket(kind: string, board: Gender): Bracket {
  if (kind === 'idle') return { revision: 0, locked: false, phase: 'draft', board, boardInterval: 10, divisions: [] };
  const finalLive = kind === 'final-live';
  const over = kind === 'final' || kind === 'end' || kind.startsWith('winner');
  const between = kind === 'next';
  const isLive = kind === 'live' || finalLive;
  const scene: Scene = kind === 'end' || kind === 'winner-male' || kind === 'winner-female' ? kind : null;
  const champions: Champion[] = (['female', 'male'] as Gender[]).map((g) => {
    const n = g === 'female' ? WOMEN : MEN;
    return {
      gender: g,
      label: g === 'female' ? 'Женщины' : 'Мужчины',
      winner: { ...full(g, 0, n[0]), time: '3:54' },
      second: { ...full(g, 1, n[8]), time: '3:59' },
    };
  });
  const data: Bracket = {
    revision: 1,
    locked: true,
    phase: isLive ? 'running' : 'standby',
    board: scene === 'winner-male' ? 'male' : scene === 'winner-female' ? 'female' : board,
    boardInterval: 10,
    scene,
    racesFinished: over,
    champions: over ? champions : [],
    live: between
      ? {
          mode: 'next',
          gender: board,
          label: `${board === 'female' ? 'Женщины' : 'Мужчины'} / 1/8 / пара 3`,
          done: false,
          runners: [0, 1].map((k) => ({
            ...full(board, k, (board === 'female' ? WOMEN : MEN)[4 + k]),
            state: 'waiting' as const,
            caption: `Стартует ${k === 0 ? (board === 'female' ? 'первой' : 'первым') : board === 'female' ? 'второй' : 'вторым'}`,
            time: null,
            winner: false,
          })),
          next: {
            gender: board === 'female' ? 'male' : 'female',
            label: `${board === 'female' ? 'Мужчины' : 'Женщины'} / 1/8 / пара 3`,
            runners: [full(board === 'female' ? 'male' : 'female', 0, (board === 'female' ? MEN : WOMEN)[4]), full(board === 'female' ? 'male' : 'female', 1, (board === 'female' ? MEN : WOMEN)[5])],
          },
        }
      : isLive
      ? {
          mode: 'now',
          gender: board,
          label: `${board === 'female' ? 'Женщины' : 'Мужчины'} / ${finalLive ? 'финал' : '1/8 / пара 3'}`,
          done: false,
          runners: [
            { ...full(board, 0, (board === 'female' ? WOMEN : MEN)[finalLive ? 0 : 4]), state: 'finished', caption: board === 'female' ? 'Финишировала первой' : 'Финишировал первым', time: finalLive ? '4:20' : '4:21', winner: false },
            { ...full(board, 1, (board === 'female' ? WOMEN : MEN)[finalLive ? 8 : 5]), state: 'running', caption: 'Бежит сейчас', time: null, winner: false },
          ],
          next: finalLive ? null : {
            gender: board === 'female' ? 'male' : 'female',
            label: `${board === 'female' ? 'Мужчины' : 'Женщины'} / 1/8 / пара 3`,
            runners: [full(board === 'female' ? 'male' : 'female', 0, (board === 'female' ? MEN : WOMEN)[4]), full(board === 'female' ? 'male' : 'female', 1, (board === 'female' ? MEN : WOMEN)[5])],
          },
        }
      : null,
    divisions: [
      demoDivision('female', finalLive ? 'final-live' : over ? 'final' : isLive ? 'live' : between ? 'progress' : 'fixed'),
      demoDivision('male', finalLive ? 'final-live' : over ? 'final' : isLive ? 'live' : 'progress'),
    ],
  };
  // Next race: the other division while a 1/8 pair runs, the shown pair between pairs, Ж1 before the start.
  const nextRace: Gender | null = finalLive || over ? null : isLive ? (board === 'female' ? 'male' : 'female') : between ? board : 'female';
  return markNextRace(data, nextRace);
}

/**
 * Like the console: «Далее» marks only the next race of the shared Ж/М queue, so it is drawn on one board only.
 * While a pair runs the other division's board shows no running pair, its pair 3 is the next race instead.
 */
function markNextRace(b: Bracket, nextGender: Gender | null): Bracket {
  for (const d of b.divisions) {
    const marked = d.gender === nextGender;
    for (const s of d.stages)
      for (const m of s.matches) {
        if (m.status === 'next' && !marked) m.status = 'waiting';
        if (m.status === 'current' && d.gender !== b.live?.gender) m.status = marked ? 'next' : 'waiting';
      }
  }
  return b;
}
