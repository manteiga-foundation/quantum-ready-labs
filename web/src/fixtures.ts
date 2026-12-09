// Emulated data for the views: recorded scans (neutral host names) and a derived "ready" case.
// Everything the views can show is exercised here before any backend is wired.

import { assess, type Findings } from '../../engine/assess';
import type { ScanEvent, ScanResult } from '../../engine/events';
import exposed from './fixtures/exposed.json';
import atRisk from './fixtures/at-risk.json';
import protectedHost from './fixtures/protected.json';

export interface ScanFixture {
  events: ScanEvent[];
  result: ScanResult;
}

function readyFromProtected(): ScanFixture {
  const base = protectedHost as unknown as ScanFixture;
  const findings: Findings = JSON.parse(JSON.stringify(base.result.findings));
  findings.rsaKeyTransport = false;
  const events = (JSON.parse(JSON.stringify(base.events)) as ScanEvent[]).map((e) => {
    if (e.type === 'probe' && e.id === 'rsa-transport') return { ...e, answer: 'no' as const, detail: 'alert 40' };
    return e;
  });
  const result: ScanResult = { ...base.result, findings, assessment: assess(findings), target: { ...base.result.target, host: 'ready.example' } };
  const text = JSON.stringify({ events, result }).replaceAll('protected.example', 'ready.example');
  return JSON.parse(text) as ScanFixture;
}

export const SCAN_FIXTURES: Record<string, ScanFixture> = {
  exposed: exposed as unknown as ScanFixture,
  'at-risk': atRisk as unknown as ScanFixture,
  protected: protectedHost as unknown as ScanFixture,
  ready: readyFromProtected(),
};

export const FIXTURE_NAMES = Object.keys(SCAN_FIXTURES);

/** The metrics the private view shows, generated deterministically for 30 days. */
export interface VisitSummary {
  total: number;
  days: { date: string; visits: number }[];
  pages: { page: string; visits: number }[];
  referrers: { source: string; visits: number }[];
  sources: { source: string; visits: number }[];
  terms: { term: string; visits: number }[];
  devices: { desktop: number; mobile: number };
}

export interface MetricsData {
  generatedAt: string;
  totals: { scans: number; allScans?: number; hosts: number; cacheHits: number; sharedOpens: number; pdfDownloads: number; failures: number; medianScore?: number; countries?: number; subscriptions?: number };
  days: { date: string; scans: number; hosts: number; stages: Record<string, number>; failures: number; p50: number; p95: number }[];
  failures: { reason: string; count: number }[];
  referrers: { source: string; count: number }[];
  countries: { country: string; count: number }[];
  signals: { label: string; detail: string }[];
  /** Page views over the window: per day, by page, by source and by device. Absent from the oldest metrics answers. */
  visits?: VisitSummary;
  hosts: HostRow[];
  studies: StudyRow[];
  /** Emails left in the Download dialog for the quarterly report, newest first. Nothing is sent yet. */
  subscriptions?: SubscriptionRow[];
  /** Requests for the whole-organization report, newest first. A person prepares and sends each. */
  orgRequests?: OrgRequestView[];
}

/** A request for the whole-organization report as the private metrics view lists it. */
export interface OrgRequestView {
  email: string;
  /** The address against the host: of the host's own domain, another work domain, or a free provider. */
  kind: 'match' | 'work' | 'free';
  host: string;
  /** The result the request was made under ('' when it was not a stored one). */
  scanId: string;
  stage: string | null;
  score: number | null;
  locale: string;
  country: string;
  /** Where the visit came from (utm_source) and the ad's keyword (utm_term), when there were any. */
  source: string;
  term: string;
  createdAt: string;
}

export interface SubscriptionRow {
  email: string;
  host: string;
  createdAt: string;
}

export interface StudyRow {
  study: string;
  scans: number;
  hosts: number;
  firstAt: string;
  lastAt: string;
  stages: Record<string, number>;
}

export interface HostRow {
  host: string;
  port: number;
  stage: string;
  score: number;
  scans: number;
  lastId: string;
  lastAt: string;
}

/** Filler rows for the demo, so a long list pages: neutral names, a stage each, deterministic. */
function extraHosts(n: number, from: string): HostRow[] {
  const stages = ['exposed', 'at-risk', 'protected', 'ready'];
  const lastIds: Record<string, string> = { exposed: 'demo-exposed', 'at-risk': 'demo-at-risk', protected: 'demo-protected', ready: 'demo-ready' };
  const scores: Record<string, number> = { exposed: 28, 'at-risk': 47, protected: 78, ready: 93 };
  return Array.from({ length: Math.min(500, Math.max(0, Math.trunc(n))) }, (_, i) => {
    const stage = stages[i % stages.length];
    const at = new Date(Date.parse(from + 'T12:00:00Z') - i * 3600_000).toISOString();
    return { host: `host-${String(i + 1).padStart(3, '0')}.example`, port: 443, stage, score: scores[stage] - (i % 5), scans: 1 + (i % 9), lastId: lastIds[stage], lastAt: at };
  });
}

export function demoMetrics(now = new Date('2026-10-18T12:00:00Z'), hostCount = 0): MetricsData {
  let seed = 7;
  const rand = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  const days: MetricsData['days'] = [];
  for (let i = 29; i >= 0; i--) {
    const date = new Date(now.getTime() - i * 86400_000).toISOString().slice(0, 10);
    const growth = 1 + (29 - i) / 12;
    const scans = Math.round((40 + rand() * 60) * growth);
    const hosts = Math.round(scans * (0.55 + rand() * 0.2));
    const failures = Math.round(scans * (0.03 + rand() * 0.04));
    const ok = scans - failures;
    const protectedShare = 0.28 + (29 - i) * 0.004;
    const exposedShare = 0.12 - (29 - i) * 0.001;
    const readyShare = 0.05 + (29 - i) * 0.001;
    const stages = {
      exposed: Math.round(ok * exposedShare),
      'at-risk': 0,
      protected: Math.round(ok * protectedShare),
      ready: Math.round(ok * readyShare),
    };
    stages['at-risk'] = ok - stages.exposed - stages.protected - stages.ready;
    days.push({ date, scans, hosts, stages, failures, p50: Math.round(180 + rand() * 90), p95: Math.round(600 + rand() * 500) });
  }
  const totals = days.reduce(
    (t, d) => ({ ...t, scans: t.scans + d.scans, hosts: t.hosts + d.hosts, cacheHits: t.cacheHits + Math.round(d.scans * 0.3), sharedOpens: t.sharedOpens + Math.round(d.scans * 0.18), pdfDownloads: t.pdfDownloads + Math.round(d.scans * 0.07), failures: t.failures + d.failures }),
    { scans: 0, hosts: 0, cacheHits: 0, sharedOpens: 0, pdfDownloads: 0, failures: 0, medianScore: 71, countries: 14, subscriptions: 2 } as MetricsData['totals'],
  );
  // Every scan ever made: the thirty days and the months before them.
  totals.allScans = totals.scans + 4_812;
  const visitDays = days.map((d) => ({ date: d.date, visits: Math.round(d.scans * (2.2 + rand() * 0.8)) }));
  const visitTotal = visitDays.reduce((t, d) => t + d.visits, 0);
  const visits: VisitSummary = {
    total: visitTotal,
    days: visitDays,
    pages: [
      { page: 'Home', visits: Math.round(visitTotal * 0.46) },
      { page: 'Scan', visits: Math.round(visitTotal * 0.31) },
      { page: 'Shared report', visits: Math.round(visitTotal * 0.11) },
      { page: 'Studies', visits: Math.round(visitTotal * 0.05) },
      { page: 'Home (es)', visits: Math.round(visitTotal * 0.04) },
      { page: 'API', visits: Math.round(visitTotal * 0.03) },
    ],
    referrers: [
      { source: 'Direct', visits: Math.round(visitTotal * 0.52) },
      { source: 'linkedin.com', visits: Math.round(visitTotal * 0.22) },
      { source: 'news.ycombinator.com', visits: Math.round(visitTotal * 0.14) },
      { source: 'github.com', visits: Math.round(visitTotal * 0.12) },
    ],
    sources: [
      { source: '(none)', visits: Math.round(visitTotal * 0.78) },
      { source: 'newsletter', visits: Math.round(visitTotal * 0.14) },
      { source: 'linkedin', visits: Math.round(visitTotal * 0.08) },
    ],
    terms: [
      { term: 'quantum ready test', visits: Math.round(visitTotal * 0.05) },
      { term: 'post quantum tls check', visits: Math.round(visitTotal * 0.03) },
      { term: 'pqc scanner', visits: Math.round(visitTotal * 0.02) },
    ],
    devices: { desktop: Math.round(visitTotal * 0.71), mobile: visitTotal - Math.round(visitTotal * 0.71) },
  };
  return {
    generatedAt: now.toISOString(),
    totals,
    days,
    visits,
    failures: [
      { reason: 'Host does not resolve', count: Math.round(totals.failures * 0.46) },
      { reason: 'Connection timed out', count: Math.round(totals.failures * 0.27) },
      { reason: 'Refused: not a public address', count: Math.round(totals.failures * 0.17) },
      { reason: 'Port closed', count: Math.round(totals.failures * 0.1) },
    ],
    referrers: [
      { source: 'Direct', count: Math.round(totals.scans * 0.41) },
      { source: 'linkedin.com', count: Math.round(totals.scans * 0.24) },
      { source: 'Search', count: Math.round(totals.scans * 0.2) },
      { source: 'github.com', count: Math.round(totals.scans * 0.09) },
      { source: 'Other', count: Math.round(totals.scans * 0.06) },
    ],
    countries: [
      { country: 'United States', count: Math.round(totals.scans * 0.38) },
      { country: 'Germany', count: Math.round(totals.scans * 0.13) },
      { country: 'United Kingdom', count: Math.round(totals.scans * 0.11) },
      { country: 'Brazil', count: Math.round(totals.scans * 0.09) },
      { country: 'Other', count: Math.round(totals.scans * 0.29) },
    ],
    hosts: [
      { host: 'ready.example', port: 443, stage: 'ready', score: 95, scans: 3, lastId: 'demo-ready', lastAt: days[29].date + 'T11:40:00Z' },
      { host: 'protected.example', port: 443, stage: 'protected', score: 85, scans: 12, lastId: 'demo-protected', lastAt: days[29].date + 'T10:12:00Z' },
      { host: 'at-risk.example', port: 443, stage: 'at-risk', score: 49, scans: 7, lastId: 'demo-at-risk', lastAt: days[28].date + 'T22:05:00Z' },
      { host: 'exposed.example', port: 1012, stage: 'exposed', score: 27, scans: 2, lastId: 'demo-exposed', lastAt: days[28].date + 'T09:30:00Z' },
      { host: 'shop.example', port: 443, stage: 'protected', score: 79, scans: 4, lastId: 'demo-protected', lastAt: days[27].date + 'T15:02:00Z' },
      { host: 'intranet-portal.example', port: 443, stage: 'at-risk', score: 43, scans: 1, lastId: 'demo-at-risk', lastAt: days[26].date + 'T08:44:00Z' },
      ...extraHosts(hostCount, days[25].date),
    ],
    subscriptions: [
      { email: 'ciso@protected.example', host: 'protected.example', createdAt: days[29].date + 'T10:14:00Z' },
      { email: 'it@at-risk.example', host: 'at-risk.example', createdAt: days[28].date + 'T22:07:00Z' },
    ],
    orgRequests: [
      { email: 'security@at-risk.example', kind: 'match', host: 'www.at-risk.example', scanId: 'AbCdEfGhIjKl', stage: 'at-risk', score: 49, locale: 'en', country: 'US', source: 'google', term: 'pqc scanner', createdAt: days[29].date + 'T14:31:00Z' },
      { email: 'ana.silva@consultora.example', kind: 'work', host: 'exposed.example', scanId: 'MnOpQrStUvWx', stage: 'exposed', score: 27, locale: 'pt', country: 'BR', source: '', term: '', createdAt: days[28].date + 'T09:48:00Z' },
      { email: 'j.doe@gmail.com', kind: 'free', host: 'shop.example', scanId: 'YzAbCdEfGhIj', stage: 'protected', score: 79, locale: 'en', country: 'GB', source: 'linkedin', term: '', createdAt: days[26].date + 'T17:05:00Z' },
      { email: 'it@intranet-portal.example', kind: 'match', host: 'intranet-portal.example', scanId: '', stage: null, score: null, locale: 'de', country: 'DE', source: 'google', term: 'post quantum tls check', createdAt: days[25].date + 'T08:12:00Z' },
    ],
    studies: [{ study: 'sample-population-2026q4', scans: 60, hosts: 60, firstAt: days[25].date + 'T14:00:00Z', lastAt: days[25].date + 'T14:06:00Z', stages: { exposed: 9, 'at-risk': 38, protected: 12, ready: 1, other: 0 } }],
    signals: [
      { label: 'Probe disagreement', detail: '3 hosts answered the hybrid probe but a real connection negotiated x25519 (server preference). Worth a note in the report.' },
      { label: 'Ports requested', detail: '8443 asked 41 times, 993 asked 12 times, 22 asked 9 times. Demand for the next allowlist.' },
      { label: 'Flaky hosts', detail: '7 hosts timed out once and answered on retry; all behind the same CDN.' },
    ],
  };
}
