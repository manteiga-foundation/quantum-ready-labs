// "New since I last looked": what the glass compares its figures with. A visit is one sitting: it
// ends when the glass has not been shown for half an hour, and the next one compares with the
// figures the last one showed. Kept in this browser and nowhere else (one small record in
// localStorage; nothing is sent). Pure: the store and the clock are handed in.

/** The slice of localStorage this module uses. */
export interface Kept {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const KEY = 'qrl.glass.visit';
/** A glass in front asks for new figures every fifteen minutes; twice that without it is the end of a visit. */
const REST = 30 * 60_000;

/**
 * Called each time figures are shown. Returns the moment this visit compares with: when the
 * figures shown at the end of the visit before were counted. Null on a first visit, or where the
 * browser keeps nothing.
 */
export function lastVisit(kept: Kept | null, now: number, generatedAt: string): number | null {
  let was: { since: number | null; seen: number; at: number } | null = null;
  try {
    const v = JSON.parse(kept?.getItem(KEY) ?? 'null') as { since?: unknown; seen?: unknown; at?: unknown } | null;
    if (v && typeof v.seen === 'number' && typeof v.at === 'number') was = { since: typeof v.since === 'number' ? v.since : null, seen: v.seen, at: v.at };
  } catch {
    was = null;
  }
  const since = !was ? null : now - was.at > REST ? was.seen : was.since;
  try {
    kept?.setItem(KEY, JSON.stringify({ since, seen: Math.max(was?.seen ?? 0, Date.parse(generatedAt)), at: now }));
  } catch {
    // Nothing can be kept here: every visit is a first one.
  }
  return since;
}
