// What the glass shows, apart from how it is drawn: titles, labels, values and readouts for each
// instrument (model.ts builds it from the edge's figures). Where a board leaves a shape out, the
// instrument keeps the one it was designed with.
import type { P } from './types';

/** What a readout says about the thing under the pointer. */
export interface TipText {
  title: string;
  rows: [string, string][];
}

export interface LineBoard {
  title: string;
  /** Top to bottom, five. */
  yLabels: string[];
  /** Left to right, one per grid line. */
  xLabels: string[];
  /** Three curves as fractions of the plot area (u right, v up), in the order violet, blue, teal. */
  series?: P[][];
  /** One name per curve, same order. */
  legend?: string[];
  /** One readout per point along the curves (which then share their positions). */
  tips?: TipText[];
}

export interface BarBoard {
  title: string;
  /** Top to bottom; the last is the floor. */
  scale: string[];
  labels: string[];
  /** Glass and liquid heights in stage pixels. */
  height?: number[];
  level?: number[];
  /** A line over the bars, one height per bar, stage pixels. */
  trend?: number[];
  /** Two short lines beside the title. */
  notes?: string[];
  /** One readout per bar. */
  tips?: TipText[];
}

/** Everything known about the subject of a node, shown when the node is clicked. */
export interface Dossier {
  title: string;
  /** The stage in words, and its colour. */
  stage: string;
  color: string;
  score: string;
  verdict?: string;
  rows: [string, string][];
  /** What to do next, in one line. */
  next?: string;
  links: { label: string; href: string }[];
}

export interface NodeInfo {
  title: string;
  rows: [string, string][];
  color: string;
  /** Diameter of the bright core in stage pixels; absent, the node keeps the size traced from the reference. */
  size?: number;
  /** Scanned since the reader's last visit: the node carries the mark of the new. */
  fresh?: boolean;
  detail?: Dossier;
}

/** An entry of the key under the hologram. A click on it seats its hosts alone; a second click, every stage again. */
export interface KeyItem {
  id: string;
  label: string;
  color: string;
  /** Hosts to date. */
  count?: number;
  /** The one picked. */
  on?: boolean;
  /** Drawn with the mark of the new instead of a dot. */
  mark?: boolean;
}

export interface Board {
  /** Identity of the content: a new stamp is new data. */
  stamp: string;
  /** How far the radar and the bar liquid drift around their values while idle: 0 for none, 1 for a lot. */
  motion: number;
  tagLeft: string;
  tagRight: string;
  /** A line of small type under each tag. */
  tagNotes?: [string, string];
  radar: { title: string; axes: string[]; /** Fractions of the outer ring, in the order green, cyan, violet. */ series?: number[][]; legend?: string[]; /** One readout per axis. */ tips?: TipText[] };
  meters: { title: string; rows: { /** 0..100, the length of the bar. */ value: number; /** The reading as written; absent, the value as a percentage. */ text?: string; label: string; /** The figures behind the reading. */ tip?: [string, string][] }[] };
  lineLeft: LineBoard;
  lineRight: LineBoard;
  barsA: BarBoard;
  barsB: BarBoard;
  /** What each node of the hologram stands for, by node id. */
  nodes?: Record<string, NodeInfo>;
  callouts?: Record<string, { label: string; notes?: string[] }>;
  /** Key to the node colours, drawn under the hologram, and a line on what is new and what the sizes mean. */
  legend?: KeyItem[];
  legendNote?: string;
}
