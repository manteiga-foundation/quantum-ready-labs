// The node graph of the hologram, traced from the reference: where each node sits on the stage
// (pixels), how large it glows, its colour, and which nodes it is linked to.
import type { P } from './types';
import { K } from './palette';

export interface NodeDef {
  id: string;
  at: P;
  /** Diameter of the bright core, stage pixels. */
  size: number;
  color: string;
}

const L = 8.6;
const M = 6.2;
const S = 4.2;
const T = 2.8;
const white = K.text;
const ice = K.text;
const cyan = K.line;
const violet = K.lineDim;
const rose = K.accentText;
const mint = K.ready;
const peach = K.accent;
const teal = K.protected;

export const NODES: NodeDef[] = [
  { id: 'A', at: [578.7, 271.3], size: L, color: ice },
  { id: 'B', at: [748, 246.7], size: L, color: cyan },
  { id: 'C', at: [671.3, 275.3], size: M, color: rose },
  { id: 'D', at: [705.3, 255.3], size: S, color: cyan },
  { id: 'E', at: [622, 286.7], size: S, color: violet },
  { id: 'F', at: [488.7, 320.7], size: M, color: violet },
  { id: 'G', at: [836.7, 318.7], size: M, color: violet },
  { id: 'H', at: [461.3, 371.3], size: M, color: violet },
  { id: 'I', at: [533.3, 351.3], size: M, color: white },
  { id: 'J', at: [602, 355.3], size: M, color: rose },
  { id: 'K', at: [652, 338], size: M, color: ice },
  { id: 'L', at: [706.7, 353.3], size: L, color: mint },
  { id: 'M', at: [761.3, 343.3], size: M, color: cyan },
  { id: 'N', at: [512, 394], size: M, color: cyan },
  { id: 'O', at: [581.3, 399.3], size: L, color: ice },
  { id: 'P', at: [671.3, 378.7], size: L, color: cyan },
  { id: 'Q', at: [701.3, 396.7], size: M, color: peach },
  { id: 'R', at: [733.3, 416.7], size: M, color: white },
  { id: 'S', at: [797.3, 438.7], size: M, color: white },
  { id: 'T', at: [671.3, 444.7], size: M, color: white },
  { id: 'U', at: [788.7, 494.7], size: L, color: violet },
  { id: 'V', at: [566.7, 515.3], size: S, color: ice },
  { id: 'W', at: [493.3, 463.3], size: S, color: teal },
  { id: 'X', at: [928, 350], size: S, color: cyan },
  { id: 'Y', at: [906.7, 443.3], size: S, color: cyan },
  { id: 'Z', at: [458.7, 495.3], size: S, color: violet },
  { id: 'a', at: [623.3, 253.3], size: T, color: teal },
  { id: 'b', at: [790, 256.7], size: T, color: cyan },
  { id: 'c', at: [820, 294.7], size: T, color: violet },
  { id: 'd', at: [648, 308.7], size: T, color: ice },
  { id: 'e', at: [553, 343], size: T, color: rose },
  { id: 'f', at: [760, 382], size: T, color: cyan },
  { id: 'g', at: [853, 397], size: T, color: cyan },
  { id: 'h', at: [633, 430], size: T, color: teal },
  { id: 'i', at: [874, 445], size: T, color: cyan },
];

export const EDGES: [string, string][] = [
  ['A', 'F'], ['A', 'I'], ['A', 'J'], ['A', 'E'], ['A', 'K'], ['A', 'O'], ['A', 'a'],
  ['E', 'C'], ['C', 'K'], ['C', 'P'], ['C', 'D'], ['D', 'B'], ['D', 'K'],
  ['B', 'M'], ['B', 'G'], ['B', 'L'], ['B', 'P'], ['B', 'b'],
  ['F', 'H'], ['F', 'I'], ['F', 'N'], ['H', 'N'], ['H', 'I'], ['I', 'N'], ['I', 'O'], ['I', 'e'],
  ['J', 'O'], ['J', 'K'], ['J', 'e'], ['K', 'L'], ['K', 'P'], ['K', 'O'], ['K', 'd'],
  ['L', 'M'], ['L', 'Q'], ['L', 'P'], ['L', 'R'], ['M', 'G'], ['M', 'R'], ['M', 'S'], ['M', 'f'],
  ['G', 'S'], ['G', 'X'], ['G', 'c'], ['N', 'O'], ['N', 'W'], ['O', 'P'], ['O', 'T'], ['O', 'V'], ['O', 'W'],
  ['P', 'Q'], ['P', 'T'], ['Q', 'R'], ['Q', 'T'], ['R', 'S'], ['R', 'U'], ['R', 'T'], ['R', 'f'],
  ['S', 'U'], ['S', 'Y'], ['S', 'g'], ['T', 'U'], ['T', 'V'], ['T', 'h'], ['W', 'V'], ['W', 'Z'], ['X', 'g'], ['S', 'i'], ['Y', 'i'],
];

/** The six annotated nodes of the reference. */
export const CALLOUT_NODES = ['A', 'B', 'F', 'i', 'U', 'V'] as const;
