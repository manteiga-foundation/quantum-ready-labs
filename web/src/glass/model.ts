// From the edge's figures to what the glass shows: which number goes on which instrument, in what
// words. Pure (no DOM), so the mapping is tested without a browser: tests/glass-model.test.ts.
import type { Board, Dossier, KeyItem, NodeInfo, TipText } from './board';
import { SEATS, type CheckId, type GlassData, type GlassHost, type Population } from './data';
import { NODES } from './graph';
import type { P } from './types';
import { K } from './palette';

/**
 * Diameter of a host's node in stage pixels, by its place among the hosts on the glass, latest
 * scan first: the latest is the largest and the first few stand clear of the rest. The stage does
 * not enter: colour says it.
 */
export function nodeSize(place: number): number {
  const last = SEATS - 1;
  return 3.2 + 5.8 * Math.pow(1 - Math.min(Math.max(place, 0), last) / last, 1.6);
}

/** How the reader is looking at the hosts. */
export interface View {
  /** When the figures of the last visit were counted (ms): hosts scanned after it are new. Null or absent: no visit on record, and the last 24 hours count. */
  since?: number | null;
  /** An entry of the key (a stage, `unreachable` for the hosts that gave no answer, `new`): its hosts alone take the seats. */
  show?: string | null;
}

/** The mark of the new and its entry in the key: plain light, which no stage is. */
export const NEW_COLOR = K.white;
/** The seats the callouts name, the four with room for two lines of notes first: the latest hosts take them. */
const NAMED = ['A', 'B', 'U', 'V', 'F', 'i'];
const ASSESSED = new Set(['ready', 'protected', 'at-risk', 'exposed']);

/**
 * Stage words as the scanner writes them, each in the colour the stage has everywhere on the site
 * (the stage tokens of theme.css). A host that gave no answer is faint, as in the tables.
 */
export const STAGES: Record<string, { word: string; color: string }> = {
  ready: { word: 'READY', color: K.ready },
  protected: { word: 'PROTECTED', color: K.protected },
  'at-risk': { word: 'AT RISK', color: K.accent },
  exposed: { word: 'EXPOSED', color: K.exposed },
  unreachable: { word: 'UNREACHABLE', color: K.textFaint },
  inconclusive: { word: 'INCONCLUSIVE', color: K.textFaint },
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

export function toBoard(d: GlassData, view: View = {}): Board {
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
  const stageOf = (h: Host): { word: string; color: string } => STAGES[h.stage] ?? { word: h.stage.toUpperCase(), color: K.textFaint };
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

  // What is new: scanned since the figures of the reader's last visit were counted.
  const since = view.since ?? Date.parse(d.generatedAt) - 86_400_000;
  const when = view.since === null || view.since === undefined ? 'IN THE LAST 24 H' : `SINCE ${minuteOf(new Date(since))} UTC`;
  const fresh = (h: Host): boolean => Date.parse(h.lastAt) > since;
  /** New, and never scanned before that visit. */
  const unseen = (h: Host): boolean => fresh(h) && !!h.detail && Date.parse(h.detail.firstAt) > since;
  const news = (h: Host): string => (unseen(h) ? 'NEW HOST' : 'NEW SCAN');

  // Hosts onto nodes, latest scan first. The hologram has as many seats as it has nodes and the
  // latest hosts take them (of the stage picked in the key, when one is): the latest is the largest
  // node, and the six latest sit on the seats the callouts name, so they are read first.
  const show = view.show ?? null;
  const picked = (h: Host): boolean => (show === null ? true : show === 'new' ? fresh(h) : show === 'unreachable' ? !ASSESSED.has(h.stage) : h.stage === show);
  const seats = [...NAMED, ...NODES.map((n, i) => ({ n, i })).filter(({ n }) => !NAMED.includes(n.id)).sort((a, b) => b.n.size - a.n.size || a.i - b.i).map(({ n }) => n.id)];
  const latest = d.hosts.map((h, i) => ({ h, i, at: Date.parse(h.lastAt) })).sort((a, b) => b.at - a.at || a.i - b.i).map(({ h }) => h);
  const nodes: Record<string, NodeInfo> = {};
  const callouts: NonNullable<Board['callouts']> = {};
  const seated = latest.filter(picked).slice(0, seats.length);
  seated.forEach((h, place) => {
    const id = seats[place];
    nodes[id] = {
      title: h.host.toUpperCase(),
      rows: [
        ['STAGE', stageOf(h).word],
        ['SCORE', String(h.score)],
        ['SCANS', String(h.scans)],
        [fresh(h) ? news(h) : 'LAST SCAN', ago(age(h))],
      ],
      color: stageOf(h).color,
      size: nodeSize(place),
      fresh: fresh(h),
      detail: dossier(h),
    };
    // A callout with no host to name is not drawn.
    if (NAMED.includes(id))
      callouts[id] = {
        label: h.host.length > 26 ? `${h.host.slice(0, 25).toUpperCase()}…` : h.host.toUpperCase(),
        notes: [`${stageOf(h).word} // SCORE ${h.score}`, `${fresh(h) ? news(h) : `${h.scans} ${h.scans === 1 ? 'SCAN' : 'SCANS'}`} // ${ago(age(h))}`],
      };
  });

  // The key: each stage with its hosts to date, then the new. A click on one seats its hosts alone.
  const arrived = latest.filter(fresh).length;
  const legend: KeyItem[] = [
    ...['ready', 'protected', 'at-risk', 'exposed'].map((id) => ({ id, label: STAGES[id].word, color: STAGES[id].color, count: web.stages[id] ?? 0, on: show === id })),
    { id: 'unreachable', label: 'NO ANSWER', color: STAGES.unreachable.color, count: Math.max(0, web.hosts - web.assessed), on: show === 'unreachable' },
    { id: 'new', label: 'NEW', color: NEW_COLOR, count: arrived, on: show === 'new', mark: true },
  ];
  const hostsOf = (n: number): string => (n === 0 ? 'NO HOSTS' : n === 1 ? '1 HOST' : `${n} HOSTS`);
  const on = legend.find((k) => k.on);
  const legendNote = !on
    ? `${arrived === 0 ? 'NOTHING' : arrived} NEW ${when} // LATEST SCANS LARGEST // CLICK A STAGE FOR ITS HOSTS`
    : `${on.label}: ${on.id === 'new' ? `${hostsOf(seated.length)} SCANNED ${when}` : seated.length > 0 && (on.count ?? 0) > seated.length ? `THE ${seated.length} LATEST OF ${on.count} HOSTS` : hostsOf(seated.length)} // CLICK ${on.label} AGAIN FOR EVERY STAGE`;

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
    legend,
    legendNote,
  };
}
