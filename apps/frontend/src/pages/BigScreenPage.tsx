import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import '@fontsource/montserrat/400.css';
import '@fontsource/montserrat/700.css';
import { BigBracketScreen, type Crop } from '../features/big-screen/BigBracketScreen';
import { demoBracket, useKnockoutBracket, type Gender } from '../features/big-screen/bracketData';

/**
 * `/leaderboard/screen` — 1K Knockout bracket for the big immersive screen (open the URL full-screen on the display PC).
 *
 *   ?g=female | ?g=male        pin one division (default: follows the console / TD Ж↔М alternation)
 *   ?crop=16x9 | ?crop=screen  fit the 16:9 broadcast or only the red «ЭКРАН» zone (default: whole 5:3 master)
 *   ?guides=1                  show the Figma crop zones
 *   ?demo=1 | live | next | final | winner-male | winner-female | end | idle   demo data without the console
 *   ?logo=0 | ?logo=1          hide / show «AMAZING RED» (also: three quick taps on it, remembered on this display)
 *
 *   ?clean=1                   no branding: no «AMAZING RED» (its space stays empty), title just «турнирная сетка»
 *                              (same as the `/leaderboard/screen/clean` path)
 */
export default function BigScreenPage({ clean: cleanRoute = false }: { clean?: boolean }) {
  const [params] = useSearchParams();
  const clean = cleanRoute || params.get('clean') === '1';
  const pinnedRaw = params.get('g');
  const pinned: Gender | null = pinnedRaw === 'female' || pinnedRaw === 'male' ? pinnedRaw : null;
  const cropRaw = params.get('crop');
  const crop: Crop = cropRaw === '16x9' || cropRaw === 'screen' ? cropRaw : 'master';
  const guides = params.get('guides') === '1';
  const demo = params.get('demo');

  const live = useKnockoutBracket(2000, !demo);

  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!demo) return;
    const t = setInterval(() => setTick((x) => x + 1), 10_000);
    return () => clearInterval(t);
  }, [demo]);
  const bracket = useMemo(
    () => (demo ? demoBracket(demo, pinned ?? (tick % 2 ? 'male' : 'female')) : live),
    [demo, tick, live, pinned]
  );

  useEffect(() => {
    const prev = document.title;
    document.title = clean ? 'Турнирная сетка' : '1K Knockout — турнирная сетка';
    return () => {
      document.title = prev;
    };
  }, [clean]);

  return <BigBracketScreen bracket={bracket} pinned={pinned} crop={crop} guides={guides} clean={clean} />;
}
