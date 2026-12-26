// How often does a more generous site give a smaller best building? usage: vite-node tests/mono.ts [n]
import { solve } from '../src/engine'; import { type Edge, type Use } from '../src/engine/rules'; import type { Ring } from '../src/engine/geom';
let sd = 11; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
export function mono(N: number) {
  const best = (w: number, d: number, row: number, use: Use) => { const p: Ring = [[0, 0], [w, 0], [w, d], [0, d]], e: Edge[] = p.map((_, i) => ({ kind: i ? 'neighbour' : 'road', width: i ? 0 : row })); const r = solve({ pts: p, edges: e, use, unitSize: use === 'hotel' ? 28 : 35 }).designs; const o = r.reduce((a, b) => b.gfa > a.gfa ? b : a, r[0]); return { g: o?.gfa ?? 0, id: o ? `${o.id}/${o.floors}f` : '-' }; };
  const out = { n: 0, road: [] as string[], plot: [] as string[] };
  for (let k = 0; k < N; k++) { const w = 18 + rnd() * 50, d = 22 + rnd() * 55, use = (['condo', 'hotel', 'office'] as Use[])[k % 3], i = Math.floor(rnd() * 8), W = [4, 6, 8, 10, 12, 16, 18, 24, 30], a = best(w, d, W[i], use), b = best(w, d, W[i + 1], use), c = best(w + 2, d + 2, W[i], use); out.n++;
    const t = `${use} ${w.toFixed(1)}x${d.toFixed(1)}`; if (b.g < a.g * .98) out.road.push(`${t} road ${W[i]}->${W[i + 1]}: ${a.g.toFixed(0)} ${a.id} -> ${b.g.toFixed(0)} ${b.id}`); if (c.g < a.g * .98) out.plot.push(`${t} row ${W[i]} +2m: ${a.g.toFixed(0)} ${a.id} -> ${c.g.toFixed(0)} ${c.id}`); }
  return out;
}
if (process.argv[1]?.includes("vite-node") && process.argv[2]) { const o = mono(+process.argv[2]); console.log(o.n, 'pairs; wider road smaller:', o.road.length, '; bigger plot smaller:', o.plot.length); console.log([...o.road.slice(0, 22), '--', ...o.plot.slice(0, 22)].join('\n')); }
