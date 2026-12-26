// Plots drawn along the real mapped roads, the way a person would: sloppily.
import { readFileSync } from 'fs'; import { describe, expect, it } from 'vitest';
import { onRoad, solve, trimToRoads } from '../src/engine'; import { area, band, inside, inter, ringArea, selfIntersects, union, type Pt, type Ring } from '../src/engine/geom';
import { detect, EXAMPLES, ingest, pairs, PUBLIC, redetect, streetsNear, type SiteData } from '../src/site'; import { mono } from './mono';
const site: SiteData = ingest(JSON.parse(readFileSync('public/data/site.json', 'utf8'))), zone = pairs(site.zone); let sd = 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
const roads = site.roads.filter(r => PUBLIC.has(r.k) && !r.b && !r.p && pairs(r.c).length > 1 && pairs(r.c).every(p => inside(p, [zone])));
function near(): Ring { const rd = roads[Math.floor(rnd() * roads.length)], c = pairs(rd.c), i = Math.floor(rnd() * (c.length - 1)), [a, b] = [c[i], c[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, u: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], g = rd.w / 2 - 1 + rnd() * 5, w = 15 + rnd() * 50, d = 20 + rnd() * 50, j = () => rnd() * 3 - 1.5; return ([[0, g], [w, g], [w, g + d], [0, g + d]] as Pt[]).map(([x, y]) => [a[0] + u[0] * (x + j()) - u[1] * (y + j()), a[1] + u[1] * (x + j()) + u[0] * (y + j())] as Pt); }
const run = (pts: Ring, use: 'condo' | 'hotel' = 'condo') => { const edges = detect(pts).map(h => h.edge), streets = streetsNear(pts, edges); return { r: solve({ pts, edges, use, unitSize: 30, streets }, zone), streets, edges }; };

it('no design ever stands on a public road, and trimming clears the plot', () => {
  let blocked = 0, ok = 0, fixed = 0; for (let k = 0; k < 260; k++) {
    const pts = near(); if (selfIntersects(pts)) continue; const { r, streets } = run(pts);
    if (r.road) { blocked++; expect(r.designs).toHaveLength(0); const t = trimToRoads(pts, streets); if (t && Math.abs(ringArea(t)) > 80) { fixed++; expect(selfIntersects(t)).toBe(false); expect(onRoad(t, streetsNear(t))).toBeUndefined(); } }
    for (const d of r.designs) { ok++; const foot = union(...d.buildings.flatMap(b => b.floors.map(f => f.poly))); for (const s of site.roads) if (PUBLIC.has(s.k) && !s.b && !s.p) { const l = pairs(s.c); if (l.every(p => Math.hypot(p[0] - pts[0][0], p[1] - pts[0][1]) > 900)) continue; expect(area(inter(foot, band(l, s.w / 2, true)))).toBeLessThan(.5); } expect(d.units).toBeGreaterThanOrEqual(4); }
  } expect(blocked).toBeGreaterThan(20); expect(fixed).toBeGreaterThan(15); expect(ok).toBeGreaterThan(60);
}, 60000);
describe('plots people see first', () => { for (const x of EXAMPLES) it(x.name, () => { const { r } = run(x.pts); expect(r.error).toBeUndefined(); expect(r.designs.length).toBeGreaterThanOrEqual(2); }); });
it('a width the user set survives a new look at the sides', () => {
  const p = EXAMPLES[0].pts, e = detect(p).map(h => h.edge), i = e.findIndex(x => x.kind === 'road'); e[i] = { ...e[i], width: 20, est: false }; const q = p.filter((_, j) => j !== 4), d = redetect(q, e, q.map((_, j) => j < 4 ? j : j + 1)); expect(d[i].edge.width).toBe(20);
  expect(redetect(p, e, p.map(() => null))[i].edge.width).toBe(20);
});
it('a better site almost never gives a smaller building', () => { const m = mono(90); expect(m.road.length + m.plot.length).toBeLessThanOrEqual(3); }, 60000);
it('a plot outside the zone is not offered a road trim', () => {
  const rd = site.roads.find(r => PUBLIC.has(r.k) && !r.b && !r.p && pairs(r.c).every(p => !inside(p, [zone])))!, [x, y] = pairs(rd.c)[0], pts: Ring = [[x - 20, y - 20], [x + 20, y - 20], [x + 20, y + 20], [x - 20, y + 20]];
  expect(onRoad(pts, streetsNear(pts))).toBeDefined(); const { r } = run(pts); expect(r.error).toMatch(/outside zone/); expect(r.road).toBeUndefined();
});
