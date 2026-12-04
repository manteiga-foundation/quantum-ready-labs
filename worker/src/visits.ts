// Visits: one row per page view, counted by the page itself after it loads. Nothing identifying is
// kept (no cookie, no address, no id), and the path is reduced to the view: the host someone scans
// and the id of a shared report never land in the visits table. The private metrics view reads the
// summary (visits per day, pages, sources, devices).

import { isLocale, splitPath, type Locale } from '../../web/src/i18n/locales';

export interface VisitRow {
  created_at: number;
  path: string;
  locale: Locale;
  referrer: string; // host only
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string; // the ad's keyword (utm_term={keyword} in a campaign's suffix)
  country: string;
  device: 'mobile' | 'desktop';
}

const FIELD_MAX = 120;

/** The view a path belongs to, prefix kept; null for the pages that are not counted. */
export function visitPath(raw: string): string | null {
  const pathname = raw.split(/[?#]/)[0];
  const { locale, rest } = splitPath(pathname);
  const prefix = locale === 'en' ? '' : `/${locale}`;
  if (rest === '/metrics' || rest.startsWith('/metrics/')) return null;
  const m = rest.match(/^\/(scan|r)(?=\/|$)/);
  const view = m ? `/${m[1]}` : rest;
  return prefix + view;
}

function host(value: unknown): string {
  if (typeof value !== 'string' || !value) return '';
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).hostname.slice(0, FIELD_MAX);
  } catch {
    return '';
  }
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, FIELD_MAX) : '';
}

/** Reads a visit from the posted body and the request's headers; null when the page is not counted. */
export function readVisit(body: Record<string, unknown>, headers: Headers, now: number): VisitRow | null {
  if (typeof body.path !== 'string') return null;
  const path = visitPath(body.path);
  if (!path) return null;
  const ua = headers.get('user-agent') ?? '';
  return {
    created_at: now,
    path,
    locale: isLocale(body.locale) ? body.locale : 'en',
    referrer: host(body.referrer),
    utm_source: text(body.utm_source),
    utm_medium: text(body.utm_medium),
    utm_campaign: text(body.utm_campaign),
    utm_term: text(body.utm_term),
    country: (headers.get('cf-ipcountry') ?? '').slice(0, 2),
    device: /Mobi|Android|iPhone|iPad/.test(ua) ? 'mobile' : 'desktop',
  };
}

const NAMES: Record<string, string> = { '/': 'Home', '/scan': 'Scan', '/r': 'Shared report', '/studies': 'Studies', '/api': 'API' };

/** The page as it reads in the metrics view: the view's name, the language in brackets when not English. */
export function pageName(path: string): string {
  const { locale, rest } = splitPath(path);
  const study = rest.match(/^\/studies\/([^/]+)$/);
  const name = NAMES[rest] ?? (study ? `Study: ${study[1]}` : rest);
  return locale === 'en' ? name : `${name} (${locale})`;
}

export interface VisitCounts {
  days: { day: string; n: number }[];
  pages: { k: string; n: number }[];
  referrers: { k: string; n: number }[];
  sources: { k: string; n: number }[];
  terms: { k: string; n: number }[];
  devices: { k: string; n: number }[];
}

export interface VisitSummary {
  total: number;
  days: { date: string; visits: number }[];
  pages: { page: string; visits: number }[];
  referrers: { source: string; visits: number }[];
  sources: { source: string; visits: number }[];
  terms: { term: string; visits: number }[];
  devices: { desktop: number; mobile: number };
}

/** Fills the window day by day (a quiet day is a zero, not a gap) and names what the counts are of. */
export function summarizeVisits(counts: VisitCounts, now: Date, windowDays: number): VisitSummary {
  const byDay = new Map(counts.days.map((d) => [d.day, d.n]));
  const days: VisitSummary['days'] = [];
  for (let i = windowDays - 1; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 86400_000).toISOString().slice(0, 10);
    days.push({ date, visits: byDay.get(date) ?? 0 });
  }
  const devices = { desktop: 0, mobile: 0 };
  for (const d of counts.devices) if (d.k === 'mobile' || d.k === 'desktop') devices[d.k] = d.n;
  return {
    total: counts.days.reduce((t, d) => t + d.n, 0),
    days,
    pages: counts.pages.map((p) => ({ page: pageName(p.k), visits: p.n })),
    referrers: counts.referrers.map((r) => ({ source: r.k || 'Direct', visits: r.n })),
    sources: counts.sources.map((s) => ({ source: s.k || '(none)', visits: s.n })),
    terms: counts.terms.map((t) => ({ term: t.k, visits: t.n })),
    devices,
  };
}

/** The part of D1 the summary needs; typed here so the tests (bun types, not workers types) can import this module. */
interface CountingDb {
  prepare(sql: string): { bind(...values: unknown[]): { all<T>(): Promise<{ results: T[] }> } };
}

/** The SQL behind the summary: six small aggregates over the window (keywords only where an ad set one). */
export async function visitCounts(db: CountingDb, since: number): Promise<VisitCounts> {
  const group = async (column: string, limit: number, where = '') =>
    (await db.prepare(`SELECT ${column} AS k, COUNT(*) AS n FROM visits WHERE created_at >= ?${where} GROUP BY ${column} ORDER BY n DESC, k LIMIT ${limit}`).bind(since).all<{ k: string; n: number }>()).results;
  const days = (await db.prepare("SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS n FROM visits WHERE created_at >= ? GROUP BY day ORDER BY day").bind(since).all<{ day: string; n: number }>()).results;
  return { days, pages: await group('path', 12), referrers: await group('referrer', 8), sources: await group('utm_source', 8), terms: await group('utm_term', 12, " AND utm_term != ''"), devices: await group('device', 2) };
}
