import { bounds, dot, ptSeg, ringArea, sub, unit, type Pt, type Ring } from './engine/geom';
import type { Edge } from './engine/rules'; import type { Street } from './engine';
export interface Road { k: string; n: string; t: string; w: number; m: number; b: number; p: number; l: number; o: number; c: number[] }
export interface SiteData { origin: Pt; zone: number[]; b: [number, number, number[]][]; roads: Road[]; water: { n: string; line: number; c: number[] }[]; green: number[][]; rail: { k: string; n: string; b: number; u: number; c: number[] }[]; plat: number[][]; st: [string, string, number, number][] }
export const pairs = (c: number[], k = 1): Ring => { const o: Ring = []; for (let i = 0; i < c.length; i += 2) o.push([c[i] * k, c[i + 1] * k]); return o; };
export const PUBLIC = new Set(['trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'living_street', 'secondary_link', 'primary_link', 'trunk_link', 'tertiary_link']);

/** Vibhavadi is mapped as parallel carriageways; the full road reserve measures about 60 m across them. */
export const rowOf = (r: Road) => r.n === 'Vibhavadi Rangsit Road' ? 60 : Math.max(3, r.w);
let streets: { r: Road; line: Ring; bb: readonly [number, number, number, number] }[] = [];
let segs: { a: Pt; b: Pt; r: Road }[] = [], canals: { a: Pt; b: Pt; n: string }[] = [];
export async function load(): Promise<SiteData> {
  let d: SiteData | null = null;
  for (let i = 0; i < 3 && !d; i++) try { const r = await fetch('/data/site.json', { signal: AbortSignal.timeout(15000 + i * 15000) }); if (r.ok) d = await r.json(); } catch { /* try again */ }
  if (!d) throw new Error('The map data did not load. Check the connection and try again.');
  return ingest(d);
}
/** Index roads and canals for lookups. */
export function ingest(d: SiteData): SiteData {
  segs = []; canals = []; streets = d.roads.filter(r => PUBLIC.has(r.k) && !r.b && !r.p).map(r => { const line = pairs(r.c); return { r, line, bb: bounds([line]) }; });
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
    return { edge: { kind: 'neighbour', width: 0, est: true }, hint: priv ? 'A service lane runs along this side. Mark it as a road only if it is public.' : undefined };
  });
}
/** Public roads around a plot. A width the user set for a road replaces the estimate if it is narrower. */
export function streetsNear(pts: Ring, edges: Edge[] = []): Street[] {
  const [a, b, c, d] = bounds([pts]); return streets.filter(s => s.bb[0] < c + 40 && s.bb[2] > a - 40 && s.bb[1] < d + 40 && s.bb[3] > b - 40).map(s => { const name = s.r.n || 'an unnamed soi', u = edges.find(e => e.kind === 'road' && e.est === false && e.name === (s.r.n || 'Unnamed soi')); return { name, line: s.line, w: u ? Math.min(u.width, s.r.w) : s.r.w }; });
}
/** Look again at what each side faces, keeping everything the user set. `from[i]` is the old side that new side i came from. */
export function redetect(pts: Ring, old: Edge[], from: (number | null)[]): Hit[] {
  const mine = new Map(old.filter(e => e.kind !== 'neighbour' && e.est === false && e.name).map(e => [e.kind + e.name, e.width]));
  return detect(pts).map((h, i) => { const o = from[i] === null || from[i] === undefined ? null : old[from[i]!]; if (o && (o.set || o.est === false)) return { ...h, edge: o }; const w = mine.get(h.edge.kind + h.edge.name); return w === undefined ? h : { ...h, edge: { ...h.edge, width: w, est: false } }; });
}

export const EXAMPLES: { name: string; note: string; pts: Ring }[] = [{"name":"Sutthisan Road","note":"Corner lot, irregular","pts":[[726.7,317.8],[728.5,354.6],[674.4,352],[606.1,348.2],[636.3,332.7],[667.5,315]]},{"name":"Vibhavadi Road","note":"Irregular lot, wide road","pts":[[866.9,315],[873.8,362.8],[847.3,360.6],[839.9,328.5],[848.2,321],[849.2,302.4],[839.9,296.8],[848.7,285.6],[860.9,283]]},{"name":"Phahon Yothin Soi 14","note":"Quiet soi","pts":[[93,-155.5],[40.9,-158.6],[46.4,-199.1],[93.5,-205.3]]},{"name":"Soi corner","note":"Two sois, L-shaped","pts":[[-18.1,-34.5],[-31.4,-34.1],[-31.4,-22.7],[-78.6,-23.2],[-78.6,-47.3],[-63.6,-52.7],[-18.3,-59.9]]}];
/** WGS84 to local metres. A straight-line fit to UTM 47N, good to a few centimetres across the zone. */
export const toLocal = (lat: number, lon: number): Pt => { const x = lon - 100.553, y = lat - 13.786; return [108125.448 * x + -715.195 * y + 0.053, 699.007 * x + 110629.413 * y + 0.457]; };
/** Local metres back to latitude and longitude. */
export const toWorld = ([X, Y]: Pt): [number, number] => { const a = 108125.448, b = -715.195, c = 699.007, d = 110629.413, x = X - .053, y = Y - .457, D = a * d - b * c; return [13.786 + (a * y - c * x) / D, 100.553 + (d * x - b * y) / D]; };
/** Closest public road to any side, for plots drawn a little short of the street. */
export function nearestRoad(pts: Ring): { i: number; name: string; width: number; gap: number } | null {
  let b: { i: number; name: string; width: number; gap: number } | null = null;
  pts.forEach((a, i) => { const c = pts[(i + 1) % pts.length], m: Pt = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2], u = unit(sub(c, a)); for (const g of segs) { if (!PUBLIC.has(g.r.k) || g.r.p || Math.abs(dot(unit(sub(g.b, g.a)), u)) < .7) continue; const gap = Math.max(0, ptSeg(m, g.a, g.b).d - g.r.w / 2); if (gap < 60 && (!b || gap < b.gap)) b = { i, name: g.r.n || 'an unnamed soi', width: rowOf(g.r), gap }; } });
  return b;
}
