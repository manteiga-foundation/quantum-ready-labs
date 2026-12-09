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

/** Google's click identifiers on the landing URL (gclid; gbraid or wbraid on Apple devices), read
 * once when the page loads and held in memory, only those present. They ride with the scan view's
 * count and with a request for the whole-organization report, the two conversions Google Ads is
 * told about (worker/src/conversions.ts); the landing count never carries them. */
const CLICK_ID = /^[A-Za-z0-9._~-]{1,512}$/;
const CLICK: Partial<Record<'gclid' | 'gbraid' | 'wbraid', string>> =
  typeof location === 'undefined'
    ? {}
    : Object.fromEntries(
        (['gclid', 'gbraid', 'wbraid'] as const).flatMap((k) => {
          const v = new URLSearchParams(location.search).get(k) ?? '';
          return CLICK_ID.test(v) ? [[k, v]] : [];
        }),
      );
/** The page load's random number: the conversion's order id, so a page load converts once. Memory only. */
const VIEW = typeof crypto !== 'undefined' ? [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('') : '';

/** What an ad left with this page load, for a request made on it: the landing page's campaign tags,
 * and Google's click identifiers with the page load's number when an ad brought the visit. */
export function adContext(): Record<string, string> {
  return { ...campaignTags(), ...(Object.keys(CLICK).length ? { ...CLICK, view: VIEW } : {}) };
}

/** Counts one visit. Best effort, never retried; the private metrics view is not counted. */
export function countVisit(locale: string): void {
  if (location.pathname.endsWith('/metrics')) return;
  const scan = /^(\/[a-z]{2})?\/scan(\/|$)/.test(location.pathname);
  const body = JSON.stringify({
    path: location.pathname,
    locale,
    referrer: referrerHost(),
    ...campaignTags(),
    ...(scan && Object.keys(CLICK).length ? { ...CLICK, view: VIEW } : {}),
  });
  try {
    fetch('/api/visit', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // counting is never worth an error
  }
}
