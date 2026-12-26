import { expect, it } from 'vitest'; import { solve } from '../src/engine'; import { area } from '../src/engine/geom'; import { sample, seed } from './fuzz';
export function run(s: number) {
  it('every offered design passes, stays under 7:1 and sums exactly', () => {
    seed(s); let two = 0, big = 0; for (let k = 0; k < 75; k++) { const x = sample(), r = solve(x); if (r.error) continue; if (r.area > 900) { big++; if (r.designs.length > 1) two++; }
      for (const d of r.designs) { expect(d.checks.every(c => c.ok)).toBe(true); expect(d.far).toBeLessThanOrEqual(7); expect(d.buildings.flatMap(b => b.floors).reduce((t, f) => t + area(f.poly), 0)).toBeGreaterThan(0); { const fl = d.buildings.flatMap(b => b.floors), m = fl.reduce((t, f) => t + area(f.poly), 0); expect(Math.abs(m - d.gfa)).toBeLessThan(.06 * fl.length); expect(m).toBeLessThanOrEqual(7 * r.area); expect(fl.reduce((t, f) => t + f.area, 0)).toBeCloseTo(d.gfa, 3); expect(fl.every(f => Math.abs(f.area * 10 - Math.round(f.area * 10)) < 1e-6)).toBe(true); } for (const b of d.buildings) if (d.klass === 'low') { expect(b.height).toBeLessThan(23); expect(b.gfa).toBeLessThan(10000); } } }
    expect(two / big).toBeGreaterThan(.93);
  }, 60000);
}
