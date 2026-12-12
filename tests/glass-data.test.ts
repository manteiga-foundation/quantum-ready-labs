import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { readFileSync } from 'node:fs';
import { SEATS } from '../web/src/glass/data';
import { DEFAULT_STUDIES, glassData, studyGroups, type StudyGroup } from '../worker/src/glass';
import { walks } from './d1';

// The figures of the glass, read from the scans the edge keeps. The same SQL the Worker sends to
// D1 runs here against SQLite with the real schema: D1 is SQLite, and the queries lean on its JSON
// functions, so the statements themselves are what is tested.

const NOW = Date.parse('2026-12-10T23:41:07.000Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface Scan {
  host: string;
  stage: string;
  score: number;
  at: number;
  client?: string;
  cached?: boolean;
  /** What the scan found; absent for a host that did not answer. */
  found?: { tls13: boolean | null; tls12: boolean; rsa: boolean; hybrid?: string; key: 'EC' | 'RSA'; alpn?: string; days: number; trusted?: boolean };
}

function open(scans: Scan[], extra: (db: Database) => void = () => {}) {
  const db = new Database(':memory:');
  db.exec(readFileSync(import.meta.dir + '/../worker/schema.sql', 'utf8'));
  const insert = db.query('INSERT INTO scans (id, host, port, address, stage, score, ms, created_at, result, client, cache_hit) VALUES (?, ?, 443, ?, ?, ?, ?, ?, ?, ?, ?)');
  scans.forEach((s, i) => {
    const f = s.found;
    const result = {
      target: { host: s.host, port: 443 },
      findings: f
        ? {
            groups: { X25519MLKEM768: f.hybrid === 'X25519MLKEM768' ? 'yes' : 'no', SecP256r1MLKEM768: f.hybrid === 'SecP256r1MLKEM768' ? 'yes' : 'no', SecP384r1MLKEM1024: 'no', x25519: 'yes' },
            tls13: f.tls13,
            tls12: f.tls12,
            rsaKeyTransport: f.rsa,
            connection: { protocol: f.tls13 ? 'TLSv1.3' : 'TLSv1.2', cipher: f.tls13 ? 'TLS_AES_256_GCM_SHA384' : 'ECDHE-RSA-AES256-GCM-SHA384', alpn: f.alpn ?? 'h2' },
            chain: [{ subject: s.host, issuer: 'Example Issuing CA', keyAlgorithm: f.key, keyDetail: f.key === 'EC' ? 'P-256' : 'RSA-2048', notBefore: '2026-11-01T00:00:00.000Z', notAfter: new Date(Date.parse('2026-11-01T00:00:00.000Z') + f.days * DAY).toISOString() }],
            trusted: f.trusted ?? true,
          }
        : { groups: {}, tls13: null, tls12: null, rsaKeyTransport: null, connection: null, chain: [], trusted: null },
      assessment: { stage: s.stage, score: s.score, verdict: `Verdict for ${s.stage}.`, nextStep: f ? { id: 'x', title: `Step for ${s.stage}` } : null },
    };
    insert.run(`id${String(i).padStart(3, '0')}`, s.host, f ? `192.0.2.${i + 1}` : null, s.stage, s.score, f ? 100 + i : null, s.at, JSON.stringify(result), s.client ?? 'web', s.cached ? 1 : 0);
  });
  extra(db);
  // The slice of D1 the module uses, over SQLite; `asked` is every statement it prepared, in order.
  const asked: string[] = [];
  const d1 = {
    prepare: (sql: string) => {
      asked.push(sql);
      return { bind: (...values: (string | number)[]) => ({ all: async <T>() => ({ results: db.query(sql).all(...values) as T[] }), run: async () => void db.query(sql).run(...values) }) };
    },
  };
  return { db, d1, asked };
}

const hybrid = { tls13: true, tls12: true, rsa: false, hybrid: 'X25519MLKEM768', key: 'EC', days: 90 } as const;
const classical = { tls13: true, tls12: true, rsa: true, key: 'RSA', alpn: 'http/1.1', days: 365 } as const;
const legacy = { tls13: false, tls12: true, rsa: true, key: 'RSA', alpn: 'http/1.1', days: 365, trusted: false } as const;
const SAMPLE = 'study:sample-2026q4';
/** The two study populations these tests ask for: one study by its slug, and one that joins two runs. */
const GROUPS: [StudyGroup, StudyGroup] = [
  { label: 'SAMPLE', like: 'sample-2026q4' },
  { label: 'REGION', like: 'region-%' },
];

const SCANS: Scan[] = [
  // a.example: at risk in October, protected since; a cached answer an hour before the snapshot.
  { host: 'a.example', stage: 'at-risk', score: 47, at: NOW - 50 * DAY, found: classical },
  { host: 'a.example', stage: 'protected', score: 85, at: NOW - 2 * DAY, found: hybrid },
  { host: 'a.example', stage: 'protected', score: 85, at: NOW - HOUR, cached: true, found: hybrid },
  // b.example: exposed, scanned twice today.
  { host: 'b.example', stage: 'exposed', score: 24, at: NOW - 5 * HOUR, found: legacy },
  { host: 'b.example', stage: 'exposed', score: 24, at: NOW - 3 * HOUR, found: legacy },
  // c.example: ready, the other hybrid group, TLS 1.2 refused, last week.
  { host: 'c.example', stage: 'ready', score: 95, at: NOW - 8 * DAY, found: { tls13: true, tls12: false, rsa: false, hybrid: 'SecP256r1MLKEM768', key: 'EC', days: 90 } },
  // d.example: did not answer, three weeks ago.
  { host: 'd.example', stage: 'unreachable', score: 0, at: NOW - 21 * DAY },
  // Studies: never part of the public scanner's figures.
  { host: 'bank-1.example', stage: 'ready', score: 93, at: NOW - 52 * DAY, client: SAMPLE, found: hybrid },
  { host: 'bank-2.example', stage: 'exposed', score: 20, at: NOW - 52 * DAY, client: SAMPLE, found: legacy },
  // Two runs of one study share a host: it counts once.
  { host: 'cu-1.example', stage: 'protected', score: 85, at: NOW - 11 * DAY, client: 'study:region-north-2026q4', found: hybrid },
  { host: 'cu-1.example', stage: 'protected', score: 85, at: NOW - 11 * DAY + 60_000, client: 'study:region-south-2026q4', found: hybrid },
  { host: 'cu-2.example', stage: 'at-risk', score: 45, at: NOW - 11 * DAY, client: 'study:region-north-2026q4', found: classical },
];

function seeded() {
  return open(SCANS, (db) => {
    const visit = db.query("INSERT INTO visits (created_at, path, locale) VALUES (?, ?, 'en')");
    for (const [at, path] of [
      [NOW - HOUR, '/'],
      [NOW - HOUR, '/scan'],
      [NOW - 2 * HOUR, '/fr/scan'],
      [NOW - 2 * HOUR, '/r'],
      [NOW - 2 * DAY, '/scan'],
      [NOW - 2 * DAY, '/studies'],
      [NOW - 9 * DAY, '/'],
    ] as const)
      visit.run(at, path);
    db.query("INSERT INTO failures (created_at, reason) VALUES (?, 'Host does not resolve')").run(NOW - DAY);
    const download = db.query("INSERT INTO downloads (scan_id, created_at) VALUES ('id001', ?)");
    for (const at of [NOW - HOUR, NOW - 2 * DAY, NOW - 10 * DAY, NOW - 60 * DAY]) download.run(at);
    db.query("INSERT INTO opens (scan_id, created_at) VALUES ('id001', ?)").run(NOW - HOUR);
    db.query("INSERT INTO org_requests (created_at, email, host) VALUES (?, 'it@a.example', 'a.example')").run(NOW - DAY);
  });
}

test('totals are the public scanner to date; studies are left out', async () => {
  const g = await glassData(seeded().d1, NOW, GROUPS);
  expect(g.generatedAt).toBe('2026-12-10T23:41:07.000Z');
  // The median is over the latest result of each assessed host: 24, 85, 95.
  expect(g.totals).toEqual({ scans: 7, hosts: 4, failures: 1, downloads: 4, opens: 1, views: 7, requests: 1, medianScore: 85 });
});

test('a population counts each host once, by its latest fresh result, and reads the checks from the findings', async () => {
  const {
    web,
    studies: [sample, region],
  } = (await glassData(seeded().d1, NOW, GROUPS)).populations;
  expect(web.label).toBe('WEB');
  expect(web.hosts).toBe(4);
  // d.example did not answer: counted as a host, not as an assessed one.
  expect(web.assessed).toBe(3);
  expect(web.stages).toEqual({ exposed: 1, 'at-risk': 0, protected: 1, ready: 1 });
  // a (hybrid, RSA transport refused, EC, 90 days, h2, TLS 1.2 kept), b (legacy, not trusted), c (hybrid by the other group, TLS 1.2 refused).
  expect(web.checks).toEqual({ tls13: 2, hybrid: 2, noRsa: 2, trusted: 2, shortCert: 2, ecdsa: 2, h2: 2, noTls12: 1 });
  // Scores 24, 85 and 95 fall in bands 2, 9 and 10 (round(score / 10); 8.5 rounds up).
  expect(web.bands).toEqual([0, 0, 1, 0, 0, 0, 0, 0, 0, 1, 1]);
  expect(sample).toMatchObject({ label: 'SAMPLE', hosts: 2, assessed: 2, stages: { exposed: 1, 'at-risk': 0, protected: 0, ready: 1 } });
  expect(region).toMatchObject({ label: 'REGION', hosts: 2, assessed: 2, stages: { exposed: 0, 'at-risk': 1, protected: 1, ready: 0 } });
  expect(region.checks.hybrid).toBe(1);
});

test('which two study populations stand beside the public scanner is the deployment\'s setting', async () => {
  // LABEL=slug pairs; * stands for any run of characters; labels are shown in capitals.
  expect(studyGroups('Sample=sample-2026q4; Region = region-*')).toEqual(GROUPS);
  // Unset, or anything but two well-formed pairs: the defaults, this deployment's published study and every study together.
  expect(DEFAULT_STUDIES).toEqual([
    { label: 'FLORIDA', like: 'florida-financial-2026q4' },
    { label: 'ALL STUDIES', like: '%' },
  ]);
  for (const bad of [undefined, '', 'SAMPLE=sample-2026q4', 'A=a;B=b;C=c', "A=a;B=x' OR 1=1 --", 'A=a;B=UPPER', 'A=a;=b', `A=a;B=${'x'.repeat(49)}`]) expect(studyGroups(bad)).toEqual(DEFAULT_STUDIES);
  // A pattern that is not a slug never reaches a statement.
  await expect(glassData(seeded().d1, NOW, [GROUPS[0], { label: 'X', like: "a' OR 1=1 --" }])).rejects.toThrow('not a study pattern');
  // The defaults on the same rows: no study by the published slug here, and four hosts across every study.
  const [published, every] = (await glassData(seeded().d1, NOW)).populations.studies;
  expect(published).toMatchObject({ label: 'FLORIDA', hosts: 0, assessed: 0 });
  expect(every).toMatchObject({ label: 'ALL STUDIES', hosts: 4, assessed: 4, stages: { exposed: 1, 'at-risk': 1, protected: 1, ready: 1 } });
});

test('the last seven days and the last seven weeks, in UTC as the rest of the view; a quiet one is a zero', async () => {
  const g = await glassData(seeded().d1, NOW, GROUPS);
  expect(g.days.map((d) => d.date)).toEqual(['2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']);
  // Today: four views, two of them of the scan page (in English and in French); three scans of two hosts.
  expect(g.days[6]).toEqual({ date: '2026-12-10', views: 4, scanViews: 2, scans: 3, hosts: 2 });
  expect(g.days[4]).toEqual({ date: '2026-12-08', views: 2, scanViews: 1, scans: 1, hosts: 1 });
  expect(g.days[5]).toEqual({ date: '2026-12-09', views: 0, scanViews: 0, scans: 0, hosts: 0 });
  expect(g.weeks.map((w) => w.end)).toEqual(['2026-10-29', '2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26', '2026-12-03', '2026-12-10']);
  // This week: a twice (one cached), b twice; the week before: c; three weeks ago: d, which has no stage to count.
  expect(g.weeks[6]).toEqual({ end: '2026-12-10', scans: 4, hosts: 2, downloads: 2, ready: 0, protected: 2, atRisk: 0, exposed: 2 });
  expect(g.weeks[5]).toEqual({ end: '2026-12-03', scans: 1, hosts: 1, downloads: 1, ready: 1, protected: 0, atRisk: 0, exposed: 0 });
  expect(g.weeks[3]).toEqual({ end: '2026-11-19', scans: 1, hosts: 1, downloads: 0, ready: 0, protected: 0, atRisk: 0, exposed: 0 });
  // Before those seven weeks: a's first scan.
  expect(g.before).toEqual({ ready: 0, protected: 0, atRisk: 1, exposed: 0 });
});

test('hosts come latest first, each with what its latest fresh scan found', async () => {
  const g = await glassData(seeded().d1, NOW);
  expect(g.hosts.map((h) => [h.host, h.scans])).toEqual([
    ['a.example', 3],
    ['b.example', 2],
    ['c.example', 1],
    ['d.example', 1],
  ]);
  const [a, b, , d] = g.hosts;
  // The stage is the latest fresh one; the last scan is the cached answer an hour ago.
  expect(a).toMatchObject({ stage: 'protected', score: 85, lastAt: new Date(NOW - HOUR).toISOString() });
  expect(a.detail).toEqual({
    id: 'id001',
    port: 443,
    address: '192.0.2.2',
    ms: 101,
    firstAt: new Date(NOW - 50 * DAY).toISOString(),
    tls13: true,
    tls12: true,
    rsaKeyTransport: false,
    hybrid: ['X25519MLKEM768'],
    protocol: 'TLSv1.3',
    cipher: 'TLS_AES_256_GCM_SHA384',
    alpn: 'h2',
    subject: 'a.example',
    issuer: 'Example Issuing CA',
    key: 'P-256',
    notBefore: '2026-11-01T00:00:00.000Z',
    notAfter: '2027-01-30T00:00:00.000Z',
    trusted: true,
    verdict: 'Verdict for protected.',
    nextStep: 'Step for protected',
  });
  // JSON true, false and null stay three different answers.
  expect(b.detail).toMatchObject({ tls13: false, tls12: true, rsaKeyTransport: true, hybrid: [], trusted: false, key: 'RSA-2048' });
  expect(d.detail).toMatchObject({ address: null, ms: null, tls13: null, tls12: null, rsaKeyTransport: null, hybrid: [], protocol: null, cipher: null, subject: null, notAfter: null, trusted: null, nextStep: '' });
});

test('the latest scan decides the order, not the number of scans', async () => {
  const scans: Scan[] = [
    ...Array.from({ length: 5 }, (_, i): Scan => ({ host: 'often.example', stage: 'protected', score: 85, at: NOW - 30 * DAY - i * HOUR, found: hybrid })),
    { host: 'once.example', stage: 'at-risk', score: 47, at: NOW - HOUR, found: classical },
  ];
  expect((await glassData(open(scans).d1, NOW)).hosts.map((h) => [h.host, h.scans])).toEqual([
    ['once.example', 1],
    ['often.example', 5],
  ]);
});

test('each stage sends no more hosts than the hologram has nodes, its latest, so that a stage picked in the key can fill the glass; an empty database answers with zeros', async () => {
  // Forty protected hosts scanned in the last two days, and three exposed ones a month ago.
  const many = [
    ...Array.from({ length: SEATS + 5 }, (_, i): Scan => ({ host: `h${i}.example`, stage: 'protected', score: 85, at: NOW - i * HOUR, found: hybrid })),
    ...Array.from({ length: 3 }, (_, i): Scan => ({ host: `x${i}.example`, stage: 'exposed', score: 24, at: NOW - 30 * DAY - i * HOUR, found: legacy })),
  ];
  const { hosts } = await glassData(open(many).d1, NOW);
  expect(hosts.length).toBe(SEATS + 3);
  expect(hosts.slice(0, SEATS).map((h) => h.host)).toEqual(Array.from({ length: SEATS }, (_, i) => `h${i}.example`));
  expect(hosts.slice(SEATS).map((h) => [h.host, h.stage])).toEqual([
    ['x0.example', 'exposed'],
    ['x1.example', 'exposed'],
    ['x2.example', 'exposed'],
  ]);
  const none = await glassData(open([]).d1, NOW);
  expect(none.totals).toEqual({ scans: 0, hosts: 0, failures: 0, downloads: 0, opens: 0, views: 0, requests: 0, medianScore: 0 });
  expect(none.populations.web).toEqual({ label: 'WEB', hosts: 0, assessed: 0, stages: { exposed: 0, 'at-risk': 0, protected: 0, ready: 0 }, checks: { tls13: 0, hybrid: 0, noRsa: 0, trusted: 0, shortCert: 0, ecdsa: 0, h2: 0, noTls12: 0 }, bands: Array(11).fill(0) });
  expect(none.days.length).toBe(7);
  expect(none.weeks.length).toBe(7);
  expect(none.hosts).toEqual([]);
});

// What the glass costs. D1 bills every row a statement reads, and the free allowance is five
// million a day for the whole account: on 11 December 2026 the glass read about 235,000 rows a
// call, a tab left open asked every five minutes, and the public scanner came within 7% of
// having its database refused until midnight.

test('no statement walks the scans table: each one reaches it through an index', async () => {
  const { db, d1, asked } = seeded();
  await glassData(d1, NOW, GROUPS);
  await glassData(d1, NOW + 7 * HOUR, DEFAULT_STUDIES);
  expect(asked.filter((sql) => /FROM scans/.test(sql)).length).toBeGreaterThan(10);
  expect(asked.flatMap((sql) => walks(db, sql, ['scans', 's', 'm', 'c']))).toEqual([]);
});

test('a counted glass is kept: asked again within fifteen minutes it is one row, and a study population is counted again only after six hours', async () => {
  const { db, d1, asked } = seeded();
  const add = (host: string, at: number, client: string): void =>
    void db.query("INSERT INTO scans (id, host, port, stage, score, created_at, result, client, cache_hit) VALUES (?, ?, 443, 'ready', 95, ?, '{}', ?, 0)").run(`new-${host}`, host, at, client);
  const counted = (from: number): string[] => asked.slice(from).filter((sql) => /FROM scans/.test(sql));
  const first = await glassData(d1, NOW, GROUPS);

  // A minute later, a scan and a study host having arrived meanwhile: the kept answer, for one statement.
  add('new-web.example', NOW + 30_000, 'web');
  add('new-study.example', NOW + 30_000, SAMPLE);
  let from = asked.length;
  expect(await glassData(d1, NOW + 60_000, GROUPS)).toEqual(first);
  expect(asked.slice(from)).toEqual(['SELECT value, at FROM kept WHERE key = ?']);

  // Fifteen minutes on it is counted anew, and the scan shows; the study populations are the kept ones.
  from = asked.length;
  const later = await glassData(d1, NOW + 15 * 60_000, GROUPS);
  expect(later.generatedAt).toBe('2026-12-10T23:56:07.000Z');
  expect(later.totals.scans).toBe(first.totals.scans + 1);
  expect(later.populations.studies[0]).toEqual(first.populations.studies[0]);
  expect(counted(from).length).toBeGreaterThan(0);
  expect(counted(from).filter((sql) => sql.includes('study:'))).toEqual([]);

  // Six hours after they were counted, the study populations are counted again.
  from = asked.length;
  const next = await glassData(d1, NOW + 6 * HOUR, GROUPS);
  expect(next.populations.studies[0].hosts).toBe(first.populations.studies[0].hosts + 1);
  expect(counted(from).filter((sql) => sql.includes('study:')).length).toBe(2);

  // Another setting of the study populations is another answer, never the kept one.
  expect((await glassData(d1, NOW + 6 * HOUR + 1000, DEFAULT_STUDIES)).populations.studies[1].label).toBe('ALL STUDIES');
});

test('a kept glass is not carried into the next day: its seven days end with today', async () => {
  const { d1 } = seeded();
  const eve = Date.parse('2026-12-10T23:59:30.000Z');
  expect((await glassData(d1, eve, GROUPS)).days[6].date).toBe('2026-12-10');
  expect((await glassData(d1, eve + 60_000, GROUPS)).days[6].date).toBe('2026-12-11');
});

test('each population is counted in one pass: one statement, however many figures', async () => {
  const { d1, asked } = seeded();
  await glassData(d1, NOW, GROUPS);
  // Three populations, the totals, the median, two charts by day, two by week, the mix before them, the hosts.
  const counts = asked.filter((sql) => !sql.includes('kept'));
  expect(counts.length).toBe(11);
  for (const sql of counts.filter((x) => x.includes('WITH latest'))) expect(sql.match(/FROM latest/g)?.length).toBe(1);
});
