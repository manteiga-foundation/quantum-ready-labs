// The glass: a holographic overview of the scanner's figures, the head of the private metrics view.
// A three.js hologram (terrain, hosts as nodes, glass bar charts) between two SVG layers (the curved
// glass and its flat instruments below, annotations above), drawn in a fixed stage that is scaled
// into the element it is given. This module is loaded only when the view asks for it: three.js and
// its code stay out of every public page. Its type is the site's.
import './glass.css';
import type { Board } from './board';
import { buildCallouts, buildKey, buildMarks, buildReadout, type Callouts, type Key, type Marks, type Readout } from './callouts';
import { buildBarProbe, buildBarScaffolds, buildLineCharts, buildMeters, buildRadar, buildTrend, type Live, type Tip } from './charts';
import type { GlassData } from './data';
import { buildFrame } from './frame';
import { CX, CY, FLAGS, H, W, clamp, el } from './geom';
import { buildHolo } from './holo';
import { buildPanel, buildZoomControl, type Panel, type ZoomControl } from './lens';
import { toBoard } from './model';

export interface Glass {
  /** New figures: the instruments are redrawn in place; the hologram keeps running, a panel left open stays open. `since` as in mountGlass; left out, it stays what it was. */
  update(data: GlassData, since?: number | null): void;
  /** Stop, give the GPU back, let go of every listener, and leave the host as it was found. */
  destroy(): void;
}

/** What the browser tests read on the dev server; never present in a build. */
interface Hook {
  ready: boolean;
  frames(): number;
  /** The nodes of the hologram in page coordinates; `r` is the diameter of the core in stage pixels, `host` who sits there, `fresh` whether it carries the mark of the new. */
  nodes(): { id: string; x: number; y: number; r: number; host: string | null; fresh: boolean }[];
  view(): { z: number; x: number; y: number };
  setGl(on: boolean): void;
  update(data: GlassData): void;
}
declare global {
  interface Window {
    __glass?: Hook;
  }
}

/**
 * Draws the glass into `host` (which gives it its size) and keeps it running. `since` is when the
 * figures of the reader's last visit were counted (since.ts): hosts scanned after it carry the mark
 * of the new; null, the last 24 hours count. Rejects where WebGL is not to be had.
 */
export async function mountGlass(host: HTMLElement, data: GlassData, since: number | null = null): Promise<Glass> {
  // Type is measured while the instruments are built, so the faces come first.
  await Promise.all([400, 600].map((w) => document.fonts.load(`${w} 12px 'Titillium Web'`))).catch(() => []);

  const stage = document.createElement('div');
  stage.className = FLAGS.still ? 'glass-stage still' : 'glass-stage';
  const layer = (): SVGSVGElement => el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H }, stage) as SVGSVGElement;
  const room = document.createElement('div');
  room.className = 'glass-room';
  stage.appendChild(room);
  // Layer order: room, glass and flat instruments, WebGL light, annotations.
  const back = layer();
  const canvas = document.createElement('canvas');
  stage.appendChild(canvas);
  const front = layer();
  const holo = buildHolo(canvas);
  host.appendChild(stage);

  let board: Board;
  let live: Live[] = [];
  let callouts: Callouts;
  let key: Key;
  let marks: Marks;
  /** The entry of the key that was picked: its hosts alone are on the nodes. */
  let show: string | null = null;
  let readout: Readout;
  let zoomUi: ZoomControl;
  let panel: Panel;
  /** The node whose panel is open. */
  let opened: string | null = null;
  let hover: string | null = null;
  let pinned: string | null = null;
  /** What an instrument under the pointer is showing. Nodes come first: a hovered node keeps the readout. */
  let reading: Tip | null = null;
  /** A press on the glass: a click if it ends where it began, a drag of the zoomed hologram if it moves. */
  let press: { x: number; y: number; moved: boolean; lens: boolean } | null = null;
  /** Whether the pointer is in the lens. */
  let inside = false;

  /** Draws a board on the glass, replacing whatever was there. The hologram itself stays; its bars and its nodes' colours and sizes follow. */
  function draw(next: Board): void {
    board = next;
    back.replaceChildren();
    front.replaceChildren();
    buildFrame(back, board);
    live = [buildRadar(back, board), buildMeters(back, board), buildLineCharts(back, board)];
    buildBarScaffolds(back, board);
    live.push(buildTrend(front, board), buildBarProbe(front, board));
    reading = null;
    callouts = buildCallouts(front, board);
    marks = buildMarks(front, board);
    key = buildKey(front, board);
    zoomUi = buildZoomControl(front);
    // Rebuilt closed; a node that was open is opened again on the next frame, with the new figures.
    panel = buildPanel(front);
    opened = null;
    readout = buildReadout(front);
    holo.apply(board);
  }
  draw(toBoard(data, { since, show }));
  if (FLAGS.intro) {
    for (const svg of [back, front]) Array.from(svg.children).forEach((g, i) => (g as SVGElement).style.setProperty('--i', String(i)));
    stage.classList.add('boot');
  }

  // ---- the stage in its band: as large as fits, centred
  let scale = 1;
  function fit(): void {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    scale = Math.min(w / W, h / H);
    stage.style.transform = `translate(${((w - W * scale) / 2).toFixed(2)}px, ${((h - H * scale) / 2).toFixed(2)}px) scale(${scale})`;
    holo.resize(scale);
  }
  const resized = new ResizeObserver(fit);
  resized.observe(host);
  fit();

  // ---- pointer: the hologram leans toward it and zooms under it; nodes, callouts and instruments answer it
  const off = new AbortController();
  const signal = off.signal;

  /** Every instrument hears where the pointer is, so each can set or clear its own mark; they do not overlap, so one answers at most. */
  function probe(p: { x: number; y: number } | null): Tip | null {
    let tip: Tip | null = null;
    for (const l of live) tip = l.probe?.(p) ?? tip;
    return tip;
  }

  /** A click on an entry of the key seats its hosts alone; on the one already picked, the latest of every stage again. */
  function pick(id: string | null): void {
    show = id === show ? null : id;
    pinned = null;
    hover = null;
    stage.classList.remove('boot');
    draw(toBoard(data, { since, show }));
  }

  function stagePoint(e: MouseEvent): { x: number; y: number } {
    const b = stage.getBoundingClientRect();
    return { x: (e.clientX - b.left) / scale, y: (e.clientY - b.top) / scale };
  }

  function nodeUnder(p: { x: number; y: number }): string | null {
    let best: string | null = null;
    let bestD = Infinity;
    const zoomed = holo.zoom() > 1;
    for (const n of holo.nodesScreen()) {
      // Zoomed, the nodes that have left the lens are not on the glass.
      if (zoomed && !holo.inLens(n)) continue;
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      // Hysteresis: the node already held keeps a wider reach, so the readout does not flicker.
      const reach = (n.id === hover ? 15 : 10) + n.r;
      if (d < reach && d < bestD) {
        best = n.id;
        bestD = d;
      }
    }
    return best;
  }

  stage.addEventListener(
    'pointermove',
    (e) => {
      const p = stagePoint(e);
      inside = holo.inLens(p);
      if (press && e.buttons) {
        if (!press.moved && press.lens && holo.zoom() > 1 && Math.hypot(p.x - press.x, p.y - press.y) > 3) {
          press.moved = true;
          stage.setPointerCapture(e.pointerId);
        }
        if (press.moved) {
          holo.panBy(p.x - press.x, p.y - press.y);
          press.x = p.x;
          press.y = p.y;
          hover = null;
          reading = probe(null);
          return;
        }
      }
      holo.pointer({ x: clamp((p.x - CX) / CX, -1, 1), y: clamp((p.y - CY) / CY, -1, 1) });
      const onUi = panel.contains(e.target) || !!zoomUi.action(e.target) || !!key.at(e.target);
      hover = onUi ? null : (nodeUnder(p) ?? callouts.nodeAt(e.target));
      reading = probe(hover || onUi ? null : p);
    },
    { signal },
  );
  stage.addEventListener(
    'pointerleave',
    () => {
      holo.pointer(null);
      hover = null;
      inside = false;
      reading = probe(null);
    },
    { signal },
  );
  stage.addEventListener(
    'pointerdown',
    (e) => {
      if (e.button !== 0) return;
      const entry = key.at(e.target);
      if (entry) return pick(entry);
      const act = zoomUi.action(e.target);
      if (act === 'reset') return holo.zoomReset();
      if (act) return holo.zoomBy(act === 'in' ? 1.6 : 1 / 1.6, { x: CX, y: CY });
      if (panel.closes(e.target)) return void (pinned = null);
      if (panel.contains(e.target)) return;
      const p = stagePoint(e);
      press = { ...p, moved: false, lens: holo.inLens(p) };
    },
    { signal },
  );
  stage.addEventListener(
    'pointerup',
    (e) => {
      const was = press;
      press = null;
      if (!was || was.moved) return;
      // A click: on a node it pins it (and opens its panel when it has a subject), elsewhere it lets go.
      const hit = nodeUnder(stagePoint(e)) ?? callouts.nodeAt(e.target);
      pinned = hit === pinned ? null : hit;
    },
    { signal },
  );
  // The glass sits at the head of a page that scrolls, so a plain wheel stays the reader's way down
  // the page. A pinch on a trackpad (which browsers report as a wheel with Ctrl held) or Ctrl / Cmd
  // with the wheel zooms the hologram about the pointer.
  stage.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey && !e.metaKey) return;
      const p = stagePoint(e);
      if (!holo.inLens(p) || panel.contains(e.target)) return;
      e.preventDefault();
      // A pinch sends many small steps, a mouse wheel one large notch: a notch is held to about one press of the + button.
      holo.zoomBy(Math.exp(-clamp(e.deltaY, -40, 40) * 0.012), p);
    },
    { passive: false, signal },
  );
  stage.addEventListener(
    'dblclick',
    (e) => {
      const p = stagePoint(e);
      if (!holo.inLens(p) || panel.contains(e.target) || zoomUi.action(e.target) || nodeUnder(p)) return;
      if (holo.zoom() > 1.05) holo.zoomReset();
      else holo.zoomBy(2, p);
    },
    { signal },
  );
  // The key by keyboard: Enter or the space bar on an entry is a click on it.
  stage.addEventListener(
    'keydown',
    (e) => {
      const entry = key.at(e.target);
      if (!entry || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      pick(entry);
      key.focus(entry);
    },
    { signal },
  );
  // Esc steps back out: the open panel, then the zoom, then the stage picked in the key.
  window.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pinned) pinned = null;
      else if (holo.zoom() > 1) holo.zoomReset();
      else if (show) pick(null);
    },
    { signal },
  );

  function interact(): void {
    holo.focus(hover ?? pinned);
    callouts.highlight(hover ?? pinned);
    const zoomed = holo.zoom() > 1;
    zoomUi.update(holo.zoom(), inside || zoomed);
    stage.style.cursor = press?.moved ? 'grabbing' : hover ? 'pointer' : reading ? 'crosshair' : zoomed && inside ? 'grab' : '';

    // A pinned node that has a subject has its panel open, docked across the lens from it.
    const detail = pinned ? board.nodes?.[pinned]?.detail : undefined;
    if (pinned && detail) {
      const at = holo.nodeScreen(pinned);
      if (opened !== pinned) {
        panel.open(detail, at.x < CX ? 'right' : 'left');
        opened = pinned;
      }
      panel.aim(!zoomed || holo.inLens(at) ? at : null);
    } else if (opened) {
      panel.close();
      opened = null;
    }
    // The callouts point at where the nodes are at rest, and would lie under an open panel.
    callouts.hidden(zoomed || opened !== null);

    if (reading && !hover) return readout.show(reading.at, reading.title, reading.rows, false);
    // The small readout is for the node under the pointer, or for a pinned one that has no panel.
    const id = hover ?? (opened ? null : pinned);
    if (!id || id === opened) return readout.hide();
    const subject = board.nodes?.[id];
    readout.show(holo.nodeScreen(id), subject?.title ?? 'NO HOST', subject?.rows ?? []);
  }

  // ---- clock: runs while the glass is on screen, rests when the reader has scrolled past it
  const t0 = performance.now();
  let frames = 0;
  let raf = 0;
  let running = false;
  function frame(): void {
    raf = requestAnimationFrame(frame);
    const ms = performance.now() - t0;
    const now = FLAGS.still ? 0 : ms / 1000;
    const intro = FLAGS.intro ? clamp((ms - 350) / 1900, 0, 1) : 1;
    for (const l of live) l.update(now);
    holo.update(now, intro * intro * (3 - 2 * intro));
    callouts.update(holo.nodeScreen);
    const zoomed = holo.zoom() > 1;
    marks.update(holo.nodeScreen, (p) => !zoomed || holo.inLens(p));
    interact();
    frames++;
  }
  function run(on: boolean): void {
    if (on === running) return;
    running = on;
    if (on) raf = requestAnimationFrame(frame);
    else cancelAnimationFrame(raf);
  }
  const seen = new IntersectionObserver((entries) => run(entries[entries.length - 1].isIntersecting));
  seen.observe(host);
  run(true);

  const update = (next: GlassData, at?: number | null): void => {
    data = next;
    if (at !== undefined) since = at;
    stage.classList.remove('boot');
    draw(toBoard(data, { since, show }));
  };

  if (import.meta.env.DEV) {
    const hook: Hook = {
      ready: false,
      frames: () => frames,
      nodes: () => {
        const b = stage.getBoundingClientRect();
        return holo.nodesScreen().map((n) => ({ id: n.id, x: b.left + n.x * scale, y: b.top + n.y * scale, r: n.r, host: board.nodes?.[n.id]?.title ?? null, fresh: !!board.nodes?.[n.id]?.fresh }));
      },
      view: holo.view,
      setGl: (on) => (canvas.style.visibility = on ? 'visible' : 'hidden'),
      update,
    };
    window.__glass = hook;
    // Two frames after the first, its composite is on the glass.
    requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => (hook.ready = true))));
  }

  return {
    update,
    destroy() {
      run(false);
      off.abort();
      resized.disconnect();
      seen.disconnect();
      holo.dispose();
      stage.remove();
      if (import.meta.env.DEV) delete window.__glass;
    },
  };
}
