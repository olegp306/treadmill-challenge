import type { CSSProperties, ReactNode } from 'react';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Bracket, BracketDivision, BracketMatch, Gender } from '../big-screen/bracketData';
import type { KnockoutOrder, KnockoutOrderPair } from '../leaderboard/KnockoutOrderBoard';
import {
  STAGES,
  STAGE_SHORT,
  currentStage,
  findLivePair,
  matchForPair,
  racesFinished,
  type DashboardBracket,
  type EventMode,
  type LivePair,
  type StageCode,
} from './dashboardData';
import './knockoutDashboard.css';

/**
 * 1K Knockout dashboard for the iPad and the public web page (Figma «Бриф Олег» → «Айпад до определения
 * победителя» / «Айпад после завершения всех забегов»). Two modes:
 *
 *   live  — tabs Женщины / Мужчины / Очередь, stage stepper, widget «Сейчас бежит», bracket with
 *           «Сейчас / Далее» marks; the queue tab lists the pairs of the stage with ETA.
 *   final — tabs Мужчины / Женщины only, auto-switching every few seconds, no widget and no queue.
 *
 * Layout is the Figma frame 2120×1335; every size is `N * var(--u)` (one Figma px), so it fits any screen.
 */

const W = 2120;
const H = 1335;
const CELL_H = 115;

type Tab = Gender | 'queue';
type Box = { x: number; y: number; w: number; h: number };
type Geometry = {
  r16: number[];
  r8: number[];
  r4: number;
  medal: number;
  labels: number;
  footer: number;
};

/** Figma frames «iPad | Лидерборд Ж | с виджетом» (live) and «iPad | Лидерборд | Женщины» (final). */
const GEOMETRY: Record<EventMode, Geometry> = {
  live: { r16: [560, 753, 945, 1137], r8: [656, 1041], r4: 849, medal: 824, labels: 474, footer: 1283 },
  final: { r16: [452, 664, 876, 1088], r8: [558, 981], r4: 770, medal: 745, labels: 370, footer: 1262 },
};
const COLS = {
  '16': { left: 60, right: 1770, w: 290 },
  '8': { left: 390, right: 1520, w: 210 },
  '4': { left: 640, right: 1290, w: 190 },
} as const;
const MEDAL = { x: 870, w: 380, h: 165, band: 50 };

const u = (n: number) => `calc(${n} * var(--u))`;
const place = (b: Box): CSSProperties => ({ left: u(b.x), top: u(b.y), width: u(b.w), height: u(b.h) });

function cellBox(g: Geometry, stage: '16' | '8' | '4' | '2', n: number): Box {
  if (stage === '2') return { x: MEDAL.x, y: g.medal, w: MEDAL.w, h: MEDAL.h };
  const ys = stage === '16' ? g.r16 : stage === '8' ? g.r8 : [g.r4];
  const col = COLS[stage];
  const left = n <= ys.length;
  return { x: left ? col.left : col.right, y: ys[(n - 1) % ys.length], w: col.w, h: CELL_H };
}

/** Elbow links (Figma «link» rectangles): two feeding cells → next cell, mirrored on the right. */
function connectors(g: Geometry): string[] {
  const out: string[] = [];
  const centerY = (b: Box) => b.y + b.h / 2;
  for (const [to, from, count] of [
    ['8', '16', 4],
    ['4', '8', 2],
  ] as const) {
    for (let n = 1; n <= count; n++) {
      const t = cellBox(g, to, n);
      const a = cellBox(g, from, 2 * n - 1);
      const b = cellBox(g, from, 2 * n);
      const left = t.x < W / 2;
      const fromX = left ? a.x + a.w : a.x;
      const toX = left ? t.x : t.x + t.w;
      const mid = (fromX + toX) / 2;
      out.push(`M${fromX} ${centerY(a)}H${mid}V${centerY(b)}M${fromX} ${centerY(b)}H${mid}M${mid} ${centerY(t)}H${toX}`);
    }
  }
  const l = cellBox(g, '4', 1);
  const r = cellBox(g, '4', 2);
  const y = g.medal + MEDAL.h / 2;
  out.push(`M${l.x + l.w} ${y}H${MEDAL.x}`, `M${r.x} ${y}H${MEDAL.x + MEDAL.w}`);
  return out;
}

const GENDER_TAB: Record<Gender, string> = { female: 'Женщины', male: 'Мужчины' };
const GENDER_GEN: Record<Gender, string> = { female: 'женщин', male: 'мужчин' };

type Named = { firstName: string | null; lastName: string | null } | null | undefined;
/** «И.» — first letter of the first name with a dot (empty when there is no first name). */
const initial = (r: Named) => {
  const f = r?.firstName?.trim();
  return f ? `${f[0].toUpperCase()}.` : '';
};
/** «Фамилия И.» everywhere on the dashboard (Oleg, 15.12): surname first, then the initial. */
const shortName = (r: Named) => (r?.lastName ? [r.lastName, initial(r)].filter(Boolean).join(' ') : '—');
/** The engine marks a no-show as «н/я»; like the big screen, the dashboard shows a red «DNF» everywhere. */
const isDnf = (t: string | null | undefined) => t === 'н/я';
/** Whole seconds only: «4:21.37» / «4:21,4» → «4:21»; a no-show → «DNF». */
const wholeSeconds = (t: string | null) => (isDnf(t) ? 'DNF' : t ? t.replace(/^(\d+:\d{2})[.,]\d+$/, '$1') : t);
/** Class for a time label: red bold «DNF». */
const dnfClass = (t: string | null | undefined) => (isDnf(t) ? ' kd-dnf' : '');

/**
 * «Фамилия И.» that always keeps the initial: when it does not fit, the surname is cut so that the text reads
 * «КОЗЛОВ-КОНСТ… А.» — the ellipsis sits right before the initial, with a single space (no CSS-ellipsis gap).
 */
function NameParts({ r }: { r: Named }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const last = r?.lastName ?? '';
  const ini = initial(r);
  const full = last ? [last, ini].filter(Boolean).join(' ') : '–';
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.textContent = full;
      if (!last || el.scrollWidth <= el.clientWidth + 0.5) return;
      const cut = (k: number) => `${last.slice(0, k).replace(/[\s-]+$/, '')}…${ini ? ` ${ini}` : ''}`;
      let lo = 1;
      let hi = last.length - 1;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        el.textContent = cut(mid);
        if (el.scrollWidth <= el.clientWidth + 0.5) lo = mid;
        else hi = mid - 1;
      }
      el.textContent = cut(lo);
    };
    fit();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    ro?.observe(el);
    void document.fonts?.ready.then(fit);
    return () => ro?.disconnect();
  }, [full, last, ini]);
  return (
    // Text is set by the effect only (React renders no children here), so the DOM edits never fight React.
    <span className="kd-name" ref={ref} title={full} />
  );
}

// ---------------------------------------------------------------- bracket

function Cell({ g, match, stage, final }: { g: Geometry; match: BracketMatch; stage: '16' | '8' | '4' | '2'; final: boolean }) {
  const box = cellBox(g, stage, match.number);
  const medal = stage === '2';
  const tag = match.status === 'current' ? 'Сейчас' : match.status === 'next' ? 'Далее' : null;
  return (
    <>
      {tag ? (
        <div className={`kd-tag kd-tag--${match.status}`} style={{ left: u(box.x), top: u(box.y - 41) }}>
          {tag} / пара {match.number}
        </div>
      ) : null}
      <div className={`kd-cell kd-cell--${match.status} kd-cell--s${stage}${medal ? ' kd-cell--medal' : ''}`} style={place(box)}>
        {medal ? <div className="kd-medal-band">Финал</div> : null}
        {match.runners.map((r, i) => {
          const lost = match.winnerIndex != null && match.winnerIndex !== i;
          const champion = medal && final && match.winnerIndex === i;
          const live = match.status === 'current' && r.time && match.runners.some((x) => !x.time);
          return (
            <div
              key={i}
              className={`kd-row${lost ? ' kd-row--lost' : ''}${champion ? ' kd-row--champion' : ''}${r.lastName ? '' : ' kd-row--empty'}`}
            >
              <span className="kd-num">{i + 1}</span>
              <NameParts r={r} />
              {r.time ? <span className={`kd-time${live ? ' kd-time--live' : ''}${dnfClass(r.time)}`}>{wholeSeconds(r.time)}</span> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

function BracketView({
  division,
  mode,
  stage,
}: {
  division: BracketDivision;
  mode: EventMode;
  stage: StageCode | null;
}) {
  const g = GEOMETRY[mode];
  const paths = useMemo(() => connectors(g), [g]);
  const labels: { text: string; st: '16' | '8' | '4'; left: boolean }[] = [
    { text: '1/8', st: '16', left: true },
    { text: '1/4', st: '8', left: true },
    { text: '1/2', st: '4', left: true },
    { text: '1/2', st: '4', left: false },
    { text: '1/4', st: '8', left: false },
    { text: '1/8', st: '16', left: false },
  ];
  return (
    <div className="kd-layer kd-fade" key={`${division.gender}-${mode}`}>
      <svg className="kd-lines" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden>
        {paths.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>
      {labels.map((l, i) => {
        const col = COLS[l.st];
        const x = (l.left ? col.left : col.right) + col.w / 2;
        return (
          <div
            key={i}
            className={`kd-round${stage === l.st && mode === 'live' ? ' kd-round--on' : ''}`}
            style={{ left: u(x - 100), top: u(g.labels), width: u(200) }}
          >
            {l.text}
          </div>
        );
      })}
      {division.stages.flatMap((s) =>
        s.matches.map((m) => <Cell key={m.id} g={g} match={m} stage={s.stage} final={mode === 'final'} />)
      )}
      <div className="kd-footnote" style={{ top: u(g.footer) }}>
        1 / 2 – очередность старта в паре / дистанция 1 км / побеждает лучшее время
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- widget «Сейчас бежит»

function runnerLabel(pair: LivePair, i: number, phase: string): string {
  const f = pair.gender === 'female';
  const r = pair.runners[i];
  if (pair.activeIndex === i) {
    if (phase === 'running') return 'Бежит сейчас';
    if (phase === 'countdown') return 'Старт!';
    if (phase === 'finish') return 'Финиширует';
    return 'Готовится к старту';
  }
  if (isDnf(r.time)) return f ? 'Не вышла на старт' : 'Не вышел на старт';
  if (r.time) {
    if (pair.activeIndex == null && pair.winnerIndex === i) return f ? 'Победительница пары' : 'Победитель пары';
    return i === 0 ? (f ? 'Финишировала первой' : 'Финишировал первым') : f ? 'Финишировала второй' : 'Финишировал вторым';
  }
  return i === 0 ? (f ? 'Стартует первой' : 'Стартует первым') : f ? 'Стартует второй' : 'Стартует вторым';
}

function NextPair({ pair, title }: { pair: KnockoutOrderPair | null; title: string }) {
  if (!pair) return null;
  return (
    <div className="kd-next">
      <div className="kd-label">
        {title} / {GENDER_TAB[pair.gender]} / {STAGE_SHORT[pair.stage as StageCode] ?? pair.stageLabel} / пара {pair.matchNumber}
      </div>
      <div className="kd-next-names">
        {shortName(pair.runners[0])} / {shortName(pair.runners[1])}
      </div>
    </div>
  );
}

function Widget({ bracket, order }: { bracket: Bracket | null; order: KnockoutOrder | null }) {
  const pair = findLivePair(bracket);
  const pairs = order?.pairs ?? [];
  const next = pairs.find((p) => p.status === 'next') ?? null;
  const afterNext = next ? pairs.find((p) => p.order > next.order && p.status === 'waiting') ?? null : null;
  const phase = bracket?.phase ?? '';

  let body: ReactNode;
  if (pair) {
    const runner = (i: number) => (
      <div className={`kd-runner${pair.activeIndex === i ? ' kd-runner--active' : ''}`}>
        <span className="kd-order">{i + 1}</span>
        <div className="kd-runner-txt">
          <div className={`kd-label${pair.activeIndex === i ? ' kd-label--red' : ''}`}>{runnerLabel(pair, i, phase)}</div>
          <div className="kd-runner-name">{shortName(pair.runners[i])}</div>
        </div>
      </div>
    );
    const time = (i: number) => {
      const t = wholeSeconds(pair.runners[i].time);
      return t ? <div className={`kd-big-time${pair.winnerIndex != null && pair.winnerIndex !== i ? ' kd-big-time--dim' : ''}${dnfClass(pair.runners[i].time)}`}>{t}</div> : null;
    };
    body = (
      <>
        {runner(0)}
        {time(0)}
        <div className="kd-vs">vs</div>
        {runner(1)}
        {time(1)}
        <div className="kd-spacer" />
        {next ? <div className="kd-divider" /> : null}
        <NextPair pair={next} title="Следующая пара" />
      </>
    );
  } else if (next) {
    body = (
      <>
        <div className="kd-runner">
          <div className="kd-runner-txt">
            <div className="kd-label kd-label--red">
              Скоро старт / {GENDER_TAB[next.gender]} / {STAGE_SHORT[next.stage as StageCode] ?? next.stageLabel} / пара {next.matchNumber}
            </div>
            <div className="kd-runner-name">
              {shortName(next.runners[0])} <span className="kd-vs kd-vs--inline">vs</span> {shortName(next.runners[1])}
            </div>
          </div>
        </div>
        <div className="kd-spacer" />
        {afterNext ? <div className="kd-divider" /> : null}
        <NextPair pair={afterNext} title="Затем" />
      </>
    );
  } else {
    body = (
      <div className="kd-runner">
        <div className="kd-runner-txt">
          <div className="kd-label">1K Knockout</div>
          <div className="kd-runner-name">{bracket?.locked ? 'Ожидаем следующую стадию' : 'Сетка появится после жеребьёвки'}</div>
        </div>
      </div>
    );
  }
  return (
    <div className="kd-widget" style={{ left: u(50), top: u(300), width: u(2020), height: u(128) }}>
      {body}
    </div>
  );
}

// ---------------------------------------------------------------- queue tab

const ROW_PITCH = 92;

function QueueView({ bracket, order, pairMinutes }: { bracket: Bracket | null; order: KnockoutOrder | null; pairMinutes: number }) {
  const pairs = order?.pairs ?? [];
  const done = pairs.filter((p) => p.status === 'done').length;
  const listRef = useRef<HTMLDivElement | null>(null);
  const focus = pairs.findIndex((p) => p.status === 'current' || p.status === 'next');
  useEffect(() => {
    const el = listRef.current;
    if (el && focus >= 0) el.scrollTo({ top: Math.max(0, focus - 2) * (el.scrollHeight / Math.max(1, pairs.length)), behavior: 'smooth' });
  }, [focus, pairs.length]);

  const nextIdx = pairs.findIndex((p) => p.status === 'next');
  const first = pairs[0]?.gender ?? 'female';
  const second: Gender = first === 'female' ? 'male' : 'female';

  return (
    <div className="kd-layer kd-fade" key="queue">
      <div className="kd-queue-title" style={{ left: u(50), top: u(330) }}>
        Очередь забегов
      </div>
      <div className="kd-caption kd-caption--left" style={{ left: u(50), top: u(392) }}>
        {order?.stageLabel ?? 'Стадия'} / сетки женщин и мужчин идут одновременно, пары чередуются
      </div>
      {pairs.length ? (
        <div className="kd-progress-row" style={{ right: u(50), top: u(360) }}>
          <span>
            Завершено {done} из {pairs.length} пар
          </span>
          <span className="kd-progress">
            <span style={{ width: `${(done / pairs.length) * 100}%` }} />
          </span>
        </div>
      ) : null}
      <div className="kd-queue" ref={listRef} style={{ left: u(50), top: u(439), width: u(2020), height: u(ROW_PITCH * 9 - 7) }}>
        {pairs.length === 0 ? <div className="kd-empty">Очередь появится после жеребьёвки</div> : null}
        {pairs.map((p, idx) => {
          const m = matchForPair(bracket, p);
          const ahead = nextIdx >= 0 && idx > nextIdx ? idx - nextIdx : 0;
          const badge =
            p.status === 'done' ? 'Завершено' : p.status === 'current' ? 'Сейчас' : p.status === 'next' ? 'Далее' : ahead ? `~ ${(ahead + 1) * pairMinutes} мин` : '';
          return (
            <div key={`${p.gender}-${p.stage}-${p.matchNumber}`} className={`kd-qrow kd-qrow--${p.status}`} style={{ height: u(ROW_PITCH - 7) }}>
              <span className="kd-qnum">{String(p.order).padStart(2, '0')}</span>
              <span className={`kd-chip kd-chip--${p.gender}`}>{GENDER_TAB[p.gender]}</span>
              <span className="kd-qstage">
                {STAGE_SHORT[p.stage as StageCode] ?? p.stageLabel} / пара {p.matchNumber}
              </span>
              <span className="kd-qnames">
                {[0, 1].map((i) => {
                  const lost = p.winnerIndex != null && p.winnerIndex !== i;
                  const time = wholeSeconds(m?.runners[i]?.time ?? null);
                  return (
                    <span key={i} className={`kd-qrunner${lost ? ' kd-qrunner--lost' : ''}`}>
                      {i === 1 ? <span className="kd-qsep">/</span> : null}
                      <span className="kd-qord">{i + 1}</span>
                      {p.runners[i]?.lastName ? shortName(p.runners[i]) : 'Ожидает соперника'}
                      {time ? <span className={`kd-qtime${p.status === 'current' ? ' kd-qtime--live' : ''}${dnfClass(m?.runners[i]?.time)}`}>{time}</span> : null}
                    </span>
                  );
                })}
              </span>
              {badge ? <span className={`kd-badge kd-badge--${p.status}`}>{badge}</span> : null}
            </div>
          );
        })}
      </div>
      <div className="kd-footnote" style={{ top: u(1283) }}>
        Очередность: пара {GENDER_GEN[first]} → пара {GENDER_GEN[second]} → пара {GENDER_GEN[first]} … / время ориентировочное
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- chrome

function Stepper({ stage, finished }: { stage: StageCode | null; finished: boolean }) {
  const at = stage ? STAGES.indexOf(stage) : -1;
  return (
    <div className="kd-stepper" style={{ right: u(50), top: u(192.5), height: u(55) }}>
      {STAGES.map((s, i) => (
        <span key={s} className="kd-step-wrap">
          {i ? <span className="kd-step-dash" /> : null}
          <span className={`kd-step${i === at && !finished ? ' kd-step--on' : ''}${i < at || finished ? ' kd-step--done' : ''}${s === '2' && finished ? ' kd-step--on' : ''}`}>
            {STAGE_SHORT[s]}
          </span>
        </span>
      ))}
    </div>
  );
}

export type KnockoutDashboardProps = {
  bracket: DashboardBracket | null;
  order: KnockoutOrder | null;
  mode: EventMode;
  /** «На главную» (kiosk only). */
  homeHref?: string | null;
  onHome?: () => void;
  /** Pin a tab (no auto-switch): `?tab=female|male|queue`. */
  pinnedTab?: Tab | null;
  /** Seconds between automatic tab switches; default: console `boardInterval` or 10. */
  rotateSeconds?: number;
  /** After a tap the auto-switch waits this long. */
  touchPauseSeconds?: number;
  /** Minutes per pair for the queue ETA. */
  pairMinutes?: number;
};

export function KnockoutDashboard({
  bracket,
  order,
  mode,
  homeHref = null,
  onHome,
  pinnedTab = null,
  rotateSeconds,
  touchPauseSeconds = 60,
  pairMinutes = 10,
}: KnockoutDashboardProps) {
  // Races over (before the operator's end idle): the widget and the queue disappear, as on the big screen.
  const over = racesFinished(bracket, order);
  const tabs: Tab[] = mode === 'final' ? ['male', 'female'] : over ? ['female', 'male'] : ['female', 'male', 'queue'];
  const live = findLivePair(bracket);
  const initial: Tab = pinnedTab && tabs.includes(pinnedTab) ? pinnedTab : mode === 'final' ? 'male' : live?.gender ?? bracket?.board ?? 'female';

  const [tab, setTab] = useState<Tab>(initial);
  const [since, setSince] = useState(() => Date.now());
  const [pausedUntil, setPausedUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  // Mode switch (operator «Idle завершения мероприятия») restarts the tabs from the first one.
  useEffect(() => {
    setTab(initial);
    setSince(Date.now());
    setPausedUntil(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, pinnedTab]);

  // A new pair goes on the track → jump to its bracket (unless pinned or the user just tapped).
  const liveKey = live ? `${live.gender}-${live.stage}-${live.number}` : '';
  useEffect(() => {
    if (!live || pinnedTab || mode !== 'live' || Date.now() < pausedUntil) return;
    setTab(live.gender);
    setSince(Date.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  const interval = Math.max(3, rotateSeconds ?? bracket?.boardInterval ?? 10) * 1000;
  const rotating = !pinnedTab && now >= pausedUntil;
  const elapsed = rotating ? Math.min(1, (now - since) / interval) : 0;
  useEffect(() => {
    if (!rotating || now - since < interval) return;
    const i = tabs.indexOf(tab);
    setTab(tabs[(i + 1) % tabs.length]);
    setSince(now);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  const choose = (t: Tab) => {
    setTab(t);
    setSince(Date.now());
    setPausedUntil(Date.now() + touchPauseSeconds * 1000);
  };

  const shownTab: Tab = tabs.includes(tab) ? tab : tabs[0];
  const divisions = bracket?.divisions ?? [];
  const division = shownTab === 'queue' ? null : divisions.find((d) => d.gender === shownTab) ?? null;
  const tone: Gender = shownTab === 'male' ? 'male' : 'female';
  const stage = currentStage(bracket, order);
  const finished = mode === 'final' || over;
  const nextTab = tabs[(tabs.indexOf(shownTab) + 1) % tabs.length];
  const secondsLeft = Math.max(0, Math.ceil((interval - (now - since)) / 1000));

  const tabsWidth = tabs.length === 2 ? 900 : 1198;
  const geometry: EventMode = mode === 'final' || over ? 'final' : 'live';
  const rootStyle = { '--u': `min(calc(100vw / ${W}), calc(100vh / ${H}))` } as CSSProperties;

  return (
    <div className={`kd-root kd-root--${tone} kd-root--${mode}`} style={rootStyle}>
      <div className="kd-bg" />
      <div className="kd-canvas" style={{ width: u(W), height: u(H) }}>
        <div className="kd-logo" style={{ left: u(50), top: u(50), height: u(88) }}>
          AMAZING <span className="kd-red">RED</span>
        </div>
        {homeHref || onHome ? (
          <a
            className="kd-home"
            href={homeHref ?? '#'}
            onClick={(e) => {
              if (onHome) {
                e.preventDefault();
                onHome();
              }
            }}
            style={{ right: u(50), top: u(50), width: u(316), height: u(88) }}
          >
            На главную
          </a>
        ) : null}

        <div className="kd-tabs" style={{ left: u(50), top: u(170), width: u(tabsWidth), height: u(100) }} role="tablist">
          {tabs.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={t === shownTab}
              className={`kd-tab${t === shownTab ? ' kd-tab--on' : ''}`}
              onClick={() => choose(t)}
            >
              {t === 'queue' ? 'Очередь' : GENDER_TAB[t]}
              {t === shownTab && rotating ? <span className="kd-tab-progress" style={{ width: `${elapsed * 100}%` }} /> : null}
            </button>
          ))}
        </div>
        <Stepper stage={stage} finished={finished} />

        {geometry === 'final' && rotating ? (
          <div className="kd-autoswitch" style={{ left: u(74), top: u(286) }}>
            <span>
              Автопереключение на {nextTab === 'queue' ? 'очередь' : GENDER_GEN[nextTab]} через {secondsLeft} с
            </span>
            <span className="kd-progress kd-progress--small">
              <span style={{ width: `${elapsed * 100}%` }} />
            </span>
          </div>
        ) : null}

        {geometry === 'live' && shownTab !== 'queue' ? <Widget bracket={bracket} order={order} /> : null}

        {shownTab === 'queue' ? (
          <QueueView bracket={bracket} order={order} pairMinutes={pairMinutes} />
        ) : division ? (
          <BracketView division={division} mode={geometry} stage={stage} />
        ) : (
          <div className="kd-empty kd-empty--center" style={{ top: u(geometry === 'final' ? 700 : 800) }}>
            {bracket?.locked ? `Сетка «${GENDER_TAB[shownTab]}» не сформирована` : 'Турнирная сетка появится после жеребьёвки'}
          </div>
        )}
      </div>
    </div>
  );
}
