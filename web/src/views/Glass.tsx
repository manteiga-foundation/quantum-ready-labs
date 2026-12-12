import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { loadGlass } from '../api';
import type { GlassData } from '../glass/data';
import type { Glass as Mounted } from '../glass/mount';
import { lastVisit } from '../glass/since';

/** Below this width the stage would be scaled past reading; the figures are all in the sections under it. */
const WIDE = '(min-width: 960px)';
/** A glass left open looks for new figures this often, while its tab is the one in front. The edge keeps a counted glass as long (worker/src/glass.ts). */
const REFRESH_MS = 15 * 60_000;

/** What these figures are compared with for the mark of the new: the figures of the visit before (kept in this browser only). */
function since(data: GlassData): number | null {
  let kept: Storage | null = null;
  try {
    kept = window.localStorage;
  } catch {
    // A browser that refuses storage: every visit is a first one.
  }
  return lastVisit(kept, Date.now(), data.generatedAt);
}

/**
 * The glass: the head of the private metrics view, edge to edge under the top bar. The instrument
 * itself (web/src/glass, with three.js) is fetched only when this is shown, on a screen wide enough
 * to read it.
 */
export function Glass() {
  const band = useRef<HTMLElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches);
  const [note, setNote] = useState<string | null>('Loading the overview.');

  useEffect(() => {
    const query = window.matchMedia(WIDE);
    const changed = () => setWide(query.matches);
    query.addEventListener('change', changed);
    return () => query.removeEventListener('change', changed);
  }, []);

  // The band is never taller than what the window leaves under the top bar.
  useLayoutEffect(() => {
    const el = band.current;
    if (!el) return;
    const measure = () => el.style.setProperty('--glass-top', `${Math.round(el.getBoundingClientRect().top + window.scrollY)}px`);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [wide]);

  useEffect(() => {
    const el = host.current;
    if (!wide || !el) return;
    let glass: Mounted | null = null;
    let gone = false;
    let timer = 0;
    setNote('Loading the overview.');
    (async () => {
      try {
        const [{ mountGlass }, data] = await Promise.all([import('../glass/mount'), loadGlass()]);
        if (gone) return;
        if ('error' in data) return setNote(data.error);
        const mounted = await mountGlass(el, data, since(data));
        if (gone) return mounted.destroy();
        glass = mounted;
        setNote(null);
        timer = window.setInterval(async () => {
          if (document.hidden) return;
          const next = await loadGlass();
          if (!gone && !('error' in next)) mounted.update(next, since(next));
        }, REFRESH_MS);
      } catch {
        // No WebGL here, or the instrument's code did not arrive: the view under it is complete without it.
        if (!gone) setNote('The overview could not be drawn in this browser. Every figure is in the sections below.');
      }
    })();
    return () => {
      gone = true;
      window.clearInterval(timer);
      glass?.destroy();
    };
  }, [wide]);

  if (!wide) return null;
  return (
    <section className="glass" data-testid="glass" aria-label="Overview" ref={band}>
      <div className="glass-host" ref={host} />
      {note && <p className="glass-note notice">{note}</p>}
    </section>
  );
}
