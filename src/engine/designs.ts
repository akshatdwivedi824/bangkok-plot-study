import { type MPoly, type Pt, area, band, bounds, box, diff, inside, ptSeg, halfPlane, inter, longestRun, offset, open, parts, polySeg, rot, sub, union, unit, unrot, dot } from './geom';
import { edgeLen, highAllowed, region, type Input, type Site } from './envelope';
import { HIGH, PARK, USES, Y9, carsFor, unitsFor, type Klass, type RuleId } from './rules';
import { check, type Check } from './check';

export interface Floor { z0: number; z1: number; poly: MPoly; area: number; parking: number; label: string }
export interface Building { floors: Floor[]; height: number; gfa: number; cars: number }
export interface Design {
  id: string; name: string; blurb: string; klass: Klass; buildings: Building[]; gfa: number; far: number; height: number; floors: number;
  usable: number; parking: number; cars: number; units: number; coverage: number;
  site: { foot: MPoly; hard: MPoly; green: MPoly; lane: MPoly }; limit: { rule: RuleId; why: string }; checks: Check[]; ok: boolean;
}
export interface Rejected { name: string; why: string }
const LOW_TOP = HIGH.height - 0.08, LOW_GFA = HIGH.gfa - 20;

const mk = (z0: number, z1: number, poly: MPoly): Floor => ({ z0, z1, poly, area: Math.round(area(poly) * 10) / 10, parking: 0, label: '' }); // to 0.1 m², so every total is the sum of what is shown
/** Shorten a floor along its longer side until it holds `target` m². */
function shave(s: Site, p: MPoly, target: number): MPoly {
  const u: Pt = [s.mainDir[1], -s.mainDir[0]], ext = (d: Pt) => { const v = p.flat().map(q => dot(q, d)); return [Math.min(...v), Math.max(...v)] as const; }, a = ext(s.mainDir), b = ext(u), d = a[1] - a[0] > b[1] - b[0] ? s.mainDir : u;
  let [lo, hi] = d === u ? b : a; for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (area(inter(p, halfPlane(d, m))) > target) hi = m; else lo = m; } return open(inter(p, halfPlane(d, lo)), 5);
}

/** Fill parking from the ground up. More parking means less usable floor, so iterate to a fixed point. */
function park(inp: Input, floors: Floor[], podium = 0): Building {
  const gfa = floors.reduce((s, f) => s + f.area, 0), height = floors.length ? floors[floors.length - 1].z1 : 0; let cars = 0;
  for (let i = 0; i < 60; i++) { const c = carsFor(inp.use, gfa, height, Math.max(0, gfa - cars * PARK.m2PerCar), inp.unitSize); if (c === cars) break; cars = c > cars ? c : cars; if (c < cars) break; }
  let left = cars * PARK.m2PerCar;
  floors.forEach((f, i) => {
    f.parking = Math.min(left, i === 0 && podium > 1 ? f.area * .7 : f.area); left -= f.parking;
    const share = f.parking / f.area; f.label = share > .98 ? 'Parking' : share > .02 ? (i === 0 ? 'Lobby + parking' : 'Parking + ' + useName(inp)) : i === 0 ? 'Lobby + ' + useName(inp) : useName(inp);
  });
  return { floors, height, gfa, cars };
}
const useName = (i: Input) => ({ condo: 'residential', hotel: 'hotel', office: 'office' })[i.use];

/** Closest point of the building to a road edge, and a 6 m driveway between them. */
function gate(s: Site, foot: MPoly): MPoly {
  let b = { d: Infinity, p: [0, 0] as Pt, q: [0, 0] as Pt };
  const list = s.access.edges.length ? s.access.edges : s.roads;
  for (const i of list) { const k = polySeg(foot, s.pts[i], s.pts[(i + 1) % s.pts.length]); if (k.d < b.d) b = k; }
  if (!(b.d > 0.05 && b.d < Infinity)) return []; const st = band([b.p, b.q], 3, true);
  if (b.d < 8 || area(diff(st, s.plot)) < Math.min(6, area(st) * .1)) return inter(st, s.plot);
  const r = route(s, foot, list); return r ? inter(offset(union(...r.slice(1).map((q, i) => band([r[i], q], 3))), 0), s.plot) : inter(st, s.plot);
}
/** Driveway around a bend: shortest grid path from the road to the building, 3 m clear of the boundary. */
function route(s: Site, foot: MPoly, edges: number[]): Pt[] | null {
  const G = Math.max(.7, Math.sqrt(s.area / 14000)), core = offset(s.plot, -2.6); if (!core.length) return null; const [x0, y0, x1, y1] = bounds(s.plot), W = Math.ceil((x1 - x0) / G) + 1, H = Math.ceil((y1 - y0) / G) + 1, at = (k: number): Pt => [x0 + (k % W) * G, y0 + Math.floor(k / W) * G];
  if (W * H > 90000) return null; const prev = new Int32Array(W * H).fill(-2), q: number[] = [];
  for (let k = 0; k < W * H; k++) { const p = at(k); if (inside(p, core) && edges.some(i => ptSeg(p, s.pts[i], s.pts[(i + 1) % s.pts.length]).d < 4.8)) { prev[k] = -1; q.push(k); } }
  for (let h = 0; h < q.length; h++) { const k = q[h], p = at(k);
    if (polySeg(foot, p, p).d < 3.4) { const out: Pt[] = [p]; let c = k; while (prev[c] >= 0) { c = prev[c]; out.push(at(c)); } let e: Pt = p, bd = Infinity; const l = out[out.length - 1]; for (const i of edges) { const z = ptSeg(l, s.pts[i], s.pts[(i + 1) % s.pts.length]); if (z.d < bd) { bd = z.d; e = z.q; } } out.push(e); return pull(out, core); }
    const x = k % W; for (const n of [k - W, k + W, x ? k - 1 : -1, x < W - 1 ? k + 1 : -1]) if (n >= 0 && n < W * H && prev[n] === -2 && inside(at(n), core)) { prev[n] = k; q.push(n); } }
  return null;
}
/** Straighten a grid path wherever the direct line stays inside. */
function pull(p: Pt[], m: MPoly): Pt[] { const out = [p[0]]; let i = 0; while (i < p.length - 1) { let j = p.length - 1; for (; j > i + 1; j--) { const a = p[i], b = p[j], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])); let ok = true; for (let k = 1; k < n && ok; k++) ok = inside([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], m) || (j === p.length - 1 && k > n - 5); if (ok) break; } out.push(p[j]); i = j; } return out; }
function sitePlan(s: Site, foot: MPoly, k: Klass) {
  const lane = k === 'high' ? inter(offset(foot, HIGH.laneW, true), s.plot) : [], apron = k === 'high' ? lane : inter(offset(foot, 1.2), s.plot);
  const hard = diff(union(apron, gate(s, foot)), foot);
  return { foot, hard, green: diff(diff(s.plot, foot), hard), lane: k === 'high' ? diff(lane, foot) : [] };
}
const needOpen = (s: Site, inp: Input, gfa: number) => Math.max(Y9.osr * gfa, USES[inp.use].openMin * s.area);
function siteOK(s: Site, inp: Input, foot: MPoly, k: Klass, gfa: number) {
  if (!foot.length) return false; const need = needOpen(s, inp, gfa) + 1; if (s.area - area(foot) < need) return false;
  return area(sitePlan(s, foot, k).green) >= need * Y9.plantingShare;
}
/** Quick estimate of BB44 cl.53: more than 1/8 of the outline faces the road within 20 m. The checker measures it properly. */
function faces(s: Site, foot: MPoly): boolean {
  let P = 0, F = 0, n = s.pts.length;
  for (const r of foot) if (area([r]) > 0) r.forEach((p, i) => { const q = r[(i + 1) % r.length], L = Math.hypot(q[0] - p[0], q[1] - p[1]), u = unit(sub(q, p)); P += L;
    F += L * Math.max(0, ...s.roads.map(e => { const a = s.pts[e], b = s.pts[(e + 1) % n], v = unit(sub(b, a)); if (dot(u, v) < .72) return 0; let c = 0; for (const t of [.1, .3, .5, .7, .9]) if (ptSeg([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t], a, b).d < 19.9) c++; return c / 5; })); });
  return F > P / 8 * 1.015;
}
/** Faces the road, or stands 12 m or more back so that the forecourt route of cl.52(6) applies. */
const fronts = (s: Site, q: MPoly) => faces(s, q) || s.roads.every(i => polySeg(q, s.pts[i], s.pts[(i + 1) % s.pts.length]).d > 12.02);
/** Pull the back of the building in, making a garden, until open space and planting pass. */
function trimRear(s: Site, inp: Input, r: MPoly, k: Klass, gfa: (f: MPoly) => number, minW: number, clean: (m: MPoly) => MPoly = m => m, front = true): MPoly {
  const t = (f: MPoly) => siteOK(s, inp, f, k, gfa(f)) && (!front || parts(f).every(q => fronts(s, q))); let best: MPoly = [];
  const f0 = clean(open(r, minW)); if (t(f0)) return f0;
  const dirs: Pt[] = [s.mainDir, [s.mainDir[1], -s.mainDir[0]], [-s.mainDir[1], s.mainDir[0]]];
  for (const d of dirs) {
    const ps = r.flat().map(p => dot(p, d)); let lo = Math.min(...ps), hi = Math.max(...ps); let got: MPoly = [];
    for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2, f = clean(open(inter(r, halfPlane(d, m)), minW)); if (t(f)) { got = f; lo = m; } else hi = m; }
    if (area(got) > area(best) * 1.08) best = got;
  }
  return best.length || !front ? best : trimRear(s, inp, r, k, gfa, minW, clean, false);
}
const useCap = (s: Site, inp: Input) => {
  const st = s.station <= 500, w = s.access.side >= 12 ? s.access.row : 0;
  return { gfa: inp.use === 'office' && !st && w < 16 ? 9995 : Infinity, rooms: inp.use === 'hotel' && !st && w < 12 ? 80 : Infinity };
};
/** Longest walls first: the directions a building would naturally line up with. */
function angles(s: Site): Pt[] {
  const m: Pt = [s.mainDir[1], -s.mainDir[0]], out = [m];
  for (const i of [...s.edges.keys()].sort((a, b) => edgeLen(s, b) - edgeLen(s, a))) { const u = unit(sub(s.pts[(i + 1) % s.pts.length], s.pts[i])); if (out.every(o => Math.abs(dot(o, u)) < .985 && Math.abs(dot(o, u)) > .17)) out.push(u); if (out.length > 2) break; }
  return out;
}
interface Rect { u: Pt; x0: number; x1: number; y0: number; y1: number }
const rectPoly = (r: Rect): MPoly => unrot([box(r.x0, r.y0, r.x1, r.y1)], r.u);
/** Best rectangle of the given widths inside m. Prefers area, then closeness to the road. */
function bestRect(s: Site, m: MPoly, widths: number[], maxL: number, us: Pt[]): Rect | null {
  let best: Rect | null = null, score = 0;
  for (const u0 of us) for (const u of [u0, [-u0[1], u0[0]] as Pt]) {
    const R = rot(m, u), [, y0, , y1] = bounds(R), d = rot([[s.mainDir]], u)[0][0];
    const fit = y1 - y0 - .02; for (const w of fit > Math.min(...widths) && fit < Math.max(...widths) ? [...widths, fit] : widths) { const st = Math.max(1.5, (y1 - y0 - w) / 14), n = Math.floor((y1 - y0 - w) / st); for (let i = 0; i <= n; i++) {
      const y = i === n ? y1 - w : y0 + i * st, run = longestRun(R, y + .001, y + w - .001); if (!run) continue;
      let [a, b] = run; if (b - a > maxL) { if (d[0] > .2) b = a + maxL; else if (d[0] < -.2) a = b - maxL; else { const c = (a + b) / 2; a = c - maxL / 2; b = c + maxL / 2; } }
      const A = (b - a) * w, near = ((a + b) / 2 * d[0] + (y + w / 2) * d[1]), sc = A - near * .4 + 1e5; if (A > 60 && b - a > 8 && sc > score) { score = sc; best = { u, x0: a + .002, x1: b - .002, y0: y + .002, y1: y + w - .002 }; }
    } }
  }
  return best;
}

function finish(s: Site, inp: Input, id: string, name: string, blurb: string, k: Klass, blds: Building[], limit: Design['limit']): Design {
  const foot = union(...blds.flatMap(b => b.floors.map(f => f.poly))), gfa = blds.reduce((t, b) => t + b.gfa, 0), cars = blds.reduce((t, b) => t + b.cars, 0), parking = blds.reduce((t, b) => t + b.floors.reduce((q, f) => q + f.parking, 0), 0), usable = gfa - parking;
  const d: Design = { id, name, blurb, klass: k, buildings: blds, gfa, far: gfa / s.area, height: Math.max(0, ...blds.map(b => b.height)), floors: Math.max(0, ...blds.map(b => b.floors.length)), usable, parking, cars, units: unitsFor(inp.use, usable, inp.unitSize), coverage: area(foot) / s.area, site: sitePlan(s, foot, k), limit, checks: [], ok: false };
  d.checks = blds.length ? check(s, inp, d) : []; d.ok = d.checks.length > 0 && d.checks.every(c => c.ok); return d;
}
/** Remove floors from the top until the use limits are met. */
function capUse(s: Site, inp: Input, blds: Floor[][]): { b: Building[]; hit: boolean } {
  const cap = useCap(s, inp); let hit = false;
  const cut: { i: number; f: Floor }[] = [];
  for (;;) {
    const b = blds.filter(f => f.length).map(f => park(inp, f)), g = b.reduce((t, x) => t + x.gfa, 0), u = unitsFor(inp.use, g - b.reduce((t, x) => t + x.floors.reduce((q, f) => q + f.parking, 0), 0), inp.unitSize);
    if (!b.length || (g <= cap.gfa && u <= cap.rooms)) {
      const last = cut[cut.length - 1]; if (!last) return { b, hit };
      const fits = (x: Building[]) => x.reduce((t, q) => t + q.gfa, 0) <= cap.gfa && unitsFor(inp.use, x.reduce((t, q) => t + q.gfa - q.floors.reduce((v, f) => v + f.parking, 0), 0), inp.unitSize) <= cap.rooms;
      let best = b, lo = .25, hi = 1; for (let k = 0; k < 7; k++) { const m = (lo + hi) / 2, p = shave(s, last.f.poly, last.f.area * m), t = blds.map((f, i) => i === last.i && area(p) > 45 ? [...f, mk(last.f.z0, last.f.z1, p)] : f).filter(f => f.length).map(f => park(inp, f.map(q => ({ ...q })))); if (fits(t)) { lo = m; if (sumG(t) > sumG(best)) best = t; } else hi = m; }
      return { b: best, hit };
    }
    hit = true; const i = blds.reduce((a, c, j) => c.length > blds[a].length ? j : a, 0); cut.push({ i, f: blds[i].pop()! });
  }
}
const lowLevels = (inp: Input) => { const U = USES[inp.use], z = [0, U.groundLow]; while (z[z.length - 1] + U.f2fLow <= LOW_TOP) z.push(z[z.length - 1] + U.f2fLow); return z; };
const minWidth = (s: Site) => s.area < 500 ? 5 : s.area < 1200 ? 8 : 10;

function lowStack(s: Site, inp: Input, foot: MPoly, minW: number): { f: Floor[]; why: Design['limit'] } {
  const z = lowLevels(inp), f: Floor[] = []; let gfa = 0, why: Design['limit'] = { rule: 'klass', why: 'Stops just under 23 m, where the high-rise law starts.' };
  for (let i = 0; i + 1 < z.length; i++) {
    const r = region(s, z[i + 1], 'low'), p = area(diff(foot, r)) < 1e-4 ? foot : open(inter(f.length ? f[f.length - 1].poly : foot, r), Math.min(minW, 7)), a = area(p);
    if (a < 45 || (f.length && a < .3 * f[0].area)) { why = { rule: 'plane', why: 'The road is narrow, so the height plane stops the upper floors.' }; break; }
    if (gfa + a > LOW_GFA) { const p2 = shave(s, p, LOW_GFA - gfa); if (area(p2) > Math.max(60, .25 * a)) f.push(mk(z[i], z[i + 1], p2)); why = { rule: 'klass', why: 'Stops at 10,000 m² in one building, where the high-rise law starts.' }; break; }
    f.push(mk(z[i], z[i + 1], p)); gfa += a;
  }
  return { f, why };
}
const court = (inp: Input, m: MPoly): MPoly => { const h = open(offset(m, -USES[inp.use].depth), 7); return area(h) > 70 ? diff(m, h) : m; };
/** For plots reached by a narrow strip: keep 12 m open on the side facing the way in. */
function forecourt(s: Site, r: MPoly): MPoly {
  const n = s.pts.length, a = s.access.edges[0]; if (a === undefined) return r; const o: Pt = [-s.mainDir[0], -s.mainDir[1]], c = s.pts[a];
  const cut = s.edges.flatMap((e, i) => { const u = unit(sub(s.pts[(i + 1) % n], s.pts[i])); return e.kind !== 'road' && dot([u[1], -u[0]], o) > .5 && dot(sub(s.pts[i], c), s.mainDir) > 1 ? band([s.pts[i], s.pts[(i + 1) % n]], 12.05) : []; });
  return cut.length ? diff(r, union(cut)) : r;
}

function lowCourt(s: Site, inp: Input, base: MPoly): Design {
  const a = lowCourt1(s, inp, base, 'shorten'); if (!a.split) return a;
  const nF = lowLevels(inp).length - 1; return (area(base) * nF * .7 > 2.5 * LOW_GFA ? ['whole'] as const : ['whole', 'one'] as const).map(m => lowCourt1(s, inp, base, m)).reduce((a, b) => b.ok && (!a.ok || b.gfa > a.gfa) ? b : a, a);
}
function lowCourt1(s: Site, inp: Input, base: MPoly, mode: 'shorten' | 'whole' | 'one'): Design & { split?: boolean } {
  let split = false;
  const z = lowLevels(inp), nF = z.length - 1, w = minWidth(s);
  const g = (f: MPoly) => area(f) * nF, foot0 = trimRear(s, inp, base, 'low', g, w, m => court(inp, m), mode === 'one' || area(base) * nF * .7 < LOW_GFA);
  let blds: Floor[][] = [], why: Design['limit'] | undefined;
  for (const p of parts(foot0)) {
    const k = mode === 'one' ? 1 : Math.min(6, Math.max(1, Math.ceil(area(p) * nF / LOW_GFA))); let cut: MPoly[] = [p];
    if (k > 1) { // slice at right angles to the road so that every building still faces it
      const u: Pt = [s.mainDir[1], -s.mainDir[0]], solid = p.filter((_, i) => i === 0), R = rot(solid, u), [x0, y0, x1, y1] = bounds(R); let t = x0; cut = [];
      const G = 6.2, tot = area(R); const upto = (x: number) => area(inter(R, [box(x0 - 1, y0 - 1, x, y1 + 1)]));
      for (let i = 1; i <= k; i++) { let a = t, b = x1; if (i < k) for (let j = 0; j < 14; j++) { const m = (a + b) / 2; if (upto(m) < tot * i / k) a = m; else b = m; }
        const piece = open(inter(solid, unrot([box(t, y0 - 1, i < k ? a - G / 2 : x1 + 1, y1 + 1)], u)), w); for (const q of parts(piece)) cut.push(court(inp, q)); t = a + G / 2; }
    }
    if (k > 1) split = true; if (k > 1 && mode === 'shorten') { // no deeper than its road front allows (1/8 of the outline), then thin until open space passes
      const lim = (m: MPoly, q: number) => { const R = rot(m, [s.mainDir[1], -s.mainDir[0]]), [a, , b] = bounds(R), ps = m.flat().map(p => dot(p, s.mainDir)), lo = Math.min(...ps); return parts(open(inter(m, halfPlane(s.mainDir, lo + (b - a) * 2.85 * q)), w)); };
      const src = cut; cut = src.flatMap(m => lim(m, 1)); for (let q = .95; q > .3 && !siteOK(s, inp, cut.flat(), 'low', area(cut.flat()) * nF); q -= .05) cut = src.flatMap(m => lim(m, q));
    }
    for (const c of cut) if (area(c) > 60) { const st = lowStack(s, inp, c, w); if (st.f.length) { blds.push(st.f); why ??= st.why; } }
  }
  const c = capUse(s, inp, blds); if (c.hit) why = useWhy(inp);
  while (c.b.length > 1) { // a building that cannot face the road or be reached is dropped
    const t = (b: Building[]) => finish(s, inp, '', '', '', 'low', b, { rule: 'open', why: '' }).ok; if (t(c.b)) break;
    const alt = c.b.map((_, i) => c.b.filter((_, j) => j !== i)).filter(t).sort((a, b) => sumG(b) - sumG(a))[0]; if (alt) { c.b = alt; why = { rule: 'frontage', why: 'Part of the plot stays open: a building there would not face the road.' }; } break;
  }
  const holes = foot0.some(r => area([r]) < 0);
  return Object.assign(finish(s, inp, 'low', c.b.length > 1 ? 'Low-rise cluster' : holes ? 'Courtyard low-rise' : 'Outline low-rise', c.b.length > 1 ? `${c.b.length} buildings that follow the plot line, each kept outside the high-rise law.` : holes ? 'Follows the plot line around a garden court. Stays outside the high-rise law.' : 'Follows the plot line and steps where the rules do. Stays outside the high-rise law.', 'low', c.b, why ?? { rule: 'open', why: 'Open space limits the footprint.' }), { split });
}
const sumG = (b: Building[]) => b.reduce((t, x) => t + x.gfa, 0);
const useWhy = (inp: Input): Design['limit'] => ({ rule: 'use', why: inp.use === 'hotel' ? 'Held to 80 rooms: the road is under 12 m and no station is within 500 m.' : 'Held to 10,000 m² of office: the road is under 16 m and no station is within 500 m.' });

function lowBars(s: Site, inp: Input, base: MPoly): Design | null {
  const U = USES[inp.use], D = U.depth - 1, widths = [D, D - 3, 12, 9, 7].filter(w => w > (s.area > 900 ? 9 : 5)); const top = lowLevels(inp).at(-1)!;
  const reg = inter(base, region(s, top, 'low')), cands: { b: MPoly[]; along: boolean }[] = [];
  const v = s.mainDir;
  for (const w of widths) { // bars end-on to the road
    const R = rot(reg, v), [, y0, , y1] = bounds(R), n = Math.floor((y1 - y0 + 7) / (w + 7)); if (n < 1) continue;
    const gap = n > 1 ? (y1 - y0 - n * w) / (n - 1) : 0, bs: MPoly[] = [];
    for (let i = 0; i < n; i++) { const y = n > 1 ? y0 + i * (w + gap) : (y0 + y1 - w) / 2, r = longestRun(R, y + .01, y + w - .01); if (r && r[1] - r[0] > 9) bs.push(rectPoly({ u: v, x0: r[0] + .01, x1: Math.min(r[1], r[0] + w * 2.9, r[0] + 75), y0: y + .01, y1: y + w - .01 })); }
    if (bs.length) cands.push({ b: bs, along: false });
  }
  const f0 = Math.min(...reg.flat().map(p => dot(p, s.mainDir))), one = bestRect(s, inter(reg, halfPlane(s.mainDir, f0 + D + 5)), widths, 75, angles(s)); if (one) cands.push({ b: [rectPoly(one)], along: true });
  let best: Design | null = null;
  for (const c of cands.sort((a, b) => b.b.reduce((t, x) => t + area(x), 0) - a.b.reduce((t, x) => t + area(x), 0)).slice(0, 4)) {
    let bs = c.b; for (let t = 0; t < 14 && !siteOK(s, inp, bs.flat(), 'low', area(bs.flat()) * 8); t++) bs = shrinkBars(s, bs, .93);
    const st = bs.map(b => lowStack(s, inp, b, 5)); if (!st.some(x => x.f.length)) continue;
    const cu = capUse(s, inp, st.map(x => x.f)), n = cu.b.length;
    const d = finish(s, inp, 'bars', n > 1 ? `${['', '', 'Twin', 'Triple', 'Four', 'Five', 'Six'][n] ?? n} garden blocks` : 'Garden block', n > 1 ? 'Slim parallel blocks with planted gaps. Daylight on both sides of every corridor.' : 'One slim block with daylight on both sides and a planted garden.', 'low', cu.b, cu.hit ? useWhy(inp) : st[0].why);
    if (!best || (d.ok && !best.ok) || (d.ok === best.ok && d.gfa > best.gfa * 1.02)) best = d;
  }
  return best;
}
/** Three storeys at most, so the side distance drops from 3 m to 2 m. For plots too small for anything else. */
function walkUp(s: Site, inp: Input, base: MPoly): Design | null {
  const h = Math.min(2.98, USES[inp.use].f2fLow), foot = trimRear(s, inp, base, 'low', f => area(f) * 3, 4.5), p = parts(foot).sort((a, b) => area(b) - area(a))[0]; if (!p || area(p) < 25) return null;
  const f: Floor[] = []; for (let i = 0; i < 3; i++) { const q = open(inter(f.length ? f[i - 1].poly : p, region(s, (i + 1) * h, 'low')), 4); if (area(q) < 22) break; f.push(mk(i * h, (i + 1) * h, q)); }
  if (!f.length) return null; const c = capUse(s, inp, [f]);
  return finish(s, inp, 'walkup', 'Three-storey walk-up', 'Under 9 m, so it may sit 2 m from the neighbours instead of 3 m. Simplest to build.', 'low', c.b, { rule: 'boundary', why: 'Kept to 9 m so the 2 m side distance applies.' });
}
function shrinkBars(s: Site, bs: MPoly[], k: number): MPoly[] { const d = s.mainDir; return bs.map(b => { const ps = b.flat().map(p => dot(p, d)), lo = Math.min(...ps), hi = Math.max(...ps); return inter(b, halfPlane(d, lo + (hi - lo) * k)); }); }

const highCap = (s: Site, inp: Input) => Math.min(Y9.far * s.area - 4, s.access.row >= HIGH.rowBig ? Infinity : HIGH.gfaBig - 1, useCap(s, inp).gfa);
const capWhy = (s: Site, inp: Input): Design['limit'] => { const c = highCap(s, inp); return c === useCap(s, inp).gfa ? useWhy(inp) : c === HIGH.gfaBig - 1 ? { rule: 'klass', why: `Held to 30,000 m²: more needs an 18 m road, and this one is ${s.access.row} m.` } : { rule: 'far', why: 'The full 7 : 1 floor area is used.' }; };
const MAXF = 52;

function tower(s: Site, inp: Input, slab: boolean): Design | string {
  const U = USES[inp.use], cap = highCap(s, inp), us = angles(s), nP0 = Math.max(1, Math.ceil(cap * .25 / (s.area * .45)));
  let pod: MPoly = []; const pz = (i: number) => i ? U.ground + (i - 1) * PARK.f2f : 0;
  if (!slab) {
    const r = region(s, pz(Math.min(nP0 + 1, 7)), 'high'); pod = trimRear(s, inp, r, 'high', () => cap, 14);
    pod = parts(pod).sort((a, b) => area(b) - area(a))[0] ?? []; if (area(pod) < 200) return 'No room for a podium once the 6 m fire lane and planting are taken out.';
  }
  const share = USES[inp.use].f2f; let best: { gfa: number; n: number; np: number; rs: MPoly[]; ex: number } | null = null; let short = '';
  const at = (N: number): 'stop' | void => {
    const np = slab ? 0 : Math.max(1, Math.min(8, Math.ceil(cap * .25 / area(pod)))), H = slab ? U.ground + (N - 1) * share : pz(np) + N * share; if (H < HIGH.height && slab) return;
    let r = region(s, H, 'high'); if (!r.length) { short = 'plane'; return 'stop'; } if (!slab) r = inter(r, offset(pod, -.01));
    const nT = cap / Math.max(1, s.area) >= 0 && cap > 45000 ? (cap > 90000 ? 3 : 2) : 1; let rs: MPoly[] = [];
    const maxL = slab ? 78 : U.towerL, W = slab ? [U.depth, U.depth + 2, U.depth - 2, 14] : [...U.towerW, 15];
    let left = r; for (let t = 0; t < nT; t++) { const q = bestRect(s, left, W, maxL, us); if (!q) break; const p = rectPoly(q); if (area(p) < 170) break; rs.push(p); left = diff(left, offset(p, 14)); }
    if (!rs.length) { short = 'plane'; return; }
    if (slab) { for (let t = 0; t < 14 && !(siteOK(s, inp, rs.flat(), 'high', Math.min(cap, area(rs.flat()) * N)) && rs.every(q => fronts(s, q))); t++) rs = rs.map(b => t < 13 && !fronts(s, b) ? shorten(s, b, .94) : squeeze(b, .94)); if (!siteOK(s, inp, rs.flat(), 'high', Math.min(cap, area(rs.flat()) * N))) return; }
    const A = area(rs.flat()), P = slab ? 0 : area(pod) * np, tot = P + A * N, k = tot > cap ? (cap - P) / (A * N) : 1;
    if (Math.min(tot, cap) > (best?.gfa ?? 0) * 1.004 || (best && Math.min(tot, cap) > best.gfa * .999 && N < best.n)) best = { gfa: Math.min(tot, cap), n: N, np, rs: k < 1 ? rs.map(b => squeeze(b, k)) : rs, ex: k };
    if (tot >= cap) return 'stop';
  };
  let N = 4; for (; N <= MAXF; N += 4) if (at(N) === 'stop') break; // coarse, then fine around the best
  const mid = (best as { n: number } | null)?.n ?? 0; if (mid) for (const m of [mid - 3, mid - 2, mid - 1, mid + 1, mid + 2, mid + 3]) if (m > 3 && m <= MAXF && at(m) === 'stop' && m < mid) break;
  best = best as { gfa: number; n: number; np: number; rs: MPoly[]; ex: number } | null; if (!best || best.gfa < 1200) return short === 'plane' ? 'The height plane leaves no usable tower floor.' : 'No tower plate of at least 14 m fits inside the 6 m clearances.';
  const { n, np, rs } = best as { gfa: number; n: number; np: number; rs: MPoly[] }, blds: Building[] = [];
  const stack = (r: MPoly, z0: number, first: number) => Array.from({ length: n }, (_, i) => slab ? mk(i ? first + (i - 1) * share : 0, first + i * share, r) : mk(z0 + i * share, z0 + (i + 1) * share, r));
  if (slab) for (const r of rs) blds.push(park(inp, stack(r, 0, U.ground)));
  else { const f = Array.from({ length: np }, (_, i) => mk(pz(i), pz(i + 1), pod)), ts = rs.map(r => stack(r, pz(np), 0)); for (let i = 0; i < n; i++) f.push(mk(ts[0][i].z0, ts[0][i].z1, union(...ts.map(t => t[i].poly)))); blds.push(park(inp, f, np)); }
  const full = best.gfa >= cap - 5, why = full ? capWhy(s, inp) : n >= MAXF - 1 ? { rule: 'plane' as RuleId, why: 'Reached our 52-storey limit for a concept tower.' } : { rule: 'plane' as RuleId, why: 'Higher floors would be cut by the height plane, so extra height stops paying.' };
  return finish(s, inp, slab ? 'slab' : 'tower', slab ? (rs.length > 1 ? 'Slab towers' : 'Slab tower') : rs.length > 1 ? `${rs.length === 2 ? 'Twin' : 'Three'} towers on podium` : 'Tower on podium', slab ? 'Slim tower straight from the ground. Small footprint, largest garden.' : 'Parking in the podium, a compact tower above. Best views, most height.', 'high', blds, why);
}
/** Pull the far end of a rectangle towards the road. */
const shorten = (s: Site, b: MPoly, k: number): MPoly => { const v = b.flat().map(p => dot(p, s.mainDir)), lo = Math.min(...v), hi = Math.max(...v), c = inter(b, halfPlane(s.mainDir, lo + (hi - lo) * k)); return c[0]?.length === 4 ? c : squeeze(b, k); };
function squeeze(b: MPoly, k: number): MPoly { // shorten a rectangle along its long side
  const r = b[0], a = sub(r[1], r[0]), c = sub(r[3], r[0]), L = Math.hypot(...a) >= Math.hypot(...c), m = (p: Pt, q: Pt): Pt => [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
  return L ? [[r[0], m(r[0], r[1]), m(r[3], r[2]), r[3]]] : [[r[0], r[1], m(r[1], r[2]), m(r[0], r[3])]];
}
function stepped(s: Site, inp: Input): Design | string {
  const U = USES[inp.use], cap = highCap(s, inp), r = region(s, U.ground + 2 * U.f2f, 'high');
  let foot = trimRear(s, inp, r, 'high', () => cap, 14, m => court(inp, m)); foot = parts(foot).sort((a, b) => area(b) - area(a))[0] ?? [];
  if (area(foot) < 200) return 'The 6 m fire lane and planting leave no workable footprint.';
  const f: Floor[] = []; let z = 0, g = 0, why: Design['limit'] = { rule: 'plane', why: 'Floors step back under the height plane until they are too small to use.' }, prev = foot;
  while (f.length < MAXF) {
    const z1 = z + (f.length ? U.f2f : U.ground), reg = region(s, z1, 'high'); let p = area(diff(prev, reg)) < 1e-4 ? prev : open(inter(prev, reg), 12); let a = area(p); if (a < 220) break;
    if (g + a > cap) { const rest = cap - g; if (rest > 260) { const ps = p.flat().map(q => dot(q, s.mainDir)); let lo = Math.min(...ps), hi = Math.max(...ps); const c0 = lo, c1 = hi; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (area(inter(p, halfPlane([-s.mainDir[0], -s.mainDir[1]], -m))) > rest) lo = m; else hi = m; } p = open(inter(p, halfPlane([-s.mainDir[0], -s.mainDir[1]], -hi)), 9); a = area(p); if (c1 - c0 > 0 && a > 200 && g + a <= cap) { f.push(mk(z, z1, p)); g += a; } } why = capWhy(s, inp); break; }
    f.push(mk(z, z1, p)); g += a; z = z1; prev = p;
  }
  if (!f.length || (f[f.length - 1].z1 < HIGH.height && g < HIGH.gfa)) return 'The height plane stops it below 23 m, so a low-rise does the same job.';
  return finish(s, inp, 'stepped', foot.length > 1 ? 'Stepped courtyard' : 'Stepped block', 'Fills the allowed space and terraces back under the height plane. Broad floors, less height.', 'high', [park(inp, f)], why);
}

export function design(s: Site, inp: Input): { designs: Design[]; rejected: Rejected[] } {
  const out: Design[] = [], rejected: Rejected[] = [], fail = (d: Design) => { const c = d.checks.find(c => !c.ok); rejected.push({ name: d.name, why: c?.id === 'parking' ? 'The parking it would need takes up the whole building.' : c ? `Fails “${c.id}”: needs ${c.need}, has ${c.got}.` : 'Nothing buildable is left after setbacks.' }); };
  const thin = (d: Design) => inp.use === 'office' ? (d.usable < 150 ? 'it would hold under 150 m² of office' : '') : d.units < 4 ? `it would hold ${d.units === 0 ? 'no' : 'only ' + d.units} ${d.units === 1 ? USES[inp.use].unit.slice(0, -1) : USES[inp.use].unit}` : d.parking > d.gfa / 2 ? 'parking would fill more than half of it' : '';
  const add = (name: string, d: Design | string | null) => { if (d && typeof d !== 'string' && d.ok && thin(d)) rejected.push({ name: d.name, why: `Legal, but not worth building: ${thin(d)}.` }); else if (!d) rejected.push({ name, why: 'No usable block fits inside the setbacks.' }); else if (typeof d === 'string') rejected.push({ name, why: d }); else if (d.ok) out.push(d); else fail(d); };
  if (!s.roads.length) return { designs: [], rejected: [{ name: 'All designs', why: 'No side of the plot faces a public road.' }] };
  if (highAllowed(s)) {
    for (const [n, f] of [['Tower on podium', () => tower(s, inp, false)], ['Slab tower', () => tower(s, inp, true)], ['Stepped block', () => stepped(s, inp)]] as const) {
      const d = f(); if (typeof d !== 'string' && inp.use === 'hotel' && d.units > useCap(s, inp).rooms) rejected.push({ name: n, why: useWhy(inp).why }); else add(n, d);
    }
  } else rejected.push({ name: 'Any tower', why: s.access.side < HIGH.access ? `Needs one side of at least 12 m on a public road. This plot has ${s.access.side.toFixed(1)} m.` : `Needs a road at least 10 m wide. This one is ${s.access.row} m.` });
  const base = region(s, 9.01, 'low');
  for (const f of [lowCourt, lowBars]) {
    let d = f(s, inp, base); if (!d?.ok) { const fc = forecourt(s, base); if (area(fc) > 60) { const e = f(s, inp, fc); if (e?.ok) d = e; } }
    add(f === lowCourt ? 'Outline low-rise' : 'Garden block', d);
  }
  if (out.length < 3 && s.area < 2500) { const b9 = region(s, 8.95, 'low'); let d = walkUp(s, inp, b9); if (!d?.ok) { const fc = forecourt(s, b9), e = area(fc) > 25 ? walkUp(s, inp, fc) : null; if (e?.ok) d = e; } add('Three-storey walk-up', d); }
  return { designs: out, rejected };
}
