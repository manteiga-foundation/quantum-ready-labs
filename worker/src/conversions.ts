// Conversions for Google Ads: a scan an ad brought, and a request for the whole-organization report
// made after one. The campaign auto-tags its clicks, so the landing URL carries gclid (gbraid or
// wbraid on Apple devices). The page holds them in memory and sends them only with the scan view's
// count and with the request, with the page load's random number (web/src/visit.ts), so a page load
// converts once per action; the edge keeps one row per page load and action in `conversions` and
// drops rows past Google's 90-day click window. Behind Access, the metrics view links Google's
// click-conversion file and Data Manager events (no email here: Google is told of the click only).

import { visitPath } from './visits';

export const NAME = 'QRL scan started';
/** A request for the whole-organization report (worker/src/org-requests.ts): the lead. */
export const ORG_NAME = 'QRL organization scan requested';
/** Every conversion action, by the exact name it has in Google Ads. */
export const NAMES = [NAME, ORG_NAME] as const;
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

/** A request for the whole-organization report carrying a click identifier and the page load's number: one conversion. */
export function readOrgConversion(body: Record<string, unknown>, headers: Headers, now: number): ConversionRow | null {
  const click = readClick(body);
  const view = typeof body.view === 'string' && VIEW.test(body.view) ? body.view : '';
  if (!view || !(click.gclid || click.gbraid || click.wbraid)) return null;
  return {
    created_at: now,
    name: ORG_NAME,
    order_id: `org-${view}`,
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

interface FeedEnv {
  DB: { prepare(sql: string): { bind(...args: unknown[]): { all(): Promise<{ results: unknown[] }> } } };
  /** The password Google Ads keeps for the scheduled upload (user `google-ads`); no feed without it. */
  ADS_FEED_PASSWORD?: string;
}

/** The conversions of Google's 90-day click window, oldest first. */
export async function recentConversions(env: FeedEnv): Promise<ConversionRow[]> {
  const since = Date.now() - RETENTION_DAYS * 86400_000;
  return (await env.DB.prepare('SELECT created_at, name, order_id, gclid, gbraid, wbraid, utm_term, country FROM conversions WHERE created_at > ? ORDER BY created_at').bind(since).all()).results as ConversionRow[];
}

export const FEED_PATH = '/api/feeds/google-ads.csv';
/** An action's name as Data Manager reads it in a path: `QRL scan started` -> `qrl-scan-started`. */
const actionSlug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const ONE_ACTION = /^\/api\/feeds\/google-ads\/([a-z0-9-]+)\.csv$/;
/** The feed of every action, or of one: Data Manager connects one HTTPS source to one action. */
export const isFeedPath = (path: string) => path === FEED_PATH || ONE_ACTION.test(path);
const FEED_USER = 'google-ads';

/** Basic authentication as Google Ads' scheduled upload sends it, compared in constant time. */
async function feedAuthorized(request: Request, password: string): Promise<boolean> {
  const m = (request.headers.get('authorization') ?? '').match(/^Basic\s+([A-Za-z0-9+/=]+)$/);
  let given = '';
  try {
    given = m ? atob(m[1]) : '';
  } catch {
    return false;
  }
  const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  const [a, b] = await Promise.all([digest(given), digest(`${FEED_USER}:${password}`)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** The click file Google Ads fetches on a schedule (Goals, Conversions, Uploads, Schedules): the
 *  metrics view's file, outside Access (Google cannot sign in there), behind its own password. */
export async function conversionsFeed(request: Request, env: Partial<FeedEnv>): Promise<Response> {
  const headers = { 'cache-control': 'private, no-store' };
  if (!env.ADS_FEED_PASSWORD || !env.DB) return new Response('Not found', { status: 404, headers });
  if (!(await feedAuthorized(request, env.ADS_FEED_PASSWORD))) {
    return new Response('Unauthorized', { status: 401, headers: { ...headers, 'www-authenticate': 'Basic realm="conversions", charset="UTF-8"' } });
  }
  // Data Manager connects one HTTPS source to one conversion action and reads only a path ending
  // .csv: /api/feeds/google-ads/<slug>.csv keeps that action's rows.
  const one = new URL(request.url).pathname.match(ONE_ACTION)?.[1];
  const action = one ? NAMES.find((name) => actionSlug(name) === one) : undefined;
  if (one && !action) return new Response('Not found', { status: 404, headers });
  const rows = (await recentConversions(env as FeedEnv)).filter((r) => !action || r.name === action);
  const body = action ? dataManagerCsv(rows) : clicksCsv(rows);
  return new Response(body, { headers: { ...headers, 'content-type': 'text/csv; charset=utf-8' } });
}

/** The file a Data Manager HTTPS connection reads (one per conversion action): a header row first,
 *  which it offers as the fields to map; every click identifier (gbraid and wbraid too, which the
 *  legacy click file cannot carry); the time with its zone. */
export function dataManagerCsv(rows: ConversionRow[]): string {
  const lines = ['order_id,conversion_time,gclid,gbraid,wbraid,kind'];
  // Data Manager will not read a file without a data row: one example row always stands under the
  // header (kind=example), dated 2000, long outside the 90 days Data Manager reads; its made-up click
  // identifier could never match a click either. HTTPS sources offer no filter to leave it out.
  lines.push('example,2000-01-01T00:00:00+00:00,example,,,example');
  for (const r of rows) lines.push([r.order_id, `${utc(r.created_at)}+00:00`, r.gclid, r.gbraid, r.wbraid, 'conversion'].map(csvCell).join(','));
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
