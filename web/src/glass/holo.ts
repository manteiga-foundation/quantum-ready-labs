// The WebGL layer: the centre hologram (terrain sheets, node graph, orbits, dust) in a perspective
// scene, and the two glass bar charts in an orthographic scene measured in stage pixels. Both are
// drawn into one full-stage canvas that is screen-blended over the glass, then bloomed together.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import type { Board } from './board';
import { BARS_A, BARS_B } from './charts';
import { CX, CY, FLAGS, H, W, clamp, rng } from './geom';
import { EDGES, NODES, type NodeDef } from './graph';
import { K, UNLIT, glsl } from './palette';

const rad = THREE.MathUtils.degToRad;
const FOV = 30;
/** Camera distance at which one world unit at the origin is one stage pixel. */
const DIST = H / 2 / Math.tan(rad(FOV / 2));
const ELEV = rad(20);
/** The terrain's centre sits 20 px below the reticle in the reference. */
const TERRAIN_Y = -21;
const HALO = 4.5;

export interface Holo {
  update(t: number, intro: number): void;
  resize(scale: number): void;
  /** Where a node currently is on the stage, in stage pixels. */
  nodeScreen(id: string): { x: number; y: number };
  /** Stage-pixel positions of every node, for hit testing. */
  /** `r` is the diameter of the node's core as drawn. */
  nodesScreen(): { id: string; x: number; y: number; r: number }[];
  bars(): number[];
  /** Pointer position over the stage, each axis in -1..1; null when it leaves. */
  pointer(p: { x: number; y: number } | null): void;
  /** Light one node and its links; null restores the whole graph. */
  focus(id: string | null): void;
  neighbours(id: string): string[];
  /** Put a board's content on the hologram: bar heights, and the colour and size of each node. */
  apply(board: Board): void;
  /** Whether a stage point is inside the lens: the round window of the hologram, which is what zooms. */
  inLens(p: { x: number; y: number }): boolean;
  /** Zoom by a factor, keeping the stage point `at` where it is. */
  zoomBy(factor: number, at: { x: number; y: number }): void;
  /** Slide the zoomed view by a distance on the stage. */
  panBy(dx: number, dy: number): void;
  zoomReset(): void;
  /** The zoom asked for (1 is the whole hologram), and the view as it is drawn now, on its way there. */
  zoom(): number;
  view(): { z: number; x: number; y: number };
  /** Give the GPU back: the context, the targets, every buffer. The canvas is not usable afterwards. */
  dispose(): void;
  timing: { frames: number; ms: number };
}

// ------------------------------------------------------------------------------- shaders

const TERRAIN_VERT = /* glsl */ `
uniform float uTime;
uniform float uSheet;
varying vec3 vP;
varying float vH;
float g(vec2 p, vec2 c, float s) { vec2 d = p - c; return exp(-dot(d, d) / (2.0 * s * s)); }
float relief(vec2 p) {
  return 84.0 * g(p, vec2(72.0, -48.0), 50.0)
       + 60.0 * g(p, vec2(-92.0, -18.0), 46.0)
       + 36.0 * g(p, vec2(-150.0, 38.0), 40.0)
       + 34.0 * g(p, vec2(172.0, 12.0), 46.0)
       + 26.0 * g(p, vec2(-18.0, 150.0), 48.0)
       + 20.0 * g(p, vec2(10.0, -150.0), 50.0)
       - 24.0 * g(p, vec2(12.0, 78.0), 58.0);
}
void main() {
  vec3 p = position;
  float swell = 7.0 * sin(p.x * 0.035 + uTime * 0.55) * cos(p.z * 0.04 - uTime * 0.42)
              + 4.0 * sin((p.x + p.z) * 0.06 - uTime * 0.8);
  float h;
  if (uSheet < 0.5) {
    float base = relief(p.xz);
    // Small ridges that only grow where there is already a mountain.
    float crag = 8.0 * sin(p.x * 0.085 + 1.7) * sin(p.z * 0.1 + 2.2 + uTime * 0.12) * smoothstep(4.0, 46.0, base);
    h = base + crag + swell + 8.0 * g(p.xz, vec2(72.0, -48.0), 22.0);
  } else {
    // The lower sheet: the relief seen from below, slower and wider.
    h = -0.34 * relief(p.xz * 0.92 + vec2(18.0, -12.0)) - 12.0
      + 17.0 * sin(p.x * 0.021 - uTime * 0.35 + 1.0) * cos(p.z * 0.026 + uTime * 0.28)
      - swell * 0.6;
  }
  p.y += h;
  vP = p;
  vH = h + uSheet * 12.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}`;

const TERRAIN_FRAG = /* glsl */ `
uniform float uGain;
uniform float uSheet;
uniform float uTime;
varying vec3 vP;
varying float vH;
void main() {
  // The site's palette (palette.ts), lifted into light: its base where the reference had violet, its line colour where it had cyan, its accent where it had green.
  vec3 violet = ${glsl(K.base, 1.5)};
  vec3 cyan = ${glsl(K.line, 1.05)};
  vec3 teal = ${glsl(K.accent, 0.95)};
  // Violet toward the left tip and along the near right flank, cyan through the middle and on
  // the crests, a pool of green in the near centre.
  float left = smoothstep(-70.0, -215.0, vP.x);
  float flank = smoothstep(20.0, 170.0, vP.z) * smoothstep(-40.0, 120.0, vP.x);
  float v = clamp(max(left, flank * 0.9) + uSheet * 0.35 - smoothstep(30.0, 75.0, vH) * 0.5, 0.0, 1.0);
  vec3 c = mix(cyan, violet, v);
  float pool = smoothstep(0.25, 0.9, 0.5 + 0.5 * sin(vP.x * 0.021 + 1.3) * sin(vP.z * 0.027 + 0.4));
  c = mix(c, teal, 0.6 * pool * (1.0 - v));
  float lift = smoothstep(-10.0, 78.0, vH);
  float a = mix(0.075, 0.25, lift) * mix(1.0, 0.75, uSheet);
  // The near flanks break into ribbons of light instead of a solid apron.
  float ribbon = 0.5 + 0.5 * sin(vP.z * 0.05 - vP.x * 0.012 + uSheet * 2.0 + uTime * 0.25);
  a *= mix(1.0, 0.3 + 0.7 * ribbon, 0.8 * smoothstep(15.0, 120.0, vP.z));
  gl_FragColor = vec4(c * a * uGain, 1.0);
}`;

const POINT_VERT = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
attribute float aDim;
uniform float uPx;
uniform float uScale;
uniform float uTime;
uniform float uTwinkle;
varying vec3 vC;
varying float vK;
void main() {
  vC = aColor;
  vK = (1.0 - uTwinkle + uTwinkle * (0.5 + 0.5 * sin(uTime * 1.9 + aPhase * 6.2832))) * aDim;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPx * uScale * ${HALO.toFixed(1)};
}`;

const POINT_FRAG = /* glsl */ `
uniform float uGain;
uniform float uWhite;
varying vec3 vC;
varying float vK;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float r = length(q) * ${HALO.toFixed(1)};
  float core = 1.0 - smoothstep(0.55, 1.05, r);
  float halo = exp(-r * r * 0.34) * 0.4 + exp(-r * 1.4) * 0.12;
  vec3 col = vC * halo + mix(vC, vec3(1.0), uWhite) * core * 0.9;
  gl_FragColor = vec4(col * vK * uGain, 1.0);
}`;

const BAR_VERT = /* glsl */ `
varying float vY;
varying vec3 vN;
void main() {
  vY = position.y;
  vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const LIQUID_FRAG = /* glsl */ `
uniform vec3 uBottom;
uniform vec3 uMid;
uniform vec3 uTop;
uniform float uGain;
varying float vY;
varying vec3 vN;
void main() {
  vec3 c = mix(uBottom, uMid, smoothstep(0.08, 0.52, vY));
  c = mix(c, uTop, smoothstep(0.6, 0.97, vY));
  float shade = vN.y > 0.5 ? 1.2 : (vN.z > 0.5 ? 0.9 : 0.5);
  c *= shade;
  gl_FragColor = vec4(c * uGain, 1.0);
}`;

const AURA_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

// Soft light around the liquid column: distance to a box, violet at the foot, cyan at the head.
const AURA_FRAG = /* glsl */ `
uniform vec2 uFull;
uniform vec2 uHalf;
uniform float uGain;
varying vec2 vUv;
void main() {
  vec2 q = abs((vUv - 0.5) * uFull) - uHalf;
  float d = length(max(q, 0.0));
  float outside = step(0.0, max(q.x, q.y));
  float k = (exp(-d * d / 26.0) * 0.12 + exp(-d / 7.0) * 0.035) * outside;
  vec3 c = mix(${glsl(K.base, 1.4)}, ${glsl(K.line, 1.1)}, smoothstep(0.25, 0.8, vUv.y));
  gl_FragColor = vec4(c * k * uGain, 1.0);
}`;

const GLASS_FRAG = /* glsl */ `
uniform float uGain;
varying float vY;
varying vec3 vN;
void main() {
  float a = vN.y > 0.5 ? 0.2 : (vN.z > 0.5 ? 0.1 : (vN.x > 0.5 ? 0.05 : 0.0));
  gl_FragColor = vec4(${glsl(K.line)} * a * (0.75 + 0.5 * vY) * uGain, 1.0);
}`;

// Bloom's widest mips leave a faint veil over the whole target; on a screen-blended canvas that
// would show as a box, so the output is given a true black floor.
const FLOOR = {
  uniforms: { tDiffuse: { value: null }, uFloor: { value: 0.012 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `uniform sampler2D tDiffuse; uniform float uFloor; varying vec2 vUv;
    void main() { vec3 c = texture2D(tDiffuse, vUv).rgb; gl_FragColor = vec4(max(c - uFloor, 0.0) / (1.0 - uFloor), 1.0); }`,
};

// The lens: when the hologram is zoomed it is seen through the round window the reticle draws,
// between the rulers, and nowhere else on the glass. At rest (uOn = 0) the pass changes nothing.
const LENS = { cx: CX, cy: CY, r: 324, top: 150, bottom: 588 };
const LENS_MASK = {
  uniforms: { tDiffuse: { value: null }, uOn: { value: 0 } },
  vertexShader: FLOOR.vertexShader,
  fragmentShader: /* glsl */ `uniform sampler2D tDiffuse; uniform float uOn; varying vec2 vUv;
    void main() {
      vec2 p = vec2(vUv.x * ${W.toFixed(1)}, (1.0 - vUv.y) * ${H.toFixed(1)});
      float d = distance(p, vec2(${LENS.cx.toFixed(1)}, ${LENS.cy.toFixed(1)}));
      float m = (1.0 - smoothstep(${(LENS.r - 40).toFixed(1)}, ${LENS.r.toFixed(1)}, d))
        * smoothstep(${LENS.top.toFixed(1)}, ${(LENS.top + 24).toFixed(1)}, p.y)
        * (1.0 - smoothstep(${(LENS.bottom - 24).toFixed(1)}, ${LENS.bottom.toFixed(1)}, p.y));
      gl_FragColor = vec4(texture2D(tDiffuse, vUv).rgb * mix(1.0, m, uOn), 1.0);
    }`,
};
const MAX_ZOOM = 4;

// --------------------------------------------------------------------------------- build

export function buildHolo(canvas: HTMLCanvasElement): Holo {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
  renderer.setClearColor(0, 1);

  const cam = new THREE.PerspectiveCamera(FOV, W / H, 50, 6000);
  cam.position.set(0, DIST * Math.sin(ELEV), DIST * Math.cos(ELEV));
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();

  /** The point on the camera ray through a stage pixel that lies at world depth z. */
  const onRay = (sx: number, sy: number, z: number): THREE.Vector3 => {
    const dir = new THREE.Vector3((sx / W) * 2 - 1, 1 - (sy / H) * 2, 0.5).unproject(cam).sub(cam.position).normalize();
    return cam.position.clone().addScaledVector(dir, (z - cam.position.z) / dir.z);
  };

  const scene = new THREE.Scene();
  const rig = new THREE.Group();
  scene.add(rig);
  const gains: { value: number }[] = [];
  const times: { value: number }[] = [];
  const gain = (): { value: number } => (gains.push({ value: 1 }), gains[gains.length - 1]);
  const time = (): { value: number } => (times.push({ value: 0 }), times[times.length - 1]);
  const additive = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending } as const;
  // Fat lines overlap themselves at every joint; taking the brighter of line and ground instead of
  // their sum keeps them from beading.
  const lighten = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor } as const;

  // ---- terrain: two wire sheets with a faint skin
  const N = 96;
  const S = 394;
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      const u = (i / N - 0.5) * S;
      const v = (j / N - 0.5) * S;
      const o = (j * (N + 1) + i) * 3;
      pos[o] = (u - v) * Math.SQRT1_2;
      pos[o + 2] = (u + v) * Math.SQRT1_2;
    }
  const wire: number[] = [];
  const skin: number[] = [];
  const at = (i: number, j: number): number => j * (N + 1) + i;
  for (let j = 0; j <= N; j++)
    for (let i = 0; i <= N; i++) {
      if (i < N) wire.push(at(i, j), at(i + 1, j));
      if (j < N) wire.push(at(i, j), at(i, j + 1));
      if (i < N && j < N) skin.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
    }
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  wireGeo.setIndex(wire);
  const skinGeo = new THREE.BufferGeometry();
  skinGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  skinGeo.setIndex(skin);
  const terrain = new THREE.Group();
  terrain.position.y = TERRAIN_Y;
  rig.add(terrain);
  const terrainGain: { value: number }[] = [];
  for (const sheet of [1, 0]) {
    for (const [geo, k, Ctor] of [
      [skinGeo, 0.045, THREE.Mesh],
      [wireGeo, 1, THREE.LineSegments],
    ] as const) {
      const u = { uTime: time(), uSheet: { value: sheet }, uGain: { value: k } };
      terrainGain.push(u.uGain);
      const mat = new THREE.ShaderMaterial({ uniforms: u, vertexShader: TERRAIN_VERT, fragmentShader: TERRAIN_FRAG, side: THREE.DoubleSide, ...additive });
      const obj = new Ctor(geo, mat);
      obj.frustumCulled = false;
      obj.userData.base = k;
      terrain.add(obj);
    }
  }

  // ---- node graph
  const r = rng(7);
  const nodes = NODES.map((n: NodeDef) => {
    const z = clamp((n.at[1] - 398) * 1.5, -220, 220) + (r() - 0.5) * 70;
    return { def: n, home: onRay(n.at[0], n.at[1], z), p: new THREE.Vector3(), phase: r() * Math.PI * 2 };
  });
  const index = new Map(nodes.map((n, i) => [n.def.id, i]));
  const points = (count: number, twinkle: number, white = { value: 0.45 }): { geo: THREE.BufferGeometry; obj: THREE.Points; dim: Float32Array } => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(count), 1));
    geo.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    geo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(count), 1));
    const dim = new Float32Array(count).fill(1);
    geo.setAttribute('aDim', new THREE.BufferAttribute(dim, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uPx: px, uScale: grow, uTime: time(), uTwinkle: { value: twinkle }, uGain: gain(), uWhite: white },
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      ...additive,
    });
    const obj = new THREE.Points(geo, mat);
    obj.frustumCulled = false;
    return { geo, obj, dim };
  };
  const px = { value: 1 };
  // Points grow with the square root of the zoom: nearer, but never blobs.
  const grow = { value: 1 };
  const col = new THREE.Color();
  const v = new THREE.Vector3();

  // How white the core of a node burns. Where colour is the message (a stage), less.
  const nodeWhite = { value: 0.45 };
  const nodePts = points(nodes.length, 0.22, nodeWhite);
  const sizes = nodes.map((n) => n.def.size);
  nodes.forEach((n, i) => {
    nodePts.geo.attributes.aSize.setX(i, n.def.size);
    nodePts.geo.attributes.aPhase.setX(i, r());
  });

  const edgePairs = EDGES.map(([a, b]) => [index.get(a)!, index.get(b)!] as const);
  const edgeGeo = new LineSegmentsGeometry();
  edgeGeo.setPositions(new Float32Array(edgePairs.length * 6));
  const edgeBase = new Float32Array(edgePairs.length * 6);
  const pale = new THREE.Color(K.text);
  /** Colours the nodes, and each link from the colour of one end to the colour of the other. */
  const paint = (colorOf: (n: NodeDef) => string): void => {
    nodes.forEach((n, i) => {
      col.set(colorOf(n.def));
      nodePts.geo.attributes.aColor.setXYZ(i, col.r, col.g, col.b);
    });
    nodePts.geo.attributes.aColor.needsUpdate = true;
    edgePairs.forEach(([a, b], i) => {
      for (const [k, n] of [nodes[a], nodes[b]].entries()) {
        col.set(colorOf(n.def)).lerp(pale, 0.4).multiplyScalar(0.3);
        edgeBase.set([col.r, col.g, col.b], i * 6 + k * 3);
      }
    });
  };
  paint((n) => n.color);
  edgeGeo.setColors(edgeBase.slice());
  const edgeMat = new LineMaterial({ vertexColors: true, linewidth: 1, ...lighten });
  const edges = new LineSegments2(edgeGeo, edgeMat);
  edges.frustumCulled = false;
  rig.add(edges, nodePts.obj);
  const fat: { mat: LineMaterial; width: number }[] = [{ mat: edgeMat, width: 0.62 }];

  // ---- pulses running along the links
  const PULSES = 16;
  const pulsePts = points(PULSES, 0);
  const pulses = Array.from({ length: PULSES }, (_, i) => ({ edge: Math.floor(r() * edgePairs.length), phase: r(), speed: 0.25 + r() * 0.35, i }));
  for (const p of pulses) {
    pulsePts.geo.attributes.aColor.setXYZ(p.i, 0.75, 0.95, 1);
    pulsePts.geo.attributes.aSize.setX(p.i, 2.1);
  }
  rig.add(pulsePts.obj);

  // ---- dust
  const DUST = 280;
  const dust = points(DUST, 0.85);
  const tints = [K.line, K.line, K.lineDim, K.accent, K.text, K.accent];
  for (let i = 0; i < DUST; i++) {
    dust.geo.attributes.position.setXYZ(i, (r() - 0.5) * 600, -150 + r() * 330, (r() - 0.5) * 480);
    col.set(tints[Math.floor(r() * tints.length)]).multiplyScalar(0.4 + r() * 0.45);
    dust.geo.attributes.aColor.setXYZ(i, col.r, col.g, col.b);
    dust.geo.attributes.aSize.setX(i, 0.5 + r() * r() * 1.5);
    dust.geo.attributes.aPhase.setX(i, r());
  }
  rig.add(dust.obj);

  // ---- orbits: circles whose projection is a given ellipse on the stage
  const orbits: { spin: THREE.Object3D; axis: THREE.Vector3; rate: number }[] = [];
  const orbit = (o: {
    /** Centre, semi-axes and tilt (degrees, counter-clockwise) of the ellipse as seen on the stage. */
    cx: number; cy: number; a: number; b: number; tilt: number;
    /** Lit stretch in degrees: 0 right end of the major axis, 90 far side, 270 near side. */
    arc: [number, number];
    color: string; power: number; width: number; rate: number;
  }): void => {
    const tau = rad(o.tilt);
    const theta = Math.acos(o.b / o.a);
    // View-space frame of the circle: u along the major axis, n its normal, v the foreshortened axis.
    const u = new THREE.Vector3(Math.cos(tau), Math.sin(tau), 0);
    const n = new THREE.Vector3(-Math.sin(theta) * Math.sin(tau), Math.sin(theta) * Math.cos(tau), Math.cos(theta));
    const w = new THREE.Vector3().crossVectors(n, u);
    const SEG = 240;
    const p: number[] = [];
    const c: number[] = [];
    col.set(o.color);
    const closed = o.arc[1] - o.arc[0] >= 360;
    for (let i = 0; i <= SEG; i++) {
      const f = i / SEG;
      const al = rad(o.arc[0] + f * (o.arc[1] - o.arc[0]));
      v.copy(u).multiplyScalar(Math.cos(al) * o.a).addScaledVector(w, Math.sin(al) * o.a);
      p.push(v.x, v.y, v.z);
      // A closed orbit keeps a floor of light all the way round and is brightest on its near side.
      const k = (closed ? 0.3 + 0.7 * Math.pow(0.5 - 0.5 * Math.sin(al - 0.5), 1.5) : Math.pow(Math.sin(Math.PI * f), 0.6)) * o.power;
      c.push(col.r * k, col.g * k, col.b * k);
    }
    const geo = new LineGeometry();
    geo.setPositions(p);
    geo.setColors(c);
    const mat = new LineMaterial({ vertexColors: true, linewidth: 1, ...lighten });
    fat.push({ mat, width: o.width });
    const line = new Line2(geo, mat);
    line.frustumCulled = false;
    const frame = new THREE.Group();
    frame.position.copy(onRay(o.cx, o.cy, 0));
    frame.quaternion.copy(cam.quaternion);
    frame.add(line);
    rig.add(frame);
    orbits.push({ spin: line, axis: n, rate: o.rate });
  };
  orbit({ cx: 665, cy: 376, a: 258, b: 80, tilt: 21, arc: [0, 360], color: K.text, power: 0.55, width: 0.95, rate: 0.03 });
  orbit({ cx: 612, cy: 420, a: 212, b: 80, tilt: 6, arc: [150, 345], color: K.line, power: 0.22, width: 0.75, rate: -0.02 });
  orbit({ cx: 700, cy: 386, a: 232, b: 68, tilt: 8, arc: [-75, 125], color: K.line, power: 0.22, width: 0.8, rate: 0.016 });
  orbit({ cx: 813, cy: 406, a: 92, b: 56, tilt: 75, arc: [105, 368], color: K.accent, power: 0.5, width: 0.95, rate: -0.02 });
  orbit({ cx: 585, cy: 464, a: 96, b: 52, tilt: 10, arc: [165, 352], color: K.line, power: 0.36, width: 0.85, rate: 0.024 });

  // ---- bar charts (orthographic, stage pixels, y up)
  const ortho = new THREE.OrthographicCamera(0, W, 0, -H, -500, 500);
  const barScene = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, -0.5);
  const boxEdges = new THREE.EdgesGeometry(box);
  const liquidU = {
    uBottom: { value: new THREE.Color(K.base) },
    uMid: { value: new THREE.Color(K.lineDim) },
    uTop: { value: new THREE.Color(K.line) },
    uGain: gain(),
  };
  const liquidMat = new THREE.ShaderMaterial({ uniforms: liquidU, vertexShader: BAR_VERT, fragmentShader: LIQUID_FRAG });
  const glassMat = new THREE.ShaderMaterial({ uniforms: { uGain: gain() }, vertexShader: BAR_VERT, fragmentShader: GLASS_FRAG, ...additive });
  const rimMat = new THREE.LineBasicMaterial({ color: new THREE.Color(K.line), ...additive, opacity: 0.5 });
  const surfMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(K.accent), ...additive, opacity: 0.25 });
  const barOpacity = [rimMat, surfMat].map((m) => ({ m, base: m.opacity }));
  const DEPTH = 10;
  const AURA = 13;
  const plane = new THREE.PlaneGeometry(1, 1);
  const auraGain = gain();
  const bars: { glass: THREE.Object3D[]; liquid: THREE.Mesh; surf: THREE.Mesh; aura: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>; w: number; h: number; level: number; i: number; chart: number }[] = [];
  [BARS_A, BARS_B].forEach((spec, chart) => {
    spec.base.forEach(([x, y], i) => {
      const grp = new THREE.Group();
      grp.matrixAutoUpdate = false;
      // Oblique projection: depth becomes a fixed offset on the glass.
      const shear = new THREE.Matrix4().set(1, 0, -spec.depth[0] / DEPTH, 0, 0, 1, spec.depth[1] / DEPTH, 0, 0, 0, 1, 0, 0, 0, 0, 1);
      grp.matrix
        .makeTranslation(x, -y, 0)
        .multiply(new THREE.Matrix4().makeRotationZ(-rad(spec.lean)))
        .multiply(shear);
      const w = spec.width[i];
      const glass = new THREE.Mesh(box, glassMat);
      const rim = new THREE.LineSegments(boxEdges, rimMat);
      const liquid = new THREE.Mesh(box, liquidMat);
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0.5, 0, -0.5), surfMat);
      for (const o of [glass, rim]) o.scale.set(w, spec.height[i], DEPTH);
      liquid.scale.set(w - 1, spec.level[i], DEPTH - 1);
      liquid.position.set(0.5, 0.4, -0.5);
      surf.scale.set(w - 1, 1, DEPTH - 1);
      surf.position.set(0.5, spec.level[i], -0.5);
      const aura = new THREE.Mesh(
        plane,
        new THREE.ShaderMaterial({ uniforms: { uFull: { value: new THREE.Vector2() }, uHalf: { value: new THREE.Vector2() }, uGain: auraGain }, vertexShader: AURA_VERT, fragmentShader: AURA_FRAG, ...additive }),
      );
      grp.add(liquid, surf, glass, rim, aura);
      barScene.add(grp);
      bars.push({ glass: [glass, rim], liquid, surf, aura, w, h: spec.height[i], level: spec.level[i], i, chart });
    });
  });

  // ---- composer
  const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, target);
  composer.addPass(new RenderPass(scene, cam));
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.3, 0.32, 0.45));
  const mask = new ShaderPass(LENS_MASK);
  composer.addPass(mask);
  // The bars are drawn after the bloom: crisp glass, with a measured aura of their own.
  const barPass = new RenderPass(barScene, ortho);
  barPass.clear = false;
  barPass.clearDepth = true;
  composer.addPass(barPass);
  composer.addPass(new ShaderPass(FLOOR));
  composer.addPass(new OutputPass());

  // ---- state
  // GL lines are one device pixel wide: on dense displays they thin out, so they are driven harder.
  let wireBoost = 1;
  let aim: { x: number; y: number } | null = null;
  let motion = 1;
  // The view: zoom, and the corner of the part of the full picture that fills the stage. `want` is
  // where the pointer has asked it to be, `view` where it is drawn, easing toward it.
  const want = { z: 1, x: 0, y: 0 };
  const view = { z: 1, x: 0, y: 0 };
  let applied = '';
  const bound = (): void => {
    if (want.z <= 1.001) {
      want.z = 1;
      want.x = want.y = 0;
      return;
    }
    // The middle of the lens never leaves the hologram.
    const cx = clamp(want.x + CX / want.z, 430, 915);
    const cy = clamp(want.y + CY / want.z, 235, 540);
    want.x = cx - CX / want.z;
    want.y = cy - CY / want.z;
  };
  const lean = { x: 0, y: 0 };
  let focused: string | null = null;
  const focusK = new Float32Array(nodes.length).fill(1);
  const timing = { frames: 0, ms: 0 };
  const links = new Map<string, Set<string>>();
  for (const [a, b] of EDGES) {
    if (!links.has(a)) links.set(a, new Set());
    if (!links.has(b)) links.set(b, new Set());
    links.get(a)!.add(b);
    links.get(b)!.add(a);
  }

  const project = (p: THREE.Vector3): { x: number; y: number } => {
    v.copy(p).applyMatrix4(rig.matrixWorld).project(cam);
    return { x: ((v.x + 1) / 2) * W, y: ((1 - v.y) / 2) * H };
  };

  const update = (t: number, intro: number): void => {
    const t0 = performance.now();
    for (const u of times) u.value = t;
    for (const u of gains) u.value = intro;
    terrain.children.forEach((c, i) => (terrainGain[i].value = (c.userData.base as number) * intro * (c instanceof THREE.LineSegments ? wireBoost : 1)));
    edgeMat.opacity = intro;
    for (const b of barOpacity) b.m.opacity = b.base * intro;

    // The view eases to where it was asked to be (at once on a frozen frame).
    const k = FLAGS.still ? 1 : 0.24;
    for (const key of ['z', 'x', 'y'] as const) {
      view[key] += (want[key] - view[key]) * k;
      if (Math.abs(want[key] - view[key]) < 1e-3) view[key] = want[key];
    }
    const now = `${view.z},${view.x},${view.y}`;
    if (now !== applied) {
      applied = now;
      // A part of the full picture, W / z wide, drawn over the whole stage: a zoom of the image itself.
      if (view.z > 1) cam.setViewOffset(W, H, view.x, view.y, W / view.z, H / view.z);
      else cam.clearViewOffset();
      mask.uniforms.uOn.value = clamp((view.z - 1) / 0.12, 0, 1);
      grow.value = Math.sqrt(view.z);
    }
    // Magnified, the idle motion would be too: it is calmed by as much.
    const calm = 1 / view.z;

    // The whole hologram sways a little, and leans toward the pointer.
    // (Not on a frozen frame, which must not depend on where the pointer has been.)
    const to = aim && !FLAGS.still ? aim : { x: 0, y: 0 };
    lean.x += (to.x - lean.x) * 0.06;
    lean.y += (to.y - lean.y) * 0.06;
    rig.rotation.y = (0.07 * Math.sin(t * 0.21) + lean.x * 0.16) * calm;
    rig.rotation.x = (0.018 * Math.sin(t * 0.17 + 1) + lean.y * 0.07) * calm;
    rig.updateMatrixWorld(true);

    const P = nodePts.geo.attributes.position;
    nodes.forEach((n, i) => {
      n.p.copy(n.home);
      n.p.y += 3.2 * calm * Math.sin(t * 0.8 + n.phase);
      n.p.x += 1.6 * calm * Math.sin(t * 0.55 + n.phase * 1.7);
      P.setXYZ(i, n.p.x, n.p.y, n.p.z);
      const want = !focused || n.def.id === focused || links.get(focused)?.has(n.def.id) ? 1 : 0.18;
      focusK[i] += (want - focusK[i]) * 0.18;
      nodePts.dim[i] = focusK[i] * (n.def.id === focused ? 1.5 : 1);
    });
    P.needsUpdate = true;
    nodePts.geo.attributes.aDim.needsUpdate = true;

    const start = edgeGeo.attributes.instanceStart as THREE.InterleavedBufferAttribute;
    const seg = start.data.array as Float32Array;
    const cstart = edgeGeo.attributes.instanceColorStart as THREE.InterleavedBufferAttribute;
    const cseg = cstart.data.array as Float32Array;
    edgePairs.forEach(([a, b], i) => {
      const pa = nodes[a].p;
      const pb = nodes[b].p;
      seg.set([pa.x, pa.y, pa.z, pb.x, pb.y, pb.z], i * 6);
      const lit = focused && (nodes[a].def.id === focused || nodes[b].def.id === focused) ? 1.7 : 1;
      const k = Math.min(focusK[a], focusK[b]) * lit;
      for (let j = 0; j < 6; j++) cseg[i * 6 + j] = edgeBase[i * 6 + j] * k;
    });
    start.data.needsUpdate = true;
    cstart.data.needsUpdate = true;

    const Q = pulsePts.geo.attributes.position;
    for (const p of pulses) {
      const f = (t * p.speed + p.phase) % 1;
      const [a, b] = edgePairs[p.edge];
      v.lerpVectors(nodes[a].p, nodes[b].p, f);
      Q.setXYZ(p.i, v.x, v.y, v.z);
      pulsePts.dim[p.i] = Math.sin(Math.PI * f) * Math.min(focusK[a], focusK[b]);
    }
    Q.needsUpdate = true;
    pulsePts.geo.attributes.aDim.needsUpdate = true;

    for (const o of orbits) o.spin.quaternion.setFromAxisAngle(o.axis, t * o.rate);
    dust.obj.rotation.y = t * 0.012;

    // Bars rise on power-on, one after another; the liquid keeps breathing.
    for (const b of bars) {
      const rise = clamp(intro * 2.2 - b.i * 0.12 - b.chart * 0.25, 0, 1);
      const ease = 1 - Math.pow(1 - rise, 3);
      const breathe = 1 + 0.035 * motion * Math.sin(t * 0.9 + b.i * 1.3 + b.chart * 2);
      for (const g of b.glass) g.scale.y = Math.max(0.001, b.h * ease);
      const level = Math.max(0.001, b.level * ease * breathe);
      // An empty bar is an empty glass: no liquid, no glow.
      b.liquid.visible = b.surf.visible = b.aura.visible = b.level > 0.25;
      b.liquid.scale.y = level;
      b.surf.position.y = level + 0.4;
      b.aura.scale.set(b.w + AURA * 2, level + AURA * 2, 1);
      b.aura.position.set(b.w / 2, level / 2, 1);
      b.aura.material.uniforms.uFull.value.set(b.w + AURA * 2, level + AURA * 2);
      b.aura.material.uniforms.uHalf.value.set(b.w / 2, level / 2);
    }

    composer.render();
    timing.frames++;
    timing.ms += performance.now() - t0;
  };

  const resize = (scale: number): void => {
    const pr = Math.min(3, Math.max(1, window.devicePixelRatio * scale));
    renderer.setPixelRatio(pr);
    renderer.setSize(W, H, false);
    composer.setPixelRatio(pr);
    composer.setSize(W, H);
    px.value = pr;
    wireBoost = Math.pow(pr, 0.6);
    for (const f of fat) {
      f.mat.resolution.set(W * pr, H * pr);
      f.mat.linewidth = f.width * pr;
    }
  };

  return {
    update,
    resize,
    nodeScreen: (id) => project(nodes[index.get(id)!].p),
    nodesScreen: () => nodes.map((n, i) => ({ id: n.def.id, ...project(n.p), r: sizes[i] * grow.value })),
    bars: () => [BARS_A.base.length, BARS_B.base.length],
    pointer: (p) => (aim = p),
    focus: (id) => (focused = id),
    neighbours: (id) => Array.from(links.get(id) ?? []),
    apply: (board) => {
      motion = board.motion;
      for (const b of bars) {
        const spec = b.chart === 0 ? BARS_A : BARS_B;
        const from = b.chart === 0 ? board.barsA : board.barsB;
        b.h = from.height?.[b.i] ?? spec.height[b.i];
        b.level = from.level?.[b.i] ?? spec.level[b.i];
      }
      // On a data board a node without a subject stays on the glass, small and unlit.
      paint((n) => (board.nodes ? (board.nodes[n.id]?.color ?? UNLIT) : n.color));
      nodes.forEach((n, i) => {
        sizes[i] = board.nodes ? (board.nodes[n.def.id]?.size ?? (board.nodes[n.def.id] ? n.def.size : 2.4)) : n.def.size;
        nodePts.geo.attributes.aSize.setX(i, sizes[i]);
      });
      nodePts.geo.attributes.aSize.needsUpdate = true;
      nodeWhite.value = board.nodes ? 0.2 : 0.45;
    },
    inLens: (p) => Math.hypot(p.x - LENS.cx, p.y - LENS.cy) < LENS.r - 6 && p.y > LENS.top + 4 && p.y < LENS.bottom - 4,
    zoomBy: (factor, at) => {
      const z = clamp(want.z * factor, 1, MAX_ZOOM);
      // The point of the full picture under `at` stays under it.
      const fx = want.x + at.x / want.z;
      const fy = want.y + at.y / want.z;
      want.z = z;
      want.x = fx - at.x / z;
      want.y = fy - at.y / z;
      bound();
    },
    panBy: (dx, dy) => {
      want.x -= dx / want.z;
      want.y -= dy / want.z;
      bound();
      // A drag is followed, not eased after.
      view.x = want.x;
      view.y = want.y;
    },
    zoomReset: () => {
      want.z = 1;
      bound();
    },
    zoom: () => want.z,
    view: () => ({ ...view }),
    dispose: () => {
      for (const s of [scene, barScene])
        s.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
          for (const mat of Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) mat.dispose();
        });
      composer.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    },
    timing,
  };
}