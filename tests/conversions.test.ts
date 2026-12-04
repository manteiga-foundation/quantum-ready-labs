import { describe, expect, test } from 'bun:test';
import { FEED_PATH, NAME, clicksCsv, conversionsFeed, isFeedPath, dataManagerEvents, readClick, readConversion, type ConversionRow } from '../worker/src/conversions';

// Conversions for Google Ads: a scan an ad brought. The page sends Google's click identifiers
// (held in memory from the landing URL) only with the scan view's count, with the page load's
// random number as the order id, so a page load converts once. Nothing about the visitor beyond
// the click identifier, the keyword and the country; rows older than Google's 90-day window go.

const headers = new Headers({ 'cf-ipcountry': 'GB' });
const view = 'a1b2c3d4e5f6a1b2c3d4e5f6';

describe('conversions', () => {
  test('the click identifiers are read as Google writes them; anything else is dropped', () => {
    expect(readClick({ gclid: 'Cj0KCQ-a_1', gbraid: '0AAA', wbraid: 'w.1~x' })).toEqual({ gclid: 'Cj0KCQ-a_1', gbraid: '0AAA', wbraid: 'w.1~x' });
    expect(readClick({ gclid: '<b>', gbraid: 1, wbraid: 'x'.repeat(600) })).toEqual({ gclid: '', gbraid: '', wbraid: '' });
  });

  test('a scan view with a click identifier and the page load\'s number is one conversion; any other view, no identifier or no number is none', () => {
    const row = readConversion({ path: '/scan/example.com', view, gclid: 'Cj0-qrl', utm_term: 'quantum ready test' }, headers, 1_800_000_000_000);
    expect(row).toEqual({ created_at: 1_800_000_000_000, name: NAME, order_id: `scan-${view}`, gclid: 'Cj0-qrl', gbraid: '', wbraid: '', utm_term: 'quantum ready test', country: 'GB' });
    expect(readConversion({ path: '/es/scan/example.com', view, wbraid: 'w1' }, headers, 1)?.wbraid).toBe('w1');
    expect(readConversion({ path: '/', view, gclid: 'Cj0-qrl' }, headers, 1)).toBeNull();
    expect(readConversion({ path: '/r/AbC', view, gclid: 'Cj0-qrl' }, headers, 1)).toBeNull();
    expect(readConversion({ path: '/scan/example.com', view }, headers, 1)).toBeNull();
    expect(readConversion({ path: '/scan/example.com', view: 'nope', gclid: 'Cj0-qrl' }, headers, 1)).toBeNull();
  });

  test('the click-conversion file and the Data Manager events', () => {
    const rows: ConversionRow[] = [
      { created_at: Date.parse('2026-12-04T15:07:01Z'), name: NAME, order_id: `scan-${view}`, gclid: 'Cj0-one', gbraid: '', wbraid: '', utm_term: '', country: 'US' },
      { created_at: Date.parse('2026-12-04T16:00:00Z'), name: NAME, order_id: 'scan-ios', gclid: '', gbraid: '', wbraid: 'w-ios', utm_term: '', country: 'US' },
    ];
    expect(clicksCsv(rows)).toBe(
      'Parameters:TimeZone=+0000\n' +
        'Google Click ID,Conversion Name,Conversion Time,Conversion Value,Conversion Currency,Order ID\n' +
        `Cj0-one,QRL scan started,2026-12-04 15:07:01,,,scan-${view}\n`,
    );
    expect(dataManagerEvents(rows)).toEqual([
      { destinationReferences: [NAME], transactionId: `scan-${view}`, eventTimestamp: '2026-12-04T15:07:01Z', eventSource: 'WEB', adIdentifiers: { gclid: 'Cj0-one' } },
      { destinationReferences: [NAME], transactionId: 'scan-ios', eventTimestamp: '2026-12-04T16:00:00Z', eventSource: 'WEB', adIdentifiers: { wbraid: 'w-ios' } },
    ]);
  });
});

describe('the click file Google Ads fetches on a schedule', () => {
  const row: ConversionRow = { created_at: Date.parse('2026-12-04T15:07:01Z'), name: NAME, order_id: 'scan-feed', gclid: 'Cj0-feed', gbraid: '', wbraid: '', utm_term: '', country: 'US' };
  const asked: unknown[][] = [];
  const DB = { prepare: (sql: string) => ({ bind: (...args: unknown[]) => ({ all: async () => { asked.push([sql, ...args]); return { results: [row] }; } }) }) };
  const get = (headers: Record<string, string> = {}) => new Request(`https://quantumreadylabs.com${FEED_PATH}`, { headers });
  const basic = (u: string, p: string) => ({ authorization: `Basic ${btoa(`${u}:${p}`)}` });

  test('outside Access at /api/feeds/google-ads.csv, behind a password Google keeps; absent until the password is set', async () => {
    expect(FEED_PATH).toBe('/api/feeds/google-ads.csv');
    expect((await conversionsFeed(get(), { DB })).status).toBe(404);
    const env = { DB, ADS_FEED_PASSWORD: 'a-long-feed-secret' };
    const none = await conversionsFeed(get(), env);
    expect(none.status).toBe(401);
    expect(none.headers.get('www-authenticate')).toContain('Basic');
    expect((await conversionsFeed(get(basic('google-ads', 'nope')), env)).status).toBe(401);
    expect((await conversionsFeed(get({ authorization: 'Basic %%%' }), env)).status).toBe(401);
    expect(asked).toEqual([]);
    const ok = await conversionsFeed(get(basic('google-ads', 'a-long-feed-secret')), env);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    expect(await ok.text()).toBe(clicksCsv([row]));
    expect(String(asked[0][0])).toContain('WHERE created_at > ?');
    expect(Number(asked[0][1])).toBeGreaterThan(Date.now() - 91 * 86400_000);
    // Data Manager connects one HTTPS source to one conversion action, and reads only a path ending
    // .csv: /api/feeds/google-ads/<the action's name as a slug>.csv keeps that action's rows.
    const one = (slug: string) => conversionsFeed(new Request(`https://quantumreadylabs.com/api/feeds/google-ads/${slug}.csv`, { headers: basic('google-ads', 'a-long-feed-secret') }), env);
    // One action's file is the Data Manager layout: a header row first, every identifier, the time with its zone.
    // Data Manager will not read a file without a data row: one example row stands under the header,
    // kind=example, dated 2000, long outside the 90 days Data Manager reads (HTTPS sources offer no filter).
    const lines = (await (await one('qrl-scan-started')).text()).split('\n');
    expect(lines[0]).toBe('order_id,conversion_time,gclid,gbraid,wbraid,kind');
    expect(lines[1]).toBe('example,2000-01-01T00:00:00+00:00,example,,,example');
    expect(lines.slice(2)).toEqual(['scan-feed,2026-12-04T15:07:01+00:00,Cj0-feed,,,conversion', '']);
    expect((await one('something-else')).status).toBe(404);
    expect(isFeedPath('/api/feeds/google-ads/qrl-scan-started.csv')).toBe(true);
    expect(isFeedPath('/api/feeds/google-ads.csv')).toBe(true);
    expect(isFeedPath('/api/feeds/other.csv')).toBe(false);
  });
});
