import { describe, expect, test } from 'bun:test';
import { NAME, clicksCsv, dataManagerEvents, readClick, readConversion, type ConversionRow } from '../worker/src/conversions';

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
