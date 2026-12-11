// The flat instruments of the side panels: radar, meters, perspective line charts and the 2D
// scaffolding (grids, scales, labels) of the two bar charts. The bars themselves are WebGL.
import type { BarBoard, Board, LineBoard, TipText } from './board';
import { C, FLAGS, type P, clamp, closedSpline, el, fit, legend, lerp, quad, spline, text, unquad } from './geom';

/** A readout and the point on the stage it belongs to. */
export interface Tip extends TipText {
  at: { x: number; y: number };
}

export interface Live {
  /** Advance to time t (seconds). */
  update(t: number): void;
  /**
   * The pointer is at p (stage pixels), or has left (null). An instrument that is under it marks
   * what is being read and returns the readout; otherwise it clears its mark and returns null.
   */
  probe?(p: { x: number; y: number } | null): Tip | null;
}

const MARK = { style: 'pointer-events: none; transition: opacity .15s', opacity: 0 };
const pct = (f: number): string => `${(f * 100).toFixed(1)}%`;

// ---------------------------------------------------------------------------------- radar

const RADAR = { cx: 222.5, cy: 266.5, r: 68.5, rings: [15, 35, 55.5, 68.5] };
// Axis order: N, NE, E, SE, S, SW, W, NW. Values are fractions of the outer ring.
const RADAR_SERIES = [
  { id: 'field', color: C.green, fill: 'rgba(90,220,170,0.03)', width: 0.9, smooth: true, dots: false, v: [0.68, 0.5, 0.55, 0.7, 0.62, 0.66, 0.7, 0.72] },
  { id: 'cyan', color: '#63d9ea', fill: 'rgba(70,150,220,0.08)', width: 1.15, smooth: false, dots: true, v: [0.62, 0.77, 0.8, 0.73, 0.6, 0.73, 0.83, 0.59] },
  { id: 'violet', color: C.violet, fill: 'rgba(90,100,210,0.12)', width: 1.25, smooth: false, dots: true, v: [0.85, 0.57, 0.64, 0.42, 0.85, 0.49, 0.61, 0.39] },
];
const RADAR_LABELS: { at: P; anchor: 'start' | 'middle' | 'end'; skew: number }[] = [
  { at: [227, 187], anchor: 'middle', skew: 3 },
  { at: [278, 216.5], anchor: 'start', skew: 3 },
  { at: [297, 271], anchor: 'start', skew: 1.5 },
  { at: [273, 325], anchor: 'start', skew: 0.5 },
  { at: [220, 347.5], anchor: 'middle', skew: 0 },
  { at: [167, 320], anchor: 'end', skew: 0.5 },
  { at: [148, 261], anchor: 'end', skew: 1.5 },
  { at: [173, 205.5], anchor: 'end', skew: 3 },
];

function radarPoint(i: number, v: number): P {
  const a = (i * Math.PI) / 4;
  return [RADAR.cx + Math.sin(a) * v * RADAR.r, RADAR.cy - Math.cos(a) * v * RADAR.r];
}

export function buildRadar(svg: SVGSVGElement, board: Board): Live {
  const g = el('g', { 'data-chart': 'radar' }, svg);
  fit(text(g, 119.3, 151, board.radar.title, { size: 11.5, weight: 600, fill: C.ink, skew: 4.7, mid: true }), 113.5, false);

  // Focus brackets around the instrument, as skewed as the glass they sit on.
  const br = el('g', { fill: 'none', stroke: C.line, 'stroke-width': 1.2, opacity: 0.75 }, g);
  for (const d of ['M131,168 L113,167 V175', 'M313,186 L327.5,187.5 V203', 'M101.7,340 V355 L118,356', 'M300,360 H316.7 V345']) el('path', { d }, br);

  el('circle', { cx: RADAR.cx, cy: RADAR.cy, r: RADAR.rings[2], fill: 'rgba(60,100,170,0.07)' }, g);
  const grid = el('g', { fill: 'none', stroke: C.line }, g);
  RADAR.rings.forEach((r, i) => el('circle', { 'data-ring': i, cx: RADAR.cx, cy: RADAR.cy, r, 'stroke-width': i === 3 ? 1 : 0.7, opacity: i === 3 ? 0.55 : 0.3 }, grid));
  for (let i = 0; i < 8; i++) {
    const [x, y] = radarPoint(i, 1.07);
    el('line', { 'data-axis': i, x1: RADAR.cx, y1: RADAR.cy, x2: x, y2: y, 'stroke-width': 0.7, opacity: 0.38 }, grid);
    const l = RADAR_LABELS[i];
    text(g, l.at[0], l.at[1], board.radar.axes[i] ?? '', { size: 9, fill: '#c3d0da', anchor: l.anchor, mid: true, skew: l.skew, spacing: 0.25 });
  }

  if (board.radar.legend) legend(g, 222, 371.5, board.radar.legend.map((label, k) => ({ label, color: RADAR_SERIES[k].color })), { centred: true });

  const shapes = RADAR_SERIES.map((base, k) => {
    const s = { ...base, v: board.radar.series?.[k] ?? base.v };
    const path = el('path', { 'data-series': s.id, fill: s.fill, stroke: s.color, 'stroke-width': s.width, 'stroke-linejoin': 'round', opacity: s.smooth ? 0.55 : 1, filter: 'url(#glow-text)' }, g);
    const dots = s.dots ? s.v.map(() => el('circle', { r: s.id === 'cyan' ? 2.2 : 2, fill: s.id === 'cyan' ? '#8cf0f5' : '#e9a2ff', filter: 'url(#glow-soft)' }, g)) : [];
    return { s, path, dots };
  });

  // The mark of the axis being read: the spoke, and a ring on each series where it crosses.
  const mark = el('g', { 'data-mark': 'radar', ...MARK }, g);
  const spoke = el('line', { x1: RADAR.cx, y1: RADAR.cy, stroke: '#e9f8ff', 'stroke-width': 1.1 }, mark);
  const rings = RADAR_SERIES.map((s) => el('circle', { r: 3.6, fill: 'none', stroke: s.id === 'field' ? '#b9f5d6' : '#ffffff', 'stroke-width': 1 }, mark));
  let held = -1;
  const now: P[][] = [];
  const place = (): void => rings.forEach((c, k) => (c.setAttribute('cx', now[k][held][0].toFixed(2)), c.setAttribute('cy', now[k][held][1].toFixed(2))));

  const update = (t: number): void => {
    shapes.forEach(({ s, path, dots }, k) => {
      const pts = s.v.map((v, i) => radarPoint(i, v * (1 + 0.035 * board.motion * Math.sin(t * (0.5 + (i % 3) * 0.17) + i * 1.9 + s.v[0] * 9))));
      now[k] = pts;
      path.setAttribute('d', s.smooth ? closedSpline(pts, 1) : `M${pts.map((p) => `${p[0].toFixed(2)},${p[1].toFixed(2)}`).join('L')}Z`);
      dots.forEach((d, i) => {
        d.setAttribute('cx', pts[i][0].toFixed(2));
        d.setAttribute('cy', pts[i][1].toFixed(2));
      });
    });
    if (held >= 0) place();
  };
  update(0);

  const probe = (p: { x: number; y: number } | null): Tip | null => {
    const d = p ? Math.hypot(p.x - RADAR.cx, p.y - RADAR.cy) : Infinity;
    if (!p || d < 6 || d > RADAR.r * 1.3) {
      held = -1;
      mark.setAttribute('opacity', '0');
      return null;
    }
    held = (Math.round(Math.atan2(p.x - RADAR.cx, RADAR.cy - p.y) / (Math.PI / 4)) + 8) % 8;
    const end = radarPoint(held, 1.07);
    spoke.setAttribute('x2', end[0].toFixed(2));
    spoke.setAttribute('y2', end[1].toFixed(2));
    place();
    mark.setAttribute('opacity', '1');
    mark.setAttribute('data-axis-read', String(held));
    const tip = board.radar.tips?.[held] ?? { title: board.radar.axes[held] ?? '', rows: shapes.map(({ s }, k): [string, string] => [['FIELD', 'SIGNAL A', 'SIGNAL B'][k], pct(s.v[held])]) };
    const at = radarPoint(held, 1);
    return { ...tip, at: { x: at[0], y: at[1] } };
  };
  return { update, probe };
}

// --------------------------------------------------------------------------------- meters

const METERS = [
  { y: 423, vy: 413.3, ly: 423.6, from: '#3a66b4', mid: '#48a6dc', to: '#69efcc', ink: '#84e6f2', icon: 'gear' },
  { y: 449, vy: 438.5, ly: 448.6, from: '#4266bc', mid: '#5594ec', to: '#69cdf6', ink: '#86c2f6', icon: 'helix' },
  { y: 477, vy: 462, ly: 471.8, from: '#6a59c4', mid: '#a274ee', to: '#f7a0dc', ink: '#e59cf3', icon: 'swirl' },
] as const;
const METER = { x: 123, w: 145, h: 12.4, pad: 2.3, full: 137.5 };

function icon(g: SVGGElement, kind: string, cx: number, cy: number, color: string): void {
  const i = el('g', { fill: 'none', stroke: color, 'stroke-width': 1, 'stroke-linecap': 'round', opacity: 0.95, transform: `translate(${cx} ${cy})` }, g);
  if (kind === 'gear') {
    el('circle', { r: 2 }, i);
    el('circle', { r: 4.4 }, i);
    el('circle', { r: 6.3, 'stroke-width': 1.9, 'stroke-dasharray': '2.2 2.75', 'stroke-linecap': 'butt' }, i);
  } else if (kind === 'helix') {
    el('path', { d: 'M-6.5,3.5 C-3,3.5 -2.5,-3.5 1,-3.5 S4.5,3 7,1.5' }, i);
    el('path', { d: 'M-6.5,-3 C-3,-3 -2.5,4 1,4 S5,-2.5 7,-4.5' }, i);
    for (const [x, y] of [
      [-6.5, 3.5],
      [7, -4.5],
      [-6.5, -3],
    ])
      el('circle', { cx: x, cy: y, r: 1.1, fill: color, stroke: 'none' }, i);
  } else {
    el('path', { d: 'M0.5,0.5 a1.6,1.6 0 1 1 -2.4,-1.6 a3.6,3.6 0 1 1 4.6,4.9 a5.9,5.9 0 1 1 -7.4,-8.8' }, i);
    el('path', { d: 'M3.5,-6.2 a6.6,6.6 0 0 1 3,6.6', opacity: 0.7 }, i);
  }
}

export function buildMeters(svg: SVGSVGElement, board: Board): Live {
  const g = el('g', { 'data-part': 'meters' }, svg);
  const defs = el('defs', {}, g);
  fit(text(g, 100, 397.2, board.meters.title, { size: 11, weight: 600, fill: C.ink, skew: -1.2, mid: true }), 113, false);

  const rows = METERS.map((m, i) => {
    const { value, label, text: written, tip } = board.meters.rows[i];
    const grad = el('linearGradient', { id: `meter-${i}`, gradientUnits: 'userSpaceOnUse', x1: METER.x, y1: 0, x2: METER.x + METER.w, y2: 0 }, defs);
    el('stop', { offset: 0, 'stop-color': m.from }, grad);
    el('stop', { offset: 0.55, 'stop-color': m.mid }, grad);
    el('stop', { offset: 0.92, 'stop-color': m.to }, grad);
    const clip = el('clipPath', { id: `meter-clip-${i}` }, defs);
    const clipRect = el('rect', { x: METER.x + METER.pad, y: m.y - METER.h / 2 + METER.pad, height: METER.h - METER.pad * 2, rx: (METER.h - METER.pad * 2) / 2 }, clip);

    const row = el('g', { 'data-meter': value.toFixed(1) }, g);
    icon(row, m.icon, 110, m.y, i === 2 ? '#a488f2' : i === 1 ? '#5f8ff2' : '#5aa2e8');
    const track = el('rect', { x: METER.x, y: m.y - METER.h / 2, width: METER.w, height: METER.h, rx: METER.h / 2, fill: 'rgba(3,12,24,0.7)', stroke: 'rgba(150,190,222,0.62)', 'stroke-width': 1, style: 'transition: stroke .15s' }, row);
    const fill = el('rect', { y: m.y - METER.h / 2 + METER.pad, x: METER.x + METER.pad, height: METER.h - METER.pad * 2, rx: (METER.h - METER.pad * 2) / 2, fill: `url(#meter-${i})`, filter: 'url(#glow-text)' }, row);
    // A glint that travels along the filled part.
    const glintBox = el('g', { 'clip-path': `url(#meter-clip-${i})` }, row);
    const glint = el('rect', { x: -8, y: -METER.h / 2, width: 16, height: METER.h, fill: 'rgba(255,255,255,0.26)' }, glintBox);
    const val = text(row, 277, m.vy, written ?? `${value.toFixed(1)}%`, { size: 11.5, weight: 600, fill: m.ink, mid: true, spacing: 0.3, glow: true });
    fit(val, 28, written === undefined);
    text(row, 277, m.ly, label, { size: 5.6, fill: C.inkDim, mid: true, spacing: 0.35, opacity: 0.85 });
    return { m, value, written, label, tip, track, fill, clipRect, glint, val, end: METER.x };
  });

  const update = (t: number): void => {
    rows.forEach((row, i) => {
      const { m, value, written, fill, clipRect, glint, val } = row;
      // A reading given in words is a fact and stays put; a bare value breathes a few tenths.
      const v = FLAGS.still || written !== undefined ? value : value + 0.35 * Math.sin(t * 0.7 + i * 2.1) + 0.15 * Math.sin(t * 2.3 + i);
      const w = (METER.full * clamp(v, 0, 100)) / 100;
      row.end = METER.x + METER.pad + w;
      fill.setAttribute('width', w.toFixed(2));
      clipRect.setAttribute('width', w.toFixed(2));
      const gx = FLAGS.still ? -40 : ((t * 38 + i * 61) % 260) - 40;
      glint.setAttribute('transform', `translate(${(METER.x + gx).toFixed(1)} ${m.y}) skewX(-24)`);
      const s = written ?? `${v.toFixed(1)}%`;
      if (val.textContent !== s) val.textContent = s;
    });
  };
  update(0);

  const probe = (p: { x: number; y: number } | null): Tip | null => {
    // A row answers from its icon to its caption.
    const hit = p && p.x > 98 && p.x < 318 ? rows.findIndex(({ m }) => Math.abs(p.y - (m.y - 2)) < 12) : -1;
    rows.forEach(({ track }, i) => track.setAttribute('stroke', i === hit ? 'rgba(226,244,255,0.98)' : 'rgba(150,190,222,0.62)'));
    if (hit < 0) return null;
    const r = rows[hit];
    // The readout opens past the row's own reading, so it covers none of the three.
    return { title: r.label, rows: r.tip ?? [['READING', r.val.textContent ?? '']], at: { x: 322, y: r.m.y - 5 } };
  };
  return { update, probe };
}

// ---------------------------------------------------------------------------- line charts

interface LineSpec {
  id: string;
  title: { at: P; skew: number; fit: number };
  /** Plot area on the glass: bottom-left, bottom-right, top-right, top-left. */
  quad: [P, P, P, P];
  cols: number;
  /** Where the scale's labels sit; the words come from the board. */
  yLabels: P[];
  xLabels: P[];
  labelSkew: number;
  /** Curves traced on the reference, in stage pixels. */
  series: { id: string; color: string; dot: string; trace: P[] }[];
}

const cropL = (x: number, y: number): P => [60 + x / 3, 370 + y / 3];
const cropR = (x: number, y: number): P => [960 + x / 3, 60 + y / 3];
const tr = (f: (x: number, y: number) => P, pts: number[][]): P[] => pts.map(([x, y]) => f(x, y));

const LINE_LEFT: LineSpec = {
  id: 'left',
  title: { at: [111.7, 521.9], skew: -4.6, fit: 97 },
  quad: [cropL(248, 775), cropL(855, 695), cropL(825, 455), cropL(215, 510)],
  cols: 6,
  yLabels: [
    [120, 543],
    [123, 565],
    [125, 587],
    [128, 608.5],
    [137, 629.5],
  ],
  xLabels: [
    [145, 638],
    [179, 633.5],
    [213, 629],
    [247, 625],
    [280, 621],
    [312, 617],
    [347, 613],
  ],
  labelSkew: -7,
  series: [
    { id: 'violet', color: C.violet, dot: '#f6a6e6', trace: tr(cropL, [[248, 775], [300, 690], [370, 632], [430, 650], [490, 672], [540, 640], [590, 605], [640, 608], [700, 628], [760, 590], [825, 515]]) },
    { id: 'blue', color: C.blue, dot: '#7fb4ff', trace: tr(cropL, [[248, 775], [290, 712], [340, 668], [390, 672], [440, 690], [490, 680], [545, 600], [600, 538], [650, 535], [700, 545], [770, 555], [832, 565]]) },
    { id: 'teal', color: C.teal, dot: '#eafff6', trace: tr(cropL, [[248, 775], [300, 725], [350, 705], [400, 703], [450, 700], [500, 672], [560, 590], [610, 525], [650, 505], [700, 525], [740, 555], [780, 525], [818, 458]]) },
  ],
};

const LINE_RIGHT: LineSpec = {
  id: 'right',
  title: { at: [1000.7, 179.4], skew: -4.5, fit: 96 },
  quad: [cropR(212, 660), cropR(780, 628), cropR(745, 362), cropR(185, 412)],
  cols: 5,
  yLabels: [
    [1009, 200],
    [1013, 220.5],
    [1013, 241],
    [1013, 261.5],
    [1023, 281.5],
  ],
  xLabels: [
    [1033, 290.5],
    [1069, 288.4],
    [1106, 286],
    [1143, 283.6],
    [1182, 281.2],
    [1219, 278.6],
  ],
  labelSkew: -3.5,
  series: [
    { id: 'violet', color: C.violet, dot: C.peach, trace: tr(cropR, [[212, 660], [270, 590], [345, 543], [400, 553], [455, 568], [500, 540], [540, 515], [580, 522], [620, 538], [680, 510], [752, 428]]) },
    { id: 'blue', color: C.blue, dot: '#6fb6ff', trace: tr(cropR, [[212, 660], [265, 612], [330, 580], [390, 578], [440, 575], [485, 520], [530, 455], [565, 462], [600, 482], [650, 486], [700, 482], [758, 477]]) },
    { id: 'teal', color: C.teal, dot: '#8ff4ff', trace: tr(cropR, [[212, 660], [270, 625], [330, 607], [390, 603], [440, 592], [490, 560], [545, 500], [590, 470], [630, 480], [665, 497], [700, 470], [743, 365]]) },
  ],
};

function buildLineChart(svg: SVGSVGElement, spec: LineSpec, lb: LineBoard): Live {
  const g = el('g', { 'data-chart': 'line', 'data-id': spec.id }, svg);
  const at = quad(spec.quad);
  const inv = unquad(spec.quad);
  const title = text(g, spec.title.at[0], spec.title.at[1], lb.title, { size: 11, weight: 600, fill: C.ink, skew: spec.title.skew, mid: true });
  fit(title, spec.title.fit, false);
  if (lb.legend) {
    // The key follows the title along its sloping baseline.
    const dx = Math.min(title.getComputedTextLength(), spec.title.fit) + 10;
    legend(g, spec.title.at[0] + dx, spec.title.at[1] + dx * Math.tan((spec.title.skew * Math.PI) / 180), lb.legend.map((label, k) => ({ label, color: spec.series[k].color })), { skew: spec.title.skew });
  }

  const grid = el('g', { fill: 'none', stroke: C.line, 'stroke-width': 0.7 }, g);
  for (let i = 0; i <= spec.cols; i++) {
    const a = at(i / spec.cols, 0);
    const b = at(i / spec.cols, 1);
    el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], opacity: i === 0 ? 0.6 : 0.2 }, grid);
  }
  for (let j = 0; j <= 4; j++) {
    const a = at(0, j / 4);
    const b = at(1, j / 4);
    el('line', { x1: a[0], y1: a[1], x2: b[0], y2: b[1], opacity: j === 0 ? 0.6 : 0.2 }, grid);
  }
  spec.yLabels.forEach((p, i) => text(g, p[0], p[1], lb.yLabels[i] ?? '', { size: 7.2, fill: C.inkDim, anchor: 'middle', mid: true, skew: spec.labelSkew }));
  spec.xLabels.forEach((p, i) => text(g, p[0], p[1], lb.xLabels[i] ?? '', { size: lb.xLabels.some((s) => s.length > 4) ? 6.2 : 7.2, fill: C.inkDim, anchor: 'middle', mid: true, skew: spec.labelSkew, attrs: { 'data-x': i } }));

  // The traces become data (fractions of the plot area), then are projected back onto the glass.
  const data = lb.series ?? spec.series.map((s) => s.trace.map(inv));
  // Traced curves are drawn loose; measured ones tight, so no bend strays from its points.
  const tension = lb.series ? 0.2 : 0.5;
  const defs = el('defs', {}, g);
  const hz = el('linearGradient', { id: `haze-${spec.id}`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  el('stop', { offset: 0, 'stop-color': '#6f8fe8', 'stop-opacity': 0.26 }, hz);
  el('stop', { offset: 1, 'stop-color': '#6f8fe8', 'stop-opacity': 0.02 }, hz);
  const area = el('path', { fill: `url(#haze-${spec.id})` }, g);

  const lines = spec.series.map((s) => {
    const path = el('path', { 'data-series': s.id, fill: 'none', stroke: s.color, 'stroke-width': 1.35, 'stroke-linecap': 'round', filter: 'url(#glow-text)' }, g);
    const halo = el('circle', { r: 5, fill: s.dot, opacity: 0.2 }, g);
    const dot = el('circle', { r: 2.5, fill: s.dot, filter: 'url(#glow-soft)' }, g);
    const glint = el('circle', { r: 1.5, fill: '#ffffff', opacity: 0, filter: 'url(#glow-soft)' }, g);
    return { s, path, halo, dot, glint, len: 0 };
  });

  // The mark of the reading: a rule across the plot and a ring on each curve.
  const mark = el('g', { 'data-mark': `line-${spec.id}`, ...MARK }, g);
  const rule = el('line', { stroke: '#e9f8ff', 'stroke-width': 0.9, opacity: 0.8 }, mark);
  const rings = spec.series.map(() => el('circle', { r: 3.2, fill: 'rgba(8,24,40,0.6)', stroke: '#ffffff', 'stroke-width': 1 }, mark));
  let shown: P[][] = [];
  /** Height of curve k at u, along straight runs between its points. */
  const read = (k: number, u: number): number => {
    const d = data[k];
    let i = 1;
    while (i < d.length - 1 && d[i][0] < u) i++;
    const [a, b] = [d[i - 1], d[i]];
    return lerp(a[1], b[1], clamp((u - a[0]) / (b[0] - a[0] || 1), 0, 1));
  };
  const probe = (p: { x: number; y: number } | null): Tip | null => {
    const [pu, pv] = p ? inv([p.x, p.y]) : [-1, -1];
    if (pu < -0.04 || pu > 1.04 || pv < -0.1 || pv > 1.12) {
      mark.setAttribute('opacity', '0');
      return null;
    }
    // Measured curves share their positions and are read point by point; traced ones anywhere.
    let u = clamp(pu, 0, 1);
    let index = -1;
    if (lb.series) {
      index = data[0].reduce((best, q, i) => (Math.abs(q[0] - pu) < Math.abs(data[0][best][0] - pu) ? i : best), 0);
      u = data[0][index][0];
    }
    const pts = spec.series.map((_, k): P => (index >= 0 && shown[k] ? shown[k][index] : at(u, read(k, u))));
    const [a, b] = [at(u, 0), at(u, 1)];
    for (const [key, val] of [['x1', a[0]], ['y1', a[1]], ['x2', b[0]], ['y2', b[1]]] as const) rule.setAttribute(key, val.toFixed(2));
    rings.forEach((c, k) => (c.setAttribute('cx', pts[k][0].toFixed(2)), c.setAttribute('cy', pts[k][1].toFixed(2))));
    mark.setAttribute('opacity', '1');
    const tip = (index >= 0 && lb.tips?.[index]) || {
      title: index >= 0 ? (lb.xLabels[index] ?? '') : `${Math.round(u * 100)}%`,
      rows: spec.series.map((_, k): [string, string] => [lb.legend?.[k] ?? ['SIGNAL A', 'SIGNAL B', 'SIGNAL C'][k], pct(index >= 0 ? data[k][index][1] : read(k, u))]),
    };
    const top = pts.reduce((m, q) => (q[1] < m[1] ? q : m));
    return { ...tip, at: { x: top[0], y: top[1] } };
  };

  const project = (t: number): P[][] =>
    data.map((d, k) =>
      d.map(([u, v], i): P => {
        // A slow swell, pinned at the origin, so the curves read as live signals.
        const w = FLAGS.still || lb.series ? 0 : 0.022 * u * Math.sin(t * 0.6 + i * 0.9 + k * 2.1);
        return at(u, clamp(v + w, 0, 1.04));
      }),
    );

  const update = (t: number): void => {
    const pts = project(t);
    shown = pts;
    pts.forEach((p, k) => {
      const L = lines[k];
      L.path.setAttribute('d', spline(p, tension));
      const end = p[p.length - 1];
      for (const c of [L.halo, L.dot]) {
        c.setAttribute('cx', end[0].toFixed(2));
        c.setAttribute('cy', end[1].toFixed(2));
      }
      L.halo.setAttribute('r', (4.6 + 1.4 * Math.sin(t * 2.2 + k * 2)).toFixed(2));
      if (!FLAGS.still) {
        if (!L.len) L.len = L.path.getTotalLength();
        const f = (t * 0.13 + k * 0.37) % 1;
        const q = L.path.getPointAtLength(f * L.len);
        L.glint.setAttribute('cx', q.x.toFixed(2));
        L.glint.setAttribute('cy', q.y.toFixed(2));
        L.glint.setAttribute('opacity', (0.85 * Math.sin(Math.PI * f)).toFixed(2));
      }
    });
    // Haze under the leading (blue) signal.
    const blue = pts[1];
    const base0 = at(data[1][0][0], 0);
    const base1 = at(data[1][data[1].length - 1][0], 0);
    area.setAttribute('d', `${spline(blue, tension)} L${base1[0].toFixed(2)},${base1[1].toFixed(2)} L${base0[0].toFixed(2)},${base0[1].toFixed(2)} Z`);
  };
  update(0);
  return { update, probe };
}

export function buildLineCharts(svg: SVGSVGElement, board: Board): Live {
  const a = buildLineChart(svg, LINE_LEFT, board.lineLeft);
  const b = buildLineChart(svg, LINE_RIGHT, board.lineRight);
  return {
    update: (t) => (a.update(t), b.update(t)),
    probe: (p) => {
      const [ta, tb] = [a.probe!(p), b.probe!(p)];
      return ta ?? tb;
    },
  };
}

// ----------------------------------------------------------------- bar chart scaffolding

export interface BarSpec {
  base: P[];
  width: number[];
  height: number[];
  level: number[];
  depth: P;
  lean: number;
}

/**
 * Where a point of bar i sits on the stage: x across its front, y up, `back` from the front face (0)
 * to the back one (1). The bars are drawn oblique and, in the lower chart, leaned.
 */
export function barAt(spec: BarSpec, i: number, x: number, y: number, back: number): P {
  const sx = x + back * spec.depth[0];
  const sy = y - back * spec.depth[1];
  const a = (spec.lean * Math.PI) / 180;
  return [spec.base[i][0] + sx * Math.cos(a) + sy * Math.sin(a), spec.base[i][1] + sx * Math.sin(a) - sy * Math.cos(a)];
}

/** The middle of bar i, h pixels up. */
export const barPoint = (spec: BarSpec, i: number, h: number): P => barAt(spec, i, spec.width[i] / 2, h, 0.5);

/** Geometry of the two 3D bar charts, shared with the WebGL layer. Stage pixels. */
export const BARS_A: BarSpec = {
  /** Front-bottom-left corner of each bar. */
  base: [1058, 1083, 1107, 1132, 1158, 1183, 1209].map((x, i): P => [x, 440 + 2 * i]),
  width: [12, 12, 12, 12, 12, 12, 13],
  height: [35, 54, 72, 48.5, 54, 80, 103],
  level: [22, 39, 53, 28, 36, 59, 79],
  /** Screen offset of the back face: the bars are drawn in oblique projection. */
  depth: [5, -4] as P,
  lean: 0,
};
export const BARS_B: BarSpec = {
  base: [
    [1025, 600],
    [1054.5, 605],
    [1083.5, 611],
    [1113, 614],
    [1143, 620],
    [1174.5, 625],
  ] as P[],
  width: [13, 14, 14, 14, 15, 15],
  height: [29, 51, 69, 39, 66, 101],
  level: [14, 36, 45, 21, 42, 71],
  depth: [5, -3.6] as P,
  /** The lower chart sits further round the glass: it is rotated clockwise as one piece. */
  lean: 7.5,
};

function notes(g: Element, x: number, y: number, lines: string[], skew: number): void {
  lines.forEach((s, i) => text(g, x, y + i * 6.4, s, { size: 5.4, fill: C.inkDim, anchor: 'end', mid: true, skew, spacing: 0.35, opacity: 0.9, attrs: { 'data-note': i } }));
}

export function buildBarScaffolds(svg: SVGSVGElement, board: Board): void {
  const A: BarBoard = board.barsA;
  const B: BarBoard = board.barsB;
  // Upper chart.
  const a = el('g', { 'data-chart': 'bars', 'data-id': 'synapse' }, svg);
  fit(text(a, 1029, 324.2, A.title, { size: 11.5, weight: 600, fill: C.ink, skew: -0.5, mid: true }), 109.5, false);
  if (A.notes) notes(a, 1243, 318, A.notes, 0.5);
  const ga = el('g', { fill: 'none', stroke: C.line, 'stroke-width': 0.7 }, a);
  A.scale.forEach((s, k) => {
    const y = 343 + 16 * k;
    el('line', { x1: 1049, y1: y, x2: 1240, y2: y + 191 * 0.07 * (k / 6), opacity: 0.22 }, ga);
    text(a, 1044, 346.6 + 15.9 * k, s, { size: 7.2, fill: C.inkDim, anchor: 'end', mid: true, skew: 1 });
  });
  el('path', { d: 'M1047,441.5 L1234,456.5 L1241,451 L1054,436 Z', opacity: 0.4, fill: 'rgba(90,150,200,0.06)' }, ga);
  A.labels.forEach((m, i) => text(a, 1062 + 25.1 * i, 452.5 + 2 * i, m, { size: 7.2, fill: C.inkDim, anchor: 'middle', mid: true, skew: 4.5, attrs: { 'data-month': i } }));

  // Lower chart.
  const b = el('g', { 'data-chart': 'bars', 'data-id': 'sector' }, svg);
  fit(text(b, 1013, 485.2, B.title, { size: 12.5, weight: 600, fill: '#c6e8f0', skew: 4.5, mid: true }), 95, false);
  if (B.notes) notes(b, 1238, 497, B.notes, 5);
  const gb = el('g', { fill: 'none', stroke: C.line, 'stroke-width': 0.7 }, b);
  const top = (x: number): number => 509 + 0.1 * (x - 1045);
  const floor = (x: number): number => 593.5 + 0.15 * (x - 1023);
  B.scale.forEach((s, k) => {
    el('line', { x1: 1023, y1: top(1023) + 18 * k, x2: 1224, y2: top(1224) + 18 * k * 1.04, opacity: k === 5 ? 0 : 0.2 }, gb);
    text(b, [1019, 1015, 1013, 1011, 1009, 1007][k], 510 + 18.2 * k, s, { size: 7.2, fill: C.inkDim, anchor: 'end', mid: true, skew: 3 });
  });
  for (let j = -1; j <= 5; j++) {
    const x0 = 1061 + 31 * j;
    const yt = top(x0 + 2.8);
    const yb = floor(x0 - 8);
    el('line', { x1: x0 + (530 - yt) * 0.133, y1: yt, x2: x0 - (yb - 530) * 0.133, y2: yb, opacity: 0.2 }, gb);
  }
  el('path', { d: 'M1014,601 L1207,630.5 L1216,622.5 L1023,593.5 Z', opacity: 0.4, fill: 'rgba(90,150,200,0.06)' }, gb);
  const mb: P[] = [
    [1028, 613],
    [1058, 617.5],
    [1088, 622],
    [1117, 626.5],
    [1147, 631],
    [1178, 635.5],
  ];
  B.labels.forEach((m, i) => text(b, mb[i][0], mb[i][1], m, { size: m.length > 4 ? 6 : 7.2, fill: C.inkDim, anchor: 'middle', mid: true, skew: 8, attrs: { 'data-month': i } }));
}

/** The line that runs over the lower bars; drawn above the WebGL layer. */
export function buildTrend(svg: SVGSVGElement, board: Board): Live {
  const g = el('g', { 'data-part': 'trend' }, svg);
  const measured = board.barsB.trend;
  if (!measured) return { update: () => {} };
  // One point over each bar.
  const pts: P[] = measured.map((h, i) => barPoint(BARS_B, i, h));
  const d = spline(pts, 0.2);
  el('path', { d, fill: 'none', stroke: '#8fd8ff', 'stroke-width': 2.4, opacity: 0.22, filter: 'url(#glow-soft)' }, g);
  el('path', { 'data-trend': '', d, fill: 'none', stroke: '#dff4ff', 'stroke-width': 1.15, 'stroke-linecap': 'round' }, g);
  const dots = pts.map((p) => el('circle', { cx: p[0], cy: p[1], r: 2.1, fill: '#ffffff', filter: 'url(#glow-text)' }, g));
  const [lo, hi] = [1.5, 1.9];
  return {
    update: (t) => dots.forEach((dot, i) => dot.setAttribute('r', lerp(lo, hi, 0.5 + 0.5 * Math.sin(t * 2.4 + i * 1.7)).toFixed(2))),
  };
}

/** Reading the bars: the one under the pointer is outlined (above the WebGL layer) and gives its figures. */
export function buildBarProbe(svg: SVGSVGElement, board: Board): Live {
  const g = el('g', { 'data-mark': 'bars', ...MARK }, svg);
  const outline = el('path', { fill: 'rgba(200,240,255,0.07)', stroke: '#e9f8ff', 'stroke-width': 0.9, 'stroke-linejoin': 'round', filter: 'url(#glow-text)' }, g);
  // Full scale of each chart in pixels: six steps of 16 above, five of 18 below.
  const charts = [
    { spec: BARS_A, from: board.barsA, full: 96 },
    { spec: BARS_B, from: board.barsB, full: 90 },
  ];
  type Hit = { c: (typeof charts)[number]; i: number; d: number };
  const probe = (p: { x: number; y: number } | null): Tip | null => {
    const hits: Hit[] = [];
    if (p)
      for (const c of charts)
        c.spec.base.forEach((_, i) => {
          // A bar answers along its whole column, so the short ones can be read too.
          const [x0, y0] = barPoint(c.spec, i, -6);
          const [x1, y1] = barPoint(c.spec, i, c.full + 8);
          const k = clamp(((p.x - x0) * (x1 - x0) + (p.y - y0) * (y1 - y0)) / ((x1 - x0) ** 2 + (y1 - y0) ** 2), 0, 1);
          const d = Math.hypot(p.x - lerp(x0, x1, k), p.y - lerp(y0, y1, k));
          if (d < c.spec.width[i] / 2 + 6) hits.push({ c, i, d });
        });
    const best = hits.sort((a, b) => a.d - b.d)[0];
    if (!best) {
      g.setAttribute('opacity', '0');
      return null;
    }
    const { c, i } = best;
    const w = c.spec.width[i];
    const h = Math.max(1, c.from.height?.[i] ?? c.spec.height[i]);
    const level = c.from.level?.[i] ?? c.spec.level[i];
    const q = (x: number, y: number, back: number): string => barAt(c.spec, i, x, y, back).map((v) => v.toFixed(2)).join(',');
    // Front face, then the top and the right side that the oblique view shows.
    outline.setAttribute('d', `M${q(0, 0, 0)} L${q(w, 0, 0)} L${q(w, h, 0)} L${q(0, h, 0)} Z M${q(0, h, 0)} L${q(0, h, 1)} L${q(w, h, 1)} L${q(w, h, 0)} M${q(w, h, 1)} L${q(w, 0, 1)} L${q(w, 0, 0)}`);
    g.setAttribute('opacity', '1');
    g.setAttribute('data-bar', `${charts.indexOf(c)}:${i}`);
    // Without figures of its own, a bar is read off the scale beside it.
    const unit = Number(c.from.scale[0]) / c.full;
    const rows: [string, string][] = [
      ['CAPACITY', String(Math.round(h * unit))],
      ['LEVEL', String(Math.round(level * unit))],
    ];
    const tip = c.from.tips?.[i] ?? { title: c.from.labels[i] ?? '', rows };
    const top = barPoint(c.spec, i, h);
    return { ...tip, at: { x: top[0], y: top[1] } };
  };
  return { update: () => {}, probe };
}
