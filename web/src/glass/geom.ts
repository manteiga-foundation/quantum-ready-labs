// The glass is drawn in a fixed pixel space of 1344 x 756 (the stage) and scaled as a whole to the
// room it is given: every coordinate in web/src/glass is a stage pixel. The layout and the palette
// come from the holographic reference the instrument was built from; this file is the only place
// its colours are named.
export const W = 1344;
export const H = 756;
export const CX = 672;
export const CY = 378;

/** The palette of the glass. Its own: an instrument lit on dark glass, apart from the site's tokens. */
export const C = {
  line: '#9fd0ea',
  lineDim: '#5f8fb3',
  ink: '#d3e2ec',
  inkDim: '#8fa5b6',
  cyan: '#7fe7f5',
  teal: '#6ff0d6',
  blue: '#6f9df5',
  violet: '#b58cf7',
  pink: '#f39ad8',
  peach: '#ffc79a',
  green: '#6fe0a8',
} as const;

const NS = 'http://www.w3.org/2000/svg';
type Attrs = Record<string, string | number>;

export function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, parent?: Element): SVGElementTagNameMap[K] {
  const n = document.createElementNS(NS, tag);
  for (const k in attrs) n.setAttribute(k, String(attrs[k]));
  parent?.appendChild(n);
  return n;
}

export interface TextOpts {
  size?: number;
  fill?: string;
  weight?: number;
  spacing?: number;
  /** Slope of the baseline in degrees (the curved glass tilts every line of the side panels). */
  skew?: number;
  anchor?: 'start' | 'middle' | 'end';
  opacity?: number;
  /** y names the vertical centre of the glyphs instead of the baseline. */
  mid?: boolean;
  glow?: boolean;
  attrs?: Attrs;
}

export function text(parent: Element, x: number, y: number, str: string, o: TextOpts = {}): SVGTextElement {
  const t = el(
    'text',
    {
      transform: `translate(${x} ${y})${o.skew ? ` skewY(${o.skew})` : ''}`,
      'font-size': o.size ?? 9,
      'font-weight': o.weight ?? 500,
      fill: o.fill ?? C.ink,
      'letter-spacing': o.spacing ?? 0.3,
      'text-anchor': o.anchor ?? 'start',
      ...(o.opacity !== undefined ? { opacity: o.opacity } : {}),
      ...(o.mid ? { 'dominant-baseline': 'central' } : {}),
      ...(o.glow ? { filter: 'url(#glow-text)' } : {}),
      ...(o.attrs ?? {}),
    },
    parent,
  );
  t.textContent = str;
  return t;
}

import type { P } from './types';
export type { P };

/**
 * Sets a line of type to a given width: `always`, or only when it would overrun it (a title made
 * of data keeps its own width until then).
 */
export function fit(t: SVGTextElement, width: number, always: boolean): void {
  if (always || t.getComputedTextLength() > width) {
    t.setAttribute('textLength', String(width));
    t.setAttribute('lengthAdjust', 'spacingAndGlyphs');
  }
}

/** Sets a sentence in lines no wider than `width`, `lead` apart, and returns how many it took. */
export function wrap(parent: Element, x: number, y: number, str: string, width: number, lead: number, o: TextOpts = {}): number {
  const words = str.split(/\s+/).filter(Boolean);
  let line = text(parent, x, y, '', o);
  let n = 1;
  for (const word of words) {
    const before = line.textContent ?? '';
    line.textContent = before ? `${before} ${word}` : word;
    if (before && line.getComputedTextLength() > width) {
      line.textContent = before;
      line = text(parent, x, y + n * lead, word, o);
      n++;
    }
  }
  return n;
}

/** A key: a dot and a name per item, along a baseline that may slope with the glass. Returns its width. */
export function legend(parent: Element, x: number, y: number, items: { label: string; color: string }[], o: { skew?: number; size?: number; centred?: boolean } = {}): number {
  const row = el('g', { 'data-legend': '' }, parent);
  let cx = 0;
  for (const it of items) {
    el('circle', { cx: cx + 1.7, cy: 0, r: 1.7, fill: it.color, opacity: 0.95 }, row);
    const t = text(row, cx + 5.4, 0.2, it.label, { size: o.size ?? 5.6, fill: C.inkDim, mid: true, spacing: 0.35 });
    cx += 5.4 + t.getComputedTextLength() + 8;
  }
  const w = cx - 8;
  row.setAttribute('transform', `translate(${(o.centred ? x - w / 2 : x).toFixed(1)} ${y})${o.skew ? ` skewY(${o.skew})` : ''}`);
  return w;
}

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Bilinear map of the unit square onto a quad given as bottom-left, bottom-right, top-right, top-left. */
export function quad(q: [P, P, P, P]): (u: number, v: number) => P {
  const [bl, br, tr, tl] = q;
  return (u, v) => {
    const bx = lerp(bl[0], br[0], u);
    const by = lerp(bl[1], br[1], u);
    const tx = lerp(tl[0], tr[0], u);
    const ty = lerp(tl[1], tr[1], u);
    return [lerp(bx, tx, v), lerp(by, ty, v)];
  };
}

/** Inverse of quad(): the (u, v) whose image is p. Newton's method; the quads here are near-parallelograms. */
export function unquad(q: [P, P, P, P]): (p: P) => P {
  const f = quad(q);
  return (p) => {
    let u = 0.5;
    let v = 0.5;
    for (let i = 0; i < 12; i++) {
      const [x, y] = f(u, v);
      const e = 1e-4;
      const [xu, yu] = f(u + e, v);
      const [xv, yv] = f(u, v + e);
      const a = (xu - x) / e;
      const b = (xv - x) / e;
      const c = (yu - y) / e;
      const d = (yv - y) / e;
      const det = a * d - b * c;
      const dx = p[0] - x;
      const dy = p[1] - y;
      u += (d * dx - b * dy) / det;
      v += (-c * dx + a * dy) / det;
    }
    return [u, v];
  };
}

/** A smooth open path (Catmull-Rom as cubic Beziers) through the points. */
export function spline(pts: P[], tension = 0.5): string {
  if (pts.length < 2) return '';
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const k = tension / 3;
    const c1: P = [p1[0] + (p2[0] - p0[0]) * k * 1, p1[1] + (p2[1] - p0[1]) * k * 1];
    const c2: P = [p2[0] - (p3[0] - p1[0]) * k * 1, p2[1] - (p3[1] - p1[1]) * k * 1];
    d += `C${c1[0].toFixed(2)},${c1[1].toFixed(2)} ${c2[0].toFixed(2)},${c2[1].toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}

/** A smooth closed path through the points. */
export function closedSpline(pts: P[], tension = 0.5): string {
  const n = pts.length;
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const k = tension / 3;
    d += `C${(p1[0] + (p2[0] - p0[0]) * k).toFixed(2)},${(p1[1] + (p2[1] - p0[1]) * k).toFixed(2)} ${(p2[0] - (p3[0] - p1[0]) * k).toFixed(2)},${(p2[1] - (p3[1] - p1[1]) * k).toFixed(2)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d + 'Z';
}

/** Deterministic pseudo-random stream, so the scene is the same on every load. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Runtime switches. */
const q = new URLSearchParams(location.search);
/** Frozen at its resting pose, no power-on and no time: asked for by ?still=1 (the tests) or by a reader who prefers reduced motion. */
const still = q.get('still') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
export const FLAGS = {
  still,
  /** The power-on sequence; ?intro=0 skips it and keeps the scene alive. */
  intro: q.get('intro') !== '0' && !still,
};
