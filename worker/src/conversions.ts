// Conversions for Google Ads: a scan an ad brought. The campaign auto-tags its clicks, so the
// landing URL carries gclid (gbraid or wbraid on Apple devices). The page holds them in memory and
// sends them only with the scan view's count, with the page load's random number (web/src/visit.ts),
// so a page load converts once; the edge keeps one row per page load in `conversions` and drops
// rows past Google's 90-day click window. Behind Access, the metrics view links Google's
// click-conversion file and Data Manager events (no email here: the scanner asks for none).

import { visitPath } from './visits';

export const NAME = 'QRL scan started';
export const RETENTION_DAYS = 90;

export interface Click {
  gclid: string;
  gbraid: string;
  wbraid: string;
}
const KEYS = ['gclid', 'gbraid', 'wbraid'] as const;
const ID = /^[A-Za-z0-9._~-]{1,512}$/;
const VIEW = /^[0-9a-f]{24}$/;

export function readClick(b: Record<string, unknown> | null | undefined): Click {
  const one = (v: unknown) => (typeof v === 'string' && ID.test(v) ? v : '');
  return { gclid: one(b?.gclid), gbraid: one(b?.gbraid), wbraid: one(b?.wbraid) };
}

export interface ConversionRow extends Click {
  created_at: number;
  name: string;
  order_id: string;
  utm_term: string;
  country: string;
}

/** A scan view's count carrying a click identifier and the page load's number: one conversion. */
export function readConversion(body: Record<string, unknown>, headers: Headers, now: number): ConversionRow | null {
  const path = typeof body.path === 'string' ? visitPath(body.path) : null;
  if (!path || !path.endsWith('/scan')) return null;
  const click = readClick(body);
  const view = typeof body.view === 'string' && VIEW.test(body.view) ? body.view : '';
  if (!view || !(click.gclid || click.gbraid || click.wbraid)) return null;
  return {
    created_at: now,
    name: NAME,
    order_id: `scan-${view}`,
    ...click,
    utm_term: typeof body.utm_term === 'string' ? body.utm_term.slice(0, 120) : '',
    country: (headers.get('cf-ipcountry') ?? '').slice(0, 2),
  };
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19);

/** Google's click-conversion file: the time zone row, Google's headers, one row per Google Click ID
 *  (the legacy file has no gbraid or wbraid column; those go in the Data Manager events). */
export function clicksCsv(rows: ConversionRow[]): string {
  const lines = ['Parameters:TimeZone=+0000', 'Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID'];
  for (const r of rows) if (r.gclid) lines.push([r.gclid, r.name, utc(r.created_at).replace('T', ' '), '', '', r.order_id].map(csvCell).join(','));
  return lines.join('\n') + '\n';
}

/** Data Manager events (events.ingest): every click identifier present, nothing empty. */
export function dataManagerEvents(rows: ConversionRow[]): Record<string, unknown>[] {
  return rows.map((r) => ({
    destinationReferences: [r.name],
    transactionId: r.order_id,
    eventTimestamp: `${utc(r.created_at)}Z`,
    eventSource: 'WEB',
    adIdentifiers: Object.fromEntries(KEYS.filter((k) => r[k]).map((k) => [k, r[k]])),
  }));
}
