import type { CSSProperties } from 'react';
import { useEffect, useState } from 'react';
import { h, w } from '../../arOzio/dimensions';
import { ui } from '../../ui/tokens';

/** Public running order from the 1K Knockout console (`GET /knockout/api/order`). */
export type KnockoutOrderPair = {
  order: number;
  gender: 'male' | 'female';
  stage: string;
  stageLabel: string;
  matchNumber: number;
  runners: ({ firstName: string; lastName: string } | null)[];
  status: 'done' | 'current' | 'next' | 'waiting';
  winnerIndex: number | null;
};

export type KnockoutOrder = {
  revision: number;
  locked: boolean;
  /** End-of-event scene from the console: 'winner-male' | 'winner-female' | 'end' | null. */
  finale?: 'winner-male' | 'winner-female' | 'end' | null;
  stage: string | null;
  stageLabel: string | null;
  pairs: KnockoutOrderPair[];
  /** Console «Idle завершения ивента» (`cmd: 'finale', scene: 'end'`) → 'final'. Absent on older backends. */
  eventMode?: 'live' | 'final';
  /** All matches are done (the queue disappears). */
  racesFinished?: boolean;
};

const ORDER_URL = '/knockout/api/order';

/** Polls the running order; `pairs` is empty until the bracket is drawn and locked. */
export function useKnockoutOrder(pollMs = 5000): KnockoutOrder | null {
  const [order, setOrder] = useState<KnockoutOrder | null>(null);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch(ORDER_URL, { cache: 'no-store' });
        if (!r.ok) return;
        const v = (await r.json()) as KnockoutOrder;
        if (alive) setOrder(v);
      } catch {
        /* the console may be offline: keep the last known order */
      }
    };
    void load();
    const t = setInterval(load, pollMs);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pollMs]);
  return order;
}

const GENDER_LABEL = { male: 'Мужчины', female: 'Женщины' } as const;
const STATUS_LABEL = { done: 'Завершена', current: 'Сейчас бегут', next: 'Следующая', waiting: '' } as const;

function runnerName(r: KnockoutOrderPair['runners'][number]): string {
  return r ? `${r.firstName} ${r.lastName}` : 'Ожидает соперника';
}

/** Wide plaques: «01 · МУЖЧИНЫ · ИМЯ ФАМИЛИЯ × ИМЯ ФАМИЛИЯ · Пара 3», alternating М/Ж as in the queue. */
export function KnockoutOrderBoard({ order }: { order: KnockoutOrder | null }) {
  const pairs = order?.pairs ?? [];
  const twoColumns = pairs.length > 8;
  return (
    <div style={styles.card}>
      <div style={styles.headerBar}>
        <p style={styles.headerLabel}>Порядок забегов{order?.stageLabel ? ` · ${order.stageLabel}` : ''}</p>
        {pairs.length ? (
          <p style={styles.legend}>
            <span style={styles.legendLive}>■</span> сейчас бегут &nbsp;&nbsp; <span style={styles.legendNext}>▢</span> следующая пара
          </p>
        ) : null}
      </div>
      {pairs.length === 0 ? (
        <p style={styles.muted}>Порядок появится после жеребьёвки.</p>
      ) : (
        <div style={{ ...styles.list, ...(twoColumns ? styles.listTwo : {}) }}>
          {pairs.map((p) => {
            const live = p.status === 'current';
            const next = p.status === 'next';
            return (
              <div
                key={`${p.gender}-${p.stage}-${p.matchNumber}`}
                style={{
                  ...styles.row,
                  ...(p.gender === 'female' ? styles.rowFemale : styles.rowMale),
                  ...(live ? styles.rowLive : {}),
                  ...(next ? styles.rowNext : {}),
                  ...(p.status === 'done' ? styles.rowDone : {}),
                }}
              >
                <span style={styles.order}>{String(p.order).padStart(2, '0')}</span>
                <span
                  style={{ ...styles.gender, ...(p.gender === 'female' ? styles.genderFemale : {}) }}
                  title={GENDER_LABEL[p.gender]}
                >
                  {twoColumns ? (p.gender === 'female' ? 'Ж' : 'М') : GENDER_LABEL[p.gender]}
                </span>
                <span style={styles.names}>
                  <span style={p.winnerIndex === 0 ? styles.winner : undefined}>{runnerName(p.runners[0])}</span>
                  <span style={styles.vs}>×</span>
                  <span style={p.winnerIndex === 1 ? styles.winner : undefined}>{runnerName(p.runners[1])}</span>
                </span>
                {!twoColumns && STATUS_LABEL[p.status] && p.status !== 'done' ? <span style={styles.meta}>{STATUS_LABEL[p.status]}</span> : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

const styles: Record<string, CSSProperties> = {
  card: {
    display: 'flex',
    flexDirection: 'column',
    width: '100%',
    maxWidth: w(2300),
    margin: '0 auto',
    minHeight: h(880),
    borderRadius: w(20),
    borderTop: '2px solid rgba(255,255,255,0.9)',
    border: '1px solid rgba(255, 100, 119, 0.6)',
    boxShadow: '0 0 0 1px rgba(230, 35, 58, 0.45), 0 18px 48px rgba(0,0,0,0.55), 0 0 60px rgba(230, 35, 58, 0.12)',
    background: 'linear-gradient(180deg, #000000 0%, #181818 100%)',
    boxSizing: 'border-box',
    overflow: 'hidden',
  },
  headerBar: { padding: `${h(24)} ${w(22)} ${h(16)}` },
  headerLabel: {
    margin: 0,
    textAlign: 'center',
    background: '#e6233a',
    padding: `${h(20)} ${w(18)}`,
    borderRadius: w(28),
    fontFamily: '"Druk Wide Cyr"',
    fontSize: w(38),
    fontWeight: 500,
    textTransform: 'uppercase',
    color: '#fff',
    fontSynthesis: 'none',
  },
  legend: {
    margin: `${h(12)} 0 0`,
    textAlign: 'center',
    color: 'rgba(230,233,237,0.75)',
    fontFamily: '"Druk Wide Cyr"',
    fontSize: w(18),
    textTransform: 'uppercase',
    fontSynthesis: 'none',
  },
  legendLive: { color: ui.color.red },
  legendNext: { color: '#fff' },
  list: {
    display: 'grid',
    gridTemplateColumns: '1fr',
    gridAutoFlow: 'row',
    gap: `${h(12)} ${w(24)}`,
    padding: `${h(12)} ${w(22)} ${h(24)}`,
  },
  listTwo: {
    gridTemplateColumns: '1fr 1fr',
    gridTemplateRows: 'repeat(8, auto)',
    gridAutoFlow: 'column',
  },
  row: {
    display: 'flex',
    alignItems: 'center',
    gap: w(22),
    padding: `${h(16)} ${w(22)}`,
    borderRadius: w(16),
    color: '#fff',
    textTransform: 'uppercase',
    fontFamily: '"Druk Wide Cyr"',
    fontWeight: 500,
    fontSynthesis: 'none',
    minWidth: 0,
  },
  rowMale: { background: 'rgba(255,255,255,0.08)' },
  rowFemale: { background: 'rgba(230,35,58,0.14)' },
  rowLive: { outline: `3px solid ${ui.color.red}`, background: 'rgba(230,35,58,0.32)' },
  rowNext: { outline: '2px dashed rgba(255,255,255,0.7)' },
  // two columns: tighter type so both full names fit
  rowDone: { opacity: 0.55 },
  order: { fontStyle: 'italic', fontSize: w(30), minWidth: w(56), letterSpacing: '0.02em' },
  gender: {
    fontSize: w(18),
    padding: `${h(6)} ${w(14)}`,
    borderRadius: w(12),
    background: 'rgba(255,255,255,0.16)',
    color: 'rgba(255,255,255,0.85)',
    flexShrink: 0,
    minWidth: w(54),
    textAlign: 'center',
  },
  genderFemale: { background: 'rgba(230,35,58,0.55)', color: '#fff' },
  names: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    alignItems: 'center',
    gap: w(12),
    fontSize: w(21),
    letterSpacing: '0.005em',
    whiteSpace: 'nowrap',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  vs: { color: ui.color.red, fontSize: w(30) },
  winner: { color: ui.color.red },
  meta: {
    fontSize: w(18),
    color: 'rgba(230,233,237,0.75)',
    flexShrink: 0,
    textAlign: 'right',
  },
  muted: { margin: `${h(120)} 0 0`, textAlign: 'center', color: '#8b949e', fontSize: w(30) },
};
