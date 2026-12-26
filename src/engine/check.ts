// Independent checker. It never reuses the generator's setback regions: it measures the finished drawing.
import { type MPoly, type Pt, type Ring, inside, polySeg, perimeter, ringArea, sub, unit, dot, dist, diff, inter, area, offset, union } from './geom';
import { corridor, highAllowed, planeRoads, surface, type Input, type Site } from './envelope';
import { HIGH, RULES, USES, Y9, canalStrip, carsFor, roadSetback, sideSetback, unitsFor, type RuleId } from './rules';
import type { Design } from './designs';

export interface Check { id: RuleId; ok: boolean; need: string; got: string }
const E = 0.02, f = (v: number, d = 1) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }), m2 = (v: number) => f(v, 0) + ' m²';
const poly = (m: MPoly) => m.reduce((s, r) => s + ringArea(r), 0);

export function check(s: Site, inp: Input, d: Design): Check[] {
  const out: Check[] = [], n = s.pts.length, add = (id: RuleId, ok: boolean, need: string, got: string) => out.push({ id, ok, need, got });
  const edge = (i: number): [Pt, Pt] => [s.pts[i], s.pts[(i + 1) % n]];
  const fl = d.buildings.flatMap(b => b.floors), U = USES[inp.use];
  const measured = fl.reduce((t, x) => t + poly(x.poly), 0), gfa = measured;
  const foot = union(...fl.map(x => x.poly)), openA = s.area - poly(foot);
  const needOpen = Math.max(Y9.osr * gfa, U.openMin * s.area), byGfa = Y9.osr * gfa > U.openMin * s.area;

  add('inside', fl.every(x => x.poly.every(r => r.every(p => inside(p, s.plot) || edgeDist(p) < E))), 'all floors', 'all floors');
  if (inp.streets) { const on = area(inter(foot, union(...inp.streets.map(r => surface(r))))); add('street', on < 0.5, '0 m² on a road', `${f(on, 0)} m² on a road`); }
  add('far', gfa <= Y9.far * s.area + 0.5, `≤ ${m2(Y9.far * s.area)}`, `${m2(gfa)} (${f(gfa / s.area, 2)} : 1)`);
  add('open', openA >= needOpen - 0.5, `≥ ${m2(needOpen)} (${byGfa ? '4.5% of floor area' : U.openMin * 100 + '% of land'})`, m2(openA));
  const green = poly(diff(d.site.green, foot));
  add('planting', green >= Y9.plantingShare * needOpen - 0.5, `≥ ${m2(Y9.plantingShare * needOpen)}`, m2(green));

  const high = d.buildings.some(b => b.height >= HIGH.height || b.gfa >= HIGH.gfa);
  // distances, measured floor by floor
  const rs = { slack: Infinity, need: 0, got: 0 }, bd = { slack: Infinity, need: 0, got: 0 }, pl = { slack: Infinity, h: 0, lim: 0 }, cn = { slack: Infinity, need: 0, got: 0 };
  const pr = planeRoads(s);
  for (const x of fl) s.edges.forEach((e, i) => {
    const [a, b] = edge(i), g = polySeg(x.poly, a, b).d;
    if (e.kind === 'road') {
      const g2 = polySeg(x.poly, ...s.ext[i]).d, need = roadSetback(e.width); if (g2 - need < rs.slack) Object.assign(rs, { slack: g2 - need, need, got: g2 });
      if (pr.includes(i)) { const lim = 2 * (g2 + e.width); if (lim - x.z1 < pl.slack) Object.assign(pl, { slack: lim - x.z1, h: x.z1, lim }); }
    }
    if (e.kind === 'canal') { const need = canalStrip(e.width); if (g - need < cn.slack) Object.assign(cn, { slack: g - need, need, got: g }); }
    if (high || e.kind !== 'road') { const need = high ? HIGH.clear : sideSetback(x.z1); if (g - need < bd.slack) Object.assign(bd, { slack: g - need, need, got: g }); }
  });
  if (rs.need || rs.got) add('roadSetback', rs.slack >= -E, `≥ ${f(rs.need, 2)} m`, `${f(rs.got, 2)} m`);
  if (bd.slack < Infinity) add('boundary', bd.slack >= -E, `≥ ${f(bd.need)} m`, `${f(bd.got, 2)} m`);
  if (pl.slack < Infinity) add('plane', pl.slack >= -2 * E, `≤ ${f(pl.lim)} m at the tightest point`, `${f(pl.h)} m`);
  if (cn.slack < Infinity) add('canal', cn.slack >= -E, `≥ ${f(cn.need)} m`, `${f(cn.got, 2)} m`);
  if (s.splays.length) add('splay', s.splays.every(t => area(inter([ringArea(t) < 0 ? [...t].reverse() : t], foot)) < 0.05), 'corner clear', 'corner clear');

  const maxH = Math.max(...d.buildings.map(b => b.height)), maxG = Math.max(...d.buildings.map(b => b.gfa));
  if (high) {
    const need = gfa > HIGH.gfaBig ? HIGH.rowBig : HIGH.row;
    add('klass', highAllowed(s) && s.access.row >= need, `12 m side on a ≥ ${need} m road`, `${f(s.access.side)} m side on a ${f(s.access.row)} m road`);
    add('access', corridor(s, s.plot, foot, HIGH.access - 0.05, s.access.edges), '12 m wide to the building', '12 m strip fits');
    const ring = offset(foot, HIGH.laneW, true); add('lane', area(diff(ring, s.plot)) < 0.5, '6 m all around', '6 m all around');
  } else add('klass', true, '< 23 m and < 10,000 m² each', `${f(maxH)} m, ${m2(maxG)}: law not triggered`);

  let worst = { ok: true, share: Infinity, alt: false };
  d.buildings.forEach((b, bi) => {
    const m = union(...b.floors.map(x => x.poly)); let facing = 0, per = 0;
    for (const r of m) { if (ringArea(r) < 0) continue; per += perimeter(r); r.forEach((p, i) => facing += facingLen(p, r[(i + 1) % r.length])); }
    const share = facing / per; let ok = share > 1 / 8, alt = false;
    if (!ok) {
      const others = union(...d.buildings.filter((_, k) => k !== bi).flatMap(o => o.floors.map(x => x.poly)));
      const free = diff(diff(s.plot, others), m), need = b.floors.length > 3 ? 12 : 6; let front = 0; const strips: Ring[] = [];
      for (const r of m) if (ringArea(r) > 0) r.forEach((p, i) => { const q = r[(i + 1) % r.length], u = unit(sub(q, p)), o: Pt = [u[1], -u[0]]; if (dist(p, q) < 3) return; const st: Ring = [p, [p[0] + o[0] * need, p[1] + o[1] * need], [q[0] + o[0] * need, q[1] + o[1] * need], q]; if (area(diff([ringArea(st) < 0 ? [...st].reverse() : st], free)) < 0.3) { front += dist(p, q); strips.push(st); } });
      alt = ok = front >= per / 6 && corridor(s, free, union(strips.map(r => ringArea(r) < 0 ? [...r].reverse() : r)), 6, s.roads);
    }
    if (!ok || share < worst.share) worst = { ok: worst.ok && ok, share, alt };
  });
  add('frontage', worst.ok, worst.alt ? '12 m open in front + 6 m driveway' : '> 12.5% of the outline', worst.alt ? 'provided' : `${f(Math.min(1, worst.share) * 100)}% faces the road`);

  const st = s.station <= 500, sw = s.access.side >= 12 ? s.access.row : 0;
  if (inp.use === 'hotel') add('use', d.units <= 80 || sw >= 12 || st, d.units > 80 ? '12 m road or station within 500 m' : '≤ 80 rooms: no test', `${d.units} rooms, ${f(sw)} m road`);
  else if (inp.use === 'office') add('use', gfa <= 10000 || sw >= 16 || st, gfa > 10000 ? '16 m road or station within 500 m' : '≤ 10,000 m²: no test', `${m2(gfa)}, ${f(sw)} m road`);
  else add('use', true, 'condominium permitted', 'no size or road limit');

  let need = 0, got = 0, usable = 0;
  for (const b of d.buildings) { const pk = b.floors.reduce((t, x) => t + x.parking, 0), g = b.floors.reduce((t, x) => t + poly(x.poly), 0); usable += g - pk; need += carsFor(inp.use, g, b.height, g - pk, inp.unitSize); got += Math.floor(pk / 30 + 1e-6); }
  add('parking', got >= need && usable > 0 && d.units <= Math.max(0, unitsFor(inp.use, usable, inp.unitSize)), `≥ ${need} cars`, `${got} cars`);
  if (d.buildings.length > 1) { let g = Infinity; d.buildings.forEach((a, i) => d.buildings.slice(i + 1).forEach(b => { const A = union(...a.floors.map(x => x.poly)), B = union(...b.floors.map(x => x.poly)); for (const r of A) r.forEach((p, k) => g = Math.min(g, polySeg(B, p, r[(k + 1) % r.length]).d)); })); const nd = maxH > 15 ? 4 : 2; add('spacing', g >= nd - E, `≥ ${nd} m`, `${f(g)} m`); }
  add('sum', Math.abs(measured - d.gfa) < 0.06 * fl.length + 0.01 && fl.every(x => Math.abs(poly(x.poly) - x.area) < 0.1 && x.parking <= x.area + 0.1), m2(d.gfa) + ' reported', m2(measured) + ' measured');
  return out;

  function edgeDist(p: Pt) { return polySeg(s.plot, p, p).d; }
  /** Length of an outline segment that looks at a road edge within 20 m. */
  function facingLen(p: Pt, q: Pt): number {
    const u = unit(sub(q, p)), o: Pt = [u[1], -u[0]], L = dist(p, q); let best = 0;
    for (const i of s.roads) {
      const [a, b] = edge(i), v = unit(sub(b, a)), out: Pt = [v[1], -v[0]]; if (dot(o, out) < 0.7) continue;
      const k = Math.max(2, Math.ceil(L / 2)); let c = 0;
      for (let j = 0; j < k; j++) { const t = (j + .5) / k * L, x: Pt = [p[0] + u[0] * t, p[1] + u[1] * t]; if (polySeg([[a, b, b]], x, x).d <= 20) c++; }
      best = Math.max(best, c / k * L);
    }
    return best;
  }
}
export const RULE_ORDER: RuleId[] = Object.keys(RULES) as RuleId[];
