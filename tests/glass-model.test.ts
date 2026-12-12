import { expect, test } from 'bun:test';
import { SEATS } from '../web/src/glass/data';
import { demoGlass } from '../web/src/glass/demo';
import { NODES } from '../web/src/glass/graph';
import { STAGES, nodeSize, toBoard } from '../web/src/glass/model';

// The glass at the head of the metrics view: how the figures the edge returns become what the
// instruments show. Pure, no browser; the emulated figures are the ones /metrics?demo=1 draws.

const data = demoGlass();
const board = toBoard(data);

test('the hologram has a seat for every node, and the figures carry more hosts than seats', () => {
  expect(SEATS).toBe(NODES.length);
  expect(data.hosts.length).toBeGreaterThan(SEATS);
});

test('the tags name the source and the moment of the snapshot', () => {
  expect(board.stamp).toBe(data.generatedAt);
  expect(board.tagLeft).toBe('QRL // METRICS');
  expect(board.tagRight).toBe('10 DEC // 23:41 UTC');
  expect(board.tagNotes).toEqual(['500 SCANS // 200 HOSTS', '300 REPORTS // 800 VIEWS']);
});

test('the radar is the share of assessed hosts passing each of eight checks, per population', () => {
  expect(board.radar.axes).toEqual(['TLS 1.3', 'HYBRID', 'NO RSA', 'TRUSTED', 'SHORT CERT', 'ECDSA', 'HTTP/2', 'NO TLS 1.2']);
  // The second study population, the public scanner, the first study population.
  const [every, web, sample] = board.radar.series!;
  expect(web[0]).toBeCloseTo(171 / 190, 6);
  expect(web[7]).toBeCloseTo(19 / 190, 6);
  expect(every[1]).toBeCloseTo(910 / 1480, 6);
  expect(sample[3]).toBeCloseTo(58 / 60, 6);
  for (const s of board.radar.series!) expect(s.length).toBe(8);
  expect(board.radar.legend).toEqual(['ALL STUDIES 1500', 'WEB 200', 'SAMPLE 60']);
});

test('the meters read readiness, the median score and the scans that completed', () => {
  const [ready, median, done] = board.meters.rows;
  expect(ready).toMatchObject({ value: 70, text: '70.0%', label: 'QUANTUM READY' });
  expect(median).toMatchObject({ value: 85, text: '85', label: 'MEDIAN SCORE' });
  expect(done.value).toBeCloseTo((500 / 525) * 100, 6);
  expect(done.text).toBe('95.2%');
  expect(done.label).toBe('SCANS COMPLETED');
});

test('the upper bars are page views of the last seven days, the liquid the views of the scan page', () => {
  const a = board.barsA;
  expect(a.labels).toEqual(['FRI', 'SAT', 'SUN', 'MON', 'TUE', 'WED', 'THU']);
  // 86 views at most: steps of 20, six of them.
  expect(a.scale).toEqual(['120', '100', '80', '60', '40', '20', '0']);
  expect(a.height![4]).toBeCloseTo((86 / 120) * 96, 6);
  expect(a.level![4]).toBeCloseTo((40 / 120) * 96, 6);
  a.height!.forEach((h, i) => expect(a.level![i]).toBeLessThanOrEqual(h));
});

test('the lower bars are scans of the last six weeks, the liquid distinct hosts, the line reports downloaded', () => {
  const b = board.barsB;
  expect(b.labels).toEqual(['NOV 05', 'NOV 12', 'NOV 19', 'NOV 26', 'DEC 03', 'DEC 10']);
  expect(b.scale).toEqual(['150', '120', '90', '60', '30', '0']);
  expect(b.height![5]).toBeCloseTo((145 / 150) * 90, 6);
  expect(b.level![5]).toBeCloseTo((110 / 150) * 90, 6);
  expect(b.trend!.length).toBe(6);
  expect(b.trend![5]).toBeCloseTo((90 / 150) * 90, 6);
});

test('the left chart is the stage mix of every scan to date, week by week', () => {
  const l = board.lineLeft;
  expect(l.xLabels).toEqual(['OCT 29', 'NOV 05', 'NOV 12', 'NOV 19', 'NOV 26', 'DEC 03', 'DEC 10']);
  expect(l.legend).toEqual(['AT RISK OR EXPOSED', 'PROTECTED', 'READY']);
  const [low, prot, ready] = l.series!;
  for (const s of l.series!) expect(s.length).toBe(7);
  // First week: 20 + 10 ready of 98 + 58 scans.
  expect(ready[0][0]).toBe(0);
  expect(ready[0][1]).toBeCloseTo(30 / 156, 6);
  expect(ready[6][0]).toBe(1);
  for (let i = 0; i < 7; i++) expect(low[i][1] + prot[i][1] + ready[i][1]).toBeCloseTo(1, 6);
});

test('the right chart is the distribution of scores, eleven bands, per population', () => {
  const r = board.lineRight;
  expect(r.xLabels).toEqual(['0', '20', '40', '60', '80', '100']);
  // The tallest band holds 30 of the sample's 60 hosts: a 60% scale.
  expect(r.yLabels).toEqual(['60%', '45%', '30%', '15%', '0']);
  const [sample, web, every] = r.series!;
  for (const s of r.series!) expect(s.length).toBe(11);
  expect(every[8][0]).toBeCloseTo(0.8, 6);
  expect(every[8][1]).toBeCloseTo(410 / 1480 / 0.6, 6);
  expect(web[8][1]).toBeCloseTo(70 / 190 / 0.6, 6);
  expect(sample[2][1]).toBeCloseTo(6 / 60 / 0.6, 6);
  expect(r.legend).toEqual(['SAMPLE', 'WEB', 'ALL STUDIES']);
});

test('a node is larger the later its host was scanned, by its place among the hosts on the glass; the stage does not enter', () => {
  expect(nodeSize(0)).toBeCloseTo(9, 6);
  expect(nodeSize(SEATS - 1)).toBeCloseTo(3.2, 6);
  for (let place = 1; place < SEATS; place++) expect(nodeSize(place)).toBeLessThan(nodeSize(place - 1));
  // The first few stand clear of the rest.
  expect(nodeSize(0) - nodeSize(5)).toBeGreaterThan(1.2);
});

test('the latest hosts take the seats, the latest the largest, and the callouts name the six latest', () => {
  const nodes = board.nodes!;
  expect(Object.keys(nodes).length).toBe(NODES.length);
  // Scanned 2, 10, 10, 18, 18 and 22 hours before the snapshot.
  const latest = ['HOST-01.EXAMPLE', 'HOST-05.EXAMPLE', 'HOST-09.EXAMPLE', 'HOST-13.EXAMPLE', 'HOST-17.EXAMPLE', 'HOST-03.EXAMPLE'];
  const bySize = Object.values(nodes).sort((a, b) => b.size! - a.size!);
  expect(bySize.slice(0, 6).map((n) => n.title)).toEqual(latest);
  bySize.forEach((n, place) => expect(n.size).toBeCloseTo(nodeSize(place), 6));
  // The colour still says the stage, and an exposed host is no larger for it.
  const exposed = Object.values(nodes).find((n) => n.title === 'HOST-05.EXAMPLE')!;
  expect(exposed.color).toBe(STAGES.exposed.color);
  // The site's own colour for the stage (theme.css).
  expect(STAGES.exposed.color).toBe('#e05a4f');
  expect(exposed.size).toBeCloseTo(nodeSize(1), 6);
  // The five scanned longest ago, the ones that gave no answer, have no seat.
  expect(Object.values(nodes).some((n) => n.rows[0][1] === 'UNREACHABLE')).toBe(false);
  // The callouts name the six latest: the first thing read on the glass.
  expect(['A', 'B', 'U', 'V', 'F', 'i'].map((id) => nodes[id].title)).toEqual(latest);
  expect(Object.keys(board.callouts!).sort()).toEqual(['A', 'B', 'F', 'U', 'V', 'i']);
  expect(board.callouts!.A).toEqual({ label: 'HOST-01.EXAMPLE', notes: ['READY // SCORE 93', 'NEW HOST // 2H AGO'] });
  expect(board.callouts!.B).toEqual({ label: 'HOST-05.EXAMPLE', notes: ['EXPOSED // SCORE 24', 'NEW SCAN // 10H AGO'] });
});

test('a host scanned since the last visit is marked new; with no visit on record, the last 24 hours count', () => {
  const at = Date.parse(data.generatedAt);
  const marked = (b: typeof board): string[] => Object.values(b.nodes!).filter((n) => n.fresh).map((n) => n.title).sort();
  const note = (b: typeof board): string => b.legendNote!.split(' // ')[0];
  const key = (b: typeof board) => b.legend!.find((k) => k.id === 'new')!;
  // No visit on record.
  expect(marked(board)).toEqual(['HOST-01.EXAMPLE', 'HOST-03.EXAMPLE', 'HOST-05.EXAMPLE', 'HOST-09.EXAMPLE', 'HOST-13.EXAMPLE', 'HOST-17.EXAMPLE']);
  expect(note(board)).toBe('6 NEW IN THE LAST 24 H');
  expect(key(board)).toMatchObject({ label: 'NEW', count: 6, mark: true });
  // The last visit was twelve hours before these figures.
  const later = toBoard(data, { since: at - 12 * 3_600_000 });
  expect(marked(later)).toEqual(['HOST-01.EXAMPLE', 'HOST-05.EXAMPLE', 'HOST-09.EXAMPLE']);
  expect(note(later)).toBe('3 NEW SINCE 10 DEC 11:41 UTC');
  expect(key(later).count).toBe(3);
  const one = toBoard(data, { since: at - 3 * 3_600_000 });
  expect(note(one)).toBe('1 NEW SINCE 10 DEC 20:41 UTC');
  // Nothing was scanned since.
  const none = toBoard(data, { since: at });
  expect(marked(none)).toEqual([]);
  expect(note(none)).toBe('NOTHING NEW SINCE 10 DEC 23:41 UTC');
  // The readout says which kind of new: a host never scanned before that visit, or a known one scanned again.
  const row = (b: typeof board, title: string) => Object.values(b.nodes!).find((n) => n.title === title)!.rows[3];
  expect(row(board, 'HOST-01.EXAMPLE')).toEqual(['NEW HOST', '2H AGO']);
  expect(row(board, 'HOST-05.EXAMPLE')).toEqual(['NEW SCAN', '10H AGO']);
  expect(row(board, 'HOST-21.EXAMPLE')).toEqual(['LAST SCAN', '26H AGO']);
  expect(row(none, 'HOST-01.EXAMPLE')).toEqual(['LAST SCAN', '2H AGO']);
});

test('the key names each stage with its hosts to date, and says what the sizes mean', () => {
  expect(board.legend).toEqual([
    { id: 'ready', label: 'READY', color: STAGES.ready.color, count: 57, on: false },
    { id: 'protected', label: 'PROTECTED', color: STAGES.protected.color, count: 76, on: false },
    { id: 'at-risk', label: 'AT RISK', color: STAGES['at-risk'].color, count: 38, on: false },
    { id: 'exposed', label: 'EXPOSED', color: STAGES.exposed.color, count: 19, on: false },
    // The hosts that answered nothing a stage could be given for.
    { id: 'unreachable', label: 'NO ANSWER', color: STAGES.unreachable.color, count: 10, on: false },
    { id: 'new', label: 'NEW', color: expect.any(String), count: 6, on: false, mark: true },
  ]);
  expect(board.legendNote).toBe('6 NEW IN THE LAST 24 H // LATEST SCANS LARGEST // CLICK A STAGE FOR ITS HOSTS');
});

test('a stage picked in the key seats the hosts of that stage alone, the latest the largest; NO ANSWER and NEW are picked the same way', () => {
  const titles = (b: typeof board): string[] => Object.values(b.nodes!).sort((p, q) => q.size! - p.size!).map((n) => n.title);
  const exposed = toBoard(data, { show: 'exposed' });
  expect(titles(exposed)).toEqual(['HOST-05.EXAMPLE', 'HOST-13.EXAMPLE', 'HOST-21.EXAMPLE', 'HOST-29.EXAMPLE', 'HOST-37.EXAMPLE']);
  for (const n of Object.values(exposed.nodes!)) expect(n.rows[0]).toEqual(['STAGE', 'EXPOSED']);
  expect(exposed.nodes!.A.title).toBe('HOST-05.EXAMPLE');
  expect(exposed.nodes!.A.size).toBeCloseTo(nodeSize(0), 6);
  expect(exposed.legend!.map((k) => k.on)).toEqual([false, false, false, true, false, false]);
  // Nineteen exposed hosts to date, of which these figures carry five.
  expect(exposed.legendNote).toBe('EXPOSED: THE 5 LATEST OF 19 HOSTS // CLICK EXPOSED AGAIN FOR EVERY STAGE');
  // A callout with no host to name is not drawn.
  expect(Object.keys(exposed.callouts!).sort()).toEqual(['A', 'B', 'F', 'U', 'V']);

  // The hosts that gave no answer had no seat among the latest of all: picked, they are the glass.
  const silent = toBoard(data, { show: 'unreachable' });
  expect(titles(silent)).toEqual(['HOST-08.EXAMPLE', 'HOST-16.EXAMPLE', 'HOST-24.EXAMPLE', 'HOST-32.EXAMPLE', 'HOST-40.EXAMPLE']);
  expect(silent.legendNote).toBe('NO ANSWER: THE 5 LATEST OF 10 HOSTS // CLICK NO ANSWER AGAIN FOR EVERY STAGE');
  const mixed = toBoard({ ...data, hosts: [...data.hosts, { host: 'odd.example', stage: 'inconclusive', score: 0, scans: 1, lastAt: '2026-12-10T23:00:00.000Z' }] }, { show: 'unreachable' });
  expect(titles(mixed)[0]).toBe('ODD.EXAMPLE');

  // More hosts of a stage than seats: the latest take them.
  const many = toBoard({ ...data, hosts: Array.from({ length: SEATS + 4 }, (_, i) => ({ ...data.hosts[1], host: `p${i}.example`, lastAt: new Date(Date.parse(data.generatedAt) - i * 3_600_000).toISOString() })) }, { show: 'protected' });
  expect(titles(many).length).toBe(SEATS);
  expect(titles(many)[0]).toBe('P0.EXAMPLE');
  expect(many.legendNote).toBe(`PROTECTED: THE ${SEATS} LATEST OF 76 HOSTS // CLICK PROTECTED AGAIN FOR EVERY STAGE`);

  // The hosts scanned since the last visit, alone.
  const fresh = toBoard(data, { show: 'new', since: Date.parse(data.generatedAt) - 12 * 3_600_000 });
  expect(titles(fresh)).toEqual(['HOST-01.EXAMPLE', 'HOST-05.EXAMPLE', 'HOST-09.EXAMPLE']);
  expect(fresh.legendNote).toBe('NEW: 3 HOSTS SCANNED SINCE 10 DEC 11:41 UTC // CLICK NEW AGAIN FOR EVERY STAGE');
  expect(toBoard(data, { show: 'new', since: Date.parse(data.generatedAt) }).legendNote).toBe('NEW: NO HOSTS SCANNED SINCE 10 DEC 23:41 UTC // CLICK NEW AGAIN FOR EVERY STAGE');
  // A stage with no host.
  const empty = toBoard({ ...data, hosts: data.hosts.filter((h) => h.stage !== 'at-risk'), populations: { ...data.populations, web: { ...data.populations.web, stages: { ...data.populations.web.stages, 'at-risk': 0 } } } }, { show: 'at-risk' });
  expect(Object.keys(empty.nodes!)).toEqual([]);
  expect(empty.legendNote).toBe('AT RISK: NO HOSTS // CLICK AT RISK AGAIN FOR EVERY STAGE');
});

test('a host carries what its latest scan found, for the panel a click opens', () => {
  const exposed = Object.values(board.nodes!).find((n) => n.title === 'HOST-05.EXAMPLE')!.detail!;
  expect(exposed).toEqual({
    title: 'HOST-05.EXAMPLE',
    stage: 'EXPOSED',
    color: '#e05a4f',
    score: '24 / 100',
    verdict: 'Connections to this host can be recorded today and decrypted later. TLS 1.3 is not available.',
    rows: [
      ['KEY EXCHANGE', 'NO HYBRID GROUP'],
      ['TLS 1.3', 'NO'],
      ['TLS 1.2', 'STILL ACCEPTED'],
      ['RSA KEY TRANSPORT', 'ACCEPTED'],
      ['NEGOTIATED', 'TLSV1.2 // HTTP/1.1'],
      ['CIPHER', 'ECDHE-RSA-AES256-GCM-SHA384'],
      ['CERTIFICATE', 'RSA-2048 // EXAMPLE ISSUING CA R1'],
      ['VALID', 'TO 01 JUN 2027 // 365 DAYS'],
      ['CHAIN', 'TRUSTED'],
      ['ADDRESS', '192.0.2.5:443'],
      ['SCANS', '56 // FIRST 20 OCT'],
      ['LAST SCAN', '10 DEC 13:41 UTC'],
    ],
    next: 'Enable TLS 1.3',
    links: [
      { label: 'OPEN REPORT', href: '/r/demo-exposed' },
      { label: 'PDF', href: '/api/report/demo-exposed.pdf' },
    ],
  });
  const ready = Object.values(board.nodes!).find((n) => n.title === 'HOST-01.EXAMPLE')!.detail!;
  expect(ready.rows[0]).toEqual(['KEY EXCHANGE', 'HYBRID // X25519MLKEM768']);
  expect(ready.rows[2]).toEqual(['TLS 1.2', 'REFUSED']);
  // A host that did not answer has nothing to report, and says so with dashes.
  const silent = Object.values(toBoard(data, { show: 'unreachable' }).nodes!).find((n) => n.rows[0][1] === 'UNREACHABLE')!.detail!;
  expect(silent.rows.slice(0, 10).every(([, v]) => v === '—')).toBe(true);
  expect(silent.next).toBeUndefined();
  // Answers without details (an older edge) give no panel.
  const bare = toBoard({ ...data, hosts: data.hosts.map(({ detail: _detail, ...h }) => h) });
  expect(Object.values(bare.nodes!).every((n) => n.detail === undefined)).toBe(true);
});

test('every instrument carries the figures its readout shows', () => {
  expect(board.radar.tips![0]).toEqual({
    title: 'TLS 1.3',
    rows: [
      ['ALL STUDIES', '89.9%'],
      ['WEB', '90.0%'],
      ['SAMPLE', '85.0%'],
    ],
  });
  expect(board.meters.rows[0].tip).toEqual([
    ['PROTECTED', '76'],
    ['READY', '57'],
    ['HOSTS ASSESSED', '190'],
  ]);
  expect(board.meters.rows[2].tip).toEqual([
    ['SCANS', '500'],
    ['REFUSED OR FAILED', '25'],
  ]);
  expect(board.barsA.tips![4]).toEqual({
    title: 'TUE 08 DEC',
    rows: [
      ['PAGE VIEWS', '86'],
      ['SCAN PAGE', '40'],
      ['SCANS RUN', '32'],
    ],
  });
  expect(board.barsB.tips![5]).toEqual({
    title: 'WEEK TO 10 DEC',
    rows: [
      ['SCANS', '145'],
      ['HOSTS', '110'],
      ['REPORTS', '90'],
    ],
  });
  expect(board.lineLeft.tips![0].title).toBe('TO 29 OCT');
  expect(board.lineLeft.tips![0].rows[2]).toEqual(['READY', '19.2%']);
  expect(board.lineRight.tips!.map((t) => t.title)).toEqual(['SCORE 0–4', 'SCORE 5–14', 'SCORE 15–24', 'SCORE 25–34', 'SCORE 35–44', 'SCORE 45–54', 'SCORE 55–64', 'SCORE 65–74', 'SCORE 75–84', 'SCORE 85–94', 'SCORE 95–100']);
  expect(board.lineRight.tips![8].rows).toEqual([
    ['SAMPLE', '15.0%'],
    ['WEB', '36.8%'],
    ['ALL STUDIES', '27.7%'],
  ]);
});

test('fewer hosts than nodes leaves the rest unnamed', () => {
  const few = toBoard({ ...data, hosts: data.hosts.slice(0, 3) });
  expect(Object.keys(few.nodes!).length).toBe(3);
  expect(Object.keys(few.callouts!).sort()).toEqual(['A', 'B', 'U']);
});

test('a day or a population with nothing in it draws as zero, not as NaN', () => {
  const empty = toBoard({
    ...data,
    days: data.days.map((d) => ({ ...d, views: 0, scanViews: 0 })),
    // The first study population has no host yet.
    populations: { ...data.populations, studies: [{ ...data.populations.studies[0], hosts: 0, assessed: 0, bands: Array(11).fill(0) }, data.populations.studies[1]] },
  });
  expect(empty.barsA.height).toEqual([0, 0, 0, 0, 0, 0, 0]);
  expect(empty.barsA.scale[0]).toBe('6');
  for (const v of empty.radar.series![2]) expect(v).toBe(0);
  for (const s of empty.lineRight.series!) for (const p of s) expect(Number.isFinite(p[1])).toBe(true);
});
