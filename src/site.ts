import { dist, dot, ptSeg, ringArea, segX, sub, unit, type Pt, type Ring } from './engine/geom';
import type { Edge } from './engine/rules';
export interface Road { k: string; n: string; t: string; w: number; m: number; b: number; p: number; l: number; o: number; c: number[] }
export interface SiteData { origin: Pt; zone: number[]; b: [number, number, number[]][]; roads: Road[]; water: { n: string; line: number; c: number[] }[]; green: number[][]; rail: { k: string; n: string; b: number; u: number; c: number[] }[]; plat: number[][]; st: [string, string, number, number][] }
export const pairs = (c: number[], k = 1): Ring => { const o: Ring = []; for (let i = 0; i < c.length; i += 2) o.push([c[i] * k, c[i + 1] * k]); return o; };
export const PUBLIC = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'secondary_link', 'primary_link', 'trunk_link', 'tertiary_link']);

/** Vibhavadi is mapped as parallel carriageways; the full road reserve measures about 60 m across them. */
export const rowOf = (r: Road) => r.n === 'Vibhavadi Rangsit Road' ? 60 : Math.max(3, r.w);
let segs: { a: Pt; b: Pt; r: Road }[] = [], canals: { a: Pt; b: Pt; n: string }[] = [];
export async function load(): Promise<SiteData> {
  let d: SiteData | null = null;
  for (let i = 0; i < 3 && !d; i++) try { const r = await fetch('/data/site.json', { signal: AbortSignal.timeout(15000 + i * 15000) }); if (r.ok) d = await r.json(); } catch { /* try again */ }
  if (!d) throw new Error('The map data did not load. Check the connection and try again.');
  segs = []; canals = [];
  for (const x of d.roads) if (!x.b) { const p = pairs(x.c); for (let i = 1; i < p.length; i++) segs.push({ a: p[i - 1], b: p[i], r: x }); }
  for (const x of d.water) if (x.line) { const p = pairs(x.c); for (let i = 1; i < p.length; i++) canals.push({ a: p[i - 1], b: p[i], n: x.n }); }
  return d;
}
export interface Hit { edge: Edge; hint?: string }
/** Work out what each side of the plot faces, from the mapped road centrelines. */
export function detect(pts: Ring): Hit[] {
  const s = ringArea(pts) < 0 ? -1 : 1;
  return pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length], u = unit(sub(b, a)), o: Pt = [u[1] * s, -u[0] * s]; let best: { d: number; r: Road } | null = null, priv: Road | null = null;
    for (const f of [.25, .5, .75]) { const m: Pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      for (const g of segs) { const k = ptSeg(m, g.a, g.b); if (k.d > g.r.w / 2 + 8 || Math.abs(dot(unit(sub(g.b, g.a)), u)) < .8 || dot(sub(k.q, m), o) < -1.5) continue; const gap = Math.max(0, k.d - g.r.w / 2); if (PUBLIC.has(g.r.k) && !g.r.p) { if (!best || gap < best.d) best = { d: gap, r: g.r }; } else priv = g.r; } }
    if (best) return { edge: { kind: 'road', width: rowOf(best.r), name: best.r.n || 'Unnamed soi', est: true } };
    for (const g of canals) { const m: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k = ptSeg(m, g.a, g.b); if (k.d < 14 && Math.abs(dot(unit(sub(g.b, g.a)), u)) > .8 && dot(sub(k.q, m), o) > -1.5) return { edge: { kind: 'canal', width: g.n ? 12 : 5, name: g.n || 'Canal', est: true } }; }
    return { edge: { kind: 'neighbour', width: 0 }, hint: priv ? 'A service lane runs along this side. Mark it as a road only if it is public.' : undefined };
  });
}
/** Name of a mapped public road that runs through the plot, if any. */
export function crossing(pts: Ring): string | null {
  for (const g of segs) if (PUBLIC.has(g.r.k) && dist(g.a, pts[0]) < 600) for (let i = 0; i < pts.length; i++) if (segX(g.a, g.b, pts[i], pts[(i + 1) % pts.length])) return g.r.n || 'A mapped soi';
  return null;
}

export const EXAMPLES: { name: string; note: string; pts: Ring }[] = [{"name": "Sutthisan Road", "note": "Corner lot, 6 sides", "pts": [[603.7, 348.1], [728.5, 355.0], [726.7, 317.8], [699.2, 316.4], [667.5, 315.0], [636.3, 332.7]]}, {"name": "Vibhavadi Road", "note": "Irregular lot, wide road", "pts": [[847.3, 360.6], [876.7, 363.0], [863.1, 282.8], [849.6, 284.2], [839.9, 296.8], [849.2, 302.4], [848.2, 321.0], [839.9, 328.5]]}, {"name": "Phahon Yothin Soi 14", "note": "Quiet soi", "pts": [[40.9, -158.6], [93.2, -155.5], [95.0, -205.5], [46.4, -199.1]]}, {"name": "Soi corner", "note": "Two sois, L-shaped", "pts": [[-78.6, -23.2], [-31.4, -22.7], [-31.4, -34.1], [-17.7, -34.5], [-17.7, -60.0], [-63.6, -52.7], [-78.6, -47.3]]}];
/** WGS84 to local metres. A straight-line fit to UTM 47N, good to a few centimetres across the zone. */
export const toLocal = (lat: number, lon: number): Pt => { const x = lon - 100.553, y = lat - 13.786; return [108125.448 * x + -715.195 * y + 0.053, 699.007 * x + 110629.413 * y + 0.457]; };
/** Closest public road to any side, for plots drawn a little short of the street. */
export function nearestRoad(pts: Ring): { i: number; name: string; width: number; gap: number } | null {
  let b: { i: number; name: string; width: number; gap: number } | null = null;
  pts.forEach((a, i) => { const c = pts[(i + 1) % pts.length], m: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], u = unit(sub(c, a)); for (const g of segs) { if (!PUBLIC.has(g.r.k) || g.r.p || Math.abs(dot(unit(sub(g.b, g.a)), u)) < .7) continue; const gap = Math.max(0, ptSeg(m, g.a, g.b).d - g.r.w / 2); if (gap < 60 && (!b || gap < b.gap)) b = { i, name: g.r.n || 'an unnamed soi', width: rowOf(g.r), gap }; } });
  return b;
}
