// The figures of the glass, the head of the private metrics view: read from D1 in one round of
// statements, all of them SELECTs. Behind Access with the rest of the metrics. The shape is
// web/src/glass/data.ts; how each figure is drawn is web/src/glass/model.ts.
//
// Everything is counted in SQL, findings included (D1's JSON functions read them out of the stored
// result), so a stored result never leaves the database to be counted.
//
// What it costs: D1 bills every row read. Each statement reaches the scans table through an index
// (scans_client_created), each population is counted in one pass, and the answers are kept
// (kept.ts): the whole glass for fifteen minutes, a study's population for six hours.

import { SEATS, type CheckId, type GlassData, type HostDetail, type Population } from '../../web/src/glass/data';
import { kept, type KeptDb } from './kept';

/** The slice of D1 this module uses (the tests run the same statements against SQLite). */
export type GlassDb = KeptDb;

/** A counted glass answers again for this long: a glass left open asks every fifteen minutes. */
export const GLASS_KEPT_MS = 15 * 60_000;
/** A study's population is counted again after this long: thousands of hosts, scanned a few times a year. */
export const STUDY_KEPT_MS = 6 * 3_600_000;

type Row = Record<string, number | string | null>;

const DAY = 86_400_000;
const WEEK = 7 * DAY;
const ASSESSED = "('exposed','at-risk','protected','ready')";
/** The hybrid post-quantum groups the scanner asks for (engine/assess.ts). */
const HYBRID = ['X25519MLKEM768', 'SecP256r1MLKEM768', 'SecP384r1MLKEM1024'];

/**
 * A study population on the glass: a label, and which studies it takes. A study's rows carry
 * `client = 'study:<slug>'`; `like` is a LIKE pattern for the slug (`%` for any run of characters),
 * so one population can join several runs of the same study, and a host in more than one of them
 * counts once.
 */
export interface StudyGroup {
  label: string;
  like: string;
}

/** With no setting: this deployment's published study, and every study together. */
export const DEFAULT_STUDIES: [StudyGroup, StudyGroup] = [
  { label: 'FLORIDA', like: 'florida-financial-2026q4' },
  { label: 'ALL STUDIES', like: '%' },
];

/**
 * The two study populations the radar and the score chart set beside the public scanner, from the
 * deployment's `GLASS_STUDIES` (a Worker var or secret): `LABEL=slug;LABEL=slug`, where `*` in a
 * slug stands for any run of characters. Anything else than two well-formed pairs gives the
 * defaults. Slugs are lower-case letters, digits and dashes (policy.ts), so a pattern can carry
 * nothing but those and the wildcard: it is safe to write into the statement.
 */
export function studyGroups(setting: string | undefined): [StudyGroup, StudyGroup] {
  const groups = (setting ?? '')
    .split(';')
    .map((pair) => pair.match(/^\s*([A-Za-z0-9 .-]{1,16}?)\s*=\s*([a-z0-9*-]{1,48})\s*$/))
    .filter((m): m is RegExpMatchArray => m !== null)
    .map((m) => ({ label: m[1].toUpperCase(), like: m[2].replace(/\*/g, '%') }));
  return groups.length === 2 && (setting ?? '').split(';').length === 2 ? [groups[0], groups[1]] : DEFAULT_STUDIES;
}

type Where = (alias: string) => string;
const WEB: Where = (a) => `${a}.client = 'web'`;
// Equality, or GLOB for a pattern: both seek into the index on client. LIKE cannot (it ignores
// case and the index does not), and walked the whole table.
const study = (g: StudyGroup): Where => {
  if (!/^[a-z0-9%-]{1,48}$/.test(g.like)) throw new Error('not a study pattern');
  return g.like.includes('%') ? (a) => `${a}.client GLOB 'study:${g.like.replace(/%/g, '*')}'` : (a) => `${a}.client = 'study:${g.like}'`;
};

/** The latest fresh result of every host of a population; `ok` marks the ones given a stage. */
const latest = (where: Where): string =>
  `WITH latest AS (SELECT s.stage, s.score, s.result, s.stage IN ${ASSESSED} AS ok FROM scans s WHERE ${where('s')} AND s.cache_hit = 0
     AND s.created_at = (SELECT MAX(m.created_at) FROM scans m WHERE m.host = s.host AND m.port = s.port AND m.cache_hit = 0 AND ${where('m')}))`;

const finding = (path: string, alias = ''): string => `json_extract(${alias}result, '$.findings.${path}')`;

const BANDS = Array.from({ length: 11 }, (_, i) => i);
const BAND = 'MIN(10, MAX(0, CAST(ROUND(score / 10.0) AS INTEGER)))';

// A population in one pass over its hosts: how many, how many assessed, the stages, the eight
// checks and the eleven score bands (b0 to b10), the last two among the assessed only.
const populationSql = (where: Where): string =>
  `${latest(where)}
   SELECT COUNT(*) AS hosts, SUM(ok) AS assessed,
     SUM(stage = 'exposed') AS exposed, SUM(stage = 'at-risk') AS atRisk, SUM(stage = 'protected') AS protected, SUM(stage = 'ready') AS ready,
     SUM(ok AND ${finding('tls13')} = 1) AS tls13,
     SUM(ok AND (${HYBRID.map((g) => `${finding(`groups.${g}`)} = 'yes'`).join(' OR ')})) AS hybrid,
     SUM(ok AND ${finding('rsaKeyTransport')} = 0) AS noRsa,
     SUM(ok AND ${finding('trusted')} = 1) AS trusted,
     SUM(ok AND julianday(${finding('chain[0].notAfter')}) - julianday(${finding('chain[0].notBefore')}) <= 100) AS shortCert,
     SUM(ok AND ${finding('chain[0].keyAlgorithm')} = 'EC') AS ecdsa,
     SUM(ok AND ${finding('connection.alpn')} = 'h2') AS h2,
     SUM(ok AND ${finding('tls12')} = 0) AS noTls12,
     ${BANDS.map((i) => `SUM(ok AND ${BAND} = ${i}) AS b${i}`).join(', ')}
   FROM latest`;

const STAGE_SUMS = "SUM(stage = 'ready') AS ready, SUM(stage = 'protected') AS protected, SUM(stage = 'at-risk') AS atRisk, SUM(stage = 'exposed') AS exposed";
const HOST_SCANS = (pick: string): string => `(SELECT ${pick} FROM scans c WHERE c.host = s.host AND c.port = s.port AND c.client = 'web')`;

// One row per host: its latest fresh result and what that scan found, with the count and the
// first and last moments of every scan of it (cached answers included). Latest scan first, and of
// each stage no more hosts than the hologram has nodes: the latest of all are then among them,
// and a stage picked in the key can fill the glass with its own.
const HOSTS_SQL = `WITH h AS (SELECT s.id, s.host, s.port, s.address, s.ms, s.stage, s.score,
    ${HOST_SCANS('COUNT(*)')} AS scans, ${HOST_SCANS('MIN(c.created_at)')} AS firstAt, ${HOST_SCANS('MAX(c.created_at)')} AS lastAt,
    ${finding('tls13', 's.')} AS tls13, ${finding('tls12', 's.')} AS tls12, ${finding('rsaKeyTransport', 's.')} AS rsa, ${finding('trusted', 's.')} AS trusted,
    ${HYBRID.map((g, i) => `${finding(`groups.${g}`, 's.')} AS g${i}`).join(', ')},
    ${finding('connection.protocol', 's.')} AS protocol, ${finding('connection.cipher', 's.')} AS cipher, ${finding('connection.alpn', 's.')} AS alpn,
    ${finding('chain[0].subject', 's.')} AS subject, ${finding('chain[0].issuer', 's.')} AS issuer, ${finding('chain[0].keyDetail', 's.')} AS keyDetail,
    ${finding('chain[0].notBefore', 's.')} AS notBefore, ${finding('chain[0].notAfter', 's.')} AS notAfter,
    json_extract(s.result, '$.assessment.verdict') AS verdict, json_extract(s.result, '$.assessment.nextStep.title') AS nextStep
  FROM scans s WHERE s.cache_hit = 0 AND s.client = 'web'
    AND s.created_at = (SELECT MAX(created_at) FROM scans m WHERE m.host = s.host AND m.port = s.port AND m.cache_hit = 0 AND m.client = 'web')),
  placed AS (SELECT h.*, ROW_NUMBER() OVER (PARTITION BY stage ORDER BY lastAt DESC, host) AS place FROM h)
  SELECT * FROM placed WHERE place <= ${SEATS} ORDER BY lastAt DESC, host`;

const num = (v: number | string | null | undefined): number => Number(v ?? 0);
const str = (v: number | string | null | undefined): string | null => (v === null || v === undefined || v === '' ? null : String(v));
/** SQLite gives a JSON true or false back as 1 or 0, and an absent or null one as NULL: three answers, kept apart. */
const bool = (v: number | string | null | undefined): boolean | null => (v === null || v === undefined ? null : Number(v) === 1);
const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

function detail(h: Row): HostDetail {
  return {
    id: String(h.id),
    port: num(h.port),
    address: str(h.address),
    ms: h.ms === null ? null : num(h.ms),
    firstAt: new Date(num(h.firstAt)).toISOString(),
    tls13: bool(h.tls13),
    tls12: bool(h.tls12),
    rsaKeyTransport: bool(h.rsa),
    hybrid: HYBRID.filter((_, i) => h[`g${i}`] === 'yes'),
    protocol: str(h.protocol),
    cipher: str(h.cipher),
    alpn: str(h.alpn),
    subject: str(h.subject),
    issuer: str(h.issuer),
    key: str(h.keyDetail),
    notBefore: str(h.notBefore),
    notAfter: str(h.notAfter),
    trusted: bool(h.trusted),
    verdict: str(h.verdict) ?? '',
    nextStep: str(h.nextStep) ?? '',
  };
}

function population(label: string, counts: Row | undefined): Population {
  const c = counts ?? {};
  const bands = BANDS.map((i) => num(c[`b${i}`]));
  const check = (id: CheckId): number => num(c[id]);
  return {
    label,
    hosts: num(c.hosts),
    assessed: num(c.assessed),
    stages: { exposed: num(c.exposed), 'at-risk': num(c.atRisk), protected: num(c.protected), ready: num(c.ready) },
    checks: { tls13: check('tls13'), hybrid: check('hybrid'), noRsa: check('noRsa'), trusted: check('trusted'), shortCert: check('shortCert'), ecdsa: check('ecdsa'), h2: check('h2'), noTls12: check('noTls12') },
    bands,
  };
}

/** The figures of the glass: the kept ones if they were counted today and less than fifteen minutes ago, else counted now. */
export async function glassData(db: GlassDb, now: number, studies: [StudyGroup, StudyGroup] = DEFAULT_STUDIES): Promise<GlassData> {
  const wheres = studies.map(study);
  return kept(db, `glass:${studies.map((g) => `${g.label}=${g.like}`).join(';')}`, GLASS_KEPT_MS, now, () => count(db, now, studies, wheres), true);
}

async function count(db: GlassDb, now: number, studies: StudyGroup[], wheres: Where[]): Promise<GlassData> {
  // Days and weeks are UTC, as in the rest of the metrics view, and both end with today.
  const end = Math.floor(now / DAY) * DAY + DAY;
  const week0 = end - 7 * WEEK;
  const days0 = end - 7 * DAY;
  const weekOf = 'CAST((? - created_at) / ? AS INTEGER)';
  const all = async (sql: string, ...values: (string | number)[]): Promise<Row[]> => (await db.prepare(sql).bind(...values).all<Row>()).results;

  const [web, studied, totals, scores, viewDays, scanDays, scanWeeks, downloadWeeks, before, hosts] = await Promise.all([
    // Organic use of the public scanner, counted every time; then the two study populations, kept.
    all(populationSql(WEB)),
    Promise.all(studies.map((g, i) => kept(db, `study:${g.like}`, STUDY_KEPT_MS, now, () => all(populationSql(wheres[i]))))),
    all(
      `SELECT (SELECT COUNT(*) FROM scans WHERE client = 'web') AS scans, (SELECT COUNT(DISTINCT host || ':' || port) FROM scans WHERE client = 'web') AS hosts,
         (SELECT COUNT(*) FROM failures) AS failures, (SELECT COUNT(*) FROM downloads) AS downloads, (SELECT COUNT(*) FROM opens) AS opens,
         (SELECT COUNT(*) FROM visits) AS views, (SELECT COUNT(*) FROM org_requests) AS requests`,
    ),
    all(`${latest(WEB)} SELECT score FROM latest WHERE ok ORDER BY score`),
    // The scan page in any language: /scan, /fr/scan.
    all(`SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS views, SUM(path = '/scan' OR path LIKE '/__/scan') AS scanViews FROM visits WHERE created_at >= ? AND created_at < ? GROUP BY day`, days0, end),
    all(`SELECT date(created_at / 1000, 'unixepoch') AS day, COUNT(*) AS scans, COUNT(DISTINCT host || ':' || port) AS hosts FROM scans WHERE client = 'web' AND created_at >= ? AND created_at < ? GROUP BY day`, days0, end),
    all(`SELECT ${weekOf} AS w, COUNT(*) AS scans, COUNT(DISTINCT host || ':' || port) AS hosts, ${STAGE_SUMS} FROM scans WHERE client = 'web' AND created_at >= ? AND created_at < ? GROUP BY w`, end - 1, WEEK, week0, end),
    all(`SELECT ${weekOf} AS w, COUNT(*) AS n FROM downloads WHERE created_at >= ? AND created_at < ? GROUP BY w`, end - 1, WEEK, week0, end),
    all(`SELECT ${STAGE_SUMS} FROM scans WHERE client = 'web' AND created_at < ?`, week0),
    all(HOSTS_SQL),
  ]);

  const byDay = (rows: Row[]): Map<string, Row> => new Map(rows.map((x) => [String(x.day), x]));
  const views = byDay(viewDays);
  const scans = byDay(scanDays);
  const byWeek = (rows: Row[]): Map<number, Row> => new Map(rows.map((x) => [num(x.w), x]));
  const sw = byWeek(scanWeeks);
  const dw = byWeek(downloadWeeks);

  return {
    generatedAt: new Date(now).toISOString(),
    totals: {
      scans: num(totals[0]?.scans),
      hosts: num(totals[0]?.hosts),
      failures: num(totals[0]?.failures),
      downloads: num(totals[0]?.downloads),
      opens: num(totals[0]?.opens),
      views: num(totals[0]?.views),
      requests: num(totals[0]?.requests),
      medianScore: scores.length ? num(scores[Math.floor(scores.length / 2)].score) : 0,
    },
    populations: { web: population('WEB', web[0]), studies: [population(studies[0].label, studied[0][0]), population(studies[1].label, studied[1][0])] },
    // A day or a week nobody came is a zero, not a gap.
    days: Array.from({ length: 7 }, (_, i) => {
      const d = day(end - (7 - i) * DAY);
      return { date: d, views: num(views.get(d)?.views), scanViews: num(views.get(d)?.scanViews), scans: num(scans.get(d)?.scans), hosts: num(scans.get(d)?.hosts) };
    }),
    weeks: Array.from({ length: 7 }, (_, i) => {
      const w = 6 - i;
      const s = sw.get(w);
      return { end: day(end - w * WEEK - 1), scans: num(s?.scans), hosts: num(s?.hosts), downloads: num(dw.get(w)?.n), ready: num(s?.ready), protected: num(s?.protected), atRisk: num(s?.atRisk), exposed: num(s?.exposed) };
    }),
    before: { ready: num(before[0]?.ready), protected: num(before[0]?.protected), atRisk: num(before[0]?.atRisk), exposed: num(before[0]?.exposed) },
    hosts: hosts.map((h) => ({ host: String(h.host), stage: String(h.stage), score: num(h.score), scans: num(h.scans), lastAt: new Date(num(h.lastAt)).toISOString(), detail: detail(h) })),
  };
}
