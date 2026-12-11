// From the edge's figures to what the glass shows: which number goes on which instrument, in what
// words. Pure (no DOM), so the mapping is tested without a browser: tests/glass-model.test.ts.
import type { Board, Dossier, NodeInfo, TipText } from './board';
import type { CheckId, GlassData, GlassHost, Population } from './data';
import { CALLOUT_NODES, NODES } from './graph';
import type { P } from './types';

/**
 * Diameter of a host's node in stage pixels: a base, more for an exposed host, and more the more
 * recently it was scanned (the full bonus just after a scan, half of it two days later).
 */
export function nodeSize(stage: string, ageHours: number): number {
  return 3.4 + (stage === 'exposed' ? 4.4 : 0) + 4 * Math.pow(0.5, Math.max(0, ageHours) / 48);
}

/**
 * Stage words as the scanner writes them. The colours are the hologram's own, chosen to read as
 * light on its dark glass: they are not the site's stage tokens, and the key under the hologram
 * says which is which.
 */
export const STAGES: Record<string, { word: string; color: string }> = {
  ready: { word: 'READY', color: '#8dffd9' },
  protected: { word: 'PROTECTED', color: '#7fe9ff' },
  'at-risk': { word: 'AT RISK', color: '#ffc48f' },
  exposed: { word: 'EXPOSED', color: '#ff4a3d' },
  unreachable: { word: 'UNREACHABLE', color: '#b497ff' },
  inconclusive: { word: 'INCONCLUSIVE', color: '#b497ff' },
};

const CHECKS: [CheckId, string][] = [
  ['tls13', 'TLS 1.3'],
  ['hybrid', 'HYBRID'],
  ['noRsa', 'NO RSA'],
  ['trusted', 'TRUSTED'],
  ['shortCert', 'SHORT CERT'],
  ['ecdsa', 'ECDSA'],
  ['h2', 'HTTP/2'],
  ['noTls12', 'NO TLS 1.2'],
];

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const two = (n: number): string => String(n).padStart(2, '0');
const utc = (iso: string): Date => new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
const monthDay = (iso: string): string => `${MONTHS[utc(iso).getUTCMonth()]} ${two(utc(iso).getUTCDate())}`;
const dayMonth = (iso: string): string => `${two(utc(iso).getUTCDate())} ${MONTHS[utc(iso).getUTCMonth()]}`;
const share = (n: number, of: number): number => (of > 0 ? n / of : 0);
const compact = (n: number): string => (n >= 10000 ? `${(n / 1000).toFixed(1)}K` : String(n));

/** The smallest round step (1, 2, 3, 4, 5, 6 or 8 times a power of ten, never under 1) that covers max in `intervals` steps. */
export function step(max: number, intervals: number): number {
  const raw = Math.max(1, max) / intervals;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 3, 4, 5, 6, 8, 10]) if (m * pow >= raw - 1e-9 && m * pow >= 1) return m * pow;
  return 10 * pow;
}

const scale = (s: number, intervals: number): string[] => Array.from({ length: intervals + 1 }, (_, i) => String(s * (intervals - i)));

export function toBoard(d: GlassData): Board {
  const {
    web,
    studies: [first, second],
  } = d.populations;
  const at = utc(d.generatedAt);

  // Upper bars: six grid intervals over 96 px.
  const stepA = step(Math.max(...d.days.map((x) => x.views)), 6);
  const pxA = (v: number): number => (v / (stepA * 6)) * 96;
  // Lower bars: five grid intervals over 90 px.
  const weeks = d.weeks.slice(-6);
  const stepB = step(Math.max(...weeks.map((w) => Math.max(w.scans, w.downloads))), 5);
  const pxB = (v: number): number => (v / (stepB * 5)) * 90;

  // Stage mix of every scan to date, at the end of each week.
  const run = { ...d.before };
  const mix = d.weeks.map((w) => {
    run.ready += w.ready;
    run.protected += w.protected;
    run.atRisk += w.atRisk;
    run.exposed += w.exposed;
    const all = run.ready + run.protected + run.atRisk + run.exposed;
    return { low: share(run.atRisk + run.exposed, all), protected: share(run.protected, all), ready: share(run.ready, all) };
  });
  const across = (i: number, n: number): number => (n > 1 ? i / (n - 1) : 0);
  const curve = (pick: (m: (typeof mix)[number]) => number): P[] => mix.map((m, i) => [across(i, mix.length), pick(m)]);

  // Score distribution: share of a population's assessed hosts in each band.
  const dist = (p: Population): number[] => p.bands.map((n) => share(n, p.assessed));
  const top = Math.max(...[first, web, second].flatMap(dist));
  const yMax = [0.2, 0.4, 0.6, 0.8, 1].find((v) => v >= top - 1e-9) ?? 1;
  const bands = (p: Population): P[] => dist(p).map((v, i) => [i / 10, v / yMax]);
  const pc = (f: number): string => (f === 0 ? '0' : `${+(f * 100).toFixed(1)}%`);

  const dayOf = (t: Date): string => `${two(t.getUTCDate())} ${MONTHS[t.getUTCMonth()]}`;
  const minuteOf = (t: Date): string => `${dayOf(t)} ${two(t.getUTCHours())}:${two(t.getUTCMinutes())}`;
  type Host = GlassHost;
  const age = (h: Host): number => Math.max(0, (Date.parse(d.generatedAt) - Date.parse(h.lastAt)) / 3_600_000);
  const ago = (hours: number): string => (hours < 1 ? 'UNDER 1H AGO' : hours < 48 ? `${Math.round(hours)}H AGO` : `${Math.round(hours / 24)}D AGO`);
  const stageOf = (h: Host): { word: string; color: string } => STAGES[h.stage] ?? { word: h.stage.toUpperCase(), color: '#b497ff' };
  const flag = (v: boolean | null, yes: string, no: string): string => (v === true ? yes : v === false ? no : '—');
  const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

  const dossier = (h: Host): Dossier | undefined => {
    const x = h.detail;
    if (!x) return undefined;
    const days = x.notBefore && x.notAfter ? Math.round((Date.parse(x.notAfter) - Date.parse(x.notBefore)) / 86_400_000) : null;
    const until = x.notAfter ? new Date(x.notAfter) : null;
    const answered = x.tls13 !== null || x.tls12 !== null;
    return {
      title: h.host.toUpperCase(),
      stage: stageOf(h).word,
      color: stageOf(h).color,
      score: `${h.score} / 100`,
      verdict: x.verdict || undefined,
      rows: [
        ['KEY EXCHANGE', x.hybrid.length ? `HYBRID // ${x.hybrid[0].toUpperCase()}` : answered ? 'NO HYBRID GROUP' : '—'],
        ['TLS 1.3', flag(x.tls13, 'YES', 'NO')],
        ['TLS 1.2', flag(x.tls12, 'STILL ACCEPTED', 'REFUSED')],
        ['RSA KEY TRANSPORT', flag(x.rsaKeyTransport, 'ACCEPTED', 'REFUSED')],
        ['NEGOTIATED', [x.protocol, x.alpn].filter(Boolean).join(' // ').toUpperCase() || '—'],
        ['CIPHER', x.cipher ?? '—'],
        ['CERTIFICATE', clip([x.key, x.issuer].filter(Boolean).join(' // ').toUpperCase(), 44) || '—'],
        ['VALID', until ? `TO ${dayOf(until)} ${until.getUTCFullYear()}${days !== null ? ` // ${days} DAYS` : ''}` : '—'],
        ['CHAIN', flag(x.trusted, 'TRUSTED', 'NOT TRUSTED')],
        ['ADDRESS', x.address ? `${x.address.includes(':') ? `[${x.address}]` : x.address}:${x.port}` : '—'],
        ['SCANS', `${h.scans} // FIRST ${dayOf(utc(x.firstAt))}`],
        ['LAST SCAN', `${minuteOf(utc(h.lastAt))} UTC`],
      ],
      next: x.nextStep || undefined,
      links: [
        { label: 'OPEN REPORT', href: `/r/${x.id}` },
        { label: 'PDF', href: `/api/report/${x.id}.pdf` },
      ],
    };
  };

  // Hosts onto nodes. The hologram has as many seats as it has nodes and the most scanned hosts
  // take them; among those, the largest (exposed, recently scanned) sit on the seats drawn largest,
  // so the hologram keeps its composition.
  const seats = NODES.map((n, i) => ({ n, i })).sort((a, b) => b.n.size - a.n.size || a.i - b.i);
  const nodes: Record<string, NodeInfo> = {};
  const seated = new Map<string, Host>();
  d.hosts
    .slice(0, seats.length)
    .map((h, i) => ({ h, i, size: nodeSize(h.stage, age(h)) }))
    .sort((a, b) => b.size - a.size || a.i - b.i)
    .forEach(({ h, size }, k) => {
      const id = seats[k].n.id;
      seated.set(id, h);
      nodes[id] = {
        title: h.host.toUpperCase(),
        rows: [
          ['STAGE', stageOf(h).word],
          ['SCORE', String(h.score)],
          ['SCANS', String(h.scans)],
          ['LAST SCAN', ago(age(h))],
        ],
        color: stageOf(h).color,
        size,
        detail: dossier(h),
      };
    });
  const callouts: NonNullable<Board['callouts']> = {};
  for (const id of CALLOUT_NODES) {
    const h = seated.get(id);
    if (!h) {
      callouts[id] = { label: 'NO HOST' };
      continue;
    }
    callouts[id] = {
      label: h.host.length > 26 ? `${h.host.slice(0, 25).toUpperCase()}…` : h.host.toUpperCase(),
      notes: [`${stageOf(h).word} // SCORE ${h.score}`, `${h.scans} ${h.scans === 1 ? 'SCAN' : 'SCANS'} // ${ago(age(h))}`],
    };
  }

  const pc1 = (f: number): string => `${(f * 100).toFixed(1)}%`;
  const three = [second, web, first];
  const radarTips: TipText[] = CHECKS.map(([id, label]) => ({ title: label, rows: three.map((p): [string, string] => [p.label, pc1(share(p.checks[id] ?? 0, p.assessed))]) }));
  const mixTips: TipText[] = mix.map((m, i) => ({
    title: `TO ${dayMonth(d.weeks[i].end)}`,
    rows: [
      ['AT RISK OR EXPOSED', pc1(m.low)],
      ['PROTECTED', pc1(m.protected)],
      ['READY', pc1(m.ready)],
    ],
  }));
  const bandTips: TipText[] = Array.from({ length: 11 }, (_, i) => ({
    title: `SCORE ${Math.max(0, i * 10 - 5)}–${Math.min(100, i * 10 + 4)}`,
    rows: [first, web, second].map((p): [string, string] => [p.label, pc1(share(p.bands[i] ?? 0, p.assessed))]),
  }));

  const ready = share((web.stages.protected ?? 0) + (web.stages.ready ?? 0), web.assessed) * 100;
  const done = share(d.totals.scans, d.totals.scans + d.totals.failures) * 100;

  return {
    stamp: d.generatedAt,
    motion: 0.25,
    tagLeft: 'QRL // METRICS',
    tagRight: `${two(at.getUTCDate())} ${MONTHS[at.getUTCMonth()]} // ${two(at.getUTCHours())}:${two(at.getUTCMinutes())} UTC`,
    tagNotes: [`${d.totals.scans} SCANS // ${d.totals.hosts} HOSTS`, `${d.totals.downloads} REPORTS // ${d.totals.views} VIEWS`],
    radar: {
      title: 'SHARE OF HOSTS PASSING',
      axes: CHECKS.map(([, label]) => label),
      series: [second, web, first].map((p) => CHECKS.map(([id]) => share(p.checks[id] ?? 0, p.assessed))),
      legend: [`${second.label} ${compact(second.hosts)}`, `${web.label} ${compact(web.hosts)}`, `${first.label} ${compact(first.hosts)}`],
      tips: radarTips,
    },
    meters: {
      title: 'PUBLIC SCANNER TO DATE',
      rows: [
        {
          value: ready,
          text: `${ready.toFixed(1)}%`,
          label: 'QUANTUM READY',
          tip: [
            ['PROTECTED', String(web.stages.protected ?? 0)],
            ['READY', String(web.stages.ready ?? 0)],
            ['HOSTS ASSESSED', String(web.assessed)],
          ],
        },
        {
          value: d.totals.medianScore,
          text: String(d.totals.medianScore),
          label: 'MEDIAN SCORE',
          tip: [
            ['OUT OF', '100'],
            ['HOSTS ASSESSED', String(web.assessed)],
          ],
        },
        {
          value: done,
          text: `${done.toFixed(1)}%`,
          label: 'SCANS COMPLETED',
          tip: [
            ['SCANS', String(d.totals.scans)],
            ['REFUSED OR FAILED', String(d.totals.failures)],
          ],
        },
      ],
    },
    lineLeft: {
      title: 'STAGE MIX TO DATE',
      yLabels: ['100%', '75%', '50%', '25%', '0'],
      xLabels: d.weeks.map((w) => monthDay(w.end)),
      series: [curve((m) => m.low), curve((m) => m.protected), curve((m) => m.ready)],
      legend: ['AT RISK OR EXPOSED', 'PROTECTED', 'READY'],
      tips: mixTips,
    },
    lineRight: {
      title: 'SCORE DISTRIBUTION',
      yLabels: [1, 0.75, 0.5, 0.25, 0].map((f) => pc(f * yMax)),
      xLabels: ['0', '20', '40', '60', '80', '100'],
      series: [bands(first), bands(web), bands(second)],
      legend: [first.label, web.label, second.label],
      tips: bandTips,
    },
    barsA: {
      title: 'PAGE VIEWS // 7 DAYS',
      scale: scale(stepA, 6),
      labels: d.days.map((x) => DAYS[utc(x.date).getUTCDay()]),
      height: d.days.map((x) => pxA(x.views)),
      level: d.days.map((x) => pxA(Math.min(x.scanViews, x.views))),
      notes: ['GLASS: ALL PAGES', 'LIQUID: SCAN PAGE'],
      tips: d.days.map((x) => ({
        title: `${DAYS[utc(x.date).getUTCDay()]} ${dayMonth(x.date)}`,
        rows: [
          ['PAGE VIEWS', String(x.views)],
          ['SCAN PAGE', String(x.scanViews)],
          ['SCANS RUN', String(x.scans)],
        ],
      })),
    },
    barsB: {
      title: 'SCANS // 6 WEEKS',
      scale: scale(stepB, 5),
      labels: weeks.map((w) => monthDay(w.end)),
      height: weeks.map((w) => pxB(w.scans)),
      level: weeks.map((w) => pxB(Math.min(w.hosts, w.scans))),
      trend: weeks.map((w) => pxB(w.downloads)),
      notes: ['GLASS: SCANS // LIQUID: HOSTS', 'LINE: REPORTS DOWNLOADED'],
      tips: weeks.map((w) => ({
        title: `WEEK TO ${dayMonth(w.end)}`,
        rows: [
          ['SCANS', String(w.scans)],
          ['HOSTS', String(w.hosts)],
          ['REPORTS', String(w.downloads)],
        ],
      })),
    },
    nodes,
    callouts,
    legend: ['ready', 'protected', 'at-risk', 'exposed', 'unreachable'].map((id) => ({ label: id === 'unreachable' ? 'NO ANSWER' : STAGES[id].word, color: STAGES[id].color })),
    legendNote: 'LARGER: EXPOSED, AND SCANNED RECENTLY // CLICK A HOST FOR ITS FINDINGS',
  };
}
