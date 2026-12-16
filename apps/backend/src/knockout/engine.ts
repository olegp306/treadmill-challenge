/**
 * 1K Knockout tournament engine.
 *
 * Faithful TypeScript port of the TouchDesigner reference `1K-Knockout-Web/src/engine.py` (2026-12-10).
 * Field names, phase codes and command names are part of the contract that TouchDesigner scenes read
 * (`GET /knockout/api/state`, `integration/state.py`), so do not rename them.
 */
import { randomBytes, randomInt } from 'node:crypto';

export type Gender = 'female' | 'male';
/** Two states only: participates («Готов») or not («Не готов» = 'out'). */
export type Status = 'ready' | 'out';
export type Stage = 'pre' | '16' | '8' | '4' | 'bronze' | '2';
export type Phase =
  | 'registration'
  | 'draft'
  | 'queue'
  | 'ready'
  | 'prepare'
  | 'countdown'
  | 'running'
  | 'finish'
  | 'first'
  | 'compare'
  | 'ko'
  | 'winner'
  | 'standby'
  | 'podium'
  | 'end';

/** Slot source: participant, winner of match, loser of match. */
export type Ref = ['p' | 'w' | 'l', string];

export type Finale = 'winner-male' | 'winner-female' | 'end';
export const FINALES: Finale[] = ['winner-male', 'winner-female', 'end'];

export interface Person {
  id: string;
  first: string;
  last: string;
  g: Gender;
  status: Status;
  /** Extension: optional contact phone from the CSV («Телефон»), shown to the operator only. */
  phone?: string;
}

export interface Match {
  id: string;
  g: Gender;
  stage: Stage;
  n: number;
  refs: Ref[];
  times: [number | null, number | null];
  dns: [boolean, boolean];
  done: boolean;
  winner: string | null;
  /** Extension (16.12): unix seconds when the pair was closed — orders the console «История». */
  doneAt?: number | null;
}

export interface State {
  rev: number;
  roster: Person[];
  matches: Match[];
  direct: Partial<Record<Gender, string[]>>;
  locked: boolean;
  phase: Phase;
  current: string | null;
  slot: number;
  attempt: string | null;
  since: number;
  previous: Phase | null;
  /** Extension (15.12): `since` of the phase that Idle interrupted, so a countdown / run keeps its clock on resume. */
  previousSince?: number | null;
  /**
   * Extension (brief 14.12): end-of-event scene chosen by the operator. 'winner-male' / 'winner-female' show that
   * division's champion (phase 'podium'), 'end' is the event-end idle (phase 'end'); null — normal flow.
   */
  finale?: Finale | null;
  countdown: number;
  bronze: boolean;
  /** Extension: «Показать победителя» after the 2nd runner — the compare screen stays COMPARE_SECONDS, then winner. */
  autoWinner?: boolean;
  /** Extension: operator «Сменить М/Ж» presses (parity flips the shown division). */
  boardFlip?: number;
  overlay?: 'grid' | null;
  accepted?: Record<string, string>;
  /** Extension: attempts cancelled by the operator (abort / restart / cancel_pair). Late TD finishes are acknowledged and ignored. */
  cancelled?: Record<string, string>;
  /** Extension (not in reference): send the standard OSC runSession to the treadmill on start. */
  treadmill?: boolean;
  /** Extension: stable id of the tournament for TD `contestChanged`. */
  tournamentId?: string;
}

export interface ViewMatch extends Match {
  people: (string | null)[];
  available: boolean;
}

export interface View extends Omit<State, 'matches'> {
  matches: ViewMatch[];
  activeParticipantId: string | null;
  nextParticipantId: string | null;
  /** Extension: required runners per division and the operator hint when the roster does not match. */
  fieldSize: number;
  fieldProblem: string | null;
  /** Extension: which division's bracket/leaderboard TD shows now. In standby it alternates every `boardInterval` s. */
  board: Gender;
  boardInterval: number;
  /** Extension: every match is done — queue widgets disappear (brief 14.12). */
  racesFinished: boolean;
  /** Extension for iPad / web dashboards: 'final' after «Idle завершения ивента» (finale 'end'), else 'live'. */
  eventMode: 'live' | 'final';
}

export const ROUND: Record<string, string> = { '16': '1/8 финала', '8': '1/4 финала', '4': 'Полуфинал', '2': 'Финал' };
export const GENDERS: Gender[] = ['female', 'male'];
/**
 * Extension: the event runs exactly FIELD_SIZE runners per division (16 best → 8 pairs of 1/8).
 * More can be registered, but extra ones must be marked «Не готов» (out) before the draw.
 * KNOCKOUT_FIELD_SIZE=0 restores the reference behaviour (2–32 with preliminary heats).
 */
export const FIELD_SIZE = Number(process.env.KNOCKOUT_FIELD_SIZE ?? 16);
const GENDER_RU: Record<Gender, string> = { male: 'Мужчины', female: 'Женщины' };

/** Russian hint for the operator: how many to remove/add per division, or null when the field is valid. */
export function fieldProblem(roster: Person[]): string | null {
  if (!FIELD_SIZE) return null;
  const parts: string[] = [];
  for (const g of GENDERS) {
    const ready = roster.filter((p) => p.g === g && p.status === 'ready').length;
    if (!ready || ready === FIELD_SIZE) continue;
    const diff = ready - FIELD_SIZE;
    parts.push(
      diff > 0
        ? `${GENDER_RU[g]}: готовы ${ready}, бежать должны ${FIELD_SIZE}. Уберите ${diff}: отметьте им «Не готов».`
        : `${GENDER_RU[g]}: готовы ${ready}, бежать должны ${FIELD_SIZE}. Отметьте «Готов» ещё у ${-diff} или добавьте участников.`
    );
  }
  return parts.length ? parts.join(' ') : null;
}

const STAGES: Stage[] = ['pre', '16', '8', '4', 'bronze', '2'];
/** Any legacy/other status (absent, reserve, «не готов», …) means «Не готов». */
export function normalizeStatus(v: unknown): Status {
  const x = String(v ?? '').trim().toLowerCase();
  return x === '' || x === 'ready' || x === 'готов' || x === 'да' || x === '1' ? 'ready' : 'out';
}

export class KnockoutError extends Error {}

export function require(test: unknown, message: string): asserts test {
  if (!test) throw new KnockoutError(message);
}

export function uid(): string {
  return randomBytes(6).toString('hex');
}

const now = (): number => Date.now() / 1000;
export const BRONZE = process.env.KNOCKOUT_BRONZE === '1';
export const COMPARE_SECONDS = Math.max(1, Number(process.env.KNOCKOUT_COMPARE_SECONDS ?? 4) || 4);
export const BOARD_SECONDS = Math.max(0, Number(process.env.KNOCKOUT_BOARD_SECONDS ?? 10) || 0);
/** Queue / board order: men first, then women (meeting 11.12). */
// Remarks 15.12: the event starts with women and ends with men (Ж1, М1, Ж2, М2 … ; the women's final before the men's).
// Replaces the 12.12 decision «start with the men's pair».
const QUEUE_GENDERS: Gender[] = ['female', 'male'];
/** Phases of a called pair: Idle entered from one of them shows the pair's division and returns to the pair. */
const PAIR_PHASES: Phase[] = ['ready', 'prepare', 'countdown', 'running', 'finish', 'first', 'compare', 'ko'];

function shuffle<T>(list: T[]): void {
  for (let i = list.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
}

export function person(
  first: unknown,
  last: unknown,
  gender: unknown,
  status: unknown = 'ready',
  pid?: string | null,
  phone?: unknown
): Person {
  const f = String(first ?? '').trim();
  const l = String(last ?? '').trim();
  require(f && l && f.length <= 70 && l.length <= 70, 'Укажите имя и фамилию длиной до 70 символов.');
  require(
    GENDERS.includes(gender as Gender),
    'Проверьте зачёт (М или Ж).'
  );
  const p: Person = { id: pid || uid(), first: f, last: l, g: gender as Gender, status: normalizeStatus(status) };
  const tel = normalizePhone(phone);
  if (tel) p.phone = tel;
  return p;
}

/** Keeps a readable phone: digits, spaces, +, -, (, ). Empty or digit-less values are dropped. */
export function normalizePhone(v: unknown): string | null {
  const t = String(v ?? '')
    .replace(/[^\d+\-() ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 30);
  return /\d{3,}/.test(t.replace(/\D/g, '')) ? t : null;
}

export function initial(roster: Person[]): State {
  return {
    rev: 0,
    roster,
    matches: [],
    direct: {},
    locked: false,
    phase: 'registration',
    current: null,
    slot: 0,
    attempt: null,
    since: now(),
    previous: null,
    countdown: 5,
    bronze: false,
  };
}

export function match(s: { matches: Match[] }, mid: string | null | undefined): Match | undefined {
  return s.matches.find((m) => m.id === mid);
}

function flow(s: State, phase: Phase): void {
  if (phase !== 'compare') s.autoWinner = false;
  if (!['podium', 'end', 'standby'].includes(phase)) s.finale = null;
  s.phase = phase;
  s.since = now();
  s.overlay = null;
}

function newmatch(s: State, g: Gender, stage: Stage, pos: number, refs: Ref[]): string {
  const m: Match = {
    id: `${g}-${stage}-${pos}`,
    g,
    stage,
    n: pos,
    refs,
    times: [null, null],
    dns: [false, false],
    done: false,
    winner: null,
  };
  s.matches.push(m);
  return m.id;
}

function bitLength(n: number): number {
  return n <= 0 ? 0 : Math.floor(Math.log2(n)) + 1;
}

export function draw(s: State): void {
  require(!s.locked, 'Сетка уже зафиксирована.');
  const problem = fieldProblem(s.roster);
  require(!problem, problem ?? '');
  s.matches = [];
  s.direct = {};
  for (const g of GENDERS) {
    const ids = s.roster.filter((p) => p.g === g && p.status === 'ready').map((p) => p.id);
    if (!ids.length) continue;
    require(ids.length >= 2 && ids.length <= 32, 'Для зачёта требуется от 2 до 32 готовых участников.');
    shuffle(ids);
    let size = Math.min(16, 1 << (bitLength(ids.length) - 1));
    const prelim = ids.length - size;
    const direct = ids.slice(0, size - prelim);
    s.direct[g] = [...direct];
    let refs: Ref[] = direct.map((p) => ['p', p] as Ref);
    for (let j = 0; j < prelim; j++) {
      const pair = ids.slice(direct.length + 2 * j, direct.length + 2 * j + 2);
      refs.push(['w', newmatch(s, g, 'pre', j + 1, pair.map((p) => ['p', p] as Ref))]);
    }
    shuffle(refs);
    while (refs.length > 1) {
      size = refs.length;
      const made: string[] = [];
      for (let j = 0; j < size; j += 2) {
        made.push(newmatch(s, g, String(size) as Stage, Math.floor(j / 2) + 1, refs.slice(j, j + 2)));
      }
      refs = made.map((mid) => ['w', mid] as Ref);
      if (size === 4 && s.bronze !== false) {
        newmatch(s, g, 'bronze', 1, made.map((mid) => ['l', mid] as Ref));
      }
    }
  }
  require(s.matches.length, 'Добавьте участников.');
  s.matches.sort(
    (a, b) =>
      // Within a stage the queue alternates women / men (Ж1, М1, Ж2, М2 …), remarks 15.12.
      STAGES.indexOf(a.stage) - STAGES.indexOf(b.stage) ||
      a.n - b.n ||
      QUEUE_GENDERS.indexOf(a.g) - QUEUE_GENDERS.indexOf(b.g)
  );
  flow(s, 'draft');
}

function resolve(s: State, ref: Ref): string | null {
  const [typ, val] = ref;
  if (typ === 'p') return val;
  const upstream = match(s, val)!;
  if (!upstream.done) return null;
  if (typ === 'w') return upstream.winner;
  if (!upstream.winner) return null;
  const people = slots(s, upstream);
  for (let j = 0; j < people.length; j++) {
    const x = people[j];
    if (x && x !== upstream.winner && !upstream.dns[j]) return x;
  }
  return null;
}

export function slots(s: State, m: Match): (string | null)[] {
  return m.refs.map((r) => resolve(s, r));
}

function resolved(s: State, m: Match): boolean {
  return m.refs.every((r) => r[0] === 'p' || match(s, r[1])!.done);
}

export function group(s: State): Match[] {
  const unfinished = s.matches.filter((m) => !m.done);
  if (!unfinished.length) return [];
  const first = unfinished[0];
  // Both divisions share one alternating queue per stage.
  return unfinished.filter((m) => m.stage === first.stage && resolved(s, m));
}

export function infer(s: State, m: Match): [boolean, string | null] {
  const runners = slots(s, m);
  const eligible = [0, 1].filter((i) => runners[i] && !m.dns[i]);
  if (eligible.length < 2) return [true, eligible.length ? runners[eligible[0]] : null];
  const [a, b] = m.times;
  if (a == null || b == null || a === b) return [false, null];
  return [true, runners[a < b ? 0 : 1]];
}

/** Remember a superseded attempt so a late TD result is acknowledged but not counted. */
function retire(s: State): void {
  if (s.attempt && !s.accepted?.[s.attempt]) (s.cancelled ??= {})[s.attempt] = s.current ?? '';
}

function finishPair(s: State, m: Match): void {
  const [ok, winner] = infer(s, m);
  require(ok, 'При равном времени назначьте перебежку.');
  m.done = true;
  m.winner = winner;
  m.doneAt = now();
  flow(s, 'winner');
}

// ---------------------------------------------------------------- CSV import

function parseCsv(raw: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) {
      if (c === '"') {
        if (raw[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && raw[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((x) => x.trim()));
}

const HEADER_ALIASES: Record<string, string> = {
  firstname: 'firstName',
  'имя': 'firstName',
  lastname: 'lastName',
  'фамилия': 'lastName',
  division: 'division',
  gender: 'division',
  sex: 'division',
  'пол': 'division',
  'зачёт': 'division',
  'зачет': 'division',
  participantid: 'participantId',
  id: 'participantId',
  status: 'status',
  'статус': 'status',
  phone: 'phone',
  tel: 'phone',
  'телефон': 'phone',
  'тел': 'phone',
  'тел.': 'phone',
};

function normalizeGender(v: string | undefined): Gender | null {
  const x = String(v ?? '').trim().toLowerCase();
  if (!x) return null;
  if (['male', 'm', 'м', 'муж', 'мужской', 'мужчины', 'man', 'men'].includes(x)) return 'male';
  if (['female', 'f', 'ж', 'жен', 'женский', 'женщины', 'woman', 'women'].includes(x)) return 'female';
  return x as Gender; // person() reports the error
}

/**
 * Reference format: `firstName,lastName,division[,participantId,status]`.
 * Extension: Russian headers (`Фамилия;Имя[;Пол]`) and a default division for files without it.
 */
export function parseRoster(csvText: string, defaultDivision?: string | null): Person[] {
  const raw = String(csvText ?? '').replace(/^﻿/, '');
  require(raw.length < 100000, 'Слишком большой CSV.');
  const firstLine = raw.split(/\r?\n/)[0] ?? '';
  const rows = parseCsv(raw, firstLine.includes(';') ? ';' : ',');
  require(rows.length > 1, 'Пустой CSV или повтор participantId.');
  const header = rows[0].map((h) => HEADER_ALIASES[h.trim().toLowerCase()] ?? h.trim());
  const fallback = normalizeGender(defaultDivision ?? undefined);
  require(
    header.includes('firstName') && header.includes('lastName') && (header.includes('division') || fallback),
    'Нужны колонки Фамилия;Имя;Пол (М или Ж), по желанию Телефон. Также принимается формат firstName,lastName,division.'
  );
  const entries = rows.slice(1).map((cells) => {
    const r: Record<string, string> = {};
    header.forEach((h, i) => (r[h] = (cells[i] ?? '').trim()));
    return person(
      r.firstName,
      r.lastName,
      normalizeGender(r.division) ?? fallback,
      r.status || 'ready',
      r.participantId || null,
      r.phone
    );
  });
  require(entries.length && new Set(entries.map((p) => p.id)).size === entries.length, 'Пустой CSV или повтор participantId.');
  return entries;
}

// ---------------------------------------------------------------- commands

export type ActionData = Record<string, unknown>;

export function action(s: State, cmd: string, d: ActionData): void {
  const ph = s.phase;
  const m = match(s, s.current);
  let i = s.slot;
  const roster = s.roster;
  const byid = new Map(roster.map((p) => [p.id, p]));
  const get = (id: unknown): Person => {
    const p = byid.get(String(id));
    require(p, 'Участник не найден.');
    return p;
  };
  const cur = (): Match => {
    require(m, 'Пара не выбрана.');
    return m;
  };
  // Idle (15.12) may interrupt any phase; some commands act on the phase underneath it.
  const idle = ph === 'standby';
  const eff: Phase = idle && s.previous ? s.previous : ph;
  /** Move to `phase`, or — while Idle is on air — make it the phase «Вернуться» returns to. */
  const go = (phase: Phase): void => {
    if (idle) {
      s.previous = phase;
      s.previousSince = now();
    } else flow(s, phase);
  };

  if (cmd === 'grid') {
    require(['queue', 'ready', 'first', 'compare', 'winner', 'podium'].includes(ph), 'Сетка недоступна во время забега.');
    s.overlay = s.overlay ? null : 'grid';
  } else if (cmd === 'unlock') {
    require(ph === 'queue' && !s.current && !s.matches.some((x) => x.done), 'Первую пару уже вызвали.');
    s.locked = false;
    flow(s, 'draft');
  } else if (cmd === 'new' || cmd === 'reset_bracket') {
    if (cmd === 'new') require(ph === 'end', 'Турнир продолжается.');
    else require(s.matches.length, 'Сетка уже пуста.');
    const revision = s.rev;
    const keep = { treadmill: s.treadmill, tournamentId: s.tournamentId };
    const settings = cmd === 'reset_bracket' ? { countdown: s.countdown } : {};
    Object.assign(s, initial(roster), settings, keep, { rev: revision, accepted: {}, overlay: null, finale: null });
  } else if (['add', 'csv', 'status', 'sub_roster'].includes(cmd)) {
    require(!s.locked, 'Список уже зафиксирован.');
    if (cmd === 'add') roster.push(person(d.first, d.last, d.g, d.status ?? 'ready', null, d.phone));
    else if (cmd === 'csv') {
      const entries = parseRoster(String(d.csv ?? ''), d.division as string | undefined);
      roster.splice(0, roster.length, ...entries);
    } else if (cmd === 'status') {
      const p = get(d.id);
      p.status = normalizeStatus(d.status);
    } else {
      const p = get(d.id);
      const q = get(d.other);
      require(q.status !== 'ready' && p.g === q.g, 'Выберите неготового участника этого зачёта.');
      p.status = 'out';
      q.status = 'ready';
    }
    s.matches = [];
    s.direct = {};
    flow(s, 'registration');
  } else if (cmd === 'draw') {
    // Meeting 12.12: no race for 3rd place. Kept only behind KNOCKOUT_BRONZE=1 for the reference behaviour.
    s.bronze = BRONZE;
    s.countdown = Number(d.countdown ?? s.countdown);
    require([5, 15, 30].includes(s.countdown), 'Допустимый отсчёт 5, 15 или 30 с.');
    draw(s);
  } else if (cmd === 'swap' && ph !== 'draft') {
    // Extension: choose who runs first in the called pair, before anybody started.
    const t = cur();
    require(d.id == null || d.id === t.id, 'Поменять очерёдность можно только у текущей пары.');
    require(
      (ph === 'ready' || (ph === 'prepare' && i === 0)) &&
        t.times.every((x) => x == null) &&
        t.dns.every((x) => !x),
      'Очерёдность меняется до первого старта пары.'
    );
    t.refs.reverse();
    s.slot = 0;
    flow(s, 'ready');
  } else if (cmd === 'swap' || cmd === 'move' || cmd === 'replace') {
    require(ph === 'draft', 'Правки доступны до фиксации сетки.');
    const t = match(s, String(d.id));
    require(t, 'Пара не найдена.');
    if (cmd === 'swap') t.refs.reverse();
    else if (cmd === 'move') {
      // Moves within the same division and stage; the M/Ж alternation stays intact.
      const j = s.matches.indexOf(t);
      const step = Number(d.delta);
      require(step === 1 || step === -1, 'Край очереди.');
      let k = j + step;
      while (k >= 0 && k < s.matches.length && s.matches[k].g !== t.g) k += step;
      require(k >= 0 && k < s.matches.length, 'Край очереди.');
      const peer = s.matches[k];
      require(t.stage === peer.stage, 'Край очереди стадии.');
      s.matches[j] = peer;
      s.matches[k] = t;
    } else {
      const ref = t.refs[Number(d.slot)];
      const q = byid.get(String(d.other));
      require(ref && ref[0] === 'p' && q && q.status !== 'ready' && q.g === t.g, 'Нужен неготовый участник этого зачёта.');
      const old = ref[1];
      get(old).status = 'out';
      q.status = 'ready';
      ref[1] = q.id;
      s.direct[t.g] = (s.direct[t.g] ?? []).map((pid) => (pid === old ? q.id : pid));
    }
  } else if (cmd === 'lock') {
    require(ph === 'draft', 'Сначала проведите жеребьёвку.');
    s.locked = true;
    flow(s, 'queue');
  } else if (cmd === 'call') {
    // Extension: a pair may also be called straight from Idle that followed a finished pair.
    const fromIdle = ph === 'standby' && ['winner', 'queue', 'podium'].includes(s.previous ?? '');
    require(['winner', 'queue', 'podium'].includes(ph) || fromIdle, 'Сначала завершите текущую пару.');
    if (fromIdle) s.previous = null;
    const choices = group(s);
    const t = d.id ? choices.find((x) => x.id === d.id) : choices[0];
    require(t, 'Выберите доступную пару текущей стадии.');
    s.current = t.id;
    s.slot = 0;
    s.attempt = null;
    const people = slots(s, t);
    if (people.every(Boolean)) flow(s, 'ready');
    else {
      t.dns = [!people[0], !people[1]];
      flow(s, 'compare');
    }
  } else if (cmd === 'prepare') {
    // Extension: «Приготовить участника» also works from Idle entered between runners.
    const back = ph === 'standby' && (s.previous === 'ready' || s.previous === 'first') ? s.previous : null;
    require(ph === 'ready' || ph === 'first' || back, 'Подготовка сейчас недоступна.');
    s.slot = Number((back ?? ph) === 'first');
    s.previous = null;
    flow(s, 'prepare');
  } else if (cmd === 'start') {
    require(['ready', 'first', 'prepare'].includes(ph), 'Старт сейчас недоступен.');
    s.slot = ph === 'prepare' ? i : Number(ph === 'first');
    s.attempt = uid();
    flow(s, 'countdown');
  } else if (cmd === 'finish') {
    require(eff === 'running' && d.attempt === s.attempt, 'Попытка уже сменилась.');
    const sec = Number(d.seconds);
    require(Number.isFinite(sec) && sec > 0 && sec < 9999 && Math.round(sec * 1000) > 0, 'Проверьте время в секундах.');
    const t = cur();
    t.times[i] = Math.round(sec * 1000);
    (s.accepted ??= {})[s.attempt!] = t.id;
    go('finish');
  } else if (cmd === 'result') {
    require(ph === 'finish', 'Сначала нужен финиш.');
    // The second runner already withdrew (15.12): nobody else runs, go straight to the result.
    flow(s, i === 0 && !cur().dns[1] ? 'first' : 'compare');
    if (i === 1 && d.auto) s.autoWinner = true;
  } else if (cmd === 'dns') {
    require(['ready', 'first', 'prepare'].includes(ph), 'Неявка отмечается до старта.');
    i = ph === 'prepare' ? i : Number(ph === 'first');
    cur().dns[i] = true;
    s.slot = i;
    flow(s, i === 0 ? 'first' : 'compare');
  } else if (cmd === 'restart') {
    require(['countdown', 'running', 'finish', 'first', 'compare'].includes(ph), 'Перебежка недоступна.');
    const t = cur();
    const idx = Number(d.slot ?? i);
    require((idx === 0 || idx === 1) && (ph === 'compare' || idx === i), 'Выберите текущую попытку.');
    require(slots(s, t)[idx], 'Слот пуст.');
    // Replay of slot 1 after the second finisher invalidates both attempts.
    for (let j = idx; j < 2; j++) {
      t.times[j] = null;
      t.dns[j] = false;
    }
    retire(s);
    s.slot = idx;
    s.attempt = uid();
    flow(s, 'countdown');
  } else if (cmd === 'abort') {
    // Extension: cancel one runner's attempt without issuing a new one.
    require(['prepare', 'countdown', 'running', 'finish'].includes(eff), 'Отменять нечего: забег участника не начат.');
    const t = cur();
    if (eff !== 'prepare') {
      t.times[i] = null;
      t.dns[i] = false;
      if (s.attempt && s.accepted?.[s.attempt]) {
        delete s.accepted[s.attempt];
        (s.cancelled ??= {})[s.attempt] = t.id;
      } else retire(s);
    }
    s.attempt = null;
    go(i === 0 ? 'ready' : 'first');
  } else if (cmd === 'withdraw') {
    // Remarks 15.12: «Участник выбыл» — any runner of the called pair, before the start or during the run,
    // without going back to the start gate. The other runner wins the pair (both out — the pair closes empty).
    require(['ready', 'prepare', 'countdown', 'running', 'first'].includes(eff), 'Выбывание отмечается до старта или во время забега.');
    const t = cur();
    const idx = Number(d.slot);
    require(idx === 0 || idx === 1, 'Выберите участника.');
    require(slots(s, t)[idx], 'Слот пуст.');
    require(!t.dns[idx], 'Участник уже выбыл.');
    require(t.times[idx] == null, 'Участник уже пробежал.');
    const runningNow = ['countdown', 'running'].includes(eff) && s.slot === idx;
    if (runningNow) {
      retire(s);
      s.attempt = null;
    }
    t.dns[idx] = true;
    const other = 1 - idx;
    const otherPending = Boolean(slots(s, t)[other]) && !t.dns[other] && t.times[other] == null;
    if (!otherPending) {
      s.slot = idx;
      go('compare');
    } else if (idx === 0) {
      // Runner 1 is out: runner 2 is next («Между забегами» → «Приготовить участника 2»).
      s.slot = 0;
      go('first');
    }
    // idx === 1 while runner 1 is still before/in the run: the current flow goes on, the result skips runner 2.
  } else if (cmd === 'cancel_pair') {
    // Extension: cancel all runs of the called pair and return it to the queue.
    require(PAIR_PHASES.includes(eff), 'Нет активной пары для отмены.');
    const t = cur();
    retire(s);
    for (const [aid, mid] of Object.entries(s.accepted ?? {})) {
      if (mid === t.id) {
        delete s.accepted![aid];
        (s.cancelled ??= {})[aid] = t.id;
      }
    }
    t.times = [null, null];
    t.dns = [false, false];
    s.current = null;
    s.attempt = null;
    s.slot = 0;
    s.previous = null;
    flow(s, 'queue');
  } else if (cmd === 'rerun') {
    // Extension (16.12): «Перезабег из истории» — a finished pair is run again after the fact (e.g. the treadmill
    // misbehaved and somebody noticed later). Only between pairs; the pair is called straight to the start gate.
    // slot 0: both runners again; slot 1: runner 1 keeps the time, only runner 2 runs again.
    require(
      ['queue', 'winner', 'podium', 'end'].includes(eff),
      'Перезабег доступен между парами: сначала завершите или отмените текущую пару.'
    );
    const t = match(s, String(d.id ?? ''));
    require(t, 'Пара не найдена.');
    require(t.done, 'Эта пара ещё не завершена.');
    const blocked = s.matches.filter(
      (x) => x.refs.some((r) => r[0] !== 'p' && r[1] === t.id) && (x.done || x.times.some((v) => v != null) || x.dns.some(Boolean))
    );
    require(
      !blocked.length,
      `Нельзя перезапустить: победитель уже бежал дальше (${blocked
        .map((x) => `${ROUND[x.stage] ?? x.stage}, пара ${x.n}`)
        .join('; ')}). Сначала перезапустите ту пару.`
    );
    const idx = Number(d.slot ?? 0);
    require(idx === 0 || idx === 1, 'Выберите, кто бежит заново.');
    const people = slots(s, t);
    if (idx === 1) {
      require(people[1] && t.times[0] != null && !t.dns[0], 'Повтор только второго участника возможен, если у первого есть время.');
    }
    for (const [aid, mid] of Object.entries(s.accepted ?? {})) {
      if (mid === t.id && idx === 0) {
        delete s.accepted![aid];
        (s.cancelled ??= {})[aid] = t.id;
      }
    }
    for (let j = idx; j < 2; j++) {
      t.times[j] = null;
      t.dns[j] = false;
    }
    t.done = false;
    t.winner = null;
    t.doneAt = null;
    s.current = t.id;
    s.slot = 0;
    s.attempt = null;
    s.previous = null;
    s.previousSince = null;
    s.finale = null;
    if (idx === 1) flow(s, 'first');
    else if (people.every(Boolean)) flow(s, 'ready');
    else {
      t.dns = [!people[0], !people[1]];
      flow(s, 'compare');
    }
  } else if (cmd === 'ko') {
    require(ph === 'compare' && m && infer(s, m)[0], 'Сначала определите исход пары.');
    flow(s, 'ko');
  } else if (cmd === 'winner') {
    require(ph === 'compare' || ph === 'ko', 'Сначала покажите сравнение.');
    finishPair(s, cur());
  } else if (cmd === 'standby') {
    // Remarks 15.12: Idle is available in any phase, also during a countdown or a run (the attempt goes on
    // underneath; its finish is kept and shown after «Вернуться»).
    require(ph !== 'standby', 'Режим ожидания уже включён.');
    s.previous = ph;
    s.previousSince = s.since;
    flow(s, 'standby');
  } else if (cmd === 'board') {
    // Extension: «Сменить М/Ж» — flip the division shown on the bracket/leaderboard.
    s.boardFlip = (s.boardFlip ?? 0) + 1;
  } else if (cmd === 'close_pair') {
    // Extension: «Завершить забег пары» → Idle; the next pair is called from there.
    require(ph === 'winner', 'Сначала покажите победителя.');
    s.previous = 'winner';
    flow(s, 'standby');
  } else if (cmd === 'resume') {
    require(ph === 'standby', 'Эфир уже активен.');
    const back = s.previous ?? (s.locked ? 'queue' : s.matches.length ? 'draft' : 'registration');
    const keep = ['countdown', 'running'].includes(back) ? s.previousSince : null;
    flow(s, back);
    if (keep != null) s.since = keep; // the countdown / run clock keeps going
    s.previous = null;
    s.previousSince = null;
  } else if (cmd === 'podium') {
    require(ph === 'winner' && m?.stage === '2', 'Зачёт ещё не завершён.');
    flow(s, 'podium');
  } else if (cmd === 'end') {
    require((ph === 'winner' || ph === 'podium') && !group(s).length, 'Остались пары.');
    s.finale = 'end';
    flow(s, 'end');
  } else if (cmd === 'finale') {
    // Extension (brief 14.12): «Победитель среди мужчин / женщин», «Idle завершения ивента».
    const scene = d.scene == null ? null : String(d.scene);
    require(scene === null || FINALES.includes(scene as Finale), 'Неизвестная сцена финала.');
    require(!['prepare', 'countdown', 'running', 'finish', 'compare', 'ko'].includes(eff), 'Дождитесь окончания забега.');
    if (scene === 'winner-male' || scene === 'winner-female') {
      const g: Gender = scene === 'winner-male' ? 'male' : 'female';
      const final = s.matches.find((x) => x.g === g && x.stage === '2');
      require(final?.done, g === 'male' ? 'Финал у мужчин ещё не завершён.' : 'Финал у женщин ещё не завершён.');
      s.current = final.id;
      s.slot = 0;
      s.finale = scene;
      flow(s, 'podium');
    } else if (scene === 'end') {
      require(s.matches.length && s.matches.every((x) => x.done), 'Остались незавершённые пары.');
      s.finale = 'end';
      flow(s, 'end');
    } else {
      s.finale = null;
    }
  } else if (cmd === 'treadmill') {
    // Extension: operator toggle "send start to the treadmill" (OSC /treadmill/runSession).
    s.treadmill = Boolean(d.on);
  } else {
    throw new KnockoutError('Неизвестное действие.');
  }
}

export function advance(s: State): boolean {
  if (s.phase === 'countdown' && now() - s.since >= s.countdown) {
    flow(s, 'running');
    return true;
  }
  if (s.phase === 'standby' && s.previous === 'countdown' && now() - (s.previousSince ?? s.since) >= s.countdown) {
    s.previous = 'running';
    s.previousSince = (s.previousSince ?? s.since) + s.countdown;
    return true;
  }
  if (s.phase === 'compare' && s.autoWinner && now() - s.since >= COMPARE_SECONDS) {
    const m = match(s, s.current);
    if (!m || !infer(s, m)[0]) {
      s.autoWinner = false; // tie: the operator decides (restart)
      return true;
    }
    finishPair(s, m);
    return true;
  }
  return false;
}

export function view(s: State): View {
  const v = structuredClone(s) as unknown as View;
  const available = new Set(group(s).map((q) => q.id));
  for (const vm of v.matches) {
    vm.people = slots(s, match(s, vm.id)!);
    vm.available = available.has(vm.id);
  }
  const current = v.matches.find((x) => x.id === v.current);
  const flip = s.boardFlip ?? 0;
  // Idle between the two runners of a pair shows the pair's own division (with the first runner's time); only Idle
  // between pairs alternates М/Ж every BOARD_SECONDS.
  const betweenRunners = s.phase === 'standby' && PAIR_PHASES.includes(s.previous as Phase) && Boolean(current);
  const rotating = s.phase === 'standby' && !betweenRunners;
  const base = rotating || !current ? 0 : QUEUE_GENDERS.indexOf(current.g);
  const turns = rotating && BOARD_SECONDS ? Math.floor((now() - s.since) / BOARD_SECONDS) : 0;
  v.board = QUEUE_GENDERS[(base + turns + flip) % 2];
  v.finale = s.finale ?? null;
  v.racesFinished = s.matches.length > 0 && s.matches.every((m) => m.done);
  v.eventMode = v.finale === 'end' ? 'final' : 'live';
  v.boardInterval = BOARD_SECONDS;
  v.activeParticipantId = null;
  v.nextParticipantId = null;
  v.fieldSize = FIELD_SIZE;
  v.fieldProblem = s.locked || s.matches.length ? null : fieldProblem(s.roster);
  if (current) {
    const i = v.slot;
    const phase = v.phase;
    const ids = current.people;
    if (phase === 'countdown' || phase === 'running') v.activeParticipantId = ids[i];
    if (phase === 'ready' || phase === 'prepare' || phase === 'first') {
      v.nextParticipantId = ids[phase === 'first' ? 1 : phase === 'prepare' ? i : 0];
    } else if ((phase === 'countdown' || phase === 'running' || phase === 'finish') && i === 0) {
      v.nextParticipantId = ids[1];
    } else if (phase === 'winner' || phase === 'podium') {
      const queue = group(s);
      if (queue.length) v.nextParticipantId = slots(s, queue[0])[0];
    }
  }
  return v;
}
