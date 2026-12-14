import { KnockoutDashboardScreen } from '@local-fe/pages/KnockoutDashboardPage';

/**
 * `/knockout` on the public site — the same 1K Knockout dashboard as the iPad (`/leaderboard/knockout` in the
 * store), without «На главную». Data: `/api/remote/knockout/*`, a cached read-only proxy of the store console.
 * Switches to the final layout by itself when the operator presses «Idle завершения ивента».
 * URL options as on the iPad: ?mode=final|live, ?tab=female|male|queue, ?demo=1|final, ?rotate=N.
 */
const REMOTE_SOURCES = {
  bracketUrl: '/api/remote/knockout/bracket',
  orderUrl: '/api/remote/knockout/order',
};

export default function RemoteKnockoutPage() {
  return <KnockoutDashboardScreen sources={REMOTE_SOURCES} homeHref={null} />;
}
