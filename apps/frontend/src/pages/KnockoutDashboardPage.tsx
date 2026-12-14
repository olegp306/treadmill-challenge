import { useEffect, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/700.css';
import { KnockoutDashboard } from '../features/knockout-dashboard/KnockoutDashboard';
import {
  LOCAL_SOURCES,
  demoDashboard,
  resolveEventMode,
  useKnockoutDashboard,
  type DashboardSources,
} from '../features/knockout-dashboard/dashboardData';

/**
 * `/leaderboard/knockout` — 1K Knockout dashboard for the iPad (Figma «Бриф Олег»).
 *
 * Switches by itself between the live dashboard and the final one when the operator presses
 * «Idle завершения ивента» on the console (`eventMode` in `GET /knockout/api/order`).
 *
 *   ?mode=final | live          force a mode (rehearsal / fallback)
 *   ?tab=female | male | queue  pin a tab, no auto-switch
 *   ?home=0                     hide «На главную»
 *   ?demo=1 | final             demo data without the console
 *   ?rotate=N                   seconds between automatic tab switches (default: console board interval)
 */
export function KnockoutDashboardScreen({
  sources = LOCAL_SOURCES,
  homeHref = '/',
}: {
  sources?: DashboardSources;
  homeHref?: string | null;
}) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const demo = params.get('demo');
  const live = useKnockoutDashboard(sources, 2500, !demo);
  const data = useMemo(() => (demo ? demoDashboard(demo) : live), [demo, live]);
  const mode = resolveEventMode(data.bracket, data.order, params.get('mode'));
  const tabRaw = params.get('tab');
  const pinnedTab = tabRaw === 'female' || tabRaw === 'male' || tabRaw === 'queue' ? tabRaw : null;
  const rotate = Number(params.get('rotate'));
  const showHome = homeHref && params.get('home') !== '0';

  useEffect(() => {
    const prev = document.title;
    document.title = mode === 'final' ? '1K Knockout — итоги' : '1K Knockout — турнир';
    return () => {
      document.title = prev;
    };
  }, [mode]);

  return (
    <KnockoutDashboard
      bracket={data.bracket}
      order={data.order}
      mode={mode}
      homeHref={showHome ? homeHref : null}
      onHome={showHome ? () => navigate(homeHref) : undefined}
      pinnedTab={pinnedTab}
      rotateSeconds={Number.isFinite(rotate) && rotate > 0 ? rotate : undefined}
    />
  );
}

export default function KnockoutDashboardPage() {
  return <KnockoutDashboardScreen />;
}
