// The checker only asks for enough parking. These ask that there is not too much, and hand-check one office.
import { expect, it } from 'vitest'; import { solve, type Input } from '../src/engine'; import { rai, type Ring } from '../src/engine/geom'; import { carsFor } from '../src/engine/rules';
const plot = (w: number, d: number, row: number, use: Input['use'], unitSize: number): Input => { const pts: Ring = [[0, 0], [w, 0], [w, d], [0, d]]; return { pts, edges: pts.map((_, i) => i ? { kind: 'neighbour', width: 0 } : { kind: 'road', width: row }), use, unitSize }; };
it('one car fewer would break the parking rule, in every building', () => {
  let n = 0; for (const [use, size] of [['office', 100], ['hotel', 28], ['condo', 35], ['condo', 80], ['condo', 120]] as [Input['use'], number][]) for (const [w, d, row] of [[50, 60, 16], [30, 40, 8], [22, 30, 6], [80, 90, 20]])
    for (const x of solve(plot(w, d, row, use, size)).designs) for (const b of x.buildings) { n++; const need = (c: number) => carsFor(use, b.gfa, b.height, b.gfa - c * 30, size); expect(need(b.cars)).toBeLessThanOrEqual(b.cars); if (b.cars) expect(need(b.cars - 1)).toBeGreaterThan(b.cars - 1); }
  expect(n).toBeGreaterThan(40);
});
it('office parking takes a third of the building, not half', () => { // u + (u / 60) x 30 = gfa, so u = 2/3 gfa
  const ds = solve(plot(50, 60, 16, 'office', 100)).designs; expect(ds.length).toBeGreaterThan(2); for (const d of ds) if (d.gfa > 2000) expect(d.parking / d.gfa).toBeCloseTo(1 / 3, 1);
});
it('rai carries over', () => { expect(rai(399)).toBe('0-1-0 rai'); expect(rai(1599)).toBe('1-0-0 rai'); expect(rai(3339)).toBe('2-0-35 rai'); expect(rai(390)).toBe('0-0-98 rai'); });
