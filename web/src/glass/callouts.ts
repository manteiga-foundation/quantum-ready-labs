// Annotations over the hologram. They are drawn above the WebGL layer and their leader lines
// follow the projected position of the node they name, frame by frame.
import type { Board } from './board';
import { C, type P, el, fit, text } from './geom';
import { NEW_COLOR } from './model';
import { K, tint } from './palette';

interface Callout {
  node: string;
  /** Left end of the label, vertical centre. */
  at: P;
  fit: number;
  boxed?: boolean;
  /** Fixed part of the leader; the node is appended as its last point. */
  via: P[];
  micro?: P;
}

const CALLOUTS: Callout[] = [
  { node: 'A', at: [459, 229], fit: 81, via: [[459, 236.5], [541, 236.5]], micro: [477, 245] },
  { node: 'B', at: [787, 203.5], fit: 106, via: [[893, 214.7], [783, 214.7]], micro: [787, 222.5] },
  { node: 'F', at: [408, 320], fit: 35.3, boxed: true, via: [[443.3, 320], [466, 320]] },
  { node: 'i', at: [893.3, 459.6], fit: 34.7, boxed: true, via: [[893.3, 459.6], [886, 459.6]] },
  { node: 'U', at: [821.3, 520], fit: 97.4, via: [[818, 519.5]], micro: [827, 534] },
  { node: 'V', at: [438, 546.7], fit: 96.7, via: [[438, 553.5], [534.7, 553.5]], micro: [477, 561.5] },
];

export interface Callouts {
  /** Re-aim every leader. `where` gives a node's current stage position. */
  update(where: (id: string) => { x: number; y: number }): void;
  /** Brighten one callout (or none). */
  highlight(node: string | null): void;
  /** Put the callouts away (while the hologram is zoomed or a panel is open) or bring them back. */
  hidden(on: boolean): void;
  nodeAt(target: EventTarget | null): string | null;
}

/** The mark of the new: a diamond about the point, `h` from its centre to each corner. */
const diamond = (h: number): string => `M0,${-h} L${h},0 L0,${h} L${-h},0 Z`;

/** The key under the hologram: what each colour is, how many hosts, and the line on what is new. Its entries are buttons. */
export interface Key {
  /** The entry under a pointer or holding the keyboard, by id. */
  at(target: EventTarget | null): string | null;
  /** Hand the keyboard back to an entry after the glass was redrawn under it. */
  focus(id: string): void;
}

export function buildKey(svg: SVGSVGElement, board: Board): Key {
  const key = el('g', { 'data-part': 'key' }, svg);
  const items = board.legend ?? [];
  if (board.legendNote) text(key, 672, 590.6, board.legendNote, { size: 5.8, fill: C.inkDim, anchor: 'middle', mid: true, spacing: 0.4, opacity: 0.9 }).setAttribute('data-note', '');
  const row = el('g', {}, key);
  const picked = items.some((k) => k.on);
  // Large enough to be read and pressed: these are the controls of the hologram.
  const size = 7.4;
  let x = 0;
  for (const k of items) {
    const g = el('g', { 'data-key': k.id, role: 'button', tabindex: 0, 'aria-pressed': k.on ? 'true' : 'false', 'aria-label': `${k.label}${k.count === undefined ? '' : `, ${k.count}`}`, opacity: picked && !k.on ? 0.5 : 1, style: 'cursor: pointer; transition: opacity .2s' }, row);
    const plate = el('rect', { x: x - 4, y: -6.5, height: 13, fill: 'transparent' }, g);
    if (k.mark) el('path', { d: diamond(2.8), transform: `translate(${x + 2.4} 0)`, fill: 'none', stroke: k.color, 'stroke-width': 0.9 }, g);
    else el('circle', { cx: x + 2.1, cy: 0, r: 2.1, fill: k.color, opacity: 0.95 }, g);
    const name = text(g, x + 7, 0.3, k.label, { size, weight: k.on ? 600 : 400, fill: k.on ? C.ink : C.inkDim, mid: true, spacing: 0.4 });
    let end = x + 7 + name.getComputedTextLength();
    if (k.count !== undefined) end += 3 + text(g, end + 3, 0.3, String(k.count), { size, weight: 600, fill: k.on ? k.color : C.ink, mid: true, spacing: 0.2, opacity: k.on ? 1 : 0.85 }).getComputedTextLength();
    if (k.on) el('line', { x1: x, y1: 6, x2: end, y2: 6, stroke: k.color, 'stroke-width': 0.9, opacity: 0.9 }, g);
    plate.setAttribute('width', (end - x + 8).toFixed(1));
    x = end + 11;
  }
  row.setAttribute('transform', `translate(${(672 - (x - 11) / 2).toFixed(1)} 602.6)`);
  return {
    at(target) {
      const g = target instanceof Element ? target.closest('[data-key]') : null;
      return g ? g.getAttribute('data-key') : null;
    },
    focus(id) {
      (row.querySelector(`[data-key="${id}"]`) as SVGGElement | null)?.focus();
    },
  };
}

/** The mark of the new, about each node whose host was scanned since the reader's last visit. */
export interface Marks {
  /** Follow the nodes; a mark is put away where `visible` says its node is not on the glass. */
  update(where: (id: string) => { x: number; y: number }, visible: (p: { x: number; y: number }) => boolean): void;
}

export function buildMarks(svg: SVGSVGElement, board: Board): Marks {
  const root = el('g', { 'data-part': 'marks', style: 'pointer-events: none' }, svg);
  const items = Object.entries(board.nodes ?? {})
    .filter(([, n]) => n.fresh)
    .map(([id, n]) => {
      const g = el('g', { 'data-new': id }, root);
      // Clear of the node's glow, whatever its size.
      el('path', { class: 'glass-new', d: diamond(5.6 + (n.size ?? 6) * 0.55), fill: 'none', stroke: NEW_COLOR, 'stroke-width': 0.9, 'stroke-linejoin': 'miter' }, g);
      return { id, g };
    });
  return {
    update(where, visible) {
      for (const { id, g } of items) {
        const p = where(id);
        g.setAttribute('transform', `translate(${p.x.toFixed(2)} ${p.y.toFixed(2)})`);
        g.setAttribute('opacity', visible(p) ? '1' : '0');
      }
    },
  };
}

export function buildCallouts(svg: SVGSVGElement, board: Board): Callouts {
  const root = el('g', { 'data-part': 'callouts', style: 'transition: opacity .25s' }, svg);
  // On a board of hosts, a callout whose seat is empty has nothing to name and is not drawn.
  const items = CALLOUTS.filter((c) => !board.callouts || board.callouts[c.node]).map((c, i) => {
    const said = board.callouts?.[c.node];
    const label = said?.label ?? 'NO HOST';
    const g = el('g', { 'data-callout': i, 'data-node': c.node, style: 'cursor: default; transition: opacity .25s' }, root);
    const leader = el('polyline', { 'data-leader': '', fill: 'none', stroke: C.ink, 'stroke-width': 0.8, opacity: 0.75 }, g);
    if (c.boxed) {
      const box = el('rect', { y: c.at[1] - 4.6, height: 9.2, fill: tint(K.bg, 0.55), stroke: C.line, 'stroke-width': 0.7, opacity: 0.8 }, g);
      const t = text(g, 0, c.at[1] + 0.2, label, { size: 5.6, fill: C.inkDim, anchor: 'middle', mid: true, spacing: 0.5 });
      // The box is as wide as its words need, and grows away from its leader.
      const w = Math.max(c.fit, t.getComputedTextLength() + 9);
      const x = c.via[0][0] > c.at[0] + c.fit / 2 ? c.at[0] + c.fit - w : c.at[0];
      box.setAttribute('x', x.toFixed(1));
      box.setAttribute('width', w.toFixed(1));
      t.setAttribute('transform', `translate(${(x + w / 2).toFixed(1)} ${c.at[1] + 0.2})`);
    } else {
      // An invisible plate so the whole label is a pointer target.
      el('rect', { x: c.at[0] - 3, y: c.at[1] - 7, width: c.fit + 6, height: 14, fill: 'transparent' }, g);
      fit(text(g, c.at[0], c.at[1], label, { size: 8.8, fill: C.ink, mid: true, spacing: 0.5 }), c.fit, false);
    }
    if (c.micro && said?.notes) said.notes.forEach((s, k) => text(g, c.micro![0], c.micro![1] + 1 + k * 6.4, s, { size: 5.4, fill: C.inkDim, mid: true, spacing: 0.35, opacity: 0.9 }));
    const tip = el('circle', { r: 1.2, fill: C.ink, opacity: 0.9 }, g);
    return { c, g, leader, tip };
  });

  return {
    update(where) {
      for (const { c, leader, tip } of items) {
        const n = where(c.node);
        const last = c.via[c.via.length - 1];
        // Stop at the rim of the node's glow rather than in its core.
        const d = Math.hypot(n.x - last[0], n.y - last[1]) || 1;
        const ex = n.x - ((n.x - last[0]) / d) * 4.5;
        const ey = n.y - ((n.y - last[1]) / d) * 4.5;
        leader.setAttribute('points', `${c.via.map((p) => `${p[0]},${p[1]}`).join(' ')} ${ex.toFixed(2)},${ey.toFixed(2)}`);
        tip.setAttribute('cx', ex.toFixed(2));
        tip.setAttribute('cy', ey.toFixed(2));
      }
    },
    highlight(node) {
      for (const { c, g } of items) g.setAttribute('opacity', node === null || c.node === node ? '1' : '0.45');
    },
    hidden(on) {
      root.setAttribute('opacity', on ? '0' : '1');
      root.style.pointerEvents = on ? 'none' : '';
    },
    nodeAt(target) {
      const g = target instanceof Element ? target.closest('[data-callout]') : null;
      return g ? g.getAttribute('data-node') : null;
    },
  };
}

/** The small readout that opens beside whatever is under the pointer. */
export interface Readout {
  /** `ring` circles the point itself (a node); instruments mark their own readings. */
  show(at: { x: number; y: number }, title: string, rows: [string, string][], ring?: boolean): void;
  hide(): void;
}

export function buildReadout(svg: SVGSVGElement): Readout {
  const g = el('g', { 'data-part': 'readout', opacity: 0, style: 'pointer-events: none; transition: opacity .18s' }, svg);
  const plate = el('path', { fill: tint(K.bgRaised, 0.93), stroke: C.line, 'stroke-width': 0.8 }, g);
  const ring = el('circle', { r: 9, fill: 'none', stroke: C.ink, 'stroke-width': 0.9, 'stroke-dasharray': '3.2 2.4' }, g);
  const link = el('line', { stroke: C.ink, 'stroke-width': 0.8, opacity: 0.8 }, g);
  const title = text(g, 0, 0, '', { size: 9.4, weight: 600, fill: C.accent, spacing: 0.6 });
  const keys = [0, 1, 2, 3].map(() => text(g, 0, 0, '', { size: 7.4, fill: C.inkDim, spacing: 0.4 }));
  const vals = [0, 1, 2, 3].map(() => text(g, 0, 0, '', { size: 7.8, weight: 600, fill: C.ink, anchor: 'end', spacing: 0.3 }));
  const place = (t: SVGTextElement, x: number, y: number): void => t.setAttribute('transform', `translate(${x.toFixed(1)} ${y.toFixed(1)})`);
  return {
    show(at, name, rows, circled = true) {
      title.textContent = name;
      keys.forEach((key, i) => {
        key.textContent = rows[i]?.[0] ?? '';
        vals[i].textContent = rows[i]?.[1] ?? '';
      });
      // The plate is as wide as its words need, and as tall as its rows.
      const w = Math.max(92, title.getComputedTextLength() + 17, ...keys.map((key, i) => key.getComputedTextLength() + vals[i].getComputedTextLength() + 26));
      const h = 21.5 + Math.max(1, rows.length) * 9.4;
      ring.setAttribute('opacity', circled ? '1' : '0');
      const gap = circled ? 6.5 : 2;
      // Open away from the centre so the plate never covers the node's neighbours it was read from.
      const right = at.x < 672;
      const x = right ? at.x + 20 : at.x - 20 - w;
      const y = at.y - h - 8;
      plate.setAttribute('d', `M${x + 5},${y} H${x + w} V${y + h - 5} L${x + w - 5},${y + h} H${x} V${y + 5} Z`);
      ring.setAttribute('cx', at.x.toFixed(1));
      ring.setAttribute('cy', at.y.toFixed(1));
      link.setAttribute('x1', (at.x + (right ? gap : -gap)).toFixed(1));
      link.setAttribute('y1', (at.y - gap).toFixed(1));
      link.setAttribute('x2', (right ? x : x + w).toFixed(1));
      link.setAttribute('y2', (y + h).toFixed(1));
      place(title, x + 8, y + 13);
      keys.forEach((key, i) => {
        place(key, x + 8, y + 24.5 + i * 9.4);
        place(vals[i], x + w - 8, y + 24.5 + i * 9.4);
      });
      g.setAttribute('opacity', '1');
    },
    hide() {
      g.setAttribute('opacity', '0');
    },
  };
}
