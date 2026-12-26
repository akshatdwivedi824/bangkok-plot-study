import * as THREE from 'three';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'; import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'; import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { area, bounds, dist, inside, inter, parts, ringArea, type MPoly, type Pt, type Ring } from './engine/geom';
import type { Design, Result, Slice } from './engine';
import type { RuleId } from './engine/rules';
import { pairs, type SiteData } from './site'; import type { Dim, Pick } from './measure';

/** Neighbours stay close to white, so the study plot is the one strong thing in view. */
const TINT = [0xfbf8f1, 0xf7efe2, 0xf5e6d9, 0xf1f3f3, 0xfaf3e4, 0xeef0e8];
const C = { bg: 0xcfe6f2, ground: 0xe9ebe6, kerb: 0xc6ccca, road: 0xffffff, big: 0xffffff, water: 0x6db8d6, park: 0x9ccb7a, bld: 0xfaf4e8, zone: 0x23404a, plot: 0xe0481f, env: 0x2f6fed, cut: 0xd9482b, green: 0x93b377, hard: 0xc6c8c4, lane: 0xaeb3b1 };
/** Blueprint: white and pale blue ink on blue paper. */
const B = { bg: 0x0c3a78, road: 0x1b59a6, kerb: 0x5f97d6, water: 0x0a2f63, park: 0x12498c, face: 0x114a8f, roof: 0x15529b, ink: 0xffffff, pale: 0x8fbcef, name: 0xa9cdf5, zone: 0x061f45, far: 0xffcf5c, cut: 0xff8f73 };
const V3 = THREE.Vector3;
class Mesher {
  p: number[] = []; n: number[] = []; c: number[] = []; uv: number[] = []; idx: number[] = [];
  tri(poly: MPoly, z: number, up: boolean, col: THREE.Color) {
    for (const g of parts(poly)) {
      const sh = g.map(r => r.map(q => new THREE.Vector2(q[0], q[1]))), f = THREE.ShapeUtils.triangulateShape(sh[0], sh.slice(1)), b = this.p.length / 3;
      for (const q of g.flat()) { this.p.push(q[0], q[1], z); this.n.push(0, 0, up ? 1 : -1); this.c.push(col.r, col.g, col.b); this.uv.push(0, 0); }
      for (const t of f) up ? this.idx.push(b + t[0], b + t[1], b + t[2]) : this.idx.push(b + t[2], b + t[1], b + t[0]);
    }
  }
  wall(poly: MPoly, z0: number, z1: number, top: THREE.Color, bot = top, uvH = 1) {
    for (const r of poly) for (let i = 0, run = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length], l = dist(a, b); if (l < 1e-4) continue; const nx = (b[1] - a[1]) / l, ny = -(b[0] - a[0]) / l, k = this.p.length / 3;
      this.p.push(a[0], a[1], z0, b[0], b[1], z0, b[0], b[1], z1, a[0], a[1], z1); for (let j = 0; j < 4; j++) this.n.push(nx, ny, 0);
      this.c.push(bot.r, bot.g, bot.b, bot.r, bot.g, bot.b, top.r, top.g, top.b, top.r, top.g, top.b); this.uv.push(run, 0, run + l, 0, run + l, uvH, run, uvH); this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3); run += l;
    }
  }
  ribbon(l: Ring, w: number, z: number, col: THREE.Color) {
    const h = w / 2, b = this.p.length / 3;
    l.forEach((p, i) => { const a = l[Math.max(0, i - 1)], c = l[Math.min(l.length - 1, i + 1)], d = dist(a, c) || 1, nx = -(c[1] - a[1]) / d * h, ny = (c[0] - a[0]) / d * h; for (const s of [1, -1]) { this.p.push(p[0] + nx * s, p[1] + ny * s, z); this.n.push(0, 0, 1); this.c.push(col.r, col.g, col.b); this.uv.push(0, 0); } if (i) { const k = b + i * 2; this.idx.push(k - 2, k - 1, k + 1, k - 2, k + 1, k); } });
    for (const e of [l[0], l[l.length - 1]]) { const k = this.p.length / 3; for (let j = 0; j < 10; j++) { const t = j / 10 * Math.PI * 2; this.p.push(e[0] + Math.cos(t) * h, e[1] + Math.sin(t) * h, z); this.n.push(0, 0, 1); this.c.push(col.r, col.g, col.b); this.uv.push(0, 0); if (j > 1) this.idx.push(k, k + j - 1, k + j); } }
  }
  geo() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setIndex(this.idx); return g; }
}
const col = (h: number) => new THREE.Color(h);
const fix = (r: Ring) => ringArea(r) < 0 ? [...r].reverse() : r;

function facade(kind: 'home' | 'office' | 'park' | 'lobby') { // one 6 m bay, one storey
  const c = document.createElement('canvas'); c.width = 192; c.height = 96; const g = c.getContext('2d')!; const R = (f: string, x: number, y: number, w: number, h: number) => { g.fillStyle = f; g.fillRect(x, y, w, h); };
  if (kind === 'home') { R('#f3eee4', 0, 0, 192, 96); R('#5f7f8a', 12, 12, 74, 72); R('#7d9aa3', 12, 12, 36, 72); R('#5f7f8a', 106, 26, 34, 48); R('#5f7f8a', 148, 26, 30, 48); R('#d9d2c3', 8, 62, 82, 24); R('#c4bba9', 8, 60, 82, 3); }
  if (kind === 'office') { R('#7f9ba5', 0, 0, 192, 96); R('#91abb3', 0, 0, 192, 40); g.fillStyle = '#e9e6df'; for (let i = 0; i < 4; i++) g.fillRect(i * 48, 0, 4, 96); R('#dcd8cf', 0, 78, 192, 18); }
  if (kind === 'park') { R('#8d8a83', 0, 0, 192, 96); g.fillStyle = '#d8d3c7'; for (let i = 0; i < 16; i++) g.fillRect(i * 12, 8, 6, 80); R('#c9c3b5', 0, 60, 192, 30); }
  if (kind === 'lobby') { R('#4f6e78', 0, 0, 192, 96); g.fillStyle = '#efe9dc'; for (let i = 0; i < 2; i++) g.fillRect(i * 96, 0, 12, 96); R('#d9b98a', 12, 60, 84, 36); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 6, 1); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/** Faint windows for the neighbours: one 3.4 m bay, one storey. Roofs read the plain corner. */
function windows() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, 64, 64); g.fillStyle = '#cdd7dc'; g.fillRect(17, 16, 30, 28); g.fillStyle = '#e9e6df'; g.fillRect(0, 0, 64, 4); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / 3.4, 1); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
/** Blueprint paper: a 50 m square with 10 m lines. */
function paper() { const c = document.createElement('canvas'); c.width = c.height = 500; const g = c.getContext('2d')!; g.fillStyle = '#0f4182'; g.fillRect(0, 0, 500, 500); g.fillStyle = '#174d94'; for (let i = 100; i < 500; i += 100) { g.fillRect(i - 1, 0, 2, 500); g.fillRect(0, i - 1, 500, 2); } g.fillStyle = '#2a66b3'; g.fillRect(0, 0, 500, 3); g.fillRect(0, 0, 3, 500); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(240, 240); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 16; return t; }
/** Where the height of a design is drawn: just off its south-east side. */
export function mast(d: Design): { p: Pt; h: number } { let b: readonly [number, number, number, number] | null = null; for (const x of d.buildings) for (const f of x.floors) { const c = bounds(f.poly); b = b ? [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])] : c; } return { p: b ? [b[2] + 5, b[1] + (b[3] - b[1]) * .12] : [0, 0], h: d.height }; }
export interface Overlay { x: number; y: number; vis: boolean }
export class Scene {
  r: THREE.WebGLRenderer; s = new THREE.Scene(); cam: THREE.PerspectiveCamera; ctl: MapControls; sun: THREE.DirectionalLight;
  onFrame: () => void = () => { }; private dirty = 3; private anim: null | ((t: number) => boolean) = null;
  private bl!: { mesh: THREE.Mesh; idx: Uint32Array; rng: { s: number; n: number; ring: Ring; c: Pt }[]; h: number[]; hid: Set<number> };
  private grp = { plot: new THREE.Group(), env: new THREE.Group(), des: new THREE.Group(), site: new THREE.Group(), cut: new THREE.Group(), ink: new THREE.Group(), dims: new THREE.Group(), lots: new THREE.Group() };
  private blue = false; private skins: { m: THREE.Mesh; day: THREE.Material; blue: THREE.Material }[] = []; private day: Record<string, THREE.Material> = {}; private print: Record<string, THREE.Material> | null = null; private edges: { seg: THREE.LineSegments; idx: Uint32Array; rng: [number, number][] } | null = null;
  private mats: Record<string, THREE.Material> = {}; private dead = false; private tags: { q: THREE.Mesh; a: number }[] = []; private flip = 9;
  constructor(public el: HTMLElement, d: SiteData) {
    this.r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' }); this.r.setPixelRatio(Math.min(devicePixelRatio, 1.75)); this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFShadowMap; this.r.shadowMap.autoUpdate = false; el.prepend(this.r.domElement);
    this.cam = new THREE.PerspectiveCamera(32, 1, 4, 9000); this.cam.up.set(0, 0, 1); this.cam.position.set(-250, -420, 330);
    this.ctl = new MapControls(this.cam, this.r.domElement); Object.assign(this.ctl, { enableDamping: true, dampingFactor: .12, maxPolarAngle: 1.45, minDistance: 40, maxDistance: 3200, zoomToCursor: true }); this.steer(false); this.ctl.addEventListener('start', () => { this.stop(); this.halt(); }); this.ctl.addEventListener('change', () => this.touch());
    this.s.background = col(C.bg); this.s.fog = new THREE.Fog(C.bg, 900, 3400);
    this.s.add(new THREE.HemisphereLight(0xf6faff, 0xd6dbde, 1.9)); this.sun = new THREE.DirectionalLight(0xfff0d8, 2.2); this.sun.castShadow = true; this.sun.shadow.mapSize.set(4096, 4096); this.sun.shadow.bias = -.0004; this.sun.shadow.normalBias = .35; this.sun.shadow.radius = 2.5; this.s.add(this.sun, this.sun.target);
    Object.values(this.grp).forEach(g => this.s.add(g)); this.context(d); this.materials();
    new ResizeObserver(() => this.size()).observe(el); this.size(); this.focus([[0, 0]]); const loop = (t: number) => { if (this.dead) return; requestAnimationFrame(loop); if (this.anim && !this.anim(t)) this.anim = null; if (this.rise && !this.rise(t)) this.rise = null; if (this.auto) { this.turnBy(Math.min(50, t - this.last) * .00013); this.touch(); } this.last = t; this.ctl.update(); if (this.dirty > 0 || this.anim) { this.dirty--; this.turn(); this.r.render(this.s, this.cam); this.onFrame(); } }; requestAnimationFrame(loop);
  }
  /** Keep street names the right way up for the current view. */
  private turn() { const p = this.cam.position, t = this.ctl.target, az = Math.atan2(p.y - t.y, p.x - t.x) + Math.PI / 2; if (Math.abs(az - this.flip) < .02) return; this.flip = az; for (const l of this.tags) l.q.rotation.z = l.a + (Math.cos(l.a - az) < -.05 ? Math.PI : 0); }
  touch() { this.dirty = 2; }
  /** Dragging turns the 3D view, but slides the flat map. */
  private steer(plan: boolean) { this.ctl.mouseButtons = { LEFT: plan ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: plan ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN }; this.ctl.touches = { ONE: plan ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; }
  private rise: null | ((t: number) => boolean) = null; private was = '';
  private auto = false; private last = 0; onHalt: () => void = () => { };
  orbit(on: boolean) { if (!on) return this.halt(); this.stop(); this.auto = true; }
  private halt() { if (this.auto) { this.auto = false; this.onHalt(); } }
  private turnBy(a: number) { const t = this.ctl.target; this.cam.position.sub(t).applyAxisAngle(new V3(0, 0, 1), a).add(t); }
  /** Turn around the plot by a number of degrees. */
  spin(deg: number) { this.halt(); const all = deg * Math.PI / 180, ms = this.calm() ? 1 : 450; let s = 0, done = 0; this.anim = now => { s ||= now; const k = Math.min(1, (now - s) / ms), e = all * (1 - Math.pow(1 - k, 3)); this.turnBy(e - done); done = e; this.touch(); return k < 1; }; }
  /** Degrees between the top of the screen and north. */
  heading() { const p = this.cam.position, t = this.ctl.target, a = (Math.atan2(p.y - t.y, p.x - t.x) + Math.PI / 2) * 180 / Math.PI; return a > 180 ? a - 360 : a; }
  private calm() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  /** Pixels hidden at the left, bottom, top and right. The model is centred in what is left. */
  cover: () => [number, number, number, number] = () => [0, 0, 0, 0];
  dispose() { this.dead = true; this.r.dispose(); this.r.domElement.remove(); }
  size() { const w = this.el.clientWidth, h = this.el.clientHeight; if (!w || !h) return; this.r.setSize(w, h); this.cam.aspect = w / h; const [l, b, t, r] = this.cover(); if (l || b || t || r) this.cam.setViewOffset(w, h, (r - l) / 2, (b - t) / 2, w, h); else this.cam.clearViewOffset(); this.cam.updateProjectionMatrix(); this.touch(); }
  private materials() {
    const L = (o: THREE.MeshLambertMaterialParameters) => new THREE.MeshLambertMaterial(o);
    this.mats = { home: L({ map: facade('home') }), office: L({ map: facade('office') }), hotel: L({ map: facade('home'), color: 0xf6e6cf }), park: L({ map: facade('park') }), lobby: L({ map: facade('lobby') }), slab: L({ color: 0xffffff }), roof: L({ color: 0xf6f3ec }),
      env: new THREE.MeshBasicMaterial({ color: C.env, transparent: true, opacity: .1, depthWrite: false, side: THREE.DoubleSide }), envTop: new THREE.MeshBasicMaterial({ color: C.env, transparent: true, opacity: .045, depthWrite: false, side: THREE.DoubleSide }), envL: new THREE.LineBasicMaterial({ color: C.env, transparent: true, opacity: .32 }), envL2: new THREE.LineBasicMaterial({ color: C.env, transparent: true, opacity: .13 }), far: new THREE.LineBasicMaterial({ color: C.plot }),
      cut: new THREE.MeshBasicMaterial({ color: C.cut, transparent: true, opacity: .2, depthWrite: false, side: THREE.DoubleSide }), cutL: new THREE.LineBasicMaterial({ color: C.cut, transparent: true, opacity: .5 }),
      flat: L({ vertexColors: true }), plotF: new THREE.MeshBasicMaterial({ color: C.plot, transparent: true, opacity: .13, depthWrite: false }), plotL: new THREE.MeshBasicMaterial({ color: C.plot }), tree: L({ color: 0x7d9b5c }), trunk: L({ color: 0x8a7660 }) }; this.day = this.mats;
  }
  /** Swap between daylight and blueprint. The caller redraws the plot and design afterwards. */
  style(blue: boolean) {
    if (blue === this.blue) return; this.blue = blue; if (!this.print) this.ink();
    this.mats = blue ? this.print! : this.day; for (const s of this.skins) s.m.material = blue ? s.blue : s.day; for (const t of this.tags) (t.q.material as THREE.MeshBasicMaterial).color.set(blue ? B.name : 0x56666c);
    (this.s.background as THREE.Color).set(blue ? B.bg : C.bg); const f = this.s.fog as THREE.Fog; f.color.set(blue ? B.bg : C.bg); f.near = blue ? 500 : 900; f.far = blue ? 2300 : 3400; this.edges!.seg.visible = blue; if (blue) this.trace(this.bl.hid, new Set()); this.touch();
  }
  /** Blueprint materials and the outlines of every neighbour, made the first time they are needed. */
  private ink() {
    const F = (color: number, o: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...o }), L = (color: number, opacity: number) => new THREE.LineBasicMaterial({ color, transparent: true, opacity }), face = F(0x1d61b5, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), park = F(0x174f99, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), top = F(0x2a72c9, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }), clear = { transparent: true, depthWrite: false, side: THREE.DoubleSide };
    this.print = { home: face, office: face, hotel: face, lobby: face, park, slab: top, roof: top, env: F(0x9fd0ff, { ...clear, opacity: .07 }), envTop: F(0x9fd0ff, { ...clear, opacity: .03 }), envL: L(0x9fd0ff, .4), envL2: L(0x9fd0ff, .18), far: L(0x7ff0c8, 1), cut: F(B.cut, { ...clear, opacity: .22 }), cutL: L(B.cut, .65), flat: F(0x1a5aa8), mark: F(0xffffff, { vertexColors: true }), plotF: F(0xffffff, { transparent: true, opacity: .06, depthWrite: false }), plotL: F(0xffffff), tree: F(0x9cc9f7, { wireframe: true, transparent: true, opacity: .55 }), trunk: F(0x9cc9f7),
      bold: new LineMaterial({ color: B.ink, linewidth: 2 }), fine: L(0xcfe5ff, .5), dim: new LineMaterial({ color: B.ink, linewidth: 1.5, depthTest: false, transparent: true }), side: new LineMaterial({ color: B.ink, linewidth: 1.25 }), gap: new LineMaterial({ color: B.far, linewidth: 1.75 }), picked: new LineMaterial({ color: B.far, linewidth: 3 }), ghost: L(0xcfe5ff, .22), chosen: F(0x3f8ae0, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }) };
    const p: number[] = [], idx: number[] = [], rng: [number, number][] = [], z = this.bl;
    z.rng.forEach((r, i) => { const h = z.h[i], s = idx.length, b = p.length / 3, n = r.ring.length; for (const q of r.ring) p.push(q[0], q[1], .3, q[0], q[1], h); for (let j = 0; j < n; j++) { const k = (j + 1) % n; idx.push(b + j * 2, b + k * 2, b + j * 2 + 1, b + k * 2 + 1, b + j * 2, b + j * 2 + 1); } rng.push([s, idx.length - s]); });
    const g = new THREE.BufferGeometry(), all = new Uint32Array(idx); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(new THREE.BufferAttribute(all.slice(), 1)); const seg = new THREE.LineSegments(g, L(B.pale, .5)); seg.frustumCulled = false; this.s.add(seg); this.edges = { seg, idx: all, rng };
  }
  /** Hide or show the outlines of cleared neighbours. */
  private trace(hide: Set<number>, show: Set<number>) { const e = this.edges; if (!e) return; const ix = e.seg.geometry.index!, a = ix.array as Uint32Array; for (const i of show) { const [s, n] = e.rng[i]; a.set(e.idx.subarray(s, s + n), s); ix.addUpdateRange(s, n); } for (const i of hide) { const [s, n] = e.rng[i]; a.fill(0, s, s + n); ix.addUpdateRange(s, n); } if (show.size + hide.size) ix.needsUpdate = true; }
  private stroke(p: number[], m: THREE.Material, g: THREE.Group, order = 6) { if (!p.length) return; const x = new LineSegments2(new LineSegmentsGeometry().setPositions(p), m as LineMaterial); x.renderOrder = order; g.add(x); }
  /** Line work for the design: outlines, every floor, 6 m bays, and a level mark for each storey. Floors above a chosen one are ghosted. */
  private draft(d: Design, pick: Pick | null) {
    const g = this.grp.ink, solid: number[] = [], lines: number[] = [], ghost: number[] = [], picked: number[] = [];
    d.buildings.forEach((b, bi) => b.floors.forEach((f, i) => { const over = !!pick && bi === pick.b && i > pick.i, it = !!pick && bi === pick.b && i === pick.i, bold = over ? ghost : it ? picked : solid, fine = over ? [] : lines; const nx = b.floors[i + 1], pv = b.floors[i - 1], z0 = Math.max(f.z0, 1), step = !nx || Math.abs(nx.area - f.area) > 1, foot = !pv || Math.abs(pv.area - f.area) > 1;
      for (const r of f.poly) r.forEach((a, j) => { const c = r[(j + 1) % r.length], e = r[(j - 1 + r.length) % r.length], l = dist(a, c), l0 = dist(e, a); if (l < .01) return; (step || it || over ? bold : fine).push(a[0], a[1], f.z1, c[0], c[1], f.z1); if (foot || it) bold.push(a[0], a[1], z0, c[0], c[1], z0);
        const turn = l0 < .01 ? 1 : Math.abs((a[0] - e[0]) * (c[1] - a[1]) - (a[1] - e[1]) * (c[0] - a[0])) / l / l0; if (turn > .2) bold.push(a[0], a[1], z0, a[0], a[1], f.z1); const n = Math.round(l / 6); for (let k = 1; k < n; k++) { const x = a[0] + (c[0] - a[0]) * k / n, y = a[1] + (c[1] - a[1]) * k / n; fine.push(x, y, z0, x, y, f.z1 - .3); } }); }));
    this.stroke(solid, this.mats.bold, g); this.stroke(picked, this.mats.picked, g, 8); for (const [p, m] of [[lines, this.mats.fine], [ghost, this.mats.ghost]] as const) { const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.add(new THREE.LineSegments(q, m)); }
    const { p: [x, y], h } = mast(d), t = 1.6, o: number[] = [x, y, 1, x, y, h]; for (const z of [1, h]) o.push(x - 4, y, z, x + t, y, z, x - t * .6, y - t * .6, z - t * .6, x + t * .6, y + t * .6, z + t * .6); const tall = d.buildings.reduce((a, b) => b.height > a.height ? b : a); for (const f of tall.floors) if (f.z1 < h - .1) o.push(x, y, f.z1, x + 1, y, f.z1); this.stroke(o, this.mats.dim, g, 12);
  }
  /** Dimension lines: white for walls, amber for the space left around the building. */
  setDims(l: Dim[]) {
    this.wipe(this.grp.dims); if (!this.blue) return; const w: number[] = [], s: number[] = [];
    for (const { kind, a, b, m } of l) { const o = kind === 'side' ? w : s, ux = (b[0] - a[0]) / m, uy = (b[1] - a[1]) / m, t = kind === 'side' ? .8 : .7; o.push(...a, ...b); for (const e of [a, b]) o.push(e[0] - uy * t, e[1] + ux * t, e[2], e[0] + uy * t, e[1] - ux * t, e[2]); }
    this.stroke(w, this.mats.side, this.grp.dims, 9); this.stroke(s, this.mats.gap, this.grp.dims, 11);
  }
  /** Which floor of the design is under the pointer? */
  floorAt(x: number, y: number, d: Design): Pick | null {
    const r = this.r.domElement.getBoundingClientRect(), c = new THREE.Raycaster(); c.setFromCamera(new THREE.Vector2((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1), this.cam); const h = c.intersectObjects(this.grp.des.children, false)[0]?.point; if (!h) return null;
    let o: Pick | null = null, best = 3; d.buildings.forEach((b, bi) => b.floors.forEach((f, i) => { if (h.z < f.z0 - .01 || h.z > f.z1 + .02) return; const q: Pt = [h.x, h.y], e = inside(q, f.poly) ? 0 : Math.min(...f.poly.flatMap(r => r.map((a, k) => { const z = r[(k + 1) % r.length], l = dist(a, z) || 1; return Math.abs((z[0] - a[0]) * (q[1] - a[1]) - (z[1] - a[1]) * (q[0] - a[0])) / l + Math.max(0, dist(a, q) - l) + Math.max(0, dist(z, q) - l); }))); if (e < best) { best = e; o = { b: bi, i }; } })); return o;
  }
  private skin(m: THREE.Mesh, blue: THREE.Material) { this.skins.push({ m, day: m.material as THREE.Material, blue }); return m; }
  private add(m: Mesher, mat: THREE.Material, o: { cast?: boolean; recv?: boolean; order?: number } = {}, g: THREE.Object3D = this.s) { const x = new THREE.Mesh(m.geo(), mat); x.castShadow = !!o.cast; x.receiveShadow = o.recv !== false; if (o.order) x.renderOrder = o.order; g.add(x); return x; }
  private context(d: SiteData) {
    const flat = new THREE.MeshLambertMaterial({ vertexColors: true }), g = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000), new THREE.MeshLambertMaterial({ color: C.ground })); g.receiveShadow = true; g.position.z = -.3; this.s.add(g); const F = (color: number, o: THREE.MeshBasicMaterialParameters = {}) => new THREE.MeshBasicMaterial({ color, ...o }); this.skin(g, new THREE.MeshBasicMaterial({ map: paper() }));
    const gr = new Mesher(); for (const p of d.green) gr.tri([fix(pairs(p))], .02, true, col(C.park)); this.skin(this.add(gr, flat), F(B.park));
    const wa = new Mesher(); for (const w of d.water) { const p = pairs(w.c); if (w.line) wa.ribbon(p, w.n ? 12 : 5, .1, col(C.water)); else wa.tri([fix(p)], .12, true, col(C.water)); } this.skin(this.add(wa, flat), F(B.water));
    const rd = new Mesher(), up = new Mesher(), kb = new Mesher();
    for (const r of [...d.roads].sort((a, b) => a.w - b.w)) { const p = pairs(r.c), big = r.w > 14; if (r.b) { up.ribbon(p, Math.min(r.w, r.k.includes('link') ? 7 : r.k === 'motorway' ? 13 : 10), 11, col(0xefece4)); } else { rd.ribbon(p, r.w, .2 + r.w * .004, col(big ? C.big : C.road)); kb.ribbon(p, r.w + 1.8, .16, col(C.kerb)); } }
    for (const r of d.rail) if (!r.u) { const p = pairs(r.c); r.b ? up.ribbon(p, 5, 13, col(0xc9d3d3)) : rd.ribbon(p, 2.2, .35, col(0xc7c0b2)); }
    for (const q of d.plat) { const p = pairs(q); if (p.length > 3) { up.wall([fix(p)], 12, 17, col(0xb9d0cf)); up.tri([fix(p)], 17, true, col(0x9fc0bf)); } }
    this.skin(this.add(kb, flat), F(B.kerb)); this.skin(this.add(rd, flat), F(B.road)); const um = this.add(up, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { cast: true }); um.renderOrder = 1; this.skin(um, F(0x2263b0, { side: THREE.DoubleSide }));
    const z = fix(pairs(d.zone)), sh = new THREE.Shape([[-6000, -6000], [6000, -6000], [6000, 6000], [-6000, 6000]].map(p => new THREE.Vector2(p[0], p[1]))); sh.holes.push(new THREE.Path(z.map(p => new THREE.Vector2(p[0], p[1]))));
    const zm = new THREE.Mesh(new THREE.ShapeGeometry(sh), new THREE.MeshBasicMaterial({ color: C.zone, transparent: true, opacity: .1, depthWrite: false })); zm.position.z = .6; this.s.add(zm); this.skin(zm, F(B.zone, { transparent: true, opacity: .4, depthWrite: false }));
    const zl = new Mesher(); zl.ribbon([...z, z[0]], 3, .7, col(C.zone)); this.skin(this.add(zl, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: .55 }), { recv: false }), F(0xbcd9f7, { transparent: true, opacity: .6 }));
    // buildings: one mesh, one draw call; hidden ones have their triangles collapsed
    const m = new Mesher(), hs: number[] = [], rng: Scene['bl']['rng'] = [], tint = TINT.map(col), bot = col(0xe9e4da);
    for (const [h, , c] of d.b) { const ring = fix(pairs(c, .1)), s = m.idx.length; if (ring.length < 3) continue; const top = tint[(rng.length * 7 + ring.length) % tint.length]; m.wall([ring], 0, h, top, bot, Math.max(1, Math.round(h / 3.3))); m.tri([ring], h, true, top); const b = bounds([ring]); hs.push(h); rng.push({ s, n: m.idx.length - s, ring, c: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2] }); }
    const idx = new Uint32Array(m.idx), mesh = this.add(m, new THREE.MeshLambertMaterial({ vertexColors: true, map: windows() }), { cast: true }); mesh.geometry.setIndex(new THREE.BufferAttribute(idx.slice(), 1)); this.bl = { mesh, idx, rng, h: hs, hid: new Set() }; this.skin(mesh, F(B.face, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    this.labels(d);
  }
  private labels(d: SiteData) {
    const seen: { n: string; p: Pt }[] = [];
    for (const r of [...d.roads].sort((a, b) => b.w - a.w)) {
      if (!r.n || r.b || r.k === 'service' || r.k.includes('link')) continue; const p = pairs(r.c); let L = 0; for (let i = 1; i < p.length; i++) L += dist(p[i - 1], p[i]); if (L < 45) continue;
      let at = L / 2, i = 1; while (i < p.length - 1 && at > dist(p[i - 1], p[i])) { at -= dist(p[i - 1], p[i]); i++; } const a = p[i - 1], b = p[i], l = dist(a, b), c: Pt = [a[0] + (b[0] - a[0]) * at / l, a[1] + (b[1] - a[1]) * at / l];
      if (Math.abs(c[0]) > 1250 || Math.abs(c[1]) > 1450 || seen.some(s => dist(s.p, c) < (s.n === r.n ? 260 : 26))) continue; seen.push({ n: r.n, p: c });
      const cv = document.createElement('canvas'), g = cv.getContext('2d')!, F = '600 40px "Instrument Sans Variable", sans-serif'; g.font = F; cv.width = Math.ceil(g.measureText(r.n).width) + 12; cv.height = 52; g.font = F; g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(r.n, 6, 27);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; const hgt = Math.max(4.5, Math.min(7, r.w * .55)), q = new THREE.Mesh(new THREE.PlaneGeometry(cv.width / 52 * hgt, hgt), new THREE.MeshBasicMaterial({ map: t, color: 0x56666c, transparent: true, opacity: .8, depthWrite: false }));
      let ang = Math.atan2(b[1] - a[1], b[0] - a[0]); if (ang > Math.PI / 2 + .01) ang -= Math.PI; if (ang <= -Math.PI / 2 + .01) ang += Math.PI; q.rotation.z = ang; q.position.set(c[0], c[1], .5); q.renderOrder = 2; this.s.add(q); this.tags.push({ q, a: ang });
    }
  }
  /** Existing buildings that touch the plot disappear: the site is taken as cleared. */
  clear(pts: Ring | null): { n: number } {
    const b = this.bl, next = new Set<number>(); if (pts && pts.length > 2) { const p = fix(pts), [x0, y0, x1, y1] = bounds([p]); b.rng.forEach((r, i) => { if (r.c[0] < x0 - 80 || r.c[0] > x1 + 80 || r.c[1] < y0 - 80 || r.c[1] > y1 + 80) return; if (r.ring.some(q => inside(q, [p])) || p.some(q => inside(q, [r.ring])) || inside(r.c, [p])) { const a = area(inter([r.ring], [p])); if (a > 6 || a > .3 * ringArea(r.ring)) next.add(i); } }); }
    const ix = b.mesh.geometry.index as THREE.BufferAttribute, arr = ix.array as Uint32Array; let ch = false;
    for (const i of b.hid) if (!next.has(i)) { const r = b.rng[i]; arr.set(b.idx.subarray(r.s, r.s + r.n), r.s); ix.addUpdateRange(r.s, r.n); ch = true; }
    for (const i of next) if (!b.hid.has(i)) { const r = b.rng[i]; arr.fill(0, r.s, r.s + r.n); ix.addUpdateRange(r.s, r.n); ch = true; }
    if (ch) { ix.needsUpdate = true; this.shadow(); this.trace(new Set([...next].filter(i => !b.hid.has(i))), new Set([...b.hid].filter(i => !next.has(i)))); } b.hid = next; return { n: next.size };
  }
  shadow() { this.r.shadowMap.needsUpdate = true; this.touch(); }
  private wipe(g: THREE.Group) { g.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); }); g.clear(); this.touch(); }
  setPlot(pts: Ring | null, closed: boolean, over = false) { (this.mats.plotL as THREE.MeshBasicMaterial).depthTest = !over;
    const g = this.grp.plot; this.wipe(g); if (!pts?.length) return; const zoomW = Math.max(.35, Math.min(1.2, this.cam.position.distanceTo(this.ctl.target) / 500));
    if (closed) { const f = new Mesher(); f.tri([fix(pts)], .9, true, col(C.plot)); this.add(f, this.mats.plotF, { recv: false, order: 3 }, g); }
    if (pts.length > 1) { const l = new Mesher(); l.ribbon(closed ? [...pts, pts[0], pts[1]] : pts, zoomW, 1, col(C.plot)); this.add(l, this.mats.plotL, { recv: false, order: over ? 9 : 4 }, g); }
  }
  /** Outlines of open land, drawn over the map. The one under the pointer stands out. */
  setLots(l: { pts: Ring; color: number; hot: boolean }[] | null) {
    const g = this.grp.lots, haze = this.s.fog as THREE.Fog; this.wipe(g); this.ctl.maxDistance = l ? 4500 : 3200; haze.near = l ? 9e4 : this.blue ? 500 : 900; haze.far = l ? 1e5 : this.blue ? 2300 : 3400; /* no haze when looking at the whole zone from above */ if (!l) return; const f = new Mesher(), hot = new Mesher(), e = new Mesher();
    for (const x of l) { const p = fix(x.pts), k = col(x.color); (x.hot ? hot : f).tri([p], 1.2, true, k); e.ribbon([...p, p[0], p[1]], x.hot ? 3.4 : 1.8, 1.3, k); }
    const m = (opacity: number) => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity, depthTest: false, depthWrite: false, fog: false }); if (f.idx.length) this.add(f, m(.42), { recv: false, order: 10 }, g); if (hot.idx.length) this.add(hot, m(.8), { recv: false, order: 10 }, g); if (e.idx.length) this.add(e, m(1), { recv: false, order: 11 }, g);
  }
  private lines(sl: { poly: MPoly; z: number }[], m: THREE.Material, g: THREE.Group) { const p: number[] = []; for (const s of sl) for (const r of s.poly) r.forEach((a, i) => { const b = r[(i + 1) % r.length]; p.push(a[0], a[1], s.z, b[0], b[1], s.z); }); const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); const l = new THREE.LineSegments(q, m); l.renderOrder = 6; g.add(l); }
  setEnvelope(e: Result['env']['low'] | null, show: boolean) {
    const g = this.grp.env; this.wipe(g); if (!e || !show || !e.slices.length) return; const far = e.farLevel ?? Infinity, k = col(C.env);
    const lo = new Mesher(), hi = new Mesher(), L1: { poly: MPoly; z: number }[] = [], L2: typeof L1 = []; let last = -9;
    e.slices.forEach((s, i) => { const nx = e.slices[i + 1]; if (s.z0 < far) lo.wall(s.poly, s.z0, Math.min(s.z1, far), k); if (s.z1 > far) hi.wall(s.poly, Math.max(s.z0, far), s.z1, k); if (!nx) (s.z1 > far ? hi : lo).tri(s.poly, s.z1, true, k); if (s.z1 - last >= 6 || !nx) { (s.z1 > far ? L2 : L1).push({ poly: s.poly, z: s.z1 }); last = s.z1; } });
    L1.push({ poly: e.slices[0].poly, z: .95 }); this.add(lo, this.mats.env, { recv: false, order: 5 }, g); this.add(hi, this.mats.envTop, { recv: false, order: 5 }, g); this.lines(L1, this.mats.envL, g); this.lines(L2, this.mats.envL2, g);
    if (far < e.top) { const s = e.slices.find(s => far <= s.z1)!; for (const dz of [-.12, 0, .12]) this.lines([{ poly: s.poly, z: far + dz }], this.mats.far, g); }
  }
  setCut(c: { slices: Slice[] } | null) { const g = this.grp.cut; this.wipe(g); if (!c?.slices.length) return; const m = new Mesher(), k = col(C.cut); c.slices.forEach(s => m.wall(s.poly, s.z0, s.z1, k)); c.slices.forEach((s, i) => { if (!c.slices[i + 1]) m.tri(s.poly, s.z1, true, k); }); this.add(m, this.mats.cut, { recv: false, order: 7 }, g); this.lines(c.slices.filter((_, i) => i % 3 === 0 || i === c.slices.length - 1).map(s => ({ poly: s.poly, z: s.z1 })), this.mats.cutL, g); }
  setDesign(d: Design | null, use: string, show: boolean, hi: RuleId | null, pick: Pick | null = null) {
    this.wipe(this.grp.des); this.wipe(this.grp.site); this.wipe(this.grp.ink); if (!d) { this.shadow(); return; }
    const st = new Mesher(), em = (id: RuleId, a: number, b: number) => col(this.blue ? hi === id || (id === 'planting' && hi === 'open') || (id === 'open' && (hi === 'lane' || hi === 'access')) ? B.far : 0x1a5aa8 : hi === id ? b : a);
    st.tri(d.site.green, 1.02, true, em('planting', hi === 'open' ? 0xe9a28f : C.green, 0x4f9e3f)); st.tri(d.site.hard, 1.04, true, em('open', hi === 'lane' ? 0xe08a72 : hi === 'access' ? 0xe08a72 : C.hard, 0xe9a28f)); st.tri(d.site.lane, 1.05, true, em('lane', C.lane, 0xd9482b)); this.add(st, this.blue && hi ? this.mats.mark : this.mats.flat, { order: 4 }, this.grp.site);
    if (show) {
      const g = this.grp.des, M: Record<string, Mesher> = {}, w = (k: string) => M[k] ??= new Mesher(), W = col(0xffffff);
      d.buildings.forEach((b, bi) => b.floors.forEach((f, i) => { const at = !!pick && bi === pick.b && i === pick.i; if (pick && bi === pick.b && i > pick.i) return;
        const pk = f.parking / f.area, k = i === 0 && pk < .98 ? 'lobby' : pk > .5 ? 'park' : use === 'condo' ? 'home' : use, zb = Math.max(f.z0, i ? 0 : 1);
        w(k).wall(f.poly, zb, f.z1 - .28, W); w('slab').wall(f.poly.map(r => grow(r, .22)), f.z1 - .28, f.z1, W); const nx = b.floors[i + 1], tb = f.poly.map(r => grow(r, .22)); if (!nx || at || nx.area < f.area - 1) w(at ? 'chosen' : 'roof').tri(tb, f.z1, true, W); w('slab').tri(tb, f.z1 - .28, false, W);
      }));
      for (const k in M) this.add(M[k], this.mats[k], { cast: true }, g); if (this.blue) this.draft(d, pick);
    }
    this.trees(d.site.green); this.shadow();
    // a newly chosen design grows out of the ground; edits to the same one do not
    const id = d.id + use, g = this.grp.des; if (show && this.was && this.was !== id && !this.calm()) { let s = 0; g.scale.z = this.grp.ink.scale.z = .02; this.rise = t => { s ||= t; const k = Math.min(1, (t - s) / 480); g.scale.z = this.grp.ink.scale.z = Math.max(.02, 1 - Math.pow(1 - k, 3)); if (this.blue) this.touch(); else this.shadow(); return k < 1; }; } this.was = id;
  }
  private trees(green: MPoly) {
    if (!green.length) return; const [x0, y0, x1, y1] = bounds(green), pts: Pt[] = [], S = Math.max(4.4, Math.sqrt(area(green) / 260)); let q = 9; const rn = () => (q = (q * 16807) % 2147483647) / 2147483647;
    for (let x = x0; x < x1; x += S) for (let y = y0; y < y1; y += S) { const p: Pt = [x + rn() * S * .7, y + rn() * S * .7]; if (inside(p, green) && [[1.1, 0], [-1.1, 0], [0, 1.1], [0, -1.1]].every(o => inside([p[0] + o[0], p[1] + o[1]], green))) pts.push(p); }
    const n = pts.length; if (!n) return; const cr = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), this.mats.tree, n), tk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.14, .2, 1, 5).rotateX(Math.PI / 2), this.mats.trunk, n), M = new THREE.Matrix4(), Q = new THREE.Quaternion();
    pts.forEach((p, i) => { const h = 3.4 + rn() * 3, r = 1.3 + rn() * .8; M.compose(new V3(p[0], p[1], 1 + h), Q, new V3(r, r, r * 1.15)); cr.setMatrixAt(i, M); M.compose(new V3(p[0], p[1], 1 + h / 2), Q, new V3(1, 1, h)); tk.setMatrixAt(i, M); }); cr.castShadow = true; this.grp.site.add(cr, tk);
  }
  aim(pts: Ring) { const b = bounds([pts]), c: Pt = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], R = Math.max(260, Math.hypot(b[2] - b[0], b[3] - b[1]) * 1.6); if (Math.hypot(this.sun.target.position.x - c[0], this.sun.target.position.y - c[1]) < 25 && this.sun.shadow.camera.right === R) return; this.sun.target.position.set(c[0], c[1], 0); this.sun.position.set(c[0] - 380, c[1] - 420, 620); Object.assign(this.sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 50, far: 1700 }); this.sun.shadow.camera.updateProjectionMatrix(); this.sun.target.updateMatrixWorld(); this.shadow(); }
  focus(pts: Ring, h = 40, plan = false, ms = 900) {
    const b = bounds([pts]), c = new V3((b[0] + b[2]) / 2, (b[1] + b[3]) / 2, plan ? 0 : h * .4), R = Math.max(45, Math.hypot(b[2] - b[0], b[3] - b[1]) / 2 + h * .35, h * .62), [l, bt, tp, rt] = this.cover(), W = this.el.clientWidth - l - rt, H = this.el.clientHeight - bt - tp, D = R / Math.sin(16 * Math.PI / 180) * Math.max(.98, .98 * H / Math.max(1, W)) * this.el.clientHeight / Math.max(1, H); this.aim(pts); this.steer(plan);
    const to = plan ? c.clone().add(new V3(0, -.02 * D, D * .95)) : c.clone().add(new V3(-.52, -.72, .5).normalize().multiplyScalar(D)); this.fly(to, c, ms);
  }
  goto(p: Pt) { this.steer(true); const t = new V3(p[0], p[1], 0); this.fly(new V3(p[0], p[1] - 9, 430), t, 900); }
  tilt(plan: boolean) { this.steer(plan); const t = this.ctl.target, D = this.cam.position.distanceTo(t); this.fly(plan ? new V3(t.x, t.y - .02 * D, t.z + D) : t.clone().add(new V3(-.52, -.72, .5).normalize().multiplyScalar(D)), t.clone(), 700); }
  zoom(k: number) { const t = this.ctl.target; this.fly(t.clone().add(this.cam.position.clone().sub(t).multiplyScalar(k)), t.clone(), 250); }
  private fly(p: THREE.Vector3, t: THREE.Vector3, ms: number) { this.halt(); if (this.calm()) ms = 1; const p0 = this.cam.position.clone(), t0 = this.ctl.target.clone(); let s = 0; this.anim = now => { s ||= now; const k = Math.min(1, (now - s) / ms), e = 1 - Math.pow(1 - k, 3); this.cam.position.lerpVectors(p0, p, e); this.ctl.target.lerpVectors(t0, t, e); this.touch(); return k < 1; }; }
  stop() { this.anim = null; }
  ground(x: number, y: number): Pt | null { const r = this.r.domElement.getBoundingClientRect(), v = new THREE.Vector2((x - r.left) / r.width * 2 - 1, -(y - r.top) / r.height * 2 + 1), c = new THREE.Raycaster(); c.setFromCamera(v, this.cam); const o = c.ray.origin, d = c.ray.direction; if (d.z > -.02) return null; const t = (1 - o.z) / d.z; return [o.x + d.x * t, o.y + d.y * t]; }
  screen(p: Pt, z = 1): Overlay { const v = new V3(p[0], p[1], z).project(this.cam); return { x: (v.x + 1) / 2 * this.el.clientWidth, y: (1 - v.y) / 2 * this.el.clientHeight, vis: v.z < 1 && v.z > -1 }; }
  /** Is this ground point hidden by the study building? */
  behind(p: Pt, z = 1) { const g = this.grp.des; if (!g.children.length) return false; const o = this.cam.position, d = new V3(p[0], p[1], z).sub(o), l = d.length(), c = new THREE.Raycaster(o, d.normalize(), 0, l - 1.5); return c.intersectObjects(g.children, false).length > 0; }
  photo() { this.r.render(this.s, this.cam); return this.r.domElement.toDataURL('image/jpeg', .92); }
}
/** Push a ring outward a little for slab edges. */
function grow(r: Ring, d: number): Ring { return r.map((p, i) => { const a = r[(i - 1 + r.length) % r.length], b = r[(i + 1) % r.length], u = [p[0] - a[0], p[1] - a[1]], v = [b[0] - p[0], b[1] - p[1]], lu = Math.hypot(u[0], u[1]) || 1, lv = Math.hypot(v[0], v[1]) || 1, n1 = [u[1] / lu, -u[0] / lu], n2 = [v[1] / lv, -v[0] / lv], k = 1 + n1[0] * n2[0] + n1[1] * n2[1], q = d / Math.max(.5, k); return [p[0] + (n1[0] + n2[0]) * q, p[1] + (n1[1] + n2[1]) * q]; }); }
