// What opens over the hologram: the zoom control at the top of the lens, and the panel that a click
// on a node brings up with everything known about its subject.
import type { Dossier } from './board';
import { C, CX, CY, el, fit, text, wrap } from './geom';
import { K, tint } from './palette';

// ------------------------------------------------------------------------------ zoom control

export type ZoomAction = 'in' | 'out' | 'reset';

export interface ZoomControl {
  /** Show the zoom as it stands; the control is only on the glass while the pointer is in the lens or the view is zoomed. */
  update(zoom: number, shown: boolean): void;
  /** Which button an event landed on, if any. */
  action(target: EventTarget | null): ZoomAction | null;
}

export function buildZoomControl(svg: SVGSVGElement): ZoomControl {
  const g = el('g', { 'data-part': 'zoom', opacity: 0, style: 'transition: opacity .2s; pointer-events: none' }, svg);
  const y = 157;
  const button = (action: ZoomAction, x: number, w: number, label: string, hint: string): SVGTextElement => {
    const b = el('g', { 'data-zoom': action, style: 'cursor: pointer' }, g);
    el('title', {}, b).textContent = hint;
    el('rect', { x, y: y - 6, width: w, height: 12, fill: tint(K.bg, 0.6), stroke: C.line, 'stroke-width': 0.7, opacity: 0.85 }, b);
    return text(b, x + w / 2, y + 0.3, label, { size: 8, weight: 600, fill: C.ink, anchor: 'middle', mid: true, spacing: 0.3 });
  };
  button('out', CX - 34, 15, '−', 'Zoom out');
  const level = button('reset', CX - 17, 34, '1.0×', 'Reset the zoom (double-click the hologram, or Esc)');
  button('in', CX + 19, 15, '+', 'Zoom in (or pinch, or Ctrl + scroll, over the hologram; drag to move)');
  let was = '';
  return {
    update(zoom, shown) {
      const now = `${zoom.toFixed(1)}×`;
      if (now !== level.textContent) level.textContent = now;
      const state = shown ? '1' : '0';
      if (state !== was) {
        was = state;
        g.setAttribute('opacity', shown ? '0.95' : '0');
        g.style.pointerEvents = shown ? 'auto' : 'none';
      }
    },
    action(target) {
      const b = target instanceof Element ? target.closest('[data-zoom]') : null;
      return b ? (b.getAttribute('data-zoom') as ZoomAction) : null;
    },
  };
}

// ----------------------------------------------------------------------------------- panel

export interface Panel {
  /** Open on a subject, docked on the side of the lens away from its node. */
  open(d: Dossier, side: 'left' | 'right'): void;
  close(): void;
  /** Keep the leader on the node as it moves; null when the node is out of the lens. */
  aim(node: { x: number; y: number } | null): void;
  /** Whether an event landed on the panel, and whether on its close button. */
  contains(target: EventTarget | null): boolean;
  closes(target: EventTarget | null): boolean;
}

const PANEL = { w: 222, pad: 11, left: 400, right: 722, row: 9.2 };

export function buildPanel(svg: SVGSVGElement): Panel {
  const g = el('g', { 'data-part': 'panel', opacity: 0, style: 'transition: opacity .2s; pointer-events: none' }, svg);
  const lead = el('g', { style: 'pointer-events: none' }, g);
  const leader = el('line', { stroke: C.ink, 'stroke-width': 0.8, opacity: 0.8 }, lead);
  const ring = el('circle', { r: 10, fill: 'none', stroke: C.ink, 'stroke-width': 0.9, 'stroke-dasharray': '3.2 2.4' }, lead);
  const body = el('g', {}, g);
  let anchor = { x: 0, y: 0 };

  return {
    open(d, side) {
      body.replaceChildren();
      const { w, pad } = PANEL;
      const x = side === 'left' ? PANEL.left : PANEL.right;
      const inner = w - pad * 2;
      const plate = el('path', { fill: tint(K.bgRaised, 0.95), stroke: C.line, 'stroke-width': 0.8 }, body);
      const band = el('path', { fill: d.color, opacity: 0.9 }, body);
      // Everything is set from the top down at y = 0 and the panel is then centred on the lens.
      const rows = el('g', {}, body);
      let y = 17;
      fit(text(rows, x + pad, y, d.title, { size: 11.5, weight: 600, fill: C.accent, spacing: 0.6, attrs: { 'data-panel': 'title' } }), inner - 14, false);
      const shut = el('g', { 'data-panel-close': '', style: 'cursor: pointer' }, rows);
      el('title', {}, shut).textContent = 'Close (or click the glass, or Esc)';
      el('rect', { x: x + w - pad - 9, y: y - 9, width: 11, height: 11, fill: 'transparent' }, shut);
      text(shut, x + w - pad - 3.5, y - 3.2, '×', { size: 11, fill: C.ink, anchor: 'middle', mid: true });
      y += 12.5;
      el('circle', { cx: x + pad + 2.2, cy: y - 2.6, r: 2.2, fill: d.color }, rows);
      text(rows, x + pad + 7.5, y, d.stage, { size: 8.4, weight: 600, fill: d.color, spacing: 0.6, attrs: { 'data-panel': 'stage' } });
      text(rows, x + w - pad, y, `SCORE ${d.score}`, { size: 8.4, weight: 600, fill: C.ink, anchor: 'end', spacing: 0.4, attrs: { 'data-panel': 'score' } });
      y += 5.5;
      if (d.verdict) {
        y += 6.5;
        y += (wrap(rows, x + pad, y, d.verdict, inner, 7.8, { size: 6.8, fill: C.ink, spacing: 0.2, opacity: 0.9, attrs: { 'data-panel': 'verdict' } }) - 1) * 7.8 + 4;
      }
      const rule = (at: number): void => void el('line', { x1: x + pad, x2: x + w - pad, y1: at, y2: at, stroke: C.lineDim, 'stroke-width': 0.6, opacity: 0.6 }, rows);
      rule(y);
      y += 3.5;
      for (const [key, value] of d.rows) {
        y += PANEL.row;
        const k = text(rows, x + pad, y, key, { size: 6.6, fill: C.inkDim, spacing: 0.4, attrs: { 'data-panel': 'key' } });
        const v = text(rows, x + w - pad, y, value, { size: 7, weight: 600, fill: C.ink, anchor: 'end', spacing: 0.3, attrs: { 'data-panel': 'value' } });
        // A long value is condensed into the room its key leaves.
        fit(v, inner - k.getComputedTextLength() - 8, false);
      }
      y += 6;
      if (d.next) {
        rule(y);
        y += 9.5;
        text(rows, x + pad, y, 'NEXT STEP', { size: 6.6, fill: C.inkDim, spacing: 0.4, attrs: { 'data-panel': 'key' } });
        y += 8.6;
        y += (wrap(rows, x + pad, y, d.next, inner, 8.2, { size: 7.4, weight: 600, fill: C.accent, spacing: 0.2, attrs: { 'data-panel': 'next' } }) - 1) * 8.2 + 6;
      }
      let lx = x + pad;
      y += 3;
      for (const link of d.links) {
        const a = el('a', { href: link.href, target: '_blank', rel: 'noopener', 'data-panel-link': '', style: 'cursor: pointer' }, rows);
        const box = el('rect', { x: lx, y, height: 12, fill: tint(K.accent, 0.1), stroke: C.accent, 'stroke-width': 0.7, opacity: 0.9 }, a);
        const t = text(a, lx + 7, y + 6.3, `${link.label} ↗`, { size: 6.8, weight: 600, fill: C.accent, mid: true, spacing: 0.5 });
        const bw = t.getComputedTextLength() + 14;
        box.setAttribute('width', bw.toFixed(1));
        lx += bw + 6;
      }
      y += d.links.length ? 12 + pad - 2 : pad - 5;

      const h = y;
      const top = Math.max(LENS_TOP, CY - h / 2);
      rows.setAttribute('transform', `translate(0 ${top.toFixed(1)})`);
      plate.setAttribute('d', `M${x + 6},${top} H${x + w} V${top + h - 6} L${x + w - 6},${top + h} H${x} V${top + 6} Z`);
      band.setAttribute('d', `M${x + 6},${top} H${x + w} V${top + 2.2} H${x + 3.8} Z`);
      // The leader leaves the panel from the middle of the edge that faces the hologram.
      anchor = { x: side === 'left' ? x + w : x, y: top + Math.min(h / 2, 60) };
      g.setAttribute('opacity', '1');
      g.setAttribute('data-side', side);
      g.style.pointerEvents = 'auto';
    },
    close() {
      g.setAttribute('opacity', '0');
      g.style.pointerEvents = 'none';
      body.replaceChildren();
    },
    aim(node) {
      lead.setAttribute('opacity', node ? '1' : '0');
      if (!node) return;
      const d = Math.hypot(node.x - anchor.x, node.y - anchor.y) || 1;
      ring.setAttribute('cx', node.x.toFixed(1));
      ring.setAttribute('cy', node.y.toFixed(1));
      for (const [key, val] of [['x1', anchor.x], ['y1', anchor.y], ['x2', node.x - ((node.x - anchor.x) / d) * 10], ['y2', node.y - ((node.y - anchor.y) / d) * 10]] as const) leader.setAttribute(key, val.toFixed(1));
    },
    contains: (target) => target instanceof Element && body.contains(target),
    closes: (target) => target instanceof Element && target.closest('[data-panel-close]') !== null,
  };
}

/** The panel never climbs above the top of the lens. */
const LENS_TOP = 176;
