import { describe, expect, it } from 'vitest';
import { invalid, prepareForTest as prepare, solve, ruleCut, type Input } from '../src/engine';
import { region } from '../src/engine/envelope'; import { area, inter, polySeg, type Ring } from '../src/engine/geom';
import { carsFor, roadSetback, type Edge } from '../src/engine/rules'; import { check } from '../src/engine/check'; 
const N: Edge = { kind: 'neighbour', width: 0 }, R = (w: number): Edge => ({ kind: 'road', width: w });
const rect = (w: number, d: number): Ring => [[0, 0], [w, 0], [w, d], [0, d]];
const inp = (pts: Ring, row: number, use: Input['use'] = 'condo', unitSize = 35): Input => ({ pts, edges: pts.map((_, i) => i ? N : R(row)), use, unitSize });

describe('rules by hand', () => {
  it('road setback, BB44 cl.50', () => { expect([4, 6, 8, 10, 16, 20, 24].map(roadSetback)).toEqual([4, 3, 2, 1, 1.6, 2, 2]); });
  it('low-rise region: 40 x 50 on a 6 m soi', () => {
    const s = prepare(inp(rect(40, 50), 6));
    expect(area(region(s, 9, 'low'))).toBeCloseTo(36 * 45, -1);       // 2 m sides, 3 m front, 2 m back
    expect(area(region(s, 12, 'low'))).toBeCloseTo(34 * 44, -1);      // 3 m sides
    expect(area(region(s, 22, 'low'))).toBeCloseTo(34 * (47 - 5), -1); // plane: 22/2 - 6 = 5 m from the road edge
  });
  it('high-rise region: 6 m everywhere, then the plane', () => {
    const s = prepare(inp(rect(60, 80), 16)); expect(area(region(s, 30, 'high'))).toBeCloseTo(48 * 68, -1); expect(area(region(s, 60, 'high'))).toBeCloseTo(48 * (74 - 14), -1);
  });
  it('concave plot keeps its distance at the inner corner', () => {
    const L: Ring = [[0, 0], [60, 0], [60, 30], [30, 30], [30, 60], [0, 60]], s = prepare(inp(L, 12)), r = region(s, 25, 'high');
    for (let i = 1; i < 6; i++) expect(polySeg(r, L[i], L[(i + 1) % 6]).d).toBeGreaterThanOrEqual(5.999);
    expect(polySeg(r, [30, 30], [30, 30]).d).toBeLessThan(6.05);
  });
  it('parking, BB44 cl.83-85', () => {
    expect(carsFor('hotel', 1500, 12, 1200, 30)).toBe(10);      // 26 rooms: flat 10
    expect(carsFor('hotel', 1900, 12, 9230, 60)).toBe(24);      // 99-100 rooms: 10 + 70/5
    expect(carsFor('condo', 12001, 40, 9000, 35)).toBe(101);    // 1 per 120 m2, rounded up
    expect(carsFor('condo', 1900, 12, 1600, 80)).toBe(15);      // units of 60 m2+ need one each
    expect(carsFor('office', 6000, 20, 4500, 0)).toBe(75);
  });
  it('winding direction does not matter', () => {
    const a = inp(rect(40, 50), 12), n = 4, p = [...a.pts].reverse(), e = p.map((_, i) => a.edges[(2 * n - 2 - i) % n]);
    expect(solve({ ...a, pts: p, edges: e }).designs.map(d => Math.round(d.gfa / 20))).toEqual(solve(a).designs.map(d => Math.round(d.gfa / 20)));
  });
  it('wider road never shrinks the allowed space', () => { let last = 0; for (const w of [10, 12, 16, 20, 30, 40]) { const v = solve(inp(rect(50, 60), w)).env.high.volume; expect(v).toBeGreaterThanOrEqual(last - 1); last = v; } });
  it('road under 10 m: no tower; 10 m: tower', () => { expect(solve(inp(rect(50, 60), 9.5)).designs.every(d => d.klass === 'low')).toBe(true); expect(solve(inp(rect(50, 60), 10)).designs.some(d => d.klass === 'high')).toBe(true); });
  it('no more than 30,000 m2 below an 18 m road', () => { for (const d of solve(inp(rect(80, 100), 17)).designs) if (d.klass === 'high') expect(d.gfa).toBeLessThanOrEqual(30000); expect(Math.max(...solve(inp(rect(80, 100), 18)).designs.map(d => d.gfa))).toBeGreaterThan(50000); });
  it('office over 10,000 m2 needs a 16 m road', () => { expect(Math.max(...solve(inp(rect(50, 80), 12, 'office')).designs.filter(d => d.klass === 'high').map(d => d.gfa))).toBeLessThanOrEqual(10000); expect(Math.max(...solve(inp(rect(50, 80), 16, 'office')).designs.map(d => d.gfa))).toBeGreaterThan(20000); });
  it('height plane cut has the volume of the wedge', () => { // 40 wide, 6 m soi, low: from z=18 the plane passes the 3 m setback
    const c = ruleCut(inp(rect(40, 50), 6), 'low', 'plane'), exact = 34 * (22.95 - 18) ** 2 / 4; expect(c.volume).toBeGreaterThan(exact * .8); expect(c.volume).toBeLessThan(exact * 1.5);
  });
});
it('flag plot: driveway follows the neck and is not counted as planting', () => {
  const p: Ring = [[0, 0], [6, 0], [6, 30], [40, 30], [40, 70], [-4, 70], [-4, 30], [0, 30]], r = solve({ pts: p, edges: p.map((_, i) => i ? N : R(8)), use: 'condo', unitSize: 35 }); expect(r.designs.length).toBeGreaterThan(0);
  for (const d of r.designs) expect(area(inter(d.site.hard, [[[0, 0], [6, 0], [6, 30], [0, 30]]]))).toBeGreaterThan(130);
});
describe('bad input', () => {
  it('is refused with a reason', () => {
    expect(invalid([[0, 0], [50, 50], [50, 0], [0, 50]])).toMatch(/crosses/); expect(invalid([[0, 0], [5, 0], [5, 5]])).toMatch(/smallest/); expect(invalid([[0, 0], [500, 0], [500, 500], [0, 500]])).toMatch(/60,000/);
    expect(invalid(rect(50, 50), rect(30, 100))).toMatch(/40%/); expect(invalid([[NaN, 0], [5, 0], [5, 5]])).toBeTruthy();
  });
  it('landlocked plot gives no design', () => { const r = solve({ ...inp(rect(40, 50), 6), edges: [N, N, N, N] }); expect(r.designs).toHaveLength(0); expect(r.rejected[0].why).toMatch(/public road/); });
});
describe('checker catches broken designs', () => {
  const i = inp(rect(60, 80), 20), s = prepare(i), base = () => structuredClone(solve(i).designs[0]);
  const fails = (f: (d: ReturnType<typeof base>) => void) => { const d = base(); f(d); return check(s, i, d).filter(c => !c.ok).map(c => c.id); };
  const mv = (d: ReturnType<typeof base>, dx: number, dy: number) => d.buildings.forEach(b => b.floors.forEach(f => f.poly = f.poly.map(r => r.map(([x, y]) => [x + dx, y + dy] as [number, number]))));
  it('passes untouched', () => expect(fails(() => { })).toEqual([]));
  it('moved sideways', () => expect(fails(d => mv(d, 3, 0))).toContain('boundary'));
  it('moved off the plot', () => expect(fails(d => mv(d, 40, 0))).toContain('inside'));
  it('ten more floors', () => { const f = fails(d => { const l = d.buildings[0].floors, t = l[l.length - 1]; for (let k = 1; k < 11; k++) l.push({ ...t, z0: t.z0 + 3.1 * k, z1: t.z1 + 3.1 * k }); }); expect(f).toContain('far'); expect(f).toContain('sum'); });
  it('raised far too high', () => expect(fails(d => d.buildings[0].floors.forEach(f => { f.z0 += 150; f.z1 += 150; }))).toContain('plane'));
  it('parking removed', () => expect(fails(d => d.buildings[0].floors.forEach(f => f.parking = 0))).toContain('parking'));
  it('garden paved', () => expect(fails(d => d.site.green = [])).toContain('planting'));
  it('a floor area misreported', () => expect(fails(d => d.buildings[0].floors[2].area += 50)).toContain('sum'));
});
