// The palette of the glass: the site's own, the cosmos palette (Egyptian blue base, gold accent),
// as web/src/theme.css defines it. The hologram is drawn by WebGL and the instruments set SVG
// attributes, and neither can read a CSS variable, so the tokens are written here once as the
// browser resolves them (theme.css mixes them in oklab). tests/web.test.ts compares each with the
// live token and tests/glass-palette.test.ts keeps every other file of the glass free of colours.
// Pure: no DOM.

export const K = {
  /** --base and --accent. */
  base: '#1034a6',
  accent: '#e0b85c',
  /** --bg, --bg-raised. */
  bg: '#03081b',
  bgRaised: '#040d29',
  /** --line, --line-dim. */
  line: '#7492d3',
  lineDim: '#5174c5',
  /** --text, --text-dim, --text-faint, --accent-text. */
  text: '#d6dff7',
  textDim: '#839bd9',
  textFaint: '#5371c1',
  accentText: '#e5c378',
  /** --stage-exposed, --stage-protected, --stage-ready. At risk is the accent; a host that gave no answer, --text-faint. */
  exposed: '#e05a4f',
  protected: '#43b48a',
  ready: '#8fe0c0',
  /** Light itself: a glint, the core of a point. */
  white: '#ffffff',
} as const;

const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];

/** A colour of the palette let through at `alpha`: for fills that leave the glass behind them showing. */
export function tint(hex: string, alpha: number): string {
  const [r, g, b] = channels(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Between two colours of the palette: 0 is `a`, 1 is `b`. */
export function mix(a: string, b: string, t: number): string {
  const [p, q] = [channels(a), channels(b)];
  return `#${p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** A colour of the palette as a GLSL vector, for a shader; `gain` lifts a dark one into light (the hologram only ever adds light). */
export function glsl(hex: string, gain = 1): string {
  return `vec3(${channels(hex).map((v) => ((v / 255) * gain).toFixed(3)).join(', ')})`;
}

/** A seat of the hologram with no host: on the glass, unlit. */
export const UNLIT = mix(K.bg, K.lineDim, 0.45);

/** The three populations the radar and the score chart compare, one colour each in both: the public scanner is the accent. */
export const SERIES = { web: K.accent, first: K.text, second: K.line } as const;
