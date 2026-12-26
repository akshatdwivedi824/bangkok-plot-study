import { area, band, diff, dist, inter, open, parts, ptSeg, ringArea, selfIntersects, union, type MPoly, type Pt, type Ring } from './geom';
import { SLACK, highAllowed, prepare, region, slices, surface, type Input, type Street, type Site, type Slice } from './envelope';
import { design, type Design, type Rejected } from './designs';
import { HIGH, USES, Y9, type Klass, type RuleId } from './rules';
export { prepare as prepareForTest } from './envelope';
export type { Street, Input, Site, Slice, Design, Rejected };

export interface Envelope { slices: Slice[]; top: number; volume: number; farLevel: number | null }
export interface Result { error?: string; road?: { name: string; area: number; through: boolean }; warnings: string[]; area: number; frontage: number; row: number; station: number; high: boolean; maxGfa: number; env: Record<Klass, Envelope>; designs: Design[]; rejected: Rejected[]; ms: number }

/** Reasons a drawing cannot be used at all. */
export function invalid(pts: Ring, zone?: Ring): string | null {
  if (pts.length < 3) return 'Draw at least three corners.';
  if (pts.some(p => !p.every(Number.isFinite))) return 'A corner has no valid position.';
  if (selfIntersects(pts)) return 'The outline crosses itself. Move a corner so that no sides cross.';
  if (pts.some((p, i) => dist(p, pts[(i + 1) % pts.length]) < .3)) return 'Two corners sit on top of each other.';
  const a = Math.abs(ringArea(pts)); if (a < 80) return `The plot is only ${a.toFixed(0)} m². The smallest we test is 80 m².`;
  if (a > 60000) return 'The plot is over 60,000 m². Split it into phases.';
  if (zone) { const c = ringArea(pts) < 0 ? [...pts].reverse() : pts, z = ringArea(zone) < 0 ? [...zone].reverse() : zone, inA = area(inter([c], [z])); if (inA < a * .995) return inA < 1 ? 'This plot is outside zone Y.9-10. The rules here do not apply to it.' : `${((1 - inA / a) * 100).toFixed(0)}% of the plot lies outside zone Y.9-10, where other rules apply.`; }
  return null;
}
const coverMax = (s: Site, inp: Input) => s.area * (1 - Math.max(USES[inp.use].openMin, 0));

export function envelope(s: Site, inp: Input, k: Klass, step = 2): Envelope {
  const sl = slices(s, k, step); let v = 0, g = 0, far: number | null = null; const f = USES[inp.use].f2f, cov = coverMax(s, inp), cap = Y9.far * s.area;
  for (const x of sl) { v += x.area * (x.z1 - x.z0); const r = Math.min(x.area, cov) / f, d = x.z1 - x.z0; if (far === null && g + r * d >= cap) far = x.z0 + (cap - g) / r; g += r * d; }
  return { slices: sl, top: sl.at(-1)?.z1 ?? 0, volume: v, farLevel: far };
}
/** Land drawn on top of a mapped public road, beyond what map error explains. */
export function onRoad(pts: Ring, streets: Street[] = []): Result['road'] {
  const p: MPoly = [ringArea(pts) < 0 ? [...pts].reverse() : pts]; let a = 0, name = '', most = 0, through = false;
  for (const s of streets) { const x = area(inter(surface(s, Math.min(SLACK, s.w / 4)), p)); if (x < 1) continue; const full = area(inter(surface(s), p)); a += full; if (full > most) { most = full; name = s.name; } if (area(inter(band(s.line, .2, true), p)) > .8) through = true; }
  return a > 0 ? { name, area: a, through } : undefined;
}
/** Cut the plot back to the road edge. If a road splits it, the larger side stays. */
export function trimToRoads(pts: Ring, streets: Street[]): Ring | null {
  const p: MPoly = [ringArea(pts) < 0 ? [...pts].reverse() : pts], near = streets.filter(s => area(inter(surface(s), p)) > .05); if (!near.length) return pts;
  const big = parts(open(diff(p, union(...near.map(s => surface({ ...s, w: s.w + .04 })))), 1.5)).sort((a, b) => area(b) - area(a))[0]?.[0]; if (!big) return null;
  let r = big.map(q => q.map(v => Math.round(v * 100) / 100) as Pt);
  for (let ch = true; ch && r.length > 3;) { ch = false; for (let i = 0; i < r.length && r.length > 3; i++) { const a = r[(i - 1 + r.length) % r.length], b = r[(i + 1) % r.length]; if (dist(a, r[i]) < .4 || ptSeg(r[i], a, b).d < .12) { r = r.filter((_, j) => j !== i); ch = true; break; } } }
  return onRoad(r, streets) || selfIntersects(r) ? null : r; // null: the road lies inside the plot, so no single cut clears it
}
export function solve(inp: Input, zone?: Ring): Result {
  const t = performance.now(), wrong = invalid(inp.pts, zone), road = wrong ? undefined : onRoad(inp.pts, inp.streets), bad = wrong ?? (road ? (road.through ? `${road.name[0].toUpperCase() + road.name.slice(1)} runs through this plot.` : `${Math.round(road.area)} m² of this plot lies on ${road.name}.`) + ' A public road cannot be built over, so there is nothing to study until the outline is clear of it.' : null), none: Envelope = { slices: [], top: 0, volume: 0, farLevel: null };
  if (bad) return { error: bad, road, warnings: [], area: Math.abs(ringArea(inp.pts)), frontage: 0, row: 0, station: Infinity, high: false, maxGfa: 0, env: { low: none, high: none }, designs: [], rejected: [], ms: 0 };
  const s = prepare(inp), high = highAllowed(s), { designs, rejected } = design(s, inp), warnings: string[] = [];
  const low = envelope(s, inp, 'low'), hi = high ? envelope(s, inp, 'high') : none;
  if (!s.roads.length) warnings.push('No side is marked as a public road. Click a side to mark it.');
  return { warnings, area: s.area, frontage: s.access.side, row: s.access.row, station: s.station, high, maxGfa: Y9.far * s.area, env: { low, high: hi }, designs, rejected, ms: performance.now() - t };
}
/** What one rule takes away: envelope without the rule, minus the envelope with it. */
export function ruleCut(inp: Input, k: Klass, rule: RuleId): { slices: Slice[]; volume: number } {
  const s = prepare(inp), top = k === 'low' ? HIGH.height : 90, all = slices(s, k, 1.5, rule, top); let v = 0; const out: Slice[] = [];
  for (const x of all) for (let z = x.z0; z < x.z1 - 1e-6;) { const z1 = Math.min(x.z1, z + 1.5), r = region(s, z1, k), c: MPoly = r.length ? diff(x.poly, r) : x.poly, a = area(c); if (a > .05) { v += a * (z1 - z); out.push({ z0: z, z1, poly: c, area: a }); } z = z1; }
  return { slices: out, volume: v };
}
