import { describe, expect, test } from 'bun:test';
import { readVisit, pageName, visitPath, summarizeVisits } from '../worker/src/visits';

// Visits: one row per page view, nothing identifying (no cookie, no address, no id); the path is
// reduced to the view so a scanned host never lands in the visits table.

describe('visits', () => {
  test('the path is reduced to the view: the host of a scan and the id of a share are not kept', () => {
    expect(visitPath('/')).toBe('/');
    expect(visitPath('/es/')).toBe('/es/');
    expect(visitPath('/scan/example.com')).toBe('/scan');
    expect(visitPath('/fr/scan/example.com:8443')).toBe('/fr/scan');
    expect(visitPath('/r/AbC123xyz')).toBe('/r');
    expect(visitPath('/studies/florida-financial-2026q4')).toBe('/studies/florida-financial-2026q4');
    expect(visitPath('/ja/studies')).toBe('/ja/studies');
    expect(visitPath('/api')).toBe('/api');
    expect(visitPath('/metrics')).toBeNull();
    expect(visitPath('/metrics?demo=1')).toBeNull();
    expect(visitPath('/anything/else?x=1#y')).toBe('/anything/else');
  });

  test('a visit is read from the body and the request, trimmed, with the device from the user agent', () => {
    const headers = new Headers({ 'cf-ipcountry': 'US', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1' });
    const row = readVisit({ path: '/scan/example.com', locale: 'en', referrer: 'news.ycombinator.com', utm_source: 'hn', utm_medium: '', utm_campaign: 'x'.repeat(300) }, headers, 1_700_000_000_000);
    expect(row).toEqual({ created_at: 1_700_000_000_000, path: '/scan', locale: 'en', referrer: 'news.ycombinator.com', utm_source: 'hn', utm_medium: '', utm_campaign: 'x'.repeat(120), utm_term: '', country: 'US', device: 'mobile' });
    // The ad's keyword (utm_term={keyword} in the campaign's suffix), trimmed like the other tags.
    expect(readVisit({ path: '/', locale: 'en', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'qrl-search', utm_term: 'quantum ready test' }, headers, 1)?.utm_term).toBe('quantum ready test');
    expect(readVisit({ path: '/', locale: 'en', utm_term: 'k'.repeat(300) }, headers, 1)?.utm_term).toBe('k'.repeat(120));
    expect(readVisit({ path: '/', locale: 'en', utm_term: 42 }, headers, 1)?.utm_term).toBe('');
    expect(readVisit({ path: '/metrics', locale: 'en' }, headers, 1)).toBeNull();
    expect(readVisit({ locale: 'en' }, headers, 1)).toBeNull();
    expect(readVisit({ path: '/', locale: 'xx' }, new Headers(), 1)?.locale).toBe('en');
    expect(readVisit({ path: '/', locale: 'de', referrer: 'https://evil.example/with/path' }, new Headers(), 1)?.referrer).toBe('evil.example');
    expect(readVisit({ path: '/', locale: 'de' }, new Headers({ 'user-agent': 'curl/8.0' }), 1)?.device).toBe('desktop');
  });

  test('page names read as the pages do', () => {
    expect(pageName('/')).toBe('Home');
    expect(pageName('/es/')).toBe('Home (es)');
    expect(pageName('/scan')).toBe('Scan');
    expect(pageName('/fr/scan')).toBe('Scan (fr)');
    expect(pageName('/r')).toBe('Shared report');
    expect(pageName('/studies')).toBe('Studies');
    expect(pageName('/studies/florida-financial-2026q4')).toBe('Study: florida-financial-2026q4');
    expect(pageName('/api')).toBe('API');
    expect(pageName('/somewhere')).toBe('/somewhere');
  });

  test('the summary: visits per day over the window, pages, sources and devices, sorted and named', () => {
    const rows = [
      { day: '2026-11-01', n: 3 },
      { day: '2026-11-03', n: 5 },
    ];
    const out = summarizeVisits({
      days: rows,
      pages: [{ k: '/', n: 6 }, { k: '/scan', n: 2 }],
      referrers: [{ k: '', n: 5 }, { k: 'news.ycombinator.com', n: 3 }],
      sources: [{ k: '', n: 7 }, { k: 'hn', n: 1 }],
      terms: [{ k: 'quantum ready test', n: 2 }, { k: 'pqc scanner', n: 1 }],
      devices: [{ k: 'desktop', n: 5 }, { k: 'mobile', n: 3 }],
    }, new Date('2026-11-04T12:00:00Z'), 4);
    expect(out.terms).toEqual([{ term: 'quantum ready test', visits: 2 }, { term: 'pqc scanner', visits: 1 }]);
    expect(out.total).toBe(8);
    expect(out.days).toEqual([
      { date: '2026-11-01', visits: 3 }, { date: '2026-11-02', visits: 0 }, { date: '2026-11-03', visits: 5 }, { date: '2026-11-04', visits: 0 },
    ]);
    expect(out.pages).toEqual([{ page: 'Home', visits: 6 }, { page: 'Scan', visits: 2 }]);
    expect(out.referrers).toEqual([{ source: 'Direct', visits: 5 }, { source: 'news.ycombinator.com', visits: 3 }]);
    expect(out.sources).toEqual([{ source: '(none)', visits: 7 }, { source: 'hn', visits: 1 }]);
    expect(out.devices).toEqual({ desktop: 5, mobile: 3 });
  });
});
