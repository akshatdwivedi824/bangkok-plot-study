import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { mast, Scene } from './scene'; import { client } from './client';
import { detect, EXAMPLES, load, nearestRoad, pairs, redetect, streetsNear, toLocal, toWorld, type SiteData } from './site';
import { onRoad, trimToRoads, type Design, type Input, type Result } from './engine'; import { RULES, USES, roadSetback, type Edge, type RuleId, type Use } from './engine/rules';
import { dist, inside, rai, ringArea, selfIntersects, type Pt, type Ring } from './engine/geom'; import type { Check } from './engine/check';
import { measure, type Pick } from './measure'; import { KINDS, loadLots, lotOf, SEEN, type Kind, type Lot } from './open';
import { places, suggest, type Place } from './search';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US'), n1 = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const CUTS: RuleId[] = ['roadSetback', 'boundary', 'plane', 'canal', 'splay'], KL = { road: 'Road', neighbour: 'Neighbour', canal: 'Canal' } as const, SIZE: Record<Use, [number, number, number]> = { condo: [35, 22, 120], hotel: [28, 18, 60], office: [100, 100, 100] };
interface Plot { pts: Ring; edges: Edge[]; hints: (string | undefined)[] }
const make = (pts: Ring): Plot => { const h = detect(pts); return { pts, edges: h.map(x => x.edge), hints: h.map(x => x.hint) }; };
const K = 'rnco'; // hash edge codes: road, neighbour, canal
function encode(p: Plot, use: Use, u: number, blue = false) { return `#p=${p.pts.map(q => q.map(v => Math.round(v * 10)).join(',')).join(';')}&e=${p.edges.map(e => K['road neighbour canal'.split(' ').indexOf(e.kind)] + (e.kind === 'neighbour' ? '' : e.width)).join(',')}&u=${use}&s=${u}${blue ? '&v=blueprint' : ''}`; }
function decode(h: string): { p: Plot; use: Use; size: number } | null {
  try {
    const q = new URLSearchParams(h.slice(1)), P = q.get('p'); if (!P) return null; const pts = P.split(';').map(s => s.split(',').map(v => +v / 10) as Pt); if (pts.length < 3 || pts.length > 60 || pts.some(p => p.length !== 2 || !p.every(v => Number.isFinite(v) && Math.abs(v) < 5000))) return null;
    const p = make(pts), es = q.get('e')?.split(',') ?? []; if (es.length === pts.length) p.edges = p.edges.map((d, i) => { const k = (['road', 'neighbour', 'canal'] as const)[K.indexOf(es[i][0])], w = +es[i].slice(1); return !k ? d : k === 'neighbour' ? { kind: k, width: 0, est: d.kind === k, set: d.kind !== k } : { ...d, name: d.kind === k ? d.name : undefined, kind: k, width: Math.min(120, Math.max(2, w || 6)), est: d.kind === k && d.width === w, set: d.kind !== k }; });
    const use = q.get('u') as Use, u = USES[use] ? use : 'condo'; return { p, use: u, size: Math.min(SIZE[u][2], Math.max(SIZE[u][1], +(q.get('s') ?? 0) || SIZE[u][0])) };
  } catch { return null; }
}

export function App() {
  const host = useRef<HTMLDivElement>(null), ov = useRef<HTMLDivElement>(null), sc = useRef<Scene | null>(null), ask = useRef<ReturnType<typeof client> | null>(null);
  const [site, setSite] = useState<SiteData | null>(null), [fail, setFail] = useState('');
  const [plot, setPlot] = useState<Plot | null>(null), [use, setUse] = useState<Use>('condo'), [size, setSize] = useState(35);
  const [draw, setDraw] = useState<Ring | null>(null), [cur, setCur] = useState<Pt | null>(null), [bad, setBad] = useState(''), [road, setRoad] = useState(false);
  const [res, setRes] = useState<Result | null>(null), [pick, setPick] = useState('tower'), [rule, setRule] = useState<RuleId | null>(null), [cut, setCut] = useState<number | null>(null);
  const [show, setShow] = useState({ env: true, des: true }), [plan, setPlan] = useState(false), [blue, setBlue] = useState(() => /[&#]v=blueprint/.test(location.hash)), [sel, setSel] = useState<number | null>(null), [cleared, setCleared] = useState(0), [toast, setToast] = useState('');
  const [step, setStep] = useState<Step>(1), [open, setOpen] = useState(true), [found, setFound] = useState<{ name: string; at: Pt; out: boolean } | null>(null), panel = useRef<HTMLDivElement>(null), body = useRef<HTMLDivElement>(null);
  const tag = useRef({ k: '', t: 0 }); const hist = useRef<Plot[]>([]), drag = useRef(false);
  const zone = useMemo(() => site ? pairs(site.zone) : [], [site]);
  const design: Design | null = res?.designs.find(d => d.id === pick) ?? res?.designs[0] ?? null, klass = design?.klass ?? (res?.high ? 'high' : 'low');
  const input = useMemo<Input | null>(() => plot && site ? { pts: plot.pts, edges: plot.edges, use, unitSize: size, platforms: site.plat.map(p => pairs(p)), streets: streetsNear(plot.pts, plot.edges) } : null, [plot, use, size, site]);

  useEffect(() => {
    let s: Scene | null = null, off = false; ask.current = client();
    (async () => {
      try { const [d] = await Promise.all([load(), Promise.race([document.fonts.load('600 40px "Instrument Sans Variable"').catch(() => 0), new Promise(r => setTimeout(r, 1500))])]); if (off) return; s = new Scene(host.current!, d); sc.current = s; s.cover = () => { const b = panel.current?.getBoundingClientRect(); return !b ? [0, 0, 0, 0] : b.width > innerWidth * .8 ? [0, innerHeight - b.top + 92, side.current ? 78 : 50, side.current ? 70 : 0] : [b.right, 0, far.current ? 84 : 0, side.current ? innerWidth < 1031 ? 110 : 270 : 0]; }; const h = decode(location.hash), p = h?.p ?? make(EXAMPLES[0].pts); if (h) { setUse(h.use); setSize(h.size); } sessionStorage.removeItem('r'); setSite(d); setPlot(p); setTimeout(() => { s?.size(); s?.focus(p.pts, 60, false, 1); }); }
      catch (e) { setFail(/WebGL/i.test(String(e)) ? 'This browser has 3D graphics (WebGL) switched off. Turn on hardware acceleration and reload.' : String((e as Error).message ?? e)); }
    })(); return () => { off = true; s?.dispose(); };
  }, []);

  useEffect(() => { // solve
    if (!input) return; if (selfIntersects(input.pts)) { setRes(null); setRoad(false); setBad('The outline crosses itself. Move a corner so that no sides cross.'); return; }
    ask.current!({ t: 'solve', input, zone }, (r: Result | null, e) => { if (!r) { setBad('Something went wrong with this shape: ' + e); setRes(null); return; } if (r.error) { setBad(r.error); setRoad(!!r.road); setRes(null); } else { setBad(''); setRes(r); } });
  }, [input, zone]);
  useEffect(() => { if (plot && !drag.current) { const h = encode(plot, use, size, blue); if (h !== location.hash) history.replaceState(null, '', h); } }, [plot, use, size, blue]);
  // open land: which pieces to show, and what the rules allow on each, worked out in the background
  const [lots, setLots] = useState<Lot[]>([]), [hunt, setHunt] = useState(false), [hide, setHide] = useState<Kind[]>([]), [sort, setSort] = useState<'area' | 'gfa'>('area'), [hot, setHot] = useState<number | null>(null), [fits, setFits] = useState<Record<string, number>>({}), calc = useRef<ReturnType<typeof client> | null>(null);
  const FK = (l: Lot) => `${use}${size}/${l.id}`, shown = useMemo(() => lots.filter(l => !hide.includes(l.kind)).sort((a, b) => sort === 'gfa' ? (fits[FK(b)] ?? 0) - (fits[FK(a)] ?? 0) || b.area - a.area : b.area - a.area), [lots, hide, sort, fits, use, size]), done = lots.length > 0 && lots.every(l => FK(l) in fits);
  const openHunt = async () => { let l = lots; if (!l.length) try { l = await loadLots(); setLots(l); } catch { return say('The list did not load. Check the connection and try again.'); } setFound(null); setSel(null); setRule(null); setHot(null); setHunt(true); far.current = true; setOpen(true); setStep(1); setPlan(true); body.current?.scrollTo(0, 0); sc.current?.focus(l.flatMap(x => x.pts.flatMap(([a, b]): Ring => [[a - 40, b - 40], [a + 40, b + 40]])), 0, true); };
  const choose = (l: Lot) => { setHunt(false); far.current = false; setHot(null); setPlan(false); commit(make(l.pts)); body.current?.scrollTo(0, 0); sc.current?.focus(l.pts, 60); };
  useEffect(() => { sc.current?.setLots(hunt && !draw ? shown.map(l => ({ pts: l.pts, color: KINDS[l.kind].color, hot: l.id === hot })) : null); }, [hunt, shown, hot, draw]);
  useEffect(() => { if (!hunt || !site) return; let live = true; calc.current ??= client(); const todo = lots.filter(l => !(FK(l) in fits)); const next = () => { const l = todo.shift(); if (!l || !live) return; const p = make(l.pts); calc.current!({ t: 'solve', zone, input: { pts: p.pts, edges: p.edges, use, unitSize: size, platforms: site.plat.map(q => pairs(q)), streets: streetsNear(p.pts, p.edges) } }, (x: Result | null) => { if (!live) return; setFits(f => ({ ...f, [FK(l)]: Math.max(0, ...(x?.designs ?? []).map(d => d.gfa)) })); next(); }); }; next(); return () => { live = false; }; }, [hunt, lots, use, size]);
  const print = blue && !plan && !draw, [floor, setFloor] = useState<Pick | null>(null), pick1 = print && show.des && floor && design?.buildings[floor.b]?.floors[floor.i] ? floor : null;
  useEffect(() => { setFloor(null); }, [design?.id, use]);
  const dims = useMemo(() => print && design && plot && show.des ? measure(design, plot.pts, pick1).sort((a, b) => +(a.kind === 'side') - +(b.kind === 'side')) : [], [print, design, plot, show.des, pick1]);
  const far = useRef(false); far.current = hunt; const side = useRef(false); side.current = print;
  useEffect(() => { sc.current?.style(print); sc.current?.size(); }, [print, site]);
  useEffect(() => { sc.current?.setDims(dims); }, [dims]);
  useEffect(() => { const f = () => { const h = decode(location.hash); if (h) { setHunt(false); setPlot(h.p); setUse(h.use); setSize(h.size); setBlue(/[&#]v=blueprint/.test(location.hash)); sc.current?.focus(h.p.pts, 60); } }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { const s = sc.current; if (!s) return; if (draw) { s.setPlot(cur ? [...draw, cur] : draw, false, true); return; } s.setPlot(plot?.pts ?? null, true, plan); if (plot) { setCleared(s.clear(plot.pts).n); if (!drag.current) s.aim(plot.pts); } }, [plot, draw, cur, site, plan, print]);
  useEffect(() => { const s = sc.current; if (!s) return; const on = !draw && !!res; s.setEnvelope(on ? res!.env[klass] : null, show.env); s.setDesign(on ? design : null, use, show.des, rule, pick1); }, [res, design, klass, show, draw, rule, print, pick1]);
  useEffect(() => { const s = sc.current; setCut(null); if (!s) return; if (!rule || !CUTS.includes(rule) || !input || !res || draw) { s.setCut(null); return; } let live = true; ask.current!({ t: 'cut', input, k: klass, rule }, r => { if (live && r) { s.setCut(r); setCut(r.volume); } }); return () => { live = false; }; }, [rule, res, klass, draw]);

  useEffect(() => { sc.current?.size(); }, [open, !draw, !plot]);
  const go = (n: Step) => { if (found || hunt) home(); setStep(n); setOpen(true); setSel(null); setRule(null); body.current?.scrollTo(0, 0); };

  // overlay handles follow the camera without re-rendering React
  const room = useRef(new Map<string, [number, number]>()).current;
  const place = useCallback(() => { const s = sc.current, o = ov.current; if (!s || !o) return; document.getElementById('needle')?.style.setProperty('transform', `rotate(${s.heading().toFixed(1)}deg)`); const taken: [number, number, number, number][] = [], bare = innerWidth <= 900 && !!document.querySelector('.floors dl') /* a small screen shows the chosen floor's sizes in place of the plot's */, kids = [...o.children] as HTMLElement[]; if (kids.some(k => k.dataset.fit)) for (const k of kids) if (k.dataset.v && !k.dataset.fit && !(bare && k.dataset.l !== undefined)) { const q = s.screen([+k.dataset.x!, +k.dataset.y!]), w = k.dataset.l !== undefined ? 30 : 9; taken.push([q.x - w, q.y - 12, q.x + w, q.y + 12]); } for (const el of kids) { const p = s.screen([+el.dataset.x!, +el.dataset.y!], +(el.dataset.z ?? 1)); const Z = +(el.dataset.z ?? 1), L = +(el.dataset.l ?? 0), b = L && s.screen([+el.dataset.bx!, +el.dataset.by!]), a = L && s.screen([+el.dataset.ax!, +el.dataset.ay!]); if ((a && b && Math.hypot(a.x - b.x, a.y - b.y) < 44) || (bare && L)) p.vis = false; el.classList.toggle('behind', !!el.dataset.v && p.vis && s.behind([+el.dataset.x!, +el.dataset.y!], Z)); if (el.dataset.solid && el.classList.contains('behind')) p.vis = false; el.style.transform = `translate(${p.x}px,${p.y}px)`; if (el.dataset.fit && p.vis) { const c = el.firstElementChild as HTMLElement, key = c.className + c.textContent; let z = room.get(key); if (!z) { z = [c.offsetWidth, c.offsetHeight]; if (z[0]) room.set(key, z); } const lv = c.classList.contains('lvl'), top = c.classList.contains('tall'), x0 = p.x + (lv ? 9 : -z[0] / 2), y0 = p.y - (top ? z[1] + 6 : z[1] / 2), W = z[0], H = z[1], tries = lv || top ? [[0, 0]] : [[0, 0], [0, -18], [0, 18], [-W * .7, 0], [W * .7, 0], [-W * .7, 18], [W * .7, 18], [0, 30], [0, -30]]; const at = tries.find(([i, j]) => !taken.some(t => x0 + i < t[2] && x0 + i + W > t[0] && y0 + j < t[3] && y0 + j + H > t[1])); if (!at) p.vis = false; else { taken.push([x0 + at[0], y0 + at[1], x0 + at[0] + W, y0 + at[1] + H]); if (at[0] || at[1]) el.style.transform = `translate(${p.x + at[0]}px,${p.y + at[1]}px)`; } } el.style.visibility = p.vis ? 'visible' : 'hidden'; } }, []);
  useEffect(() => { if (sc.current) sc.current.onFrame = place; place(); });
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(t => t === m ? '' : t), 3500); };
  const keep = (p: Plot | null) => { if (p) hist.current.push(p); if (hist.current.length > 50) hist.current.shift(); };
  const commit = (p: Plot) => { keep(plot); tag.current.k = ''; setPlot(p); };
  const undo = () => { const p = hist.current.pop(); tag.current.k = ''; if (p) { setPlot(p); setSel(null); } };
  const home = () => { setFound(null); setHunt(false); far.current = false; setHot(null); setPlan(false); if (plot) sc.current?.focus(plot.pts, design?.height ?? 60); };
  const startDraw = () => { setFound(null); setHunt(false); setDraw([]); setCur(null); setSel(null); setRule(null); setPlan(true); setStep(1); setOpen(true); sc.current?.tilt(true); };
  const cancel = () => { setDraw(null); setCur(null); setPlan(false); sc.current?.tilt(false); };
  const close = (r: Ring) => { if (r.length < 3) { say('A plot needs at least three corners.'); return; } if (selfIntersects(r)) { say('The outline would cross itself. Undo the last corner or move it.'); return; } let c = ringArea(r) < 0 ? [...r].reverse() : r; const st = streetsNear(c), o = onRoad(c, st), t = o && !o.through ? trimToRoads(c, st) : null; if (o && t && Math.abs(ringArea(t)) > 80) { c = t; say(`Trimmed ${n0(o.area)} m² that lay on ${o.name}.`); } commit(make(c)); setDraw(null); setCur(null); setPlan(false); sc.current?.focus(c, 60); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).matches?.('input')) return; if (draw) { if (e.key === 'Escape') cancel(); if (e.key === 'Enter') close(draw); if (e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); setDraw(draw.slice(0, -1)); } } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); } else if (e.key === 'Escape') { setFloor(null); setSel(null); setRule(null); if (found || hunt) home(); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  const down = useRef<[number, number] | null>(null);
  const snap = (e: React.PointerEvent | React.MouseEvent): Pt | null => { let g = sc.current!.ground(e.clientX, e.clientY); if (!g || !draw) return g; const a = draw[draw.length - 1], b = draw[draw.length - 2]; if (e.shiftKey && a) { const base = b ? Math.atan2(a[1] - b[1], a[0] - b[0]) : 0, t = Math.atan2(g[1] - a[1], g[0] - a[0]) - base, q = Math.round(t / (Math.PI / 4)) * Math.PI / 4 + base, l = dist(a, g); g = [a[0] + Math.cos(q) * l, a[1] + Math.sin(q) * l]; } return g; };
  const nearFirst = (e: React.MouseEvent) => { if (!draw || draw.length < 3) return false; const p = sc.current!.screen(draw[0]), r = host.current!.getBoundingClientRect(); return Math.hypot(p.x + r.left - e.clientX, p.y + r.top - e.clientY) < 14; };
  const up = (e: React.PointerEvent) => { if (!draw || !down.current || e.button !== 0 || (e.target as HTMLElement).tagName !== 'CANVAS') return; if (Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) > 5) return; if (nearFirst(e)) return close(draw); if (draw.length >= 40) return say('40 corners is the limit.'); const g = snap(e); if (g && !(draw.length && dist(g, draw[draw.length - 1]) < .5)) setDraw([...draw, g]); };

  const pts = plot?.pts ?? [], setEdge = (i: number, e: Partial<Edge>) => plot && commit({ ...plot, edges: plot.edges.map((x, j) => j === i ? { ...x, ...e } : x) });
  const kind = (i: number, k: Edge['kind']) => { const d = plot && detect(plot.pts)[i].edge; setEdge(i, k === 'neighbour' ? { kind: k, width: 0, name: undefined, est: false, set: true } : { set: true, kind: k, width: d?.kind === k ? d.width : k === 'road' ? 6 : 8, name: d?.kind === k ? d.name : undefined, est: true }); };
  const width = (i: number, w: number) => { if (!plot || !Number.isFinite(w)) return; const nm = plot.edges[i].name, v = Math.min(120, Math.max(2, w)), now = Date.now(); if (tag.current.k !== 'w' + i || now - tag.current.t > 1500) keep(plot); tag.current = { k: 'w' + i, t: now }; setPlot({ ...plot, edges: plot.edges.map((x, j) => j === i || (nm && x.name === nm && x.kind === plot.edges[i].kind) ? { ...x, width: v, est: false } : x) }); };
  const grab = (i: number, mid: boolean) => (e: React.PointerEvent) => {
    if (!plot || draw) return; e.preventDefault(); e.stopPropagation(); const s = sc.current!; let base = plot, k = i, moved = false; const from: (number | null)[] = pts.map((_, j) => j); const x0 = e.clientX, y0 = e.clientY;
    if (mid) { from.splice(i + 1, 0, i); const a = pts[i], b = pts[(i + 1) % pts.length]; k = i + 1; base = { pts: [...pts.slice(0, k), [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], ...pts.slice(k)], edges: [...plot.edges.slice(0, k), { ...plot.edges[i] }, ...plot.edges.slice(k)], hints: [...plot.hints.slice(0, k), plot.hints[i], ...plot.hints.slice(k)] }; }
    drag.current = true; s.ctl.enabled = false; let last = base;
    const mv = (ev: PointerEvent) => { if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return; const g = s.ground(ev.clientX, ev.clientY); if (!g) return; if (!moved) { moved = true; keep(plot); tag.current.k = ''; } last = { ...base, pts: base.pts.map((p, j) => j === k ? g : p) }; setPlot(last); };
    const end = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', end); removeEventListener('pointercancel', end); drag.current = false; s.ctl.enabled = true;
      if (moved) { const d = redetect(last.pts, plot.edges, from); setPlot({ pts: last.pts, edges: d.map(h => h.edge), hints: d.map(h => h.hint) }); } };
    addEventListener('pointermove', mv); addEventListener('pointerup', end); addEventListener('pointercancel', end);
  };
  const remove = (i: number) => { if (!plot || pts.length < 4) return say('A plot needs at least three corners.'); const n = pts.length, p = pts.filter((_, j) => j !== i), a = plot.edges[(i - 1 + n) % n], b = plot.edges[i]; const same = a.kind === b.kind && a.name === b.name, from = p.map((_, j) => { const o = j < i ? j : j + 1; return o === (i - 1 + n) % n ? (same ? o : null) : o; }); const d = redetect(p, plot.edges, from); commit({ pts: p, edges: d.map(h => h.edge), hints: d.map(h => h.hint) }); };
  const trim = () => { if (!plot) return; const c = trimToRoads(pts, streetsNear(pts, plot.edges)); if (!c) return say('A road lies inside this outline. Redraw the plot around it.'); if (Math.abs(ringArea(c)) < 80) return say('Too little land is left beside the road.'); const d = redetect(c, plot.edges, c.map(() => null)); commit({ pts: c, edges: d.map(h => h.edge), hints: d.map(h => h.hint) }); setSel(null); };
  const share = async () => { try { await navigator.clipboard.writeText(location.href); say('Link copied. It opens this exact plot.'); } catch { say('Copy the address bar: it holds this exact plot.'); } };
  const A = draw ? Math.abs(ringArea(cur && draw.length > 1 ? [...draw, cur] : draw)) : 0;
  const roads = plot?.edges.flatMap((e, i) => e.kind === 'road' ? [i] : []) ?? [];
  const near = useMemo(() => plot && site && !roads.length ? nearestRoad(plot.pts) : null, [plot, site]);
  const list = useMemo(() => site ? places(site) : [], [site]), lot = useMemo(() => plot ? lotOf(lots, plot.pts) : null, [plot, lots]);
  useEffect(() => { if (site) loadLots().then(setLots).catch(() => { /* asked for again when the list is opened */ }); }, [site]);
  const visit = (name: string, at: Pt, out = !inside(at, [zone])) => { setHunt(false); setPlan(true); setSel(null); setFound({ name, at, out }); sc.current?.goto(at); };

  const problem = !plot ? null : bad ? <section><h2>Cannot study this plot</h2><p className="warn">{bad}</p>{road && <p><button className="btn" onClick={trim}>Trim to the road edge</button></p>}{road && <p className="dim">The road edge is estimated from the map. If you know the road is narrower, set its width in the list of sides.</p>}<button className="btn sec" onClick={undo} disabled={!hist.current.length}>Undo last change</button></section>
        : !roads.length ? <section><h2>Which side faces the road?</h2><p className="warn">No side of this plot touches a mapped public road, and the rules depend on it.</p>{near && <><p>The closest is <b>{near.name}</b>, {n0(near.gap)} m from the {n1(dist(pts[near.i], pts[(near.i + 1) % pts.length]))} m side.</p><button className="btn" onClick={() => { setEdge(near.i, { kind: 'road', width: near.width, name: near.name, est: true, set: true }); setSel(near.i); }}>Use that side as the road front</button></>}<p className="dim" style={{ marginTop: 10 }}>Or select any side in the list of sides and set it to Road.</p></section>
        : null;

  if (fail) return <div className="fatal"><h1>Could not start</h1><p>{fail}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  return <div className={'app' + (draw ? ' drawing' : '') + (hunt ? ' hunting' : '') + (print ? ' blue' : '')}>
    <div className="stage" ref={host} onPointerDown={e => down.current = [e.clientX, e.clientY]} onPointerUp={e => { up(e); if (hunt && down.current && e.button === 0 && (e.target as HTMLElement).tagName === 'CANVAS' && Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) < 5) { const g = sc.current!.ground(e.clientX, e.clientY), l = g && shown.find(l => inside(g, [l.pts])); if (l) choose(l); } if (print && design && show.des && down.current && e.button === 0 && (e.target as HTMLElement).tagName === 'CANVAS' && Math.hypot(e.clientX - down.current[0], e.clientY - down.current[1]) < 5) { const f = sc.current!.floorAt(e.clientX, e.clientY, design); if (f) setFloor(pick1 && f.b === pick1.b && f.i === pick1.i ? null : f); } }} onPointerMove={e => { if (draw) setCur(snap(e)); else if (hunt && !e.buttons && e.pointerType === 'mouse' && (e.target as HTMLElement).tagName === 'CANVAS') { const g = sc.current!.ground(e.clientX, e.clientY), l = g && shown.find(l => inside(g, [l.pts])); setHot(l ? l.id : null); e.currentTarget.style.cursor = l ? 'pointer' : ''; } }}>
      <div className="ov" ref={ov}>
        {found && !draw && <i data-x={found.at[0]} data-y={found.at[1]}><button className={'here' + (found.out ? ' out' : '')} onClick={startDraw} disabled={found.out}>{found.out ? 'Outside the zone' : 'Draw a plot here'}</button></i>}
        {hunt && !draw && shown.map(l => <i key={'o' + l.id} data-x={l.at[0]} data-y={l.at[1]} data-fit="1"><button className={'lot ' + l.kind + (hot === l.id ? ' on' : '')} tabIndex={-1} onClick={() => choose(l)} onPointerEnter={() => setHot(l.id)} onPointerLeave={() => setHot(null)}>{n0(l.area)} m²</button></i>)}
        {print && design && show.des && (() => { const m = mast(design), t = design.buildings.reduce((a, b) => b.height > a.height ? b : a), bi = design.buildings.indexOf(t), n = t.floors.length, order = t.floors.map((_, i) => i).sort((a, b) => +(pick1?.i === b) - +(pick1?.i === a) || +(b === n - 1) - +(a === n - 1) || +!a * -1 + +!b || +((b + 1) % 5 === 0) - +((a + 1) % 5 === 0) || a - b); return <>
          <i data-x={m.p[0]} data-y={m.p[1]} data-z={m.h} data-fit="1"><span className="len tall">{n1(m.h)} m</span></i>
          {order.map(i => <i key={'l' + i} data-x={m.p[0]} data-y={m.p[1]} data-z={(t.floors[i].z0 + t.floors[i].z1) / 2} data-fit="1"><button className={'lvl' + (pick1?.b === bi && pick1.i === i ? ' on' : '')} onClick={() => setFloor(pick1?.b === bi && pick1.i === i ? null : { b: bi, i })} title={`Cut the building open at floor ${i + 1}`}>{i + 1}<em>+{n1(t.floors[i].z0)}</em></button></i>)}
          {dims.map((d, i) => <i key={'d' + i} data-x={(d.a[0] + d.b[0]) / 2} data-y={(d.a[1] + d.b[1]) / 2} data-z={(d.a[2] + d.b[2]) / 2} data-fit="1" data-v="1" data-solid="1"><span className={'dim ' + d.kind}>{d.kind === 'side' ? n1(d.m) : d.m.toFixed(2)}{d.kind === 'side' ? '' : ' m'}</span></i>)}</>; })()}
        {draw ? <>{draw.map((p, i) => <i key={i} data-x={p[0]} data-y={p[1]}><b className={'dot' + (i === 0 && draw.length > 2 ? ' first' : '')} /></i>)}
          {cur && draw.length > 0 && <i data-x={(cur[0] + draw[draw.length - 1][0]) / 2} data-y={(cur[1] + draw[draw.length - 1][1]) / 2}><span className="len live">{n1(dist(cur, draw[draw.length - 1]))} m</span></i>}</>
          : !hunt && (step === 1 || print) && pts.map((p, i) => { const q = pts[(i + 1) % pts.length], e = plot!.edges[i]; return [
            step === 1 && <i key={'v' + i} data-v="1" data-x={p[0]} data-y={p[1]}><button className="hdl" aria-label={`Corner ${i + 1}. Drag to move, double-click to remove.`} title="Drag to move. Double-click to remove." onPointerDown={grab(i, false)} onDoubleClick={() => remove(i)} /></i>,
            <i key={'m' + i} data-v="1" data-l={sel === i ? 0 : 1} data-ax={p[0]} data-ay={p[1]} data-bx={q[0]} data-by={q[1]} data-x={(p[0] + q[0]) / 2} data-y={(p[1] + q[1]) / 2}><button className={`len ${e.kind}${sel === i ? ' on' : ''}`} onClick={() => { setSel(i); setOpen(true); }} title="Click to say what this side faces">{n1(dist(p, q))} m</button></i>,
            sel === i && <i key={'a' + i} data-x={p[0] * .7 + q[0] * .3} data-y={p[1] * .7 + q[1] * .3}><button className="hdl add" aria-label="Drag to add a corner" title="Drag to add a corner" onPointerDown={grab(i, true)} /></i>]; })}
      </div>
      {!site && <div className="load" role="status"><Logo /><b>Plot Study</b><span>Building the Saphan Khwai area in 3D</span><i /></div>}
    </div>

    <div className="tools" role="toolbar" aria-label="View">
      {draw ? <><span className="msg">{draw.length === 0 ? 'Mark the first corner of the plot. Drag to move the map.' : draw.length < 3 ? <>Mark the next corner.<span className="mouse"> Hold Shift for 45° angles.</span></> : `${n0(A)} m². Mark the first corner again, or press Finish.`}</span><button onClick={() => setDraw(draw.slice(0, -1))} disabled={!draw.length}>Undo</button><button className="hot" onClick={() => close(draw)} disabled={draw.length < 3}>Finish</button><button onClick={cancel}>Cancel</button></>
        : <><button className="hot" onClick={startDraw} disabled={!site}><Ico d="draw" />Draw<span> a plot</span></button><i className="bar" /><span className="two" role="group" aria-label="Camera"><button aria-pressed={!plan && !blue} onClick={() => { setBlue(false); if (plan) { setPlan(false); sc.current?.tilt(false); } }}>3D<span> view</span></button><button aria-pressed={print} title="Line drawing with dimensions" onClick={() => { setBlue(true); if (hunt) home(); else if (plan) { setPlan(false); sc.current?.tilt(false); } }}>Blueprint</button><button aria-pressed={plan} onClick={() => { if (!plan) { setPlan(true); sc.current?.tilt(true); } }}>Map<span> view</span></button></span><i className="bar wide" /><button className="wide tick" aria-pressed={show.env} title="The space the rules leave free to build in" onClick={() => setShow({ ...show, env: !show.env })}><Ico d="ok" />Allowed space</button><button className="wide tick" aria-pressed={show.des} title="The chosen design" onClick={() => setShow({ ...show, des: !show.des })}><Ico d="ok" />Building</button><i className="bar" /><button className="sq" aria-label="Centre on the plot" title="Centre on the plot" onClick={() => { setFound(null); setHunt(false); if (plot) sc.current?.focus(pts, design?.height ?? 40, plan); }}><Ico d="aim" /></button><button className="sq wide" aria-label="Copy link" title="Copy a link to this plot" onClick={share}><Ico d="link" /></button><button className="sq" aria-label="Undo" onClick={undo} disabled={!hist.current.length} title="Undo (Ctrl+Z)"><Ico d="undo" /></button></>}
    </div>
    <div className="zoom"><button aria-label="Zoom in" onClick={() => sc.current?.zoom(.7)}>+</button><button aria-label="Zoom out" onClick={() => sc.current?.zoom(1.4)}>−</button></div>
    {!draw && !found && !hunt && !problem && res && design && <div className={'sum' + (open ? '' : ' low')}>
      <div className="picks" role="group" aria-label="Designs for this plot">{res.designs.map(x => <button key={x.id} aria-label={x.name} title={`${x.name}, ${n0(x.gfa)} m²`} aria-pressed={design.id === x.id} onClick={e => { setPick(x.id); if (!show.des) setShow({ ...show, des: true }); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' }); }}>{x.name.split(' ')[0]}</button>)}</div>
      <dl aria-label="This design"><div><dt>Floor area</dt><dd>{n0(design.gfa)} m²</dd></div><div><dt>{use === 'condo' ? 'Units' : use === 'hotel' ? 'Rooms' : 'Office space'}</dt><dd>{use === 'office' ? `${n0(design.usable * .78)} m²` : n0(design.units)}</dd></div><div><dt>Height</dt><dd>{n1(design.height)} m</dd></div><div><dt>Rules passed</dt><dd className={design.checks.every(c => c.ok) ? 'yes' : 'no'}>{design.checks.filter(c => c.ok).length} of {design.checks.length}</dd></div></dl></div>}
    {print && design && show.des && !found && !problem && <Floors d={design} pick={pick1} set={setFloor} low={!open} />}
    {site && <Compass sc={sc} hide={!!draw} plan={plan} />}
    {!draw && plot && <div className={'panel' + (open ? '' : ' shut')} ref={panel}>
      <header><Logo /><h1>Plot Study</h1><p>Bangkok zone Y.9-10</p><button className="fold" aria-expanded={open} aria-label={open ? 'Shrink the panel' : 'Open the panel'} onClick={() => setOpen(!open)} /></header>
      <nav className="steps" aria-label="Steps">{STEPS.map((x, i) => <button key={x} aria-current={step === i + 1 ? 'step' : undefined} className={step > i + 1 ? 'done' : ''} onClick={() => go(i + 1 as Step)}><i>{step > i + 1 ? '✓' : i + 1}</i>{x}</button>)}</nav>
      {!open && problem && <button className="mobwarn" onClick={() => setOpen(true)}>{bad || 'No side of this plot faces a mapped public road.'} <u>Show</u></button>}
      <div className="body" key={step} ref={body}>
        {step === 2 && <section><h2>Building type</h2><div className="seg" role="radiogroup" aria-label="Building type">{(Object.keys(USES) as Use[]).map(u => <button key={u} role="radio" aria-checked={use === u} onClick={() => { setUse(u); setSize(SIZE[u][0]); }}>{u === 'condo' ? 'Condo' : USES[u].label}</button>)}</div>
        {use !== 'office' && <label className="rng"><span>Average {use === 'condo' ? 'unit' : 'room'} <b>{size} m²</b></span><input type="range" min={SIZE[use][1]} max={SIZE[use][2]} value={size} onChange={e => setSize(+e.target.value)} />{use === 'condo' && <small>{size >= 60 ? 'Units of 60 m² or more need one car space each.' : 'Under 60 m², parking follows floor area instead of units.'}</small>}</label>}</section>}
        <div aria-live="polite">{!hunt && problem}</div>
        {step === 1 && hunt && <section className="hunt"><h2>Open land in this zone<button className="back" onClick={home}>Back to my plot</button></h2>
          <p className="dim">{lots.length} pieces with little or nothing built on them in satellite images from {SEEN}. Open does not mean vacant or for sale.</p><p className="dim">Floor area is the largest {USES[use].label.toLowerCase()} design that passes the rules.</p>
          <div className="kinds" role="group" aria-label="Kinds of land">{(Object.keys(KINDS) as Kind[]).map(k => <button key={k} className={k} aria-pressed={!hide.includes(k)} onClick={() => setHide(hide.includes(k) ? hide.filter(x => x !== k) : [...hide, k])}><i />{KINDS[k].name}<span>{lots.filter(l => l.kind === k).length}</span></button>)}</div>
          <div className="seg s" role="group" aria-label="Order"><button aria-pressed={sort === 'area'} onClick={() => setSort('area')}>Largest land</button><button aria-pressed={sort === 'gfa'} onClick={() => setSort('gfa')} disabled={!done}>{done ? 'Most floor area' : 'Working out floor area'}</button></div>
          <ol>{shown.map(l => <li key={l.id}><button className={hot === l.id ? 'on' : ''} onClick={() => choose(l)} onPointerEnter={() => setHot(l.id)} onPointerLeave={() => setHot(null)} onFocus={() => setHot(l.id)} onBlur={() => setHot(null)}><i className={l.kind} /><span><b>{n0(l.area)} m²</b>{l.road}, {+l.width.toFixed(1)} m</span><span>{FK(l) in fits ? <><b>{fits[FK(l)] ? n0(fits[FK(l)]) + ' m²' : 'None fits'}</b>{fits[FK(l)] ? 'floor area' : 'under the rules'}</> : <em>…</em>}</span></button></li>)}</ol>
          {!shown.length && <p className="dim">Turn on at least one kind of land above.</p>}
          <p className="dim">Outlines come from mapped buildings and roads, not title deeds. Gardens, condo grounds, schools, temples and yards in use are left out. Road widths are estimates.</p></section>}
        {step === 1 && !hunt && <>
      <section className="find"><h2>Find another plot</h2><Search list={list} from={pts[0]} done={!found} onGo={visit} />
        {found ? <div className="found" role="status"><p><b>{found.name}</b>{found.out ? 'Outside zone Y.9-10, so the rules here do not apply.' : 'Now mark the corners of the plot on the map.'}</p>{!found.out && <button className="hot" onClick={startDraw}>Draw a plot here</button>}<button onClick={home}>Back to my plot</button></div>
          : <><button className="own" onClick={startDraw}><Ico d="draw" />Draw a plot on the map</button><button className="own land" onClick={openHunt} disabled={!site}><Ico d="aim" />Find open land</button><p className="or">Or open an example</p><div className="ex">{EXAMPLES.map(x => <button key={x.name} onClick={() => { commit(make(x.pts)); setSel(null); setPlan(false); sc.current?.focus(x.pts, 60); }}><b>{x.name}</b><span>{x.note}</span></button>)}</div></>}</section>
      {lot && <section className="found" role="status"><p><b>Open land, {KINDS[lot.kind].one}</b>Little or nothing was built here in satellite images from {SEEN}. Check who owns it, whether it is in use, and the outline on the title deed.</p><a href={`https://www.google.com/maps/@${toWorld(lot.at).map(v => v.toFixed(6)).join(',')},19z/data=!3m1!1e3`} target="_blank" rel="noopener noreferrer">Look at it on Google Maps</a><button onClick={openHunt}>Back to the list</button></section>}
      <section><h2>Your plot</h2><p className="big">{n0(Math.abs(ringArea(pts)))} m²<small>{rai(Math.abs(ringArea(pts)))}</small></p>
        {cleared > 0 && <p className="dim">{cleared} existing building{cleared > 1 ? 's' : ''} on the plot treated as cleared.</p>}
        <h3>What each side faces <small>Select one to change it</small></h3>
        <ul className="sides">{plot.edges.map((e, i) => <li key={i} className={sel === i ? 'on' : ''}>
          <button className="row" aria-expanded={sel === i} onClick={() => setSel(sel === i ? null : i)}><i className={'sw ' + e.kind} /><span>{e.kind === 'neighbour' ? 'Neighbour' : e.name ?? KL[e.kind]}</span><em>{e.kind === 'neighbour' ? '' : `${e.width} m wide${e.est ? ' (est.)' : ''}`}</em><b>{n1(dist(pts[i], pts[(i + 1) % pts.length]))} m</b></button>
          {sel === i && <div className="ed"><div className="seg s">{(['road', 'neighbour', 'canal'] as const).map(k => <button key={k} aria-pressed={e.kind === k} onClick={() => e.kind !== k && kind(i, k)}>{KL[k]}</button>)}</div>
            {e.kind !== 'neighbour' && <label className="rng"><span>{e.kind === 'road' ? 'Road reserve width' : 'Canal width'} <span className="num"><input type="number" min={2} max={120} step={.5} value={e.width} onChange={x => width(i, +x.target.value)} /> m</span></span><input type="range" min={3} max={60} step={.5} value={Math.min(60, e.width)} onChange={x => width(i, +x.target.value)} />{e.kind === 'road' && <small>Setback {n1(roadSetback(e.width))} m under cl.50. {e.est ? 'Width is estimated from the map. Confirm it with the district office.' : 'Width set by you.'}</small>}</label>}
            {plot.hints[i] && <small>{plot.hints[i]}</small>}</div>}</li>)}</ul>
        {roads.length > 0 && !res?.high && res && <p className="note">No tower here: {res.frontage < 12 ? `one side must run at least 12 m along a public road; this has ${n1(res.frontage)} m.` : `the road must be at least 10 m wide; this one is ${res.row} m.`}</p>}</section>
        </>}
        {step > 1 && !problem && (!res ? <section><p className="dim">Working it out…</p></section> : <Results {...{ res, design, use, size, rule, cut, klass, setRule, step }} onPick={d => setPick(d.id)} />)}
        {step !== 2 && <section className="src"><details><summary>Sources and limits</summary><p>Rules: Bangkok Comprehensive Plan MR 2556 (zone Y.9), Ministerial Regulation 33, BMA Building Ordinance 2544. The 4th plan revision is still a draft and is not used.</p><p>Zone edge comes from the official BMA map. Buildings © OpenStreetMap contributors, Overture Maps, Microsoft, Google (ODbL). Untagged heights are estimated from Google Open Buildings 2.5D (CC BY 4.0), typically within about 2 m.</p><p>Not covered: airport height limits, soil, private easements and basement floors. A concept study, not a permit check.</p></details></section>}
      </div>
      <footer>{step > 1 && <button onClick={() => go(step - 1 as Step)}>Back</button>}{step === 1 ? <button className="go" disabled={!!problem} onClick={() => go(2)}>Choose a building</button> : step === 2 ? <button className="go" disabled={!!problem || !design} onClick={() => go(3)}>See the rules</button> : <button className="go" onClick={share}>Copy link to this plot</button>}</footer>
    </div>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

function Results({ res, design: d, use, size, rule, cut, klass, setRule, step, onPick }: { step: Step; res: Result; design: Design | null; use: Use; size: number; rule: RuleId | null; cut: number | null; klass: 'low' | 'high'; setRule: (r: RuleId | null) => void; onPick: (d: Design) => void }) {
  const env = res.env[klass];
  if (step === 2) return <>
    <section><h2>Designs that fit</h2>
      {res.designs.length === 0 && <p className="warn">No building worth putting up fits this plot under these rules.</p>}
      <div className="cards">{res.designs.map(x => <button key={x.id} aria-pressed={d?.id === x.id} onClick={() => onPick(x)}><Mass d={x} /><b>{x.name}</b><span>{x.floors} floors, {n1(x.height)} m</span><strong>{n0(x.gfa)} m²</strong><i style={{ width: `${Math.min(100, x.gfa / res.maxGfa * 100)}%` }} /></button>)}</div>
      {res.rejected.length > 0 && <details className="rej" open={!res.designs.length || undefined}><summary>{res.rejected.length} option{res.rejected.length > 1 ? 's' : ''} ruled out</summary>{res.rejected.map((x, i) => <p key={i}><b>{x.name}.</b> {x.why}</p>)}</details>}</section>
    {d && <section><p className="blurb">{d.blurb}</p>
      <dl className="kpi"><div><dt>Floor area</dt><dd>{n0(d.gfa)}<small> m²</small></dd></div><div><dt>FAR used</dt><dd>{d.far.toFixed(2)}<small> of 7</small></dd></div>{use === 'office' ? <div><dt>Office space</dt><dd>{n0(d.usable * .78)}<small> m² net</small></dd></div> : <div><dt>{use === 'condo' ? 'Units' : 'Rooms'}</dt><dd>{n0(d.units)}<small> of {size} m²</small></dd></div>}<div><dt>Cars</dt><dd>{n0(d.cars)}</dd></div></dl>
      <p className="limit"><b>What stops it growing</b>{d.limit.why}</p></section>}
  </>;
  return <>
    {!d ? <section><p className="warn">No building worth putting up fits this plot, so there is nothing to check.</p></section> : <>
      <section><p className="pick"><Mass d={d} /><span><b>{d.name}</b>{n0(d.gfa)} m², {d.floors} floors, {n1(d.height)} m</span></p></section>
      <section><h2>Checks <span className="pill">{d.checks.filter(c => c.ok).length} of {d.checks.length} pass</span></h2><p className="dim">Select a rule to see it in the model.</p>
        <ul className="checks">{d.checks.map(c => <Row key={c.id} c={c} on={rule === c.id} cut={cut} klass={klass} far={env.farLevel} onClick={() => setRule(rule === c.id ? null : c.id)} />)}</ul></section>
      <section><h2>Floor areas</h2><Schedule d={d} use={use} /></section>
      <section><h2>Confirm before you rely on this</h2><ul className="todo"><li>Road width on the title deed or at the district office. It drives the height and setback rules.</li>{klass === 'high' && <li>That the {res.row} m width continues to another public road of the same width (MR33 cl.2).</li>}{((use !== 'office' && (d.units >= 80 || d.gfa >= 4000)) || (use === 'office' && (d.height >= 23 || d.gfa >= 10000))) && <li>An environmental impact assessment (EIA) is likely at this size.</li>}<li>Airport height limits for this site. We found no published figure either way.</li></ul></section></>}
  </>;
}
const far = (m: number) => m < 950 ? `${Math.max(10, Math.round(m / 10) * 10)} m` : `${(m / 1000).toFixed(1)} km`;
/** The matching letters of a name, in bold. */
function Bold({ s, at }: { s: string; at: [number, number][] }) { const on = new Array<boolean>(s.length).fill(false); at.forEach(([a, z]) => on.fill(true, a, z)); const o: { t: string; b: boolean }[] = []; for (let i = 0; i < s.length; i++) { const l = o[o.length - 1]; if (l && l.b === on[i]) l.t += s[i]; else o.push({ t: s[i], b: on[i] }); } return <>{o.map((x, i) => x.b ? <mark key={i}>{x.t}</mark> : x.t)}</>; }
/** Search box that suggests streets and stations as you type. */
function Search({ list, from, done, onGo }: { list: Place[]; from: Pt; done: boolean; onGo: (name: string, at: Pt, out?: boolean) => void }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState(false), [i, setI] = useState(-1), box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (done) setQ(''); }, [done]);
  const g = q.match(/^\s*(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)\s*$/), at = g && toLocal(Math.min(+g[1], +g[2]), Math.max(+g[1], +g[2])), near = !!at && Math.hypot(...at) <= 2000;
  const hits = useMemo(() => open && !g ? suggest(list, q, from) : [], [list, q, from, open]);
  const go = (name: string, p: Pt, out?: boolean) => { setQ(name); setOpen(false); setI(-1); box.current?.blur(); onGo(name, p, out); };
  const pick = (k: number) => { if (at) { if (near) go(q.trim(), at); } else if (hits[k]) go(hits[k].place.name, hits[k].place.at, hits[k].place.out); };
  const key = (e: React.KeyboardEvent) => { const n = at ? +near : hits.length; if (e.key === 'Enter') { e.preventDefault(); if (q.trim() || i >= 0) pick(Math.max(0, i)); } else if (e.key === 'Escape') { setOpen(false); setI(-1); } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && n) { e.preventDefault(); setOpen(true); setI(e.key === 'ArrowDown' ? (i + 1) % n : (i <= 0 ? n : i) - 1); } };
  const row = (k: number, icon: string, a: React.ReactNode, b: React.ReactNode, f: () => void) => <li key={k} id={'sug' + k} role="option" aria-selected={i === k} onMouseEnter={() => setI(k)} onClick={f}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={icon} /></svg><span>{a}<small>{b}</small></span></li>;
  return <div className="search"><input ref={box} role="combobox" aria-expanded={open} aria-controls="sug" aria-autocomplete="list" aria-activedescendant={open && i >= 0 ? 'sug' + i : undefined} aria-label="Find a street, station or coordinates" placeholder="Search a street or station" autoComplete="off" spellCheck={false} enterKeyHint="search" value={q} onFocus={e => { setOpen(true); e.target.select(); }} onBlur={() => { setOpen(false); setI(-1); }} onChange={e => { setQ(e.target.value); setOpen(true); setI(-1); }} onKeyDown={key} />
    {q && <button className="clr" aria-label="Clear search" onMouseDown={e => e.preventDefault()} onClick={() => { setQ(''); setI(-1); box.current?.focus(); setOpen(true); }}>×</button>}
    {open && <div className="sug" onMouseDown={e => e.preventDefault()}>{!q.trim() && <p>Close to your plot</p>}
      {at ? near ? <ul id="sug" role="listbox">{row(0, PIN, q.trim(), 'Go to these coordinates', () => pick(0))}</ul> : <p role="status">Those coordinates are outside the area covered here.</p>
        : hits.length ? <ul id="sug" role="listbox">{hits.map((h, k) => row(k, h.place.station ? TRAIN : PIN, <Bold s={h.place.name} at={h.name} />, <>{h.place.th && h.place.th !== h.place.name && <span lang="th"><Bold s={h.place.th} at={h.th} /> · </span>}{h.place.out ? 'outside the zone' : far(h.away) + ' from your plot'}</>, () => pick(k)))}</ul>
          : <p role="status">No street or station like “{q.trim()}” in this area.</p>}</div>}
  </div>;
}
const PIN = 'M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.500a2.500 2.500 0 0 1 0 5z', TRAIN = 'M7 2h10a3 3 0 0 1 3 3v10a3 3 0 0 1-3 3l2 3h-2.500l-2-3h-5l-2 3H5l2-3a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3zm-1 4v5h12V6zm2.500 7.500a1.250 1.250 0 1 0 0 2.500 1.250 1.250 0 0 0 0-2.500zm7 0a1.250 1.250 0 1 0 0 2.500 1.250 1.250 0 0 0 0-2.500z';
const I = { draw: 'M4 20l4.500-1L19 8.500 15.500 5 5 15.500z', undo: 'M9 7L4.500 11.500 9 16M5 11.500h9a5 5 0 0 1 0 10h-2', aim: 'M12 3v4m0 10v4M3 12h4m10 0h4M12 8.500a3.500 3.500 0 1 0 0 7 3.500 3.500 0 0 0 0-7z', link: 'M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700L12 17', ok: 'M5 12.500l4.500 4.500L19 7.500' };
const Ico = ({ d }: { d: keyof typeof I }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={I[d]} /></svg>;
const Logo = () => <svg className="logo" viewBox="0 0 32 32" aria-hidden="true"><path d="M4 26 12 6l16 5-4 15z" /></svg>;
const STEPS = ['Site', 'Building', 'Rules']; type Step = 1 | 2 | 3;
/** Side view of a design, drawn from its real floors. Parking is paler. */
function Mass({ d }: { d: Design }) {
  const fl = d.buildings.flatMap(b => b.floors), xs = fl.flatMap(f => f.poly.flatMap(r => r.map(p => p[0]))), a = Math.min(...xs), w = Math.max(...xs) - a, k = Math.min(96 / w, 52 / Math.max(48, d.height));
  return <svg className="mass" viewBox="0 0 100 54" aria-hidden="true">{fl.flatMap((f, i) => f.poly.filter(r => ringArea(r) > 0).map((r, j) => { const x = r.map(p => p[0]), l = Math.min(...x), h = Math.max(...x); return <rect key={i + '-' + j} x={50 + (l - a - w / 2) * k} y={53 - f.z1 * k} width={(h - l) * k} height={Math.max(.8, (f.z1 - f.z0) * k - .5)} className={f.parking > f.area / 2 ? 'pk' : ''} />; }))}</svg>;
}
/** Every storey as a section through the building: level, use and area. Choosing one cuts the model open there. */
function Floors({ d, pick, set, low }: { d: Design; pick: Pick | null; set: (p: Pick | null) => void; low: boolean }) {
  const [tab, setTab] = useState(0), b = Math.min(pick?.b ?? tab, d.buildings.length - 1), B = d.buildings[b], n = B.floors.length, most = Math.max(...B.floors.map(f => f.area)), f = pick && B.floors[pick.i];
  const step = (k: number) => { const i = pick ? pick.i + k : k > 0 ? 0 : n - 1; set(i < 0 || i >= n ? null : { b, i }); }, name = (s: string) => s[0].toUpperCase() + s.slice(1);
  const which = d.buildings.length > 1 ? `Block ${String.fromCharCode(65 + b)}, floor` : 'Floor';
  return <div className={'floors' + (low ? ' low' : '')} role="group" aria-label="Floors">
    <h2>Floors <small>{f ? '' : 'Pick one to cut it open'}</small>{f && <button onClick={() => set(null)}>Show all</button>}</h2>
    {d.buildings.length > 1 && <div className="seg s">{d.buildings.map((_, i) => <button key={i} aria-pressed={i === b} onClick={() => { setTab(i); set(null); }}>Block {String.fromCharCode(65 + i)}</button>)}</div>}
    <ol onKeyDown={e => { const k = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0; if (k) { e.preventDefault(); e.stopPropagation(); step(k); } }}>{B.floors.map((x, i) => <li key={i}><button aria-pressed={pick?.i === i} aria-label={`Floor ${i + 1}, ${x.label}, ${n0(x.area)} m²`} onClick={() => set(pick?.i === i ? null : { b, i })}><b>{i + 1}</b><i><u style={{ width: `${x.area / most * 100}%` }}><s style={{ width: `${Math.min(100, x.parking / x.area * 100)}%` }} /></u></i><span>{n0(x.area)}</span></button></li>).reverse()}</ol>
    {f && pick ? <dl><div className="full"><dt>{which} {pick.i + 1}</dt><dd>{name(f.label)}</dd></div><div><dt>Floor area</dt><dd>{n1(f.area)} m²</dd></div><div><dt>Level</dt><dd>+{n1(f.z0)} m</dd></div><div><dt>Storey height</dt><dd>{(f.z1 - f.z0).toFixed(2)} m</dd></div><div><dt>Parking</dt><dd>{f.parking > .5 ? `${n0(f.parking)} m²` : 'None'}</dd></div></dl> : <p className="key"><i /> Building <i className="pk" /> Parking <span>m²</span></p>}
    <div className="stepper"><button aria-label="Floor down" onClick={() => step(-1)}>−</button><p>{f && pick ? <><b>{which} {pick.i + 1}, +{n1(f.z0)} m</b>{name(f.label)}, {n0(f.area)} m²</> : <><b>All {n} floors</b>Tap + to cut the building open</>}</p><button aria-label="Floor up" onClick={() => step(1)}>+</button></div>
  </div>;
}
/** Turning the view: buttons, a compass, keys, and a hint until the view has been turned once. */
function Compass({ sc, hide, plan }: { sc: React.RefObject<Scene | null>; hide: boolean; plan: boolean }) {
  const [on, setOn] = useState(false), [tip, setTip] = useState(() => { try { return !localStorage.turned; } catch { return true; } });
  const seen = () => { setTip(false); try { localStorage.turned = 1; } catch { /* private window */ } }, turn = (d: number) => { sc.current?.spin(d); seen(); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (hide || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).matches?.('input')) return; const d = e.key === 'q' || e.key === 'ArrowLeft' ? -30 : e.key === 'e' || e.key === 'ArrowRight' ? 30 : 0; if (d) { e.preventDefault(); turn(d); } };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  });
  useEffect(() => { if (hide) sc.current?.orbit(false); }, [hide]);
  useEffect(() => { const t = setTimeout(() => setTip(false), 12000); return () => clearTimeout(t); }, []);
  if (hide) return null;
  return <div className="view">
    {tip && !plan && <p className="tip"><span className="mouse">Drag to turn the view. Right-drag to move, scroll to zoom.</span><span className="touch">Drag to turn, pinch to zoom</span><button aria-label="Hide this tip" onClick={seen}>×</button></p>}
    <div className="compass" role="toolbar" aria-label="Turn the view"><button aria-label="Turn left" title="Turn left (Q)" onClick={() => turn(-45)}>↺</button><button className="n" aria-label="Face north" title="Face north" onClick={() => turn(-(sc.current?.heading() ?? 0))}><i id="needle"><b>N</b></i></button><button aria-label="Turn right" title="Turn right (E)" onClick={() => turn(45)}>↻</button><button className="orb" aria-pressed={on} onClick={() => { const s = sc.current; if (!s) return; s.onHalt = () => setOn(false); s.orbit(!on); setOn(!on); seen(); }}>{on ? 'Stop' : 'Orbit'}</button></div>
  </div>;
}
function Row({ c, on, cut, klass, far, onClick }: { c: Check; on: boolean; cut: number | null; klass: string; far: number | null; onClick: () => void }) {
  const r = RULES[c.id];
  return <li className={on ? 'on' : ''}><button aria-expanded={on} onClick={onClick}><i className={c.ok ? 'ok' : 'no'} aria-label={c.ok ? 'Pass' : 'Fail'}>{c.ok ? '✓' : '✕'}</i><span><b>{r.title}</b><em>{c.got}</em></span><small>{c.need}</small></button>
    {on && <div><p>{r.plain}</p>{CUTS.includes(c.id) && <p className="cut">{cut === null ? 'Measuring…' : cut < 1 ? 'Takes nothing away here: another rule is stricter.' : `Shown in red: ${n0(cut)} m³ this rule alone takes away${klass === 'high' ? ' in the first 90 m' : ' below 23 m'}.`}</p>}{c.id === 'far' && far && <p className="cut">Filling the allowed space would use up the ratio at {n0(far)} m, the red line in the model.</p>}<p className="cite">{r.cite}{r.th && <span lang="th"> {r.th}</span>}</p></div>}</li>;
}
function Schedule({ d }: { d: Design; use: Use }) {
  const rows: { b: number; from: number; to: number; area: number; label: string; n: number; pk: number }[] = [];
  d.buildings.forEach((b, bi) => b.floors.forEach((f, i) => { const l = rows[rows.length - 1], t = +f.area.toFixed(1); if (l && l.b === bi && l.area === t && l.label === f.label && Math.abs(l.pk / l.n - f.parking) < .1) { l.to = i + 1; l.n++; l.pk += f.parking; } else rows.push({ b: bi, from: i + 1, to: i + 1, area: t, label: f.label, n: 1, pk: f.parking }); }));
  const multi = d.buildings.length > 1;
  return <table><thead><tr><th>Floor</th><th>Use</th><th>Each</th><th>Total m²</th></tr></thead><tbody>{rows.map((r, i) => <tr key={i}><td>{multi && `${String.fromCharCode(65 + r.b)} `}{r.from === r.to ? r.from : `${r.from}–${r.to}`}</td><td>{r.label[0].toUpperCase() + r.label.slice(1)}</td><td>{n1(r.area)}</td><td>{n1(r.area * r.n)}</td></tr>)}</tbody>
    <tfoot><tr><td colSpan={3}>All floors</td><td>{n1(rows.reduce((s, r) => s + r.area * r.n, 0))}</td></tr><tr><td colSpan={3}>of which parking ({d.cars} cars at 30 m²)</td><td>{n1(d.parking)}</td></tr></tfoot></table>;
}
