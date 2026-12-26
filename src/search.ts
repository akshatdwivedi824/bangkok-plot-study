/** Street and station suggestions from the loaded map data. Works in English and Thai and forgives spelling. */
import { dist, inside, type Pt } from './engine/geom'; import { pairs, type SiteData } from './site';

interface Word { t: string; a: number; z: number; th: boolean }
export interface Place { name: string; th: string; at: Pt; out: boolean; station: boolean; words: Word[] }
export interface Hit { place: Place; away: number; name: [number, number][]; th: [number, number][] }

/** Words people add or leave out. They help the order but never rule a street out. */
const LOOSE = new Set(['soi', 'road', 'rd', 'street', 'st', 'thanon', 'station', 'bts', 'mrt', 'bangkok']);
const split = (s: string, th = false): Word[] => [...s.toLowerCase().matchAll(/[a-z]+|\d[\d/-]*|[^\sa-z\d]+/g)].filter(m => /[\p{L}\d]/u.test(m[0])).map(m => ({ t: m[0], a: m.index, z: m.index + m[0].length, th }));
const latin = (s: string) => /^[a-z]+$/.test(s), digit = (s: string) => /^\d/.test(s);
/** English words, neighbouring pairs joined up ("phahonyothin"), then the Thai name. */
function words(name: string, th: string): Word[] { const w = split(name); return [...w, ...w.slice(1).flatMap((b, i) => latin(w[i].t) && latin(b.t) && !LOOSE.has(w[i].t) ? [{ t: w[i].t + b.t, a: w[i].a, z: b.z, th: false }] : []), ...(th === name ? [] : split(th, true))]; }

/** Metres from a point to the nearest edge of an outline. */
const edge = (p: Pt, r: Pt[]) => Math.min(...r.map((a, i) => { const b = r[(i + 1) % r.length], x = b[0] - a[0], y = b[1] - a[1], l = x * x + y * y, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / l)) : 0; return Math.hypot(p[0] - a[0] - x * t, p[1] - a[1] - y * t); }));

export function places(d: SiteData): Place[] {
  /* a road along the zone's edge counts: the plots beside it are inside */ const zone = [pairs(d.zone)], by = new Map<string, { th: string; at: Pt[] }>();
  for (const r of d.roads) if (r.n && !r.b && r.k !== 'service') { const c = pairs(r.c), e = by.get(r.n) ?? { th: r.t, at: [] }; e.at.push(...c); by.set(r.n, e); }
  const o: Place[] = [];
  for (const [name, { th, at }] of by) { const near = at.filter(p => Math.abs(p[0]) < 1000 && Math.abs(p[1]) < 1250); if (!near.length) continue;
    const own = near.filter(p => inside(p, zone) || edge(p, zone[0]) < 40), use = own.length ? own : near, mid: Pt = [use.reduce((s, p) => s + p[0], 0) / use.length, use.reduce((s, p) => s + p[1], 0) / use.length];
    o.push({ name, th, at: use.reduce((a, b) => dist(b, mid) < dist(a, mid) ? b : a), out: !own.length, station: false, words: words(name, th) }); }
  for (const [n, th, x, y] of d.st) if (Math.abs(x) < 1000 && Math.abs(y) < 1250) o.push({ name: n + ' station', th, at: [x, y], out: !inside([x, y], zone), station: true, words: words(n + ' station', th) });
  return o;
}

/** Fewest edits that turn q into the start of w. */
function edits(q: string, w: string): number { let r = Array.from({ length: w.length + 1 }, (_, i) => i); for (let i = 1; i <= q.length; i++) { const n = [i]; for (let j = 1; j <= w.length; j++) n[j] = Math.min(r[j] + 1, n[j - 1] + 1, r[j - 1] + (q[i - 1] === w[j - 1] ? 0 : 1)); r = n; } return Math.min(...r); }
function match(q: string, w: Word, last: boolean): [number, number, number] | null {
  if (w.t === q) return [0, w.a, w.z]; if (digit(q)) return last && w.t.startsWith(q) ? [1, w.a, w.a + q.length] : null;
  if (w.t.startsWith(q)) return [.5, w.a, w.a + q.length]; const i = q.length > 1 ? w.t.indexOf(q) : -1; if (i > 0) return [w.th ? .5 : 2, w.a + i, w.a + i + q.length];
  const slack = q.length < 4 ? 0 : q.length < 7 ? 1 : 2; if (!slack || !latin(q) || !latin(w.t) || w.t[0] !== q[0]) return null; const e = edits(q, w.t); return e <= slack ? [2 + e, w.a, w.z] : null;
}

/** Best matches first. With nothing typed, the closest places to the plot. */
export function suggest(list: Place[], q: string, from: Pt, n = 6): Hit[] {
  const t = split(q).map(w => w.t), out: (Hit & { s: number })[] = [];
  for (const place of list) { const h: Hit & { s: number } = { place, away: dist(place.at, from), name: [], th: [], s: (place.out ? .4 : 0) + (t.length ? split(place.name).length * .15 + (place.station || / Road$/.test(place.name) ? -.3 : 0) : place.out ? 9 : 0) }; let ok = true;
    t.forEach((x, i) => { let b: [number, number, number] | null = null, th = false; for (const w of place.words) { const m = match(x, w, i === t.length - 1); if (m && (!b || m[0] < b[0])) { b = m; th = w.th; } } if (b) { h.s += b[0]; (th ? h.th : h.name).push([b[1], b[2]]); } else if (LOOSE.has(x) && t.length > 1) h.s += 1; else ok = false; });
    if (ok) out.push(h); }
  return out.sort((a, b) => Math.abs(a.s - b.s) > 1e-6 ? a.s - b.s : a.away - b.away).slice(0, n);
}
