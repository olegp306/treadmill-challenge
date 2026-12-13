import type { CSSProperties } from 'react';
import type { Bracket, BracketDivision, BracketMatch, Gender } from './bracketData';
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

/** Column geometry from the Figma frame (already shifted to canvas coordinates). */
const COLUMNS: Record<'16' | '8' | '4', { left: number; right: number; w: number; ys: number[] }> = {
  '16': { left: 330 + GRID_X, right: 2222 + GRID_X, w: 264, ys: [414.7, 607.2, 799.7, 992.2].map((y) => y + GRID_Y) },
  '8': { left: 638 + GRID_X, right: 1991 + GRID_X, w: 187, ys: [510.95, 895.95].map((y) => y + GRID_Y) },
  '4': { left: 869 + GRID_X, right: 1782 + GRID_X, w: 165, ys: [703.45 + GRID_Y] },
};
const FINAL: Box = { x: 1210 + GRID_X, y: 703.45 + GRID_Y, w: 396, h: CELL_H };
const ROUND_LABEL_Y = 325.6 + GRID_Y;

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

function runnerLabel(r: BracketMatch['runners'][number], wide: boolean): string {
  if (!r.lastName) return '–';
  return wide && r.firstName ? `${r.firstName} ${r.lastName}` : r.lastName;
}

function Cell({ match, stage }: { match: BracketMatch; stage: '16' | '8' | '4' | '2' }) {
  const { box } = boxFor(stage, match.number);
  const wide = stage === '2';
  const tag = match.status === 'current' ? 'Сейчас' : match.status === 'next' ? 'Далее' : null;
  return (
    <>
      {tag ? (
        <div className={`bs-tag bs-tag--${match.status}`} style={{ left: u(box.x), top: u(box.y - 40.7) }}>
          {tag} / пара {match.number}
        </div>
      ) : null}
      <div className={`bs-cell bs-cell--${match.status}`} style={place(box)}>
        {match.runners.map((r, i) => {
          const lost = match.winnerIndex != null && match.winnerIndex !== i;
          const won = match.winnerIndex === i;
          return (
            <div key={i} className={`bs-row${lost ? ' bs-row--lost' : ''}${won ? ' bs-row--won' : ''}${r.lastName ? '' : ' bs-row--empty'}`}>
              <span className="bs-num">{i + 1}</span>
              <span className="bs-name">{runnerLabel(r, wide)}</span>
              {r.time ? <span className="bs-time">{r.time}</span> : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Logo({ top }: { top: number }) {
  return (
    <div className="bs-logo" style={{ top: u(top) }}>
      AMAZING <span className="bs-red">RED</span>
    </div>
  );
}

function BracketBody({ division, divisions }: { division: BracketDivision; divisions: Gender[] }) {
  return (
    <div className="bs-fade" key={division.gender}>
      <Logo top={SCREEN_Y + 56 + 14} />
      <div className="bs-title" style={{ top: u(SCREEN_Y + 128) }}>
        1K Knockout / турнирная сетка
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
          <div key={i} className="bs-round" style={{ left: u(x - 100), top: u(ROUND_LABEL_Y), width: u(200) }}>
            {l.text}
          </div>
        );
      })}
      <div className="bs-final-label" style={{ left: u(FINAL.x), top: u(FINAL.y - 61.6), width: u(FINAL.w) }}>
        Финал
      </div>

      {division.stages.flatMap((s) => s.matches.map((m) => <Cell key={m.id} match={m} stage={s.stage} />))}

      <div className="bs-caption" style={{ top: u(SCREEN_Y + 1080) }}>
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
}: {
  bracket: Bracket | null;
  pinned?: Gender | null;
  crop?: Crop;
  guides?: boolean;
}) {
  const divisions = bracket?.divisions ?? [];
  const want = pinned ?? bracket?.board ?? 'female';
  const division = divisions.find((d) => d.gender === want) ?? divisions[0] ?? null;
  const tone: Gender = division?.gender ?? 'male';
  const c = CROPS[crop];
  const rootStyle = {
    '--u': `min(calc(100vw / ${W}), calc(100vh / ${c.h}))`,
  } as CSSProperties;

  return (
    <div className={`bs-root bs-root--${tone}${division ? '' : ' bs-root--idle'}`} style={rootStyle}>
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
              <BracketBody division={division} divisions={divisions.map((d) => d.gender)} />
            </>
          ) : (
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
