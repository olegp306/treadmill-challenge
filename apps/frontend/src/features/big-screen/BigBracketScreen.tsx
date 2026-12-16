import type { CSSProperties } from 'react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Bracket, BracketDivision, BracketMatch, Champion, Gender, LivePair, Person } from './bracketData';
import './bigScreen.css';

/**
 * Big immersive screen: 1K Knockout bracket (Figma «Бриф Олег», C2 / C3 and the logo scene 272).
 *
 * Coordinates are the Figma ones (master 2560×1536 = 2/3 of the real 3840×2304 canvas). Every size is
 * `calc(N * var(--u))`, where `--u` is one Figma pixel in CSS pixels for the current viewport, so the page is
 * laid out natively at any resolution (no bitmap scaling: text and lines stay sharp on 3840×2304).
 */

export type Crop = 'master' | '16x9' | 'screen';
/** Visible canvas region for each crop (Figma «Зоны кропа»): 5:3 master, 16:9 broadcast, red «ЭКРАН» zone. */
const CROPS: Record<Crop, { y: number; h: number }> = {
  master: { y: 0, h: 1536 },
  '16x9': { y: 48, h: 1440 },
  screen: { y: 208, h: 1120 },
};

const W = 2560;
const SCREEN_Y = 208;
const GRID_X = -128; // «Сетка» frame offset inside the screen
const GRID_Y = SCREEN_Y - 28;
const CELL_H = 91.3;

type Side = 'left' | 'right';
type Box = { x: number; y: number; w: number; h: number };

/**
 * Column geometry from the Figma frame «Большой экран | Лидерборд | сдвинута внутрь, равные ячейки» (393:1841),
 * already shifted to canvas coordinates: every cell is 264 wide, the bracket sits 257 px in from the screen edges,
 * and the two 1/2 cells stand on the final's row on either side of it.
 */
const CELL_W = 264;
const COLUMNS: Record<'16' | '8' | '4', { left: number; right: number; w: number; ys: number[] }> = {
  '16': { left: 385 + GRID_X, right: 2167 + GRID_X, w: CELL_W, ys: [414.7, 607.2, 799.7, 992.2].map((y) => y + GRID_Y) },
  '8': { left: 682 + GRID_X, right: 1870 + GRID_X, w: CELL_W, ys: [510.95, 895.95].map((y) => y + GRID_Y) },
  '4': { left: 979 + GRID_X, right: 1573 + GRID_X, w: CELL_W, ys: [703.45 + GRID_Y] },
};
const FINAL: Box = { x: 1276 + GRID_X, y: 703.45 + GRID_Y, w: CELL_W, h: CELL_H };
const ROUND_LABEL_Y = 325.6 + GRID_Y;
/** The 1/2 labels sit on the «ФИНАЛ» row, right above their cells. */
const SEMI_LABEL_Y = 645.85 + GRID_Y;

const u = (n: number) => `calc(${n} * var(--u))`;
const place = (b: Box): CSSProperties => ({ left: u(b.x), top: u(b.y), width: u(b.w), height: u(b.h) });

function boxFor(stage: '16' | '8' | '4' | '2', n: number): { box: Box; side: Side | null } {
  if (stage === '2') return { box: FINAL, side: null };
  const col = COLUMNS[stage];
  const perSide = col.ys.length;
  const side: Side = n <= perSide ? 'left' : 'right';
  const i = (n - 1) % perSide;
  return { box: { x: side === 'left' ? col.left : col.right, y: col.ys[i], w: col.w, h: CELL_H }, side };
}

/** Elbow connectors (SVG, vector): two feeding cells → the next cell, mirrored on the right half. */
function connectorPaths(): string[] {
  const out: string[] = [];
  const stages: ('8' | '4')[] = ['8', '4'];
  const prev = { '8': '16', '4': '8' } as const;
  for (const st of stages) {
    const count = COLUMNS[st].ys.length * 2;
    for (let n = 1; n <= count; n++) {
      const { box: to, side } = boxFor(st, n);
      const a = boxFor(prev[st], 2 * n - 1).box;
      const b = boxFor(prev[st], 2 * n).box;
      const fromX = side === 'left' ? a.x + a.w : a.x;
      const toX = side === 'left' ? to.x : to.x + to.w;
      const elbow = (fromX + toX) / 2;
      const ya = a.y + a.h / 2;
      const yb = b.y + b.h / 2;
      const yt = to.y + to.h / 2;
      out.push(`M${fromX} ${ya}H${elbow}V${yb}M${fromX} ${yb}H${elbow}M${elbow} ${yt}H${toX}`);
    }
  }
  // 1/2 → final: straight lines on both sides.
  const l = boxFor('4', 1).box;
  const r = boxFor('4', 2).box;
  const y = FINAL.y + FINAL.h / 2;
  out.push(`M${l.x + l.w} ${y}H${FINAL.x}`, `M${r.x} ${y}H${FINAL.x + FINAL.w}`);
  return out;
}
const CONNECTORS = connectorPaths();

const ROUND_LABELS: { text: string; stage: '16' | '8' | '4'; side: Side }[] = [
  { text: '1/8', stage: '16', side: 'left' },
  { text: '1/4', stage: '8', side: 'left' },
  { text: '1/2', stage: '4', side: 'left' },
  { text: '1/2', stage: '4', side: 'right' },
  { text: '1/4', stage: '8', side: 'right' },
  { text: '1/8', stage: '16', side: 'right' },
];

/** HUD side ticks every 146 px (Figma «HUD | боковые риски»), clipped to the screen zone. */
const TICKS = [55, 201, 347, 493, 639, 785, 931, 1077].map((y) => y + SCREEN_Y);

/** Bracket label: surname plus the first-name initial, «ИВАНОВ И.» (full names live in the widget). */
function runnerLabel(r: BracketMatch['runners'][number]): string {
  if (!r.lastName) return '–';
  const initial = r.firstName?.trim().charAt(0);
  return initial ? `${r.lastName} ${initial}.` : r.lastName;
}

/** The engine marks a no-show as «н/я»; the screen and the broadcast show it as a red «DNF» everywhere. */
const isDnf = (time: string | null | undefined) => time === 'н/я';

/**
 * Every cell is 264 wide in the current Figma (393:1841), so all stages show «№ ФАМИЛИЯ И.» and the time;
 * a «DNF» is shown in every cell.
 */
const showsTime = (w: number) => w >= 264;

const MARQUEE_HOLD_MS = 5000;
const MARQUEE_END_MS = 1500;
const MARQUEE_PX_PER_S = 60;

/**
 * A name that does not fit its field: «…» for 5 s, then it slides like a ticker to show its end,
 * holds there briefly, comes back and starts over. Names that fit never move.
 */
function MarqueeName({ text, className }: { text: string; className: string }) {
  const outer = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);
  const [running, setRunning] = useState(false);

  useLayoutEffect(() => {
    const el = outer.current;
    if (!el) return;
    const measure = () => setOverflow(Math.max(0, el.scrollWidth - el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [text]);

  useEffect(() => {
    setRunning(false);
    if (overflow < 1) return;
    const slide = Math.max(1500, (overflow / MARQUEE_PX_PER_S) * 1000);
    let t: number;
    const loop = () => {
      t = window.setTimeout(() => {
        setRunning(true);
        t = window.setTimeout(() => {
          setRunning(false);
          loop();
        }, slide + MARQUEE_END_MS);
      }, MARQUEE_HOLD_MS);
    };
    loop();
    return () => window.clearTimeout(t);
  }, [overflow, text]);

  const slide = Math.max(1500, (overflow / MARQUEE_PX_PER_S) * 1000);
  return (
    <span ref={outer} className={`${className}${running ? ' bs-marquee--run' : ''}`}>
      <span
        className="bs-marquee-in"
        style={running ? { transform: `translateX(${-overflow}px)`, transition: `transform ${slide}ms linear` } : undefined}
      >
        {text}
      </span>
    </span>
  );
}

function Cell({ match, stage, champion }: { match: BracketMatch; stage: '16' | '8' | '4' | '2'; champion?: boolean }) {
  const { box, side } = boxFor(stage, match.number);
  const crowned = champion && stage === '2' && match.done;
  const timed = showsTime(box.w);
  const tag = match.status === 'current' ? 'Сейчас' : match.status === 'next' ? 'Далее' : null;
  return (
    <>
      {tag ? (
        <div
          className={`bs-tag bs-tag--${match.status}`}
          style={
            stage === '2'
              ? // The final has «ФИНАЛ» above it: its tag goes centred under the cell, never over the title.
                { left: u(box.x + box.w / 2), top: u(box.y + box.h + 9), transform: 'translateX(-50%)' }
              : { left: u(box.x), top: u(box.y - 40.7) }
          }
        >
          {tag} / пара {match.number}
        </div>
      ) : null}
      <div className={`bs-cell bs-cell--${match.status}${side === 'right' ? ' bs-cell--right' : ''}${crowned ? ' bs-cell--champion' : ''}`} style={place(box)}>
        {match.runners.map((r, i) => {
          const lost = match.winnerIndex != null && match.winnerIndex !== i;
          const won = match.winnerIndex === i;
          return (
            <div key={i} className={`bs-row${lost ? ' bs-row--lost' : ''}${won ? ' bs-row--won' : ''}${r.lastName ? '' : ' bs-row--empty'}`}>
              <span className="bs-num">{i + 1}</span>
              <MarqueeName className="bs-name" text={runnerLabel(r)} />
              {isDnf(r.time) ? (
                <span className="bs-time bs-dnf">DNF</span>
              ) : timed && r.time ? (
                <span className="bs-time">{r.time}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

const LOGO_KEY = 'bigScreen.logoHidden';
function readLogoHidden(): boolean {
  try {
    const q = new URLSearchParams(location.search).get('logo');
    if (q === '0') return true;
    if (q === '1') return false;
    return localStorage.getItem(LOGO_KEY) === '1';
  } catch {
    return false;
  }
}

/** «AMAZING RED»: three quick taps/clicks hide or show it (brief); remembered on this display, `?logo=0|1` overrides. */
function Logo({ top }: { top: number }) {
  const [hidden, setHidden] = useState(readLogoHidden);
  const taps = useRef<number[]>([]);
  const onTap = useCallback(() => {
    const now = Date.now();
    taps.current = [...taps.current.filter((t) => now - t < 900), now];
    if (taps.current.length < 3) return;
    taps.current = [];
    setHidden((h) => {
      try {
        localStorage.setItem(LOGO_KEY, h ? '0' : '1');
      } catch {
        /* private mode: toggle for this session only */
      }
      return !h;
    });
  }, []);
  return (
    <div className={`bs-logo${hidden ? ' bs-logo--hidden' : ''}`} style={{ top: u(top) }} onPointerDown={onTap}>
      AMAZING <span className="bs-red">RED</span>
    </div>
  );
}

const fullName = (p: Person | null | undefined) => (p?.lastName ? `${p.firstName ?? ''} ${p.lastName}`.trim() : '–');
/** Druk Wide is very wide: long names shrink to fit the widget instead of being cut. */
const fitName = (text: string, base: number, room: number): CSSProperties => ({
  fontSize: u(Math.max(base * 0.62, Math.min(base, (base * room) / Math.max(1, text.length)))),
});

/** Figma «Виджет | Сейчас бежит» (979, 308 in the screen; 601×275), centred above the final. */
const WIDGET: Box = { x: 979, y: SCREEN_Y + 308, w: 601, h: 275 };

function LiveWidget({ live }: { live: LivePair }) {
  return (
    <div className="bs-widget" style={{ left: u(WIDGET.x), top: u(WIDGET.y), width: u(WIDGET.w), minHeight: live.next ? u(WIDGET.h) : undefined }}>
      <div className="bs-w-head">
        <span className="bs-w-pill">{live.mode === 'next' ? 'Далее' : live.done ? 'Забег завершён' : 'Сейчас бежит'}</span>
        <span className="bs-w-meta">{live.label}</span>
      </div>
      {live.runners.map((r, i) => (
        <div key={i} className={`bs-w-row bs-w-row--${r.state}${r.winner ? ' bs-w-row--won' : ''}${live.done && !r.winner ? ' bs-w-row--lost' : ''}`}>
          <span className="bs-w-order">{i + 1}</span>
          <span className="bs-w-txt">
            <span className="bs-w-cap">{r.caption}</span>
            <span className="bs-w-name" style={fitName(fullName(r), 22, r.time ? 19 : r.state === 'running' || r.state === 'start' ? 15 : 22)}>
              {fullName(r)}
            </span>
          </span>
          {r.state === 'dns' || isDnf(r.time) ? (
            <span className="bs-w-time bs-dnf">DNF</span>
          ) : r.time ? (
            <span className="bs-w-time">{r.time}</span>
          ) : r.state === 'running' || r.state === 'start' ? (
            <span className="bs-w-live">
              <i />
              {r.state === 'start' ? 'На старте' : 'На дорожке'}
            </span>
          ) : null}
        </div>
      ))}
      {live.next ? (
        <div className="bs-w-next">
          <span className="bs-w-cap">Следующая пара / {live.next.label}</span>
          <span className="bs-w-next-names" style={fitName(live.next.runners.map(fullName).join(' / '), 16.5, 40)}>
            {live.next.runners.map(fullName).join(' / ')}
          </span>
        </div>
      ) : null}
    </div>
  );
}

/** Finale scene «Победитель»: the champion card in the widget slot. */
function ChampionCard({ c, style }: { c: Champion; style?: CSSProperties }) {
  const female = c.gender === 'female';
  return (
    <div className="bs-widget bs-widget--champion" style={style}>
      <div className="bs-w-head">
        <span className="bs-w-pill">{female ? 'Победительница' : 'Победитель'}</span>
        <span className="bs-w-meta">{c.label} / 1K Knockout</span>
      </div>
      <div className="bs-w-row bs-w-row--won">
        <span className="bs-w-order">1</span>
        <span className="bs-w-txt">
          <span className="bs-w-cap">1 место / финал</span>
          <span className="bs-w-name bs-w-name--big">{fullName(c.winner)}</span>
        </span>
        {c.winner.time ? <span className="bs-w-time">{c.winner.time}</span> : null}
      </div>
      {c.second ? (
        <div className="bs-w-row bs-w-row--lost">
          <span className="bs-w-order">2</span>
          <span className="bs-w-txt">
            <span className="bs-w-cap">2 место</span>
            <span className="bs-w-name">{fullName(c.second)}</span>
          </span>
          {c.second.time ? <span className="bs-w-time bs-w-time--small">{c.second.time}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

/** Finale scene «Idle завершения»: both champions, no bracket. Everything inside the red zone. */
function EndScene({ champions, clean }: { champions: Champion[]; clean: boolean }) {
  const order = (['female', 'male'] as Gender[]).map((g) => champions.find((c) => c.gender === g)).filter(Boolean) as Champion[];
  const w = 600;
  const gap = 120;
  const k = 1.4; // cards are scaled up as vectors (no bitmap), so they stay sharp
  const total = order.length * w + (order.length - 1) * gap;
  return (
    <div className="bs-fade">
      {clean ? null : <Logo top={SCREEN_Y + 56 + 14} />}
      <div className="bs-title" style={{ top: u(SCREEN_Y + 128) }}>
        {clean ? 'турнир завершён' : '1K Knockout / турнир завершён'}
      </div>
      <div className="bs-caption" style={{ top: u(SCREEN_Y + 128 + 70) }}>
        Победители забега 16 лучших
      </div>
      {order.map((c, i) => (
        <ChampionCard
          key={c.gender}
          c={c}
          style={{
            left: u((W - total * k) / 2 + i * (w + gap) * k),
            top: u(SCREEN_Y + 400),
            width: u(w),
            transform: `scale(${k})`,
            transformOrigin: '0 0',
          }}
        />
      ))}
      <div className="bs-caption bs-caption--footer" style={{ top: u(SCREEN_Y + 1080) }}>
        Спасибо всем участникам&nbsp;&nbsp;/&nbsp;&nbsp;дистанция 1 км&nbsp;&nbsp;/&nbsp;&nbsp;побеждает лучшее время
      </div>
    </div>
  );
}

function BracketBody({
  division,
  divisions,
  live,
  champion,
  clean,
}: {
  division: BracketDivision;
  divisions: Gender[];
  live: LivePair | null;
  champion: Champion | null;
  clean: boolean;
}) {
  return (
    <div className="bs-fade" key={division.gender}>
      {clean ? null : <Logo top={SCREEN_Y + 56 + 14} />}
      <div className="bs-title" style={{ top: u(SCREEN_Y + 128) }}>
        {clean ? 'турнирная сетка' : '1K Knockout / турнирная сетка'}
      </div>
      <div className="bs-pills" style={{ top: u(SCREEN_Y + 128 + 54) }}>
        {(['female', 'male'] as Gender[]).map((g) => (
          <span key={g} className={`bs-pill${g === division.gender ? ' bs-pill--on' : ''}${divisions.includes(g) ? '' : ' bs-pill--off'}`}>
            {g === 'female' ? 'Женщины' : 'Мужчины'}
          </span>
        ))}
      </div>
      <div className="bs-caption" style={{ top: u(SCREEN_Y + 128 + 117) }}>
        {division.subtitle}
      </div>

      <svg className="bs-lines" viewBox={`0 0 ${W} 1536`} preserveAspectRatio="none" aria-hidden>
        {CONNECTORS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>

      {ROUND_LABELS.map((l, i) => {
        const col = COLUMNS[l.stage];
        const x = (l.side === 'left' ? col.left : col.right) + col.w / 2;
        return (
          <div key={i} className="bs-round" style={{ left: u(x - 100), top: u(l.stage === '4' ? SEMI_LABEL_Y : ROUND_LABEL_Y), width: u(200) }}>
            {l.text}
          </div>
        );
      })}
      <div className="bs-final-label" style={{ left: u(FINAL.x), top: u(FINAL.y - 61.6), width: u(FINAL.w) }}>
        Финал
      </div>

      {division.stages.flatMap((s) => s.matches.map((m) => <Cell key={m.id} match={m} stage={s.stage} champion={Boolean(champion)} />))}

      {champion ? (
        <ChampionCard c={champion} style={{ left: u(WIDGET.x), top: u(WIDGET.y), width: u(WIDGET.w) }} />
      ) : live ? (
        <LiveWidget live={live} />
      ) : null}

      <div className="bs-caption bs-caption--footer" style={{ top: u(SCREEN_Y + 1080) }}>
        1 / 2 – очередность старта в паре&nbsp;&nbsp;/&nbsp;&nbsp;дистанция 1 км&nbsp;&nbsp;/&nbsp;&nbsp;побеждает лучшее время
      </div>
    </div>
  );
}

export function BigBracketScreen({
  bracket,
  pinned,
  crop = 'master',
  guides = false,
  clean = false,
}: {
  bracket: Bracket | null;
  pinned?: Gender | null;
  crop?: Crop;
  guides?: boolean;
  /** Unbranded variant (`/leaderboard/screen/clean`): no «AMAZING RED», title without «1K Knockout /»; their space stays empty. */
  clean?: boolean;
}) {
  const divisions = bracket?.divisions ?? [];
  const scene = bracket?.scene ?? null;
  const champions = bracket?.champions ?? [];
  const winnerScene = scene === 'winner-male' || scene === 'winner-female';
  const want = (winnerScene ? (scene === 'winner-male' ? 'male' : 'female') : null) ?? pinned ?? bracket?.board ?? 'female';
  const division = divisions.find((d) => d.gender === want) ?? divisions[0] ?? null;
  const tone: Gender = division?.gender ?? 'male';
  const c = CROPS[crop];
  const rootStyle = {
    '--u': `min(calc(100vw / ${W}), calc(100vh / ${c.h}))`,
  } as CSSProperties;

  return (
    <div className={`bs-root bs-root--${tone}${division ? '' : ' bs-root--idle'}${scene === 'end' ? ' bs-root--end' : ''}`} style={rootStyle}>
      <div className="bs-viewport" style={{ width: u(W), height: u(c.h) }}>
        <div className="bs-canvas" style={{ width: u(W), height: u(1536), top: u(-c.y) }}>
          <div className="bs-bg" />
          {division ? (
            <>
              {TICKS.map((y) => (
                <span key={`l${y}`} className="bs-tick" style={{ left: u(36), top: u(y) }} />
              ))}
              {TICKS.map((y) => (
                <span key={`r${y}`} className="bs-tick" style={{ left: u(2500), top: u(y) }} />
              ))}
              {scene === 'end' ? (
                <EndScene champions={champions} clean={clean} />
              ) : (
                <BracketBody
                  division={division}
                  divisions={divisions.map((d) => d.gender)}
                  live={bracket?.racesFinished ? null : bracket?.live ?? null}
                  champion={winnerScene ? champions.find((c) => c.gender === division.gender) ?? null : null}
                  clean={clean}
                />
              )}
            </>
          ) : clean ? null : (
            <Logo top={SCREEN_Y + 56 + 14} />
          )}
          {guides ? (
            <div className="bs-guides" aria-hidden>
              <div className="bs-guide bs-guide--master" style={{ top: 0, height: u(1536) }}>
                <span>5:3 / 3840×2304 / мастер, фон на вылет</span>
              </div>
              <div className="bs-guide bs-guide--169" style={{ top: u(48), height: u(1440) }}>
                <span>16:9 / 3840×2160 / трансляция</span>
              </div>
              <div className="bs-guide bs-guide--screen" style={{ top: u(208), height: u(1120) }}>
                <span>Экран / 3840×1680 / весь контент здесь</span>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
