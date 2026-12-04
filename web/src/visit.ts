// One visit counted per page shown: the path as asked for, the language, the referring host (when
// not our own) and the campaign tags. Nothing is stored in the browser; the edge keeps only the view.

const OWN = new Set(['quantumreadylabs.com', 'www.quantumreadylabs.com', typeof location !== 'undefined' ? location.hostname : '']);

function referrerHost(): string {
  try {
    const h = new URL(document.referrer).hostname;
    return OWN.has(h) ? '' : h;
  } catch {
    return '';
  }
}

const TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term'] as const;
type Tags = Record<(typeof TAGS)[number], string>;

/** The campaign tags of the page someone landed on, held in memory for this page load only, so the
 * scan an ad leads to is counted with the ad's tags. Never written to storage or a cookie. */
let landing: Tags | null = null;

function campaignTags(): Tags {
  const params = new URLSearchParams(location.search);
  const here = Object.fromEntries(TAGS.map((k) => [k, params.get(k) ?? ''])) as Tags;
  if (TAGS.some((k) => here[k])) landing = here;
  return landing ?? here;
}

/** Counts one visit. Best effort, never retried; the private metrics view is not counted. */
export function countVisit(locale: string): void {
  if (location.pathname.endsWith('/metrics')) return;
  const body = JSON.stringify({
    path: location.pathname,
    locale,
    referrer: referrerHost(),
    ...campaignTags(),
  });
  try {
    fetch('/api/visit', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // counting is never worth an error
  }
}
