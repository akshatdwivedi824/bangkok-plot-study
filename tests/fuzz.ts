import { solve } from '../src/engine'; import type { Edge, Use } from '../src/engine/rules'; import { selfIntersects, type Ring } from '../src/engine/geom';
let sd = 7; export const seed = (n: number) => { sd = n; }; export const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
export function plot(R: number): Ring { for (;;) { const n = 3 + Math.floor(rnd() * 7), as = Array.from({ length: n }, () => rnd() * 6.283).sort((a, b) => a - b), r = as.map(a => { const q = R * (.45 + rnd() * .75); return [Math.cos(a) * q, Math.sin(a) * q * (.6 + rnd() * .6)] as [number, number]; }); if (!selfIntersects(r)) return r; } }
export function sample() {
  const pts = plot(12 + rnd() * 60), n = pts.length, use = (['condo', 'hotel', 'office'] as Use[])[Math.floor(rnd() * 3)], w = [4, 6, 8, 10, 12, 16, 18, 24, 30][Math.floor(rnd() * 9)];
  const lens = pts.map((p, i) => Math.hypot(p[0] - pts[(i + 1) % n][0], p[1] - pts[(i + 1) % n][1])), m = lens.indexOf(Math.max(...lens));
  const edges: Edge[] = pts.map((_, i) => i === m ? { kind: 'road', width: w } : rnd() < .15 ? { kind: 'road', width: [6, 8, 12][Math.floor(rnd() * 3)] } : rnd() < .06 ? { kind: 'canal', width: 8 } : { kind: 'neighbour', width: 0 });
  return { pts, edges, use, unitSize: use === 'hotel' ? 30 : [28, 35, 65][Math.floor(rnd() * 3)] };
}
if (process.argv[2]) {
  const N = +process.argv[2], hist: Record<string, number> = {}, why: Record<string, number> = {}; let mx = 0, tot = 0; const few: string[] = [];
  for (let i = 0; i < N; i++) { const s = sample(), r = solve(s); if (r.error) { hist.err = (hist.err ?? 0) + 1; continue; } mx = Math.max(mx, r.ms); tot += r.ms;
    const k = 'n' + r.designs.length; hist[k] = (hist[k] ?? 0) + 1; for (const x of r.rejected) { const q = x.name + ' | ' + x.why.replace(/[\d.,]+/g, '#').slice(0, 90); why[q] = (why[q] ?? 0) + 1; }
    if (r.designs.length < 2) few.push(`${i} A=${r.area.toFixed(0)} row=${r.row} side=${r.frontage.toFixed(0)} n=${s.pts.length} :: ` + r.rejected.map(x => x.name + ': ' + x.why).join(' | ').slice(0, 260)); }
  console.log(hist, 'max ms', mx.toFixed(0), 'avg', (tot / N).toFixed(1)); console.log(Object.entries(why).sort((a, b) => b[1] - a[1]).filter(x => x[0].includes('Fails')).map(x => x[1] + ' ' + x[0]).join('\n')); console.log(few.slice(0, 14).join('\n'));
}
