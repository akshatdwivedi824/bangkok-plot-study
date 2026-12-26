import { type Pt, type Ring, type MPoly, area, band, capsule, diff, dist, ringArea, sub, unit, dot, inter, offset, parts, polySeg, union, len } from './geom';
import { type Edge, type Klass, type RuleId, type Use, HIGH, canalStrip, planeSetback, roadSetback, sideSetback } from './rules';

export interface Input { pts: Ring; edges: Edge[]; use: Use; unitSize: number; platforms?: Ring[]; streets?: Street[] }
/** A mapped public road near the plot. */
export interface Street { name: string; line: Ring; w: number }
/** Road surface, narrowed by `slack` on each side to allow for map error. */
export const surface = (st: Street, slack = 0): MPoly => band(st.line, st.w / 2 - slack, true);
export const SLACK = .75;
export interface Site {
  pts: Ring; edges: Edge[]; plot: MPoly; area: number; roads: number[];
  /** road edges extended straight past convex ends: the road carries on beyond the frontage */
  ext: Record<number, [Pt, Pt]>;
  /** widest road the plot touches with a side of at least 12 m on it */
  access: { row: number; side: number; edges: number[] }; station: number; mainDir: Pt; splays: Ring[];
}

export function prepare(inp: Input): Site {
  let { pts, edges } = inp; const n = pts.length;
  if (ringArea(pts) < 0) { pts = [...pts].reverse(); edges = pts.map((_, i) => edges[(2 * n - 2 - i) % n]); }
  const plot = [pts], roads = edges.flatMap((e, i) => e.kind === 'road' ? [i] : []), at = (i: number) => pts[(i + n) % n];
  const turn = (i: number) => { const a = unit(sub(at(i), at(i - 1))), b = unit(sub(at(i + 1), at(i))); return Math.atan2(a[0] * b[1] - a[1] * b[0], dot(a, b)); };
  const ext: Site['ext'] = {};
  for (const i of roads) {
    const a = at(i), b = at(i + 1), u = unit(sub(b, a)), s = turn(i) >= -1e-6 ? 120 : 0, e = turn(i + 1) >= -1e-6 ? 120 : 0;
    ext[i] = [[a[0] - u[0] * s, a[1] - u[1] * s], [b[0] + u[0] * e, b[1] + u[1] * e]];
  }
  // frontage chains: consecutive edges on the same road, bending less than 30 degrees
  let access = { row: 0, side: 0, edges: [] as number[] };
  const chains: number[][] = [];
  for (const i of roads) {
    const j = (i - 1 + n) % n, c = chains.find(c => c.includes(j));
    if (c && Math.abs(turn(i)) < 0.52 && edges[i].width === edges[j].width) c.push(i); else chains.push([i]);
  }
  if (chains.length > 1) { const l = chains[chains.length - 1], f = chains[0]; if (f[0] === 0 && l[l.length - 1] === n - 1 && Math.abs(turn(0)) < 0.52 && edges[0].width === edges[n - 1].width) { chains.pop(); f.unshift(...l); } }
  const cl = (c: number[]) => c.reduce((s, i) => s + dist(at(i), at(i + 1)), 0);
  for (const c of chains) { const row = edges[c[0]].width, side = cl(c), ok = side >= HIGH.access; if (ok ? (access.side < HIGH.access || row > access.row || (row === access.row && side > access.side)) : (access.side < HIGH.access && side > access.side)) access = { row, side, edges: c }; }
  const m = access.edges.length ? access.edges.reduce((a, b) => dist(at(b), at(b + 1)) > dist(at(a), at(a + 1)) ? b : a) : 0;
  const u = unit(sub(at(m + 1), at(m)));
  const splays: Ring[] = [];
  for (const i of roads) {
    const j = (i - 1 + n) % n, th = Math.PI - turn(i); // interior angle at vertex i
    if (edges[j].kind === 'road' && [edges[i], edges[j]].every(e => e.width >= 3 && e.width <= 8) && th < 2.356 && th > 0.1) {
      const leg = 2 / Math.sin(th / 2), p = at(i), a = unit(sub(at(i + 1), p)), b = unit(sub(at(i - 1), p));
      splays.push([p, [p[0] + a[0] * leg, p[1] + a[1] * leg], [p[0] + b[0] * leg, p[1] + b[1] * leg]]);
    }
  }
  // the whole plot must sit within 500 m of a platform edge (cl.37); farthest corner counts
  let station = Infinity;
  for (const pf of inp.platforms ?? []) station = Math.min(station, Math.max(...pts.map(p => polySeg([pf], p, p).d)));
  return { pts, edges, plot, area: area(plot), roads, ext, access, station, mainDir: [-u[1], u[0]], splays };
}

export const highAllowed = (s: Site) => s.access.side >= HIGH.access && s.access.row >= HIGH.row;
/** Roads whose far side limits height. Beside a road of 80 m or more only that road counts (cl.49 para 2). */
export const planeRoads = (s: Site) => { const w = s.roads.filter(i => s.edges[i].width >= 80); return w.length && s.access.row >= 80 ? w : s.roads; };

const memo = new WeakMap<Site, Map<string, MPoly>>();
/** Ground a floor may cover if its top is at height h. */
export function region(s: Site, h: number, k: Klass, skip?: RuleId): MPoly {
  let c = memo.get(s); if (!c) memo.set(s, c = new Map());
  const pr = planeRoads(s), side = k === 'high' ? HIGH.clear : sideSetback(h);
  const ds = s.edges.map((e, i) => {
    let d = 0;
    if (e.kind === 'road') {
      if (skip !== 'roadSetback') d = Math.max(d, roadSetback(e.width));
      if (k === 'high' && skip !== 'boundary') d = Math.max(d, HIGH.clear);
      if (skip !== 'plane' && pr.includes(i)) d = Math.max(d, planeSetback(h, e.width));
    } else {
      if (skip !== 'boundary') d = Math.max(d, side);
      if (e.kind === 'canal' && skip !== 'canal') d = Math.max(d, canalStrip(e.width));
    }
    return Math.round(d * 1000) / 1000;
  });
  const key = k + (skip ?? '') + ds.join(); const hit = c.get(key); if (hit) return hit;
  const n = s.pts.length, cut: MPoly = [];
  ds.forEach((d, i) => { if (d > 0) { const [a, b] = s.edges[i].kind === 'road' ? s.ext[i] : [s.pts[i], s.pts[(i + 1) % n]]; cut.push(capsule(a, b, d + .002)); } });
  if (skip !== 'splay') cut.push(...s.splays.map(r => ringArea(r) < 0 ? [...r].reverse() : r));
  const r = diff(s.plot, cut); c.set(key, r); return r;
}

/** Can a w-metre-wide strip run from the road to the target without leaving free land? */
export function corridor(s: Site, free: MPoly, target: MPoly, w: number, edges: number[]): boolean {
  if (!edges.length || !target.length) return false;
  const n = s.pts.length, street = union(...edges.map(i => {
    const a = s.pts[i], b = s.pts[(i + 1) % n], u = unit(sub(b, a)), o: Pt = [u[1] * w, -u[0] * w];
    return [[a, [a[0] + o[0], a[1] + o[1]], [b[0] + o[0], b[1] + o[1]], b] as Ring];
  }));
  const all = union(free, offset(street, 0.01)), core = offset(all, -(w / 2 - 0.02));
  const inStreet = offset(street, 0.05), near = offset(target, w / 2 + 0.6);
  return parts(core).some(p => inter(p, inStreet).length > 0 && inter(p, near).length > 0);
}

export interface Slice { z0: number; z1: number; poly: MPoly; area: number }
/** Stack of thin slices filling the legal volume. */
export function slices(s: Site, k: Klass, step: number, skip?: RuleId, cap = 200): Slice[] {
  const out: Slice[] = [], top = k === 'low' ? HIGH.height - 0.05 : cap;
  for (let z = 0; z < top - 1e-6;) {
    const z1 = Math.min(top, z < 9 && z + step > 9 && k === 'low' ? 9 : z + step), p = region(s, z1, k, skip), a = area(p); if (a < 40) break;
    const l = out[out.length - 1]; if (l && l.poly === p) l.z1 = z1; else out.push({ z0: z, z1, poly: p, area: a }); z = z1;
  }
  return out;
}
export const edgeLen = (s: Site, i: number) => len(sub(s.pts[(i + 1) % s.pts.length], s.pts[i]));
