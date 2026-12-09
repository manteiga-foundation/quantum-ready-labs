// The whole-organization report: under a finished result the page offers one report covering every
// public host of the organization, for a work email. This file reads the request; the edge keeps
// it in `org_requests` and sends nothing. A person prepares the report (the study script scans the
// organization's hosts) and sends it; the private metrics view lists the requests.

import { isCanonicalIpv4, parseTarget } from '../../engine/target';
import type { OrgRequestView } from '../../web/src/fixtures';
import { isLocale, type Locale } from '../../web/src/i18n/locales';

export interface OrgRequestRow {
  created_at: number;
  email: string;
  /** The host the result was for: where the report starts from. Parsed as every target is. */
  host: string;
  /** The result the request was made under; '' when it is not a stored one (a demo, a stale page). */
  scan_id: string;
  locale: Locale;
  country: string;
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
}

export type OrgRequestError = { ok: false; code: 'email' | 'host'; error: string };
/** `row: null` is a request answered as accepted and not kept (the trap field was filled). */
export type OrgRequestRead = { ok: true; row: OrgRequestRow | null } | OrgRequestError;

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const SCAN_ID = /^[A-Za-z0-9_-]{12}$/;
const FIELD_MAX = 120;

const text = (v: unknown) => (typeof v === 'string' ? v.slice(0, FIELD_MAX) : '');

export function readOrgRequest(body: Record<string, unknown>, headers: Headers, now: number): OrgRequestRead {
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || email.length > 254) return { ok: false, code: 'email', error: 'A valid email is required.' };
  let host = '';
  try {
    host = typeof body.host === 'string' ? parseTarget(body.host).host : '';
  } catch {
    host = '';
  }
  // An address has no organization to look up: the report starts from a name.
  if (!host || isCanonicalIpv4(host) || host.includes(':')) return { ok: false, code: 'host', error: 'A host name is required: the report starts from it.' };
  // The page keeps this field hidden from people; only a script fills it.
  if (typeof body.website === 'string' && body.website.trim()) return { ok: true, row: null };
  return {
    ok: true,
    row: {
      created_at: now,
      email,
      host,
      scan_id: typeof body.scanId === 'string' && SCAN_ID.test(body.scanId) ? body.scanId : '',
      locale: isLocale(body.locale) ? body.locale : 'en',
      country: (headers.get('cf-ipcountry') ?? '').slice(0, 2),
      utm_source: text(body.utm_source),
      utm_medium: text(body.utm_medium),
      utm_campaign: text(body.utm_campaign),
      utm_term: text(body.utm_term),
    },
  };
}

const FREE = new Set([
  'gmail.com', 'googlemail.com', 'icloud.com', 'me.com', 'mac.com', 'aol.com', 'msn.com', 'proton.me', 'protonmail.com', 'pm.me',
  'gmx.com', 'gmx.de', 'gmx.net', 'web.de', 'mail.com', 'zoho.com', 'qq.com', '163.com', '126.com', 'naver.com', 'hey.com',
  'fastmail.com', 'tutanota.com', 'tuta.io', 'duck.com', 'yandex.com', 'yandex.ru', 'mail.ru',
]);
const FREE_FAMILY = /^(yahoo|hotmail|outlook|live)\.[a-z.]{2,6}$/;

/** For the reader of the list: an address of the host's own domain, of another work domain, or of a free provider. */
export function mailKind(email: string, host: string): 'match' | 'work' | 'free' {
  const domain = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  if (FREE.has(domain) || FREE_FAMILY.test(domain)) return 'free';
  return host === domain || host.endsWith(`.${domain}`) ? 'match' : 'work';
}

/** The slice of D1 this file uses (the root type-check knows no D1Database). */
interface Db {
  prepare(sql: string): { bind(...args: unknown[]): { first(): Promise<unknown>; run(): Promise<unknown> } };
}

const DAY_MS = 86400_000;

/** Keeps the request: one row per address and host in a day, so pressing twice is one request. */
export async function storeOrgRequest(db: Db, r: OrgRequestRow): Promise<'stored' | 'duplicate'> {
  const seen = await db.prepare('SELECT id FROM org_requests WHERE email = ? AND host = ? AND created_at > ? LIMIT 1').bind(r.email, r.host, r.created_at - DAY_MS).first();
  if (seen) return 'duplicate';
  await db
    .prepare('INSERT INTO org_requests (created_at, email, host, scan_id, locale, country, utm_source, utm_medium, utm_campaign, utm_term) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(r.created_at, r.email, r.host, r.scan_id, r.locale, r.country, r.utm_source, r.utm_medium, r.utm_campaign, r.utm_term)
    .run();
  return 'stored';
}

/** A stored request joined with the result it was made under (absent when that result is gone). */
export function orgRequestView(r: OrgRequestRow & { stage: string | null; score: number | null }): OrgRequestView {
  return {
    email: r.email,
    kind: mailKind(r.email, r.host),
    host: r.host,
    scanId: r.scan_id,
    stage: r.stage,
    score: r.score,
    locale: r.locale,
    country: r.country,
    source: r.utm_source,
    term: r.utm_term,
    createdAt: new Date(r.created_at).toISOString(),
  };
}
