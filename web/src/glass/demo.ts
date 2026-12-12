// Emulated figures for the glass: what /metrics?demo=1 draws and what the tests read. Invented
// hosts under .example, deterministic, dated at one fixed moment. Pure: no DOM.
import type { GlassData, GlassHost, HostDetail } from './data';

const AT = Date.parse('2026-12-10T23:41:07.000Z');
const HOUR = 3_600_000;

const STAGE_CYCLE = ['ready', 'protected', 'protected', 'at-risk', 'exposed', 'protected', 'ready', 'unreachable'] as const;
const SCORE: Record<string, number> = { ready: 93, protected: 82, 'at-risk': 47, exposed: 24, unreachable: 0 };
/** Hours since the last scan, by place in the cycle: the exposed and one ready host are recent. */
const AGE = [2, 500, 20, 300, 6, 700, 48, 900];
const WORDS: Record<string, [verdict: string, nextStep: string]> = {
  ready: ['Connections to this host are protected against future quantum decryption, and the foundations are in place.', 'Watch for post-quantum certificates'],
  protected: ['Connections to this host are protected against future quantum decryption.', 'Shorten certificate lifetimes and automate renewal'],
  'at-risk': ['Connections to this host can be recorded today and decrypted later.', 'Enable hybrid post-quantum key exchange (X25519MLKEM768)'],
  exposed: ['Connections to this host can be recorded today and decrypted later. TLS 1.3 is not available.', 'Enable TLS 1.3'],
  unreachable: ['The host did not answer.', ''],
};
const iso = (ms: number): string => new Date(ms).toISOString();

function host(i: number): GlassHost {
  const stage = STAGE_CYCLE[i % 8];
  const name = `host-${String(i + 1).padStart(2, '0')}.example`;
  // The report links open the emulated result of the same stage.
  const lastAt = iso(AT - (AGE[i % 8] + i) * HOUR);
  // One host in twelve was scanned once, that time: a host the scanner had never seen.
  const once = i % 12 === 0;
  const base = { id: `demo-${stage}`, port: 443, firstAt: once ? lastAt : '2026-10-20T12:00:00.000Z', verdict: WORDS[stage][0], nextStep: WORDS[stage][1] };
  const none = { address: null, ms: null, tls13: null, tls12: null, rsaKeyTransport: null, hybrid: [], protocol: null, cipher: null, alpn: null, subject: null, issuer: null, key: null, notBefore: null, notAfter: null, trusted: null };
  const answered = { address: `192.0.2.${i + 1}`, ms: 100 + i, subject: name, trusted: true };
  let detail: HostDetail;
  if (stage === 'unreachable') detail = { ...base, ...none };
  else if (stage === 'exposed')
    detail = { ...base, ...answered, tls13: false, tls12: true, rsaKeyTransport: true, hybrid: [], protocol: 'TLSv1.2', cipher: 'ECDHE-RSA-AES256-GCM-SHA384', alpn: 'http/1.1', issuer: 'Example Issuing CA R1', key: 'RSA-2048', notBefore: '2026-06-01T00:00:00.000Z', notAfter: '2027-06-01T00:00:00.000Z' };
  else
    detail = { ...base, ...answered, tls13: true, tls12: stage !== 'ready', rsaKeyTransport: false, hybrid: stage === 'at-risk' ? [] : ['X25519MLKEM768'], protocol: 'TLSv1.3', cipher: 'TLS_AES_256_GCM_SHA384', alpn: 'h2', issuer: 'Example Issuing CA E1', key: 'EC-P256', notBefore: '2026-11-01T00:00:00.000Z', notAfter: '2027-01-30T00:00:00.000Z' };
  return { host: name, stage, score: Math.max(0, SCORE[stage] - (i % 4)), scans: once ? 1 : 60 - i, lastAt, detail };
}

const week = (end: string, scans: number, hosts: number, downloads: number, ready: number, prot: number, atRisk: number, exposed: number) => ({ end, scans, hosts, downloads, ready, protected: prot, atRisk, exposed });
const day = (date: string, views: number, scanViews: number, scans: number, hosts: number) => ({ date, views, scanViews, scans, hosts });

export function demoGlass(): GlassData {
  return {
    generatedAt: iso(AT),
    totals: { scans: 500, hosts: 200, failures: 25, downloads: 300, opens: 450, views: 800, requests: 1, medianScore: 85 },
    populations: {
      web: { label: 'WEB', hosts: 200, assessed: 190, stages: { exposed: 19, 'at-risk': 38, protected: 76, ready: 57 }, checks: { tls13: 171, hybrid: 133, noRsa: 152, trusted: 188, shortCert: 95, ecdsa: 114, h2: 160, noTls12: 19 }, bands: [0, 2, 17, 0, 10, 28, 0, 6, 70, 38, 19] },
      // Two invented study populations: a small named one, and every study together.
      studies: [
        { label: 'SAMPLE', hosts: 60, assessed: 60, stages: { exposed: 9, 'at-risk': 38, protected: 12, ready: 1 }, checks: { tls13: 51, hybrid: 13, noRsa: 20, trusted: 58, shortCert: 15, ecdsa: 12, h2: 44, noTls12: 1 }, bands: [0, 0, 6, 3, 0, 30, 8, 0, 9, 3, 1] },
        { label: 'ALL STUDIES', hosts: 1500, assessed: 1480, stages: { exposed: 150, 'at-risk': 420, protected: 610, ready: 300 }, checks: { tls13: 1330, hybrid: 910, noRsa: 1000, trusted: 1450, shortCert: 700, ecdsa: 520, h2: 1250, noTls12: 30 }, bands: [0, 20, 130, 0, 100, 320, 0, 0, 410, 300, 200] },
      ],
    },
    days: [day('2026-12-04', 71, 30, 28, 25), day('2026-12-05', 76, 31, 26, 18), day('2026-12-06', 48, 20, 16, 14), day('2026-12-07', 26, 9, 9, 6), day('2026-12-08', 86, 40, 32, 27), day('2026-12-09', 52, 22, 18, 13), day('2026-12-10', 41, 15, 16, 14)],
    weeks: [week('2026-10-29', 60, 40, 30, 10, 30, 12, 6), week('2026-11-05', 50, 30, 40, 12, 22, 10, 5), week('2026-11-12', 55, 28, 35, 15, 25, 10, 4), week('2026-11-19', 48, 25, 30, 14, 22, 8, 3), week('2026-11-26', 20, 12, 18, 6, 9, 3, 2), week('2026-12-03', 2, 2, 8, 1, 1, 0, 0), week('2026-12-10', 145, 110, 90, 45, 65, 22, 10)],
    before: { ready: 20, protected: 50, atRisk: 20, exposed: 8 },
    hosts: Array.from({ length: 40 }, (_, i) => host(i)),
  };
}
