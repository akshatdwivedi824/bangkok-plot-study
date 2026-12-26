// Polygon maths in local metres. Boolean ops via Clipper2 at 1 mm precision.
import { inflatePathsD, unionD, differenceD, intersectD, FillRule, JoinType, EndType } from 'clipper2-ts';
export type Pt = [number, number];
export type Ring = Pt[];
/** Outer rings counter-clockwise, holes clockwise. */
export type MPoly = Ring[];

const P = 3, NZ = FillRule.NonZero;
const to = (m: MPoly) => m.map(r => r.map(([x, y]) => ({ x, y })));
const from = (m: { x: number; y: number }[][]): MPoly => m.filter(r => r.length > 2).map(r => r.map(p => [p.x, p.y] as Pt));

export const ringArea = (r: Ring) => { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s / 2; };
/** Thai land units, rai-ngan-wah. Rounded to whole wah first, so 100 wah always carries over to 1 ngan. */
export const rai = (m: number) => { const w = Math.round(m / 4); return `${Math.floor(w / 400)}-${Math.floor(w % 400 / 100)}-${w % 100} rai`; };
export const area = (m: MPoly) => m.reduce((s, r) => s + ringArea(r), 0);
export const ccw = (r: Ring): Ring => ringArea(r) < 0 ? [...r].reverse() : r;
export const union = (...ms: MPoly[]): MPoly => from(unionD(to(ms.flat()), NZ, P));
export const diff = (a: MPoly, b: MPoly): MPoly => !a.length ? [] : !b.length ? a : from(differenceD(to(a), to(b), NZ, P));
export const inter = (a: MPoly, b: MPoly): MPoly => !a.length || !b.length ? [] : from(intersectD(to(a), to(b), NZ, P));
/** Offset a polygon. Round joins measure true distance; mitre keeps corners crisp. */
export const offset = (m: MPoly, d: number, round = false): MPoly => !m.length ? [] : from(inflatePathsD(to(m), d, round ? JoinType.Round : JoinType.Miter, EndType.Polygon, 3, P, 0.005));
/** Everything within d of an open line. Slightly over-sized so that the arc approximation never under-measures. */
export const band = (line: Pt[], d: number, butt = false): MPoly => d <= 0 ? [] : from(inflatePathsD(to([line]), d + (butt ? 0 : 0.006), butt ? JoinType.Miter : JoinType.Round, butt ? EndType.Butt : EndType.Round, 2, P, 0.005));
/** Capsule around one segment, circumscribed: never closer than d, at most 2 cm over. Much faster than a general offset. */
export function capsule(a: Pt, b: Pt, d: number): Ring {
  const n = Math.max(4, Math.ceil(Math.PI / 2 / Math.acos(d / (d + .02)))), R = d / Math.cos(Math.PI / 2 / n), t = Math.atan2(b[1] - a[1], b[0] - a[0]), out: Ring = [];
  const v = (c: Pt, th: number, r: number) => out.push([c[0] + Math.cos(th) * r, c[1] + Math.sin(th) * r]);
  for (const [c, s] of [[b, t - Math.PI / 2], [a, t + Math.PI / 2]] as [Pt, number][]) { v(c, s, d); for (let i = 0; i < n; i++) v(c, s + Math.PI * (i + .5) / n, R); v(c, s + Math.PI, d); }
  return out;
}
/** Remove parts narrower than w. */
export const open = (m: MPoly, w: number): MPoly => inter(offset(offset(m, -w / 2), w / 2 + 0.001), m);

export const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
export const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
export const len = (a: Pt) => Math.hypot(a[0], a[1]);
export const unit = (a: Pt): Pt => { const l = len(a) || 1; return [a[0] / l, a[1] / l]; };
export const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export function ptSeg(p: Pt, a: Pt, b: Pt): { d: number; q: Pt } {
  const v = sub(b, a), l = dot(v, v), t = l ? Math.max(0, Math.min(1, dot(sub(p, a), v) / l)) : 0;
  const q: Pt = [a[0] + v[0] * t, a[1] + v[1] * t]; return { d: dist(p, q), q };
}
export function inside(p: Pt, m: MPoly): boolean {
  let c = false;
  for (const r of m) for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < (r[j][0] - r[i][0]) * (p[1] - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
}
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
export const segX = (a: Pt, b: Pt, c: Pt, d: Pt) => cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0;
/** Shortest distance between a polygon's boundary and a segment (0 if they cross), with the closest points. */
export function polySeg(m: MPoly, a: Pt, b: Pt): { d: number; p: Pt; q: Pt } {
  let best = { d: Infinity, p: a, q: a };
  for (const r of m) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    if (segX(r[j], r[i], a, b)) return { d: 0, p: r[i], q: r[i] };
    let k = ptSeg(r[i], a, b); if (k.d < best.d) best = { d: k.d, p: r[i], q: k.q };
    for (const e of [a, b]) { k = ptSeg(e, r[j], r[i]); if (k.d < best.d) best = { d: k.d, p: k.q, q: e }; }
  }
  return best;
}
export const perimeter = (r: Ring) => r.reduce((s, p, i) => s + dist(p, r[(i + 1) % r.length]), 0);
export function selfIntersects(r: Ring): boolean {
  const n = r.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if (!(i === 0 && j === n - 1) && segX(r[i], r[(i + 1) % n], r[j], r[(j + 1) % n])) return true;
  return false;
}
/** Group rings into separate polygons (one outer ring + its holes). */
export function parts(m: MPoly): MPoly[] {
  const outs = m.filter(r => ringArea(r) > 0).map(r => [r] as MPoly);
  for (const h of m) if (ringArea(h) < 0) (outs.filter(o => inside(h[0], [o[0]])).sort((a, b) => ringArea(a[0]) - ringArea(b[0]))[0] ?? outs[0])?.push(h);
  return outs;
}
export const bounds = (m: MPoly) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const r of m) for (const [x, y] of r) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return [a, b, c, d] as const; };
export const rot = (m: MPoly, u: Pt): MPoly => m.map(r => r.map(([x, y]) => [x * u[0] + y * u[1], -x * u[1] + y * u[0]] as Pt));
export const unrot = (m: MPoly, u: Pt): MPoly => m.map(r => r.map(([x, y]) => [x * u[0] - y * u[1], x * u[1] + y * u[0]] as Pt));
/** Half-plane {p : p.n <= t} as a big box. */
export const halfPlane = (n: Pt, t: number, B = 4000): MPoly => { const v: Pt = [-n[1], n[0]], c: Pt = [n[0] * t, n[1] * t]; const f = (a: number, b: number): Pt => [c[0] + n[0] * a + v[0] * b, c[1] + n[1] * a + v[1] * b]; return [ccw([f(0, -B), f(0, B), f(-B, B), f(-B, -B)])]; };
/** In a rotated frame: longest x-run where the full strip y0..y1 lies inside m. Exact, no boolean ops. */
export function longestRun(m: MPoly, y0: number, y1: number): [number, number] | null {
  const bl: [number, number][] = []; const e = 1e-6;
  for (const r of m) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    let [ax, ay] = r[j], [bx, by] = r[i]; if (ay > by) { [ax, ay, bx, by] = [bx, by, ax, ay]; }
    if (by <= y0 + e || ay >= y1 - e) continue;
    const f = (y: number) => ax + (bx - ax) * (y - ay) / (by - ay || 1);
    const p = ay < y0 ? f(y0) : ax, q = by > y1 ? f(y1) : bx; bl.push([Math.min(p, q), Math.max(p, q)]);
  }
  bl.sort((a, b) => a[0] - b[0]); let best: [number, number] | null = null, end = -Infinity;
  for (const [a, b] of bl) { if (end > -Infinity && a - end > (best ? best[1] - best[0] : 0) && inside([(a + end) / 2, (y0 + y1) / 2], m)) best = [end, a]; end = Math.max(end, b); }
  return best;
}
export const box = (x0: number, y0: number, x1: number, y1: number): Ring => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
