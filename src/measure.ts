/** Dimensions for the blueprint, measured from the design itself and never typed in. */
import { dist, ringArea, type MPoly, type Pt, type Ring } from './engine/geom'; import type { Design } from './engine';

export type P3 = [number, number, number];
export interface Pick { b: number; i: number }
/** side: a wall. gap: building to plot edge. apart: building to building. */
export interface Dim { kind: 'side' | 'gap' | 'apart'; a: P3; b: P3; m: number; edge?: number }

const near = (p: Pt, a: Pt, b: Pt): Pt => { const x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0; return [a[0] + x * t, a[1] + y * t]; };
const sides = (r: Ring): [Pt, Pt][] => r.map((a, i) => [a, r[(i + 1) % r.length]]);
/** Shortest line between an outline and a segment, as [on the outline, on the segment]. A long parallel side is measured at its middle. */
function reach(m: MPoly, a: Pt, b: Pt): [Pt, Pt] {
  let o: [Pt, Pt] | null = null, best = Infinity; const put = (p: Pt, q: Pt, bias = 0) => { const d = dist(p, q) - bias; if (d < best) { best = d; o = [p, q]; } };
  for (const r of m) for (const [c, d] of sides(r)) { put(c, near(c, a, b)); put(near(a, c, d), a); put(near(b, c, d), b); const h: Pt = [(c[0] + d[0]) / 2, (c[1] + d[1]) / 2]; put(h, near(h, a, b), .004); }
  return o!;
}
/** Straight walls, with runs of nearly parallel pieces joined, so one wall gets one length. */
export function walls(r: Ring): [Pt, Pt][] {
  const v = (ringArea(r) < 0 ? [...r].reverse() : r).filter((p, i, a) => dist(p, a[(i + 1) % a.length]) > .05), n = v.length;
  const keep = v.filter((p, i) => { const a = v[(i - 1 + n) % n], b = v[(i + 1) % n], c = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]); return Math.abs(c) / dist(a, p) / dist(p, b) > .01; });
  return keep.length > 2 ? sides(keep) : sides(v);
}
export function measure(d: Design, plot: Ring, pick: Pick | null): Dim[] {
  const out: Dim[] = [], wall = (m: MPoly, z: number) => { for (const r of m) if (ringArea(r) > 0) for (const [a, b] of walls(r)) { const l = dist(a, b); if (l < 5) continue; const nx = (b[1] - a[1]) / l * 1.4, ny = -(b[0] - a[0]) / l * 1.4; out.push({ kind: 'side', a: [a[0] + nx, a[1] + ny, z], b: [b[0] + nx, b[1] + ny, z], m: l }); } };
  const chosen = pick && d.buildings[pick.b]?.floors[pick.i];
  if (chosen) wall(chosen.poly, chosen.z1); else for (const b of d.buildings) { const top = b.floors[b.floors.length - 1], k = b.floors.findIndex((f, i) => b.floors[i + 1] && f.area - b.floors[i + 1].area > f.area * .15); wall(top.poly, top.z1); if (k >= 0) wall(b.floors[k].poly, b.floors[k].z1); }
  const z = chosen ? chosen.z1 : 1.2, all: MPoly = chosen ? chosen.poly : d.buildings.flatMap(b => b.floors.flatMap(f => f.poly)), ccw = ringArea(plot) < 0 ? [...plot].reverse() : plot;
  sides(ccw).forEach(([a, b]) => { const [p, q] = reach(all, a, b), m = dist(p, q), same = out.findIndex(x => x.kind === 'gap' && Math.hypot(x.b[0] - q[0], x.b[1] - q[1]) < 1.5); if (same >= 0 && out[same].m > m) out.splice(same, 1); else if (same >= 0) return; if (m > .05) out.push({ kind: 'gap', a: [p[0], p[1], z], b: [q[0], q[1], z], m, edge: plot.findIndex((c, i) => { const e = plot[(i + 1) % plot.length]; return (c === a && e === b) || (c === b && e === a); }) }); });
  if (!chosen) d.buildings.forEach((A, i) => d.buildings.slice(i + 1).forEach(B => { let best: [Pt, Pt] | null = null; for (const f of B.floors) for (const r of f.poly) for (const [c, e] of sides(r)) for (const g of A.floors) { const s = reach(g.poly, c, e); if (!best || dist(...s) < dist(...best) - .003) best = s; } if (best && dist(...best) > .05) out.push({ kind: 'apart', a: [...best[0], 1.2], b: [...best[1], 1.2], m: dist(...best) }); }));
  return out;
}
