import { describe, expect, test } from 'bun:test';
import { mailKind, orgRequestView, readOrgRequest, storeOrgRequest, type OrgRequestRow } from '../worker/src/org-requests';
import { decideRateLimit, RATE_LIMITS } from '../worker/src/policy';
import { offersOrgReport } from '../web/src/org-offer';
import { NAME, ORG_NAME, conversionsFeed, readOrgConversion, type ConversionRow } from '../worker/src/conversions';

// The whole-organization report: under a finished result the page offers one report covering every
// public host of the organization, for a work email. The request is stored with the host it began
// from and the result it was made under; a person prepares the report and sends it. Nothing is sent
// by the edge.

const headers = new Headers({ 'cf-ipcountry': 'US' });
const now = 1_800_000_000_000;

describe('a request for the whole-organization report', () => {
  test('is read from the body: the address lower-cased, the host parsed as every target is, the result it was made under, the language and the ad tags', () => {
    const read = readOrgRequest(
      { email: '  Ana.Silva@Bank.example ', host: 'WWW.Bank.example', scanId: 'AbCdEfGhIjKl', locale: 'pt', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'qrl-search', utm_term: 'pqc scanner' },
      headers,
      now,
    );
    expect(read).toEqual({
      ok: true,
      row: { created_at: now, email: 'ana.silva@bank.example', host: 'www.bank.example', scan_id: 'AbCdEfGhIjKl', locale: 'pt', country: 'US', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'qrl-search', utm_term: 'pqc scanner' },
    });
  });

  test('needs a valid address and a host name; an IP address has no organization to look up', () => {
    const bad = (body: Record<string, unknown>) => readOrgRequest(body, headers, now);
    expect(bad({ email: 'not-an-address', host: 'bank.example' })).toEqual({ ok: false, code: 'email', error: 'A valid email is required.' });
    expect(bad({ email: `${'a'.repeat(250)}@b.example`, host: 'bank.example' })).toMatchObject({ ok: false, code: 'email' });
    expect(bad({ email: 'a@b.example' })).toMatchObject({ ok: false, code: 'host' });
    expect(bad({ email: 'a@b.example', host: 'not a host' })).toMatchObject({ ok: false, code: 'host' });
    expect(bad({ email: 'a@b.example', host: '203.0.113.7' })).toMatchObject({ ok: false, code: 'host' });
    expect(bad({ email: 'a@b.example', host: '2001:db8::1' })).toMatchObject({ ok: false, code: 'host' });
  });

  test('keeps only what it knows: an unknown language is English, a malformed result id is dropped, tags are trimmed', () => {
    const read = readOrgRequest({ email: 'a@b.example', host: 'bank.example:443', scanId: 'demo-protected', locale: 'xx', utm_term: 'k'.repeat(300) }, new Headers(), now);
    expect(read).toMatchObject({ ok: true, row: { host: 'bank.example', scan_id: '', locale: 'en', country: '', utm_source: '', utm_term: 'k'.repeat(120) } });
  });

  test('a filled trap field is answered as accepted and nothing is kept', () => {
    expect(readOrgRequest({ email: 'bot@b.example', host: 'bank.example', website: 'https://spam.example' }, headers, now)).toEqual({ ok: true, row: null });
  });

  test('the address is told apart for the reader of the list: of the host\'s own domain, another work domain, or a free provider', () => {
    expect(mailKind('ana@bank.example', 'www.bank.example')).toBe('match');
    expect(mailKind('ana@bank.example', 'bank.example')).toBe('match');
    expect(mailKind('ana@it.bank.example', 'portal.bank.example')).toBe('work');
    expect(mailKind('ana@notbank.example', 'bank.example')).toBe('work');
    expect(mailKind('ana@gmail.com', 'bank.example')).toBe('free');
    expect(mailKind('ana@yahoo.co.uk', 'bank.example')).toBe('free');
    expect(mailKind('ana@proton.me', 'bank.example')).toBe('free');
    // A free provider scanning itself is still a free address.
    expect(mailKind('someone@gmail.com', 'gmail.com')).toBe('free');
  });
});

describe('when the page offers it', () => {
  test('under any assessed result for a host name; never for an address, an unreachable host or a scan that did not run', () => {
    for (const stage of ['exposed', 'at-risk', 'protected', 'ready', 'inconclusive'] as const) expect({ stage, offered: offersOrgReport('www.bank.example', stage) }).toEqual({ stage, offered: true });
    expect(offersOrgReport('www.bank.example', 'unreachable')).toBe(false);
    expect(offersOrgReport('203.0.113.7', 'protected')).toBe(false);
    expect(offersOrgReport('2001:db8::1', 'protected')).toBe(false);
    expect(offersOrgReport(null, 'protected')).toBe(false);
    expect(offersOrgReport('', 'protected')).toBe(false);
  });
});

describe('keeping a request', () => {
  const row: OrgRequestRow = { created_at: now, email: 'ana@bank.example', host: 'www.bank.example', scan_id: 'AbCdEfGhIjKl', locale: 'en', country: 'US', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'qrl-search', utm_term: 'pqc scanner' };
  const fakeDb = (existing: { id: number } | null) => {
    const asked: { sql: string; args: unknown[]; how: string }[] = [];
    const db = {
      prepare: (sql: string) => ({
        bind: (...args: unknown[]) => ({
          first: async () => (asked.push({ sql, args, how: 'first' }), existing),
          run: async () => (asked.push({ sql, args, how: 'run' }), {}),
        }),
      }),
    };
    return { db, asked };
  };

  test('one row per address and host in a day: the same person pressing twice is one request', async () => {
    const fresh = fakeDb(null);
    expect(await storeOrgRequest(fresh.db, row)).toBe('stored');
    expect(fresh.asked.map((a) => a.how)).toEqual(['first', 'run']);
    expect(fresh.asked[0].sql).toContain('FROM org_requests WHERE email = ? AND host = ? AND created_at > ?');
    expect(fresh.asked[0].args).toEqual(['ana@bank.example', 'www.bank.example', now - 86400_000]);
    expect(fresh.asked[1].sql).toStartWith('INSERT INTO org_requests');
    expect(fresh.asked[1].args).toEqual([now, 'ana@bank.example', 'www.bank.example', 'AbCdEfGhIjKl', 'en', 'US', 'google', 'cpc', 'qrl-search', 'pqc scanner']);
    const again = fakeDb({ id: 7 });
    expect(await storeOrgRequest(again.db, row)).toBe('duplicate');
    expect(again.asked.map((a) => a.how)).toEqual(['first']);
  });

  test('five requests per caller in ten minutes, then a wait', () => {
    expect(RATE_LIMITS.request).toEqual({ max: 5, windowS: 600 });
    expect(decideRateLimit({ kind: 'request', count: 4, windowStart: now, now })).toEqual({ allowed: true });
    expect(decideRateLimit({ kind: 'request', count: 5, windowStart: now, now })).toMatchObject({ allowed: false });
  });

  test('the private list shows each request with the result it was made under and where the visit came from', () => {
    expect(orgRequestView({ ...row, stage: 'at-risk', score: 41 })).toEqual({
      email: 'ana@bank.example',
      kind: 'match',
      host: 'www.bank.example',
      scanId: 'AbCdEfGhIjKl',
      stage: 'at-risk',
      score: 41,
      locale: 'en',
      country: 'US',
      source: 'google',
      term: 'pqc scanner',
      createdAt: new Date(now).toISOString(),
    });
    // A request whose result is gone (or was never stored) still lists, without a stage.
    expect(orgRequestView({ ...row, email: 'x@gmail.com', scan_id: '', utm_source: '', utm_term: '', stage: null, score: null })).toMatchObject({ kind: 'free', scanId: '', stage: null, score: null, source: '', term: '' });
  });
});

describe('the request as a conversion for Google Ads', () => {
  const view = 'a1b2c3d4e5f6a1b2c3d4e5f6';

  test('a request an ad brought is one conversion per page load, under its own name; without a click identifier or the page load\'s number it is none', () => {
    expect(ORG_NAME).toBe('QRL organization scan requested');
    expect(readOrgConversion({ view, gclid: 'Cj0-org', utm_term: 'pqc scanner' }, headers, now)).toEqual({
      created_at: now,
      name: ORG_NAME,
      order_id: `org-${view}`,
      gclid: 'Cj0-org',
      gbraid: '',
      wbraid: '',
      utm_term: 'pqc scanner',
      country: 'US',
    });
    expect(readOrgConversion({ view, wbraid: 'w1' }, headers, now)?.wbraid).toBe('w1');
    expect(readOrgConversion({ view }, headers, now)).toBeNull();
    expect(readOrgConversion({ view: 'nope', gclid: 'Cj0-org' }, headers, now)).toBeNull();
  });

  test('Data Manager reads each action from its own file: the request\'s rows never mix with the scans\'', async () => {
    const rows: ConversionRow[] = [
      { created_at: Date.parse('2026-12-09T15:00:00Z'), name: NAME, order_id: 'scan-1', gclid: 'Cj0-scan', gbraid: '', wbraid: '', utm_term: '', country: 'US' },
      { created_at: Date.parse('2026-12-09T15:05:00Z'), name: ORG_NAME, order_id: 'org-1', gclid: 'Cj0-org', gbraid: '', wbraid: '', utm_term: '', country: 'US' },
    ];
    const DB = { prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) };
    const env = { DB, ADS_FEED_PASSWORD: 'a-long-feed-secret' };
    const one = async (slug: string) => {
      const res = await conversionsFeed(new Request(`https://quantumreadylabs.com/api/feeds/google-ads/${slug}.csv`, { headers: { authorization: `Basic ${btoa('google-ads:a-long-feed-secret')}` } }), env);
      return { status: res.status, lines: (await res.text()).trim().split('\n').slice(2) };
    };
    expect(await one('qrl-organization-scan-requested')).toEqual({ status: 200, lines: ['org-1,2026-12-09T15:05:00+00:00,Cj0-org,,,conversion'] });
    expect(await one('qrl-scan-started')).toEqual({ status: 200, lines: ['scan-1,2026-12-09T15:00:00+00:00,Cj0-scan,,,conversion'] });
  });
});
