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

/** Counts one visit. Best effort, never retried; the private metrics view is not counted. */
export function countVisit(locale: string): void {
  if (location.pathname.endsWith('/metrics')) return;
  const params = new URLSearchParams(location.search);
  const body = JSON.stringify({
    path: location.pathname,
    locale,
    referrer: referrerHost(),
    utm_source: params.get('utm_source') ?? '',
    utm_medium: params.get('utm_medium') ?? '',
    utm_campaign: params.get('utm_campaign') ?? '',
  });
  try {
    fetch('/api/visit', { method: 'POST', headers: { 'content-type': 'application/json' }, body, keepalive: true }).catch(() => {});
  } catch {
    // counting is never worth an error
  }
}
