// The curved glass: bezel, honeycomb behind it, rulers, brackets, reticle and the small
// instrument marks. All static SVG, drawn below the WebGL layer.
import type { Board } from './board';
import { C, CX, CY, H, W, el, rng, text } from './geom';

/** Mirror about the bezel's vertical axis. The reference frame is symmetric about x = 671.5. */
const mx = (x: number): number => 1343 - x;
/** Mirror about the reticle's axis (the centre rings are centred on x = 672). */
const mc = (x: number): number => 2 * CX - x;

// Outer edge of the glass. The sides are arcs of one large circle (r = 769), the top and bottom
// sag toward a notch at the centre: a concave display seen head-on.
export const OUTER =
  'M567,124 L776,124 C786,124 790,110 798,110 Q1003,101 1208,70 Q1236,72 1242,97 ' +
  'A769 769 0 0 1 1239,668 Q1235,686 1208,687 Q1003,656 798,646 C790,646 786,633 776,633 ' +
  'L567,633 C557,633 553,646 545,646 Q340,656 135,687 Q108,686 104,668 ' +
  'A769 769 0 0 1 101,97 Q107,72 135,70 Q340,101 545,110 C553,110 557,124 567,124 Z';

const INNER_L =
  'M574,137.5 L567,137.5 C557,137.5 553,119.5 545,119.5 Q340,110 138,79.5 Q116,81 110.5,100 ' +
  'A759.5 759.5 0 0 0 112,663 Q117,677 138,678 Q340,647 545,636.5 C553,636.5 557,619 567,619 L574,619';
const INNER_R =
  'M769,137.5 L776,137.5 C786,137.5 790,119.5 798,119.5 Q1003,110 1205,79.5 Q1227,81 1232.5,100 ' +
  'A759.5 759.5 0 0 1 1231,663 Q1226,677 1205,678 Q1003,647 798,636.5 C790,636.5 786,619 776,619 L769,619';
/** The inner edge closed across the two rulers, for fills and clips. */
export const INNER =
  INNER_L +
  ' L769,619 L776,619 C786,619 790,636.5 798,636.5 Q1003,647 1205,678 Q1226,677 1231,663 ' +
  'A759.5 759.5 0 0 0 1232.5,100 Q1227,81 1205,79.5 Q1003,110 798,119.5 C790,119.5 786,137.5 776,137.5 L769,137.5 Z';

function defs(svg: SVGSVGElement): void {
  const d = el('defs', {}, svg);
  const blur = (id: string, dev: number, boost = 1): void => {
    const f = el('filter', { id, x: '-50%', y: '-50%', width: '200%', height: '200%', 'color-interpolation-filters': 'sRGB' }, d);
    el('feGaussianBlur', { in: 'SourceGraphic', stdDeviation: dev, result: 'b' }, f);
    if (boost !== 1) {
      const t = el('feComponentTransfer', { in: 'b', result: 'b' }, f);
      el('feFuncA', { type: 'linear', slope: boost }, t);
    }
    const m = el('feMerge', {}, f);
    el('feMergeNode', { in: 'b' }, m);
    el('feMergeNode', { in: 'SourceGraphic' }, m);
  };
  blur('glow-text', 1.1, 0.9);
  blur('glow-soft', 2.2, 1.2);
  blur('glow-wide', 5, 1.5);
  const only = el('filter', { id: 'haze', x: '-50%', y: '-50%', width: '200%', height: '200%' }, d);
  el('feGaussianBlur', { stdDeviation: 9 }, only);

  // Brightness of the reticle rings: strongest on the horizon, gone toward the poles.
  const ring = el('linearGradient', { id: 'ring-fade', gradientUnits: 'userSpaceOnUse', x1: 0, y1: 118, x2: 0, y2: 638 }, d);
  for (const [o, a] of [
    [0, 0],
    [0.12, 0.3],
    [0.5, 0.85],
    [0.88, 0.3],
    [1, 0],
  ])
    el('stop', { offset: o, 'stop-color': C.line, 'stop-opacity': a }, ring);

  const bar = el('linearGradient', { id: 'bar-fade', x1: 0, y1: 0, x2: 1, y2: 0 }, d);
  for (const [o, a] of [
    [0, 0],
    [0.3, 1],
    [0.7, 1],
    [1, 0],
  ])
    el('stop', { offset: o, 'stop-color': '#c9f6ff', 'stop-opacity': a }, bar);

  const glass = el('linearGradient', { id: 'glass', x1: 0, y1: 0, x2: 0, y2: 1 }, d);
  el('stop', { offset: 0, 'stop-color': '#8fc9ea', 'stop-opacity': 0.1 }, glass);
  el('stop', { offset: 0.5, 'stop-color': '#8fc9ea', 'stop-opacity': 0.035 }, glass);
  el('stop', { offset: 1, 'stop-color': '#8fc9ea', 'stop-opacity': 0.1 }, glass);

  const scr = el('radialGradient', { id: 'screen', gradientUnits: 'userSpaceOnUse', cx: CX, cy: CY, r: 620, gradientTransform: `translate(0 ${CY * 0.3}) scale(1 0.7)` }, d);
  el('stop', { offset: 0, 'stop-color': '#3f86b4', 'stop-opacity': 0.07 }, scr);
  el('stop', { offset: 0.45, 'stop-color': '#2a6088', 'stop-opacity': 0.05 }, scr);
  el('stop', { offset: 1, 'stop-color': '#1d4566', 'stop-opacity': 0.04 }, scr);
}

function honeycomb(svg: SVGSVGElement): void {
  const g = el('g', { 'data-part': 'honeycomb' }, svg);
  const R = 46;
  const dx = 1.5 * R;
  const dy = Math.sqrt(3) * R;
  // Where the reference lets the pattern show: upper right, lower left, a trace at the left edge.
  const pools: [number, number, number, number][] = [
    [1310, 140, 150, 0.7],
    [40, 660, 150, 0.7],
    [20, 230, 90, 0.25],
  ];
  const r = rng(11);
  for (let c = -1; c * dx < W + R; c++)
    for (let k = -1; k * dy < H + dy; k++) {
      const x = c * dx;
      const y = k * dy + (c & 1 ? dy / 2 : 0);
      let a = 0;
      for (const [px, py, s, w] of pools) a = Math.max(a, w * Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * s * s)));
      const fillRoll = r();
      if (a < 0.06) continue;
      const pts = Array.from({ length: 6 }, (_, i) => `${(x + R * Math.cos((i * Math.PI) / 3)).toFixed(1)},${(y + R * Math.sin((i * Math.PI) / 3)).toFixed(1)}`).join(' ');
      el('polygon', { points: pts, fill: fillRoll > 0.62 ? `rgba(70,120,160,${(0.1 * a).toFixed(3)})` : 'none', stroke: `rgba(125,175,215,${(0.16 * a).toFixed(3)})`, 'stroke-width': 0.9 }, g);
    }
}

function bezel(svg: SVGSVGElement): void {
  const g = el('g', { 'data-part': 'bezel', fill: 'none' }, svg);
  // Light the glass sheds around its edge.
  el('path', { d: OUTER, stroke: '#5fa8d8', 'stroke-width': 7, opacity: 0.16, filter: 'url(#haze)' }, g);
  el('path', { d: INNER, fill: 'url(#screen)' }, g);
  el('path', { d: `${OUTER} ${INNER}`, fill: 'url(#glass)', 'fill-rule': 'evenodd' }, g);
  el('path', { d: OUTER, stroke: C.line, 'stroke-width': 1.25, opacity: 0.6 }, g);
  el('path', { d: INNER_L, stroke: C.lineDim, 'stroke-width': 1, opacity: 0.68 }, g);
  el('path', { d: INNER_R, stroke: C.lineDim, 'stroke-width': 1, opacity: 0.68 }, g);

  // The lit bars in the top and bottom notches, with their index ticks outside the glass.
  for (const y of [124, 632.6]) {
    el('rect', { x: 628, y: y - 5, width: 88, height: 10, fill: 'url(#bar-fade)', opacity: 0.5, filter: 'url(#haze)' }, g);
    el('rect', { x: 642, y: y - 1.4, width: 60, height: 2.8, rx: 1.4, fill: 'url(#bar-fade)', filter: 'url(#glow-wide)' }, g);
  }
  el('path', { d: `M${CX},93 V107 M${CX},650 V663`, stroke: C.line, 'stroke-width': 1.1, opacity: 0.8 }, g);

  // Rulers closing the inner edge at top and bottom.
  let d = '';
  for (let i = 0; i <= 24; i++) {
    const x = 584 + i * (176 / 24);
    const half = i === 12 ? 8 : i % 4 === 0 ? 5 : 3;
    d += `M${x.toFixed(1)},${138.5 - half} v${half * 2} M${x.toFixed(1)},${616.5 - half} v${half * 2} `;
  }
  el('path', { d, stroke: C.line, 'stroke-width': 0.8, opacity: 0.6 }, g);
}

function sideRulers(svg: SVGSVGElement): void {
  const g = el('g', { 'data-part': 'side-rulers', fill: 'none', stroke: C.line }, svg);
  // On the bezel itself: a stem with a dot and a ring at each end, ticks toward the screen.
  const stem = (y: number): number => 817 - Math.sqrt(745.5 ** 2 - (y - CY) ** 2);
  for (const m of [(x: number) => x, mx]) {
    const sweep = m(0) === 0 ? 0 : 1;
    el('path', { d: `M${m(stem(222))},222 A745.5 745.5 0 0 ${sweep} ${m(stem(540))},540`, 'stroke-width': 1, opacity: 0.75 }, g);
    let d = '';
    for (let i = 0, y = 262; y <= 496; y += 7.8, i++) {
      const x0 = stem(y) + 4;
      d += `M${m(x0).toFixed(1)},${y.toFixed(1)} L${m(x0 + (i % 5 === 0 ? 8 : 4.5)).toFixed(1)},${y.toFixed(1)} `;
    }
    el('path', { d, 'stroke-width': 0.8, opacity: 0.5 }, g);
    for (const y of [222, 540]) el('circle', { cx: m(stem(y)), cy: y, r: 1.9, fill: C.line, stroke: 'none', opacity: 0.9 }, g);
    for (const y of [208, 553]) el('circle', { cx: m(stem(y) + 1), cy: y, r: 2.6, 'stroke-width': 0.9, opacity: 0.8 }, g);
    // The horizon mark that runs out through the bezel.
    el('path', { d: `M${m(24)},${CY} H${m(86)}`, 'stroke-width': 1.2, opacity: 0.85, filter: 'url(#glow-soft)' }, g);
  }
}

function reticle(svg: SVGSVGElement): void {
  const g = el('g', { 'data-part': 'reticle', fill: 'none' }, svg);
  const R1 = 333.5;
  const R2 = 322.3;
  const R3 = 312;
  const on = (r: number, y: number): number => CX - Math.sqrt(r * r - (y - CY) ** 2);
  for (const m of [(x: number) => x, mc]) {
    const s = m(0) === 0 ? 0 : 1; // sweep flag flips with the mirror
    // The big ring, lit along the horizon.
    el('path', { d: `M${m(on(R1, 122))},122 A${R1} ${R1} 0 0 ${s} ${m(on(R1, 634))},634`, stroke: 'url(#ring-fade)', 'stroke-width': 1 }, g);
    // The handle: a slim glass tube on the ring, capped at both ends.
    const a = on(R2, 281);
    const tube =
      `M${m(347)},277.5 L${m(360)},276.8 Q${m(a)},277 ${m(a)},281 A${R2} ${R2} 0 0 ${s} ${m(a)},475 ` + `Q${m(a)},479 ${m(360)},479.2 L${m(347)},478.5`;
    el('path', { d: `${tube} L${m(on(R1, 478.5))},478.5 A${R1} ${R1} 0 0 ${1 - s} ${m(on(R1, 277.5))},277.5 Z`, fill: 'rgba(120,200,255,0.09)' }, g);
    el('path', { d: `M${m(on(R1, 277.5))},277.5 A${R1} ${R1} 0 0 ${s} ${m(on(R1, 478.5))},478.5`, stroke: '#6fb8f5', 'stroke-width': 5, opacity: 0.3, filter: 'url(#haze)' }, g);
    el('path', { d: `M${m(on(R1, 277.5))},277.5 A${R1} ${R1} 0 0 ${s} ${m(on(R1, 478.5))},478.5`, stroke: '#b9e4fb', 'stroke-width': 1.7, opacity: 0.85, filter: 'url(#glow-soft)' }, g);
    el('path', { d: tube, stroke: C.line, 'stroke-width': 1, opacity: 0.7 }, g);
    // Ticks inside the handle.
    let d = '';
    for (let i = -15; i <= 15; i++) {
      if (i === 0) continue;
      const phi = (i * 1.36 * Math.PI) / 180;
      const len = i % 5 === 0 ? 12 : 6;
      d += `M${m(CX - R3 * Math.cos(phi)).toFixed(1)},${(CY + R3 * Math.sin(phi)).toFixed(1)} L${m(CX - (R3 - len) * Math.cos(phi)).toFixed(1)},${(CY + (R3 - len) * Math.sin(phi)).toFixed(1)} `;
    }
    el('path', { d, stroke: C.line, 'stroke-width': 0.8, opacity: 0.45 }, g);
    // Horizon: a stub through the handle, then chevrons pointing away from the centre.
    el('path', { d: `M${m(341)},${CY} H${m(372)}`, stroke: C.line, 'stroke-width': 1.1, opacity: 0.9 }, g);
  }
  const tri = (x: number, dir: number): string => `M${x},${CY - 2.6} L${x + 4 * dir},${CY} L${x},${CY + 2.6} Z`;
  el('path', { d: tri(386, -1) + tri(394, -1), fill: C.line, opacity: 0.7 }, g);
  el('circle', { cx: 403, cy: CY, r: 1, fill: C.line, opacity: 0.6 }, g);
  el('path', { d: tri(948, 1) + tri(955, 1) + tri(962, 1), fill: C.line, opacity: 0.7 }, g);
  el('circle', { cx: 940, cy: CY, r: 1, fill: C.line, opacity: 0.6 }, g);
  // The plumb line through the hologram.
  el('path', { d: `M${CX},172 V612`, stroke: C.line, 'stroke-width': 0.8, opacity: 0.3 }, g);
}

function marks(svg: SVGSVGElement): void {
  const g = el('g', { 'data-part': 'marks', fill: 'none', stroke: C.line, 'stroke-width': 1 }, svg);
  // Chamfered runs that leave the inner edge and end in a dot.
  el('path', { d: 'M337,105 L353,117.5 L461,125', opacity: 0.7 }, g);
  el('path', { d: `M${mx(337)},105 L${mx(353)},117.5 L881,125`, opacity: 0.7 }, g);
  el('path', { d: 'M273,658 L293,645 L405,635', opacity: 0.7 }, g);
  el('path', { d: `M${mx(273)},658 L${mx(293)},645 L1013,642`, opacity: 0.7 }, g);
  for (const [x, y] of [
    [461, 125],
    [881, 125],
    [405, 635],
    [1013, 642],
  ])
    el('circle', { cx: x, cy: y, r: 1.7, fill: C.line, stroke: 'none', opacity: 0.9 }, g);
  text(g, 471, 128, '32', { size: 5.5, fill: C.inkDim, attrs: { stroke: 'none' } });
  for (const x of [843, 850, 857]) el('circle', { cx: x, cy: 126, r: 1.7, 'stroke-width': 0.7, opacity: 0.7 }, g);
  text(g, 862, 128, '2', { size: 5.5, fill: C.inkDim, attrs: { stroke: 'none' } });
  text(g, 412, 637, '53 15 55', { size: 5.5, fill: C.inkDim, attrs: { stroke: 'none' } });
  text(g, 916, 637, '0403-', { size: 5.5, fill: C.inkDim, attrs: { stroke: 'none' } });
  el('path', { d: 'M936,632.6 L940,635 L936,637.4 Z', fill: C.inkDim, stroke: 'none' }, g);
  // Barcode.
  const r = rng(5);
  let d = '';
  for (let x = 947; x < 1002; ) {
    const w = 0.6 + r() * 1.4;
    d += `M${x.toFixed(1)},631 v14 `;
    x += w + 0.9 + r() * 1.1;
  }
  el('path', { d, 'stroke-width': 0.9, opacity: 0.75 }, g);

  // Corner brackets of the screen.
  const corners = ['M124,104 V97 Q124,94 127,94 L137,95', `M${mx(124)},104 V97 Q${mx(124)},94 ${mx(127)},94 L${mx(137)},95`, 'M124,654 V661 Q124,664 127,664 L137,663', `M${mx(124)},654 V661 Q${mx(124)},664 ${mx(127)},664 L${mx(137)},663`];
  for (const c of corners) el('path', { d: c, 'stroke-width': 1.4, opacity: 0.85 }, g);

  // Pointers between the ring heads and the header tags.
  el('circle', { cx: 368, cy: 139, r: 2.6, 'stroke-width': 0.9, opacity: 0.8 }, g);
  el('path', { d: 'M365.4,138.8 L271,130.6', opacity: 0.6 }, g);
  el('path', { d: 'M268,130.3 L273,128.4 L272.6,133 Z', fill: C.line, stroke: 'none', opacity: 0.8 }, g);
  el('circle', { cx: 977, cy: 139, r: 2.6, 'stroke-width': 0.9, opacity: 0.8 }, g);
  el('path', { d: 'M979.6,138.8 L1071,130.6', opacity: 0.6 }, g);
  el('path', { d: 'M1075,130.2 L1070,128.4 L1070.4,133 Z', fill: C.line, stroke: 'none', opacity: 0.8 }, g);
}

function tags(svg: SVGSVGElement, board: Board): void {
  const g = el('g', { 'data-part': 'tags' }, svg);
  el('polygon', { points: '132,100 273,118 252,136 132,125', fill: 'rgba(70,140,175,0.2)', stroke: 'rgba(150,205,235,0.22)', 'stroke-width': 0.7 }, g);
  text(g, 140, 113.4, board.tagLeft, { size: 16.5, weight: 600, fill: '#a6e9f2', skew: 6.2, mid: true, spacing: 0.2, attrs: { textLength: 96, lengthAdjust: 'spacingAndGlyphs' } });
  if (board.tagNotes) text(g, 133, 134.5, board.tagNotes[0], { size: 5.6, fill: C.inkDim, skew: 6, mid: true, spacing: 0.4, opacity: 0.9 });
  el('polygon', { points: '1072,120 1212,105 1212,122 1093,136', fill: 'rgba(70,140,175,0.2)', stroke: 'rgba(150,205,235,0.22)', 'stroke-width': 0.7 }, g);
  text(g, 1103, 123.6, board.tagRight, { size: 14.5, weight: 500, fill: '#a9e6f0', skew: -6.3, mid: true, spacing: 0.2, attrs: { textLength: 100, lengthAdjust: 'spacingAndGlyphs' } });
  if (board.tagNotes) text(g, 1212, 129.5, board.tagNotes[1], { size: 5.6, fill: C.inkDim, skew: -6, mid: true, spacing: 0.4, opacity: 0.9, anchor: 'end' });
}

export function buildFrame(svg: SVGSVGElement, board: Board): void {
  defs(svg);
  honeycomb(svg);
  bezel(svg);
  sideRulers(svg);
  reticle(svg);
  marks(svg);
  tags(svg, board);
}
