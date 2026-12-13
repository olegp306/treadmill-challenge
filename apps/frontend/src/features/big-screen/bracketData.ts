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
export type Bracket = {
  revision: number;
  locked: boolean;
  phase: string;
  board: Gender;
  boardInterval: number;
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
        if (alive) setData((prev) => (prev && prev.revision === v.revision && prev.board === v.board ? prev : v));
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

const runner = (lastName: string | null, time: string | null = null): BracketRunner => ({
  firstName: lastName ? 'Имя' : null,
  lastName,
  time,
});
const empty = (): BracketRunner[] => [runner(null), runner(null)];

function demoDivision(gender: Gender, mode: 'fixed' | 'progress' | 'final'): BracketDivision {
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
  } else if (mode === 'progress') {
    Object.assign(r16[0], { done: true, status: 'done', winnerIndex: 0 });
    r16[0].runners = [runner(names[0], '4:21'), runner(names[1], '4:35')];
    Object.assign(r16[1], { done: true, status: 'done', winnerIndex: 1 });
    r16[1].runners = [runner(names[2], '4:18'), runner(names[3], '4:12')];
    r8[0].runners = [runner(names[0]), runner(names[3])];
    r16[2].status = 'next';
    subtitle = `1/8 финала / ${gender === 'female' ? 'Женщины' : 'Мужчины'} / пара 3 из 8`;
  } else {
    const times = ['4:02', '4:11', '3:58', '4:20', '4:05', '4:15', '4:09', '4:01'];
    r16.forEach((m, i) => {
      Object.assign(m, { done: true, status: 'done', winnerIndex: 0 });
      m.runners = [runner(names[2 * i], times[i]), runner(names[2 * i + 1], '4:30')];
    });
    r8.forEach((m, i) => {
      Object.assign(m, { done: true, status: 'done', winnerIndex: 0 });
      m.runners = [runner(names[4 * i], '4:00'), runner(names[4 * i + 2], '4:06')];
    });
    r4.forEach((m, i) => {
      Object.assign(m, { done: true, status: 'done', winnerIndex: 0 });
      m.runners = [runner(names[8 * i], '3:57'), runner(names[8 * i + 4], '4:03')];
    });
    Object.assign(r2[0], { done: true, status: 'done', winnerIndex: 0 });
    r2[0].runners = [runner(names[0], '3:54'), runner(names[8], '3:59')];
    champion = { firstName: 'Имя', lastName: names[0] };
    subtitle = `${gender === 'female' ? 'Женщины' : 'Мужчины'} / победитель — Имя ${names[0]}`;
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

/** `?demo=1` → Figma C2 (women, bracket fixed) and C3 (men, pair 3 next); `?demo=final` → champions. */
export function demoBracket(kind: string, board: Gender): Bracket {
  if (kind === 'idle') return { revision: 0, locked: false, phase: 'draft', board, boardInterval: 10, divisions: [] };
  const final = kind === 'final';
  return {
    revision: 1,
    locked: true,
    phase: 'standby',
    board,
    boardInterval: 10,
    divisions: [
      demoDivision('female', final ? 'final' : 'fixed'),
      demoDivision('male', final ? 'final' : 'progress'),
    ],
  };
}
