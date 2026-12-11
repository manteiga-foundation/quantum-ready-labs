import { expect, test } from 'bun:test';
import { SEATS } from '../web/src/glass/data';
import { demoGlass } from '../web/src/glass/demo';
import { NODES } from '../web/src/glass/graph';
import { STAGES, nodeSize, toBoard } from '../web/src/glass/model';

// The glass at the head of the metrics view: how the figures the edge returns become what the
// instruments show. Pure, no browser; the emulated figures are the ones /metrics?demo=1 draws.

const data = demoGlass();
const board = toBoard(data);

test('the edge returns as many hosts as the hologram has nodes', () => {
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

test('a node is larger for an exposed host and for a recent scan, not for many scans', () => {
  expect(nodeSize('protected', 1e6)).toBeCloseTo(3.4, 6);
  expect(nodeSize('exposed', 1e6)).toBeCloseTo(7.8, 6);
  expect(nodeSize('protected', 0)).toBeCloseTo(7.4, 6);
  // Half of the bonus for recency is gone two days after the scan.
  expect(nodeSize('protected', 48)).toBeCloseTo(5.4, 6);
  expect(nodeSize('exposed', 0)).toBeCloseTo(11.8, 6);
  expect(nodeSize('at-risk', 10)).toBe(nodeSize('ready', 10));
});

test('every node is a host: exposed and recent ones are the largest and sit on the largest seats', () => {
  const nodes = board.nodes!;
  expect(Object.keys(nodes).length).toBe(NODES.length);
  // host-05 is exposed and was scanned ten hours before the snapshot: the largest of all.
  const [seat, top] = Object.entries(nodes).sort((a, b) => b[1].size! - a[1].size!)[0];
  expect(top.title).toBe('HOST-05.EXAMPLE');
  expect(top.size).toBeCloseTo(nodeSize('exposed', 10), 6);
  expect(NODES.find((n) => n.id === seat)!.size).toBe(Math.max(...NODES.map((n) => n.size)));
  expect(top.color).toBe(STAGES.exposed.color);
  expect(STAGES.exposed.color).toBe('#ff4a3d');
  expect(top.rows).toEqual([
    ['STAGE', 'EXPOSED'],
    ['SCORE', '24'],
    ['SCANS', '56'],
    ['LAST SCAN', '10H AGO'],
  ]);
  // The four exposed hosts on the glass are its four largest nodes.
  const largest = Object.values(nodes).sort((a, b) => b.size! - a.size!).slice(0, 4);
  expect(largest.map((n) => n.rows[0][1])).toEqual(['EXPOSED', 'EXPOSED', 'EXPOSED', 'EXPOSED']);
  // The most scanned host is ready and was scanned two hours ago: large for being recent, not for its scans.
  const first = Object.values(nodes).find((n) => n.title === 'HOST-01.EXAMPLE')!;
  expect(first.size).toBeCloseTo(nodeSize('ready', 2), 6);
  const old = Object.values(nodes).find((n) => n.title === 'HOST-02.EXAMPLE')!;
  expect(old.size!).toBeLessThan(3.5);
  // Hosts beyond the number of nodes are not shown.
  expect(Object.values(nodes).some((n) => n.title === 'HOST-36.EXAMPLE')).toBe(false);
  expect(board.callouts!.A.label).toBe(nodes.A.title);
  expect(board.callouts!.A.notes).toEqual(['EXPOSED // SCORE 24', '56 SCANS // 10H AGO']);
  expect(board.legendNote).toContain('EXPOSED');
});

test('a host carries what its latest scan found, for the panel a click opens', () => {
  const exposed = Object.values(board.nodes!).find((n) => n.title === 'HOST-05.EXAMPLE')!.detail!;
  expect(exposed).toEqual({
    title: 'HOST-05.EXAMPLE',
    stage: 'EXPOSED',
    color: '#ff4a3d',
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
  const silent = Object.values(board.nodes!).find((n) => n.rows[0][1] === 'UNREACHABLE')!.detail!;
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
