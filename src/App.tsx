import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Scene } from './scene'; import { client } from './client';
import { detect, EXAMPLES, load, nearestRoad, pairs, redetect, streetsNear, toLocal, type SiteData } from './site';
import { onRoad, trimToRoads, type Design, type Input, type Result } from './engine'; import { RULES, USES, roadSetback, type Edge, type RuleId, type Use } from './engine/rules';
import { dist, ringArea, selfIntersects, type Pt, type Ring } from './engine/geom'; import type { Check } from './engine/check';

const n0 = (v: number) => Math.round(v).toLocaleString('en-US'), n1 = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const rai = (m: number) => { const w = m / 4; return `${Math.floor(w / 400)}-${Math.floor(w % 400 / 100)}-${Math.round(w % 100)} rai`; };
const CUTS: RuleId[] = ['roadSetback', 'boundary', 'plane', 'canal', 'splay'], KL = { road: 'Road', neighbour: 'Neighbour', canal: 'Canal' } as const, SIZE: Record<Use, [number, number, number]> = { condo: [35, 22, 120], hotel: [28, 18, 60], office: [100, 100, 100] };
interface Plot { pts: Ring; edges: Edge[]; hints: (string | undefined)[] }
const make = (pts: Ring): Plot => { const h = detect(pts); return { pts, edges: h.map(x => x.edge), hints: h.map(x => x.hint) }; };
const K = 'rnco'; // hash edge codes: road, neighbour, canal
function encode(p: Plot, use: Use, u: number) { return `#p=${p.pts.map(q => q.map(v => Math.round(v * 10)).join(',')).join(';')}&e=${p.edges.map(e => K['road neighbour canal'.split(' ').indexOf(e.kind)] + (e.kind === 'neighbour' ? '' : e.width)).join(',')}&u=${use}&s=${u}`; }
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
  const [show, setShow] = useState({ env: true, des: true }), [plan, setPlan] = useState(false), [sel, setSel] = useState<number | null>(null), [cleared, setCleared] = useState(0), [toast, setToast] = useState(''), [tab, setTab] = useState<'left' | 'right' | null>(null);
  const tag = useRef({ k: '', t: 0 }); const hist = useRef<Plot[]>([]), drag = useRef(false);
  const zone = useMemo(() => site ? pairs(site.zone) : [], [site]);
  const design: Design | null = res?.designs.find(d => d.id === pick) ?? res?.designs[0] ?? null, klass = design?.klass ?? (res?.high ? 'high' : 'low');
  const input = useMemo<Input | null>(() => plot && site ? { pts: plot.pts, edges: plot.edges, use, unitSize: size, platforms: site.plat.map(p => pairs(p)), streets: streetsNear(plot.pts, plot.edges) } : null, [plot, use, size, site]);

  useEffect(() => {
    let s: Scene | null = null, off = false; ask.current = client();
    (async () => {
      try { const [d] = await Promise.all([load(), Promise.race([document.fonts.load('600 40px "Instrument Sans Variable"').catch(() => 0), new Promise(r => setTimeout(r, 1500))])]); if (off) return; s = new Scene(host.current!, d); sc.current = s; const h = decode(location.hash), p = h?.p ?? make(EXAMPLES[0].pts); if (h) { setUse(h.use); setSize(h.size); } sessionStorage.removeItem('r'); setSite(d); setPlot(p); s.focus(p.pts, 60, false, 1); }
      catch (e) { setFail(/WebGL/i.test(String(e)) ? 'This browser has 3D graphics (WebGL) switched off. Turn on hardware acceleration and reload.' : String((e as Error).message ?? e)); }
    })(); return () => { off = true; s?.dispose(); };
  }, []);

  useEffect(() => { // solve
    if (!input) return; if (selfIntersects(input.pts)) { setRes(null); setRoad(false); setBad('The outline crosses itself. Move a corner so that no sides cross.'); return; }
    ask.current!({ t: 'solve', input, zone }, (r: Result | null, e) => { if (!r) { setBad('Something went wrong with this shape: ' + e); setRes(null); return; } if (r.error) { setBad(r.error); setRoad(!!r.road); setRes(null); } else { setBad(''); setRes(r); } });
  }, [input, zone]);
  useEffect(() => { if (plot && !drag.current) { const h = encode(plot, use, size); if (h !== location.hash) history.replaceState(null, '', h); } }, [plot, use, size]);
  useEffect(() => { const f = () => { const h = decode(location.hash); if (h) { setPlot(h.p); setUse(h.use); setSize(h.size); sc.current?.focus(h.p.pts, 60); } }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  useEffect(() => { const s = sc.current; if (!s) return; if (draw) { s.setPlot(cur ? [...draw, cur] : draw, false, true); return; } s.setPlot(plot?.pts ?? null, true, plan); if (plot) { setCleared(s.clear(plot.pts).n); if (!drag.current) s.aim(plot.pts); } }, [plot, draw, cur, site, plan]);
  useEffect(() => { const s = sc.current; if (!s) return; const on = !draw && !!res; s.setEnvelope(on ? res!.env[klass] : null, show.env); s.setDesign(on ? design : null, use, show.des, rule); }, [res, design, klass, show, draw, rule]);
  useEffect(() => { const s = sc.current; setCut(null); if (!s) return; if (!rule || !CUTS.includes(rule) || !input || !res || draw) { s.setCut(null); return; } let live = true; ask.current!({ t: 'cut', input, k: klass, rule }, r => { if (live && r) { s.setCut(r); setCut(r.volume); } }); return () => { live = false; }; }, [rule, res, klass, draw]);

  // overlay handles follow the camera without re-rendering React
  const place = useCallback(() => { const s = sc.current, o = ov.current; if (!s || !o) return; for (const el of o.children as unknown as HTMLElement[]) { const p = s.screen([+el.dataset.x!, +el.dataset.y!]); const L = +(el.dataset.l ?? 0), b = L && s.screen([+el.dataset.bx!, +el.dataset.by!]), a = L && s.screen([+el.dataset.ax!, +el.dataset.ay!]); if (a && b && Math.hypot(a.x - b.x, a.y - b.y) < 44) p.vis = false; el.style.transform = `translate(${p.x}px,${p.y}px)`; el.style.visibility = p.vis ? 'visible' : 'hidden'; } }, []);
  useEffect(() => { if (sc.current) sc.current.onFrame = place; place(); });
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(t => t === m ? '' : t), 3500); };
  const keep = (p: Plot | null) => { if (p) hist.current.push(p); if (hist.current.length > 50) hist.current.shift(); };
  const commit = (p: Plot) => { keep(plot); tag.current.k = ''; setPlot(p); };
  const undo = () => { const p = hist.current.pop(); tag.current.k = ''; if (p) { setPlot(p); setSel(null); } };
  const startDraw = () => { setDraw([]); setCur(null); setSel(null); setRule(null); setPlan(true); setTab(null); sc.current?.tilt(true); };
  const cancel = () => { setDraw(null); setCur(null); setPlan(false); sc.current?.tilt(false); };
  const close = (r: Ring) => { if (r.length < 3) { say('A plot needs at least three corners.'); return; } if (selfIntersects(r)) { say('The outline would cross itself. Undo the last corner or move it.'); return; } let c = ringArea(r) < 0 ? [...r].reverse() : r; const st = streetsNear(c), o = onRoad(c, st), t = o && !o.through ? trimToRoads(c, st) : null; if (o && t && Math.abs(ringArea(t)) > 80) { c = t; say(`Trimmed ${n0(o.area)} m² that lay on ${o.name}.`); } commit(make(c)); setDraw(null); setCur(null); setPlan(false); sc.current?.focus(c, 60); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement).matches?.('input')) return; if (draw) { if (e.key === 'Escape') cancel(); if (e.key === 'Enter') close(draw); if (e.key === 'Backspace' || (e.key === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); setDraw(draw.slice(0, -1)); } } else if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); } else if (e.key === 'Escape') { setSel(null); setRule(null); } };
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
  const names = useMemo(() => { const m = new Map<string, Pt>(); for (const r of site?.roads ?? []) if (r.n && !r.b && r.k !== 'service' && !m.has(r.n)) { const c = pairs(r.c), q = c[c.length >> 1]; if (Math.abs(q[0]) < 1000 && Math.abs(q[1]) < 1250) m.set(r.n, q); } return m; }, [site]);
  const find = (v: string) => { const g = v.match(/^\s*(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)\s*$/); let p: Pt | undefined = names.get(v); if (g) { const a = +g[1], b = +g[2], lat = Math.min(a, b), lon = Math.max(a, b); p = toLocal(lat, lon); if (Math.hypot(...p) > 2000) return say('That point is outside the area covered here.'); } if (!p) return false; setPlan(true); setSel(null); sc.current?.goto(p); return true; };

  if (fail) return <div className="fatal"><h1>Could not start</h1><p>{fail}</p><button className="btn" onClick={() => location.reload()}>Try again</button></div>;
  return <div className={'app' + (draw ? ' drawing' : '')}>
    <div className="stage" ref={host} onPointerDown={e => down.current = [e.clientX, e.clientY]} onPointerUp={up} onPointerMove={e => { if (draw) setCur(snap(e)); }}>
      <div className="ov" ref={ov}>
        {draw ? <>{draw.map((p, i) => <i key={i} data-x={p[0]} data-y={p[1]}><b className={'dot' + (i === 0 && draw.length > 2 ? ' first' : '')} /></i>)}
          {cur && draw.length > 0 && <i data-x={(cur[0] + draw[draw.length - 1][0]) / 2} data-y={(cur[1] + draw[draw.length - 1][1]) / 2}><span className="len live">{n1(dist(cur, draw[draw.length - 1]))} m</span></i>}</>
          : pts.map((p, i) => { const q = pts[(i + 1) % pts.length], e = plot!.edges[i]; return [
            <i key={'v' + i} data-x={p[0]} data-y={p[1]}><button className="hdl" aria-label={`Corner ${i + 1}. Drag to move, double-click to remove.`} title="Drag to move. Double-click to remove." onPointerDown={grab(i, false)} onDoubleClick={() => remove(i)} /></i>,
            <i key={'m' + i} data-l={sel === i ? 0 : 1} data-ax={p[0]} data-ay={p[1]} data-bx={q[0]} data-by={q[1]} data-x={(p[0] + q[0]) / 2} data-y={(p[1] + q[1]) / 2}><button className={`len ${e.kind}${sel === i ? ' on' : ''}`} onClick={() => { setSel(i); setTab('left'); }} title="Click to say what this side faces">{n1(dist(p, q))} m</button></i>,
            sel === i && <i key={'a' + i} data-x={p[0] * .7 + q[0] * .3} data-y={p[1] * .7 + q[1] * .3}><button className="hdl add" aria-label="Drag to add a corner" title="Drag to add a corner" onPointerDown={grab(i, true)} /></i>]; })}
      </div>
      {!site && <div className="load"><b />Loading 14,000 buildings around Saphan Khwai…</div>}
    </div>

    <header><h1>Plot Study</h1><p>Bangkok zone Y.9-10, Phaya Thai</p></header>
    <div className="tools" role="toolbar" aria-label="View">
      {draw ? <><span className="msg">{draw.length === 0 ? 'Click the first corner of the plot' : draw.length < 3 ? 'Click the next corner. Hold Shift for 45° angles.' : `${n0(A)} m². Click the first corner or press Enter to finish.`}</span><button onClick={() => setDraw(draw.slice(0, -1))} disabled={!draw.length}>Undo</button><button className="hot" onClick={() => close(draw)} disabled={draw.length < 3}>Finish</button><button onClick={cancel}>Cancel</button></>
        : <><button className="hot" onClick={startDraw} disabled={!site}>Draw a plot</button><button aria-pressed={plan} onClick={() => { setPlan(!plan); sc.current?.tilt(!plan); }}>{plan ? '3D view' : 'Map view'}</button><button aria-pressed={show.env} onClick={() => setShow({ ...show, env: !show.env })}>Allowed space</button><button aria-pressed={show.des} onClick={() => setShow({ ...show, des: !show.des })}>Design</button><button onClick={() => plot && sc.current?.focus(pts, design?.height ?? 40, plan)}>Centre</button><button onClick={share}>Copy link</button><button onClick={undo} disabled={!hist.current.length} title="Ctrl+Z">Undo</button></>}
    </div>
    <div className="zoom"><button aria-label="Zoom in" onClick={() => sc.current?.zoom(.7)}>+</button><button aria-label="Zoom out" onClick={() => sc.current?.zoom(1.4)}>−</button></div>
    {!draw && <nav className="mob"><button aria-pressed={tab === 'left'} onClick={() => setTab(tab === 'left' ? null : 'left')}>Plot</button><button aria-pressed={tab === 'right'} onClick={() => setTab(tab === 'right' ? null : 'right')}>Designs</button></nav>}

    {!draw && plot && <aside className={'left' + (tab === 'left' ? ' open' : '')}>
      <section className="find"><input list="rd" aria-label="Find a street or coordinates" placeholder="Find a street, or paste lat, long" onChange={e => names.has(e.target.value) && find(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { const v = e.currentTarget.value, k = [...names.keys()].find(n => n.toLowerCase().includes(v.trim().toLowerCase())); if (find(v) === false) v.trim() && k ? find(k) : say('No street by that name in this area.'); } }} /><datalist id="rd">{[...names.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).map(n => <option key={n} value={n} />)}</datalist></section>
      <section><h2>Building type</h2><div className="seg" role="radiogroup" aria-label="Building type">{(Object.keys(USES) as Use[]).map(u => <button key={u} role="radio" aria-checked={use === u} onClick={() => { setUse(u); setSize(SIZE[u][0]); }}>{u === 'condo' ? 'Condo' : USES[u].label}</button>)}</div>
        {use !== 'office' && <label className="rng"><span>Average {use === 'condo' ? 'unit' : 'room'} <b>{size} m²</b></span><input type="range" min={SIZE[use][1]} max={SIZE[use][2]} value={size} onChange={e => setSize(+e.target.value)} />{use === 'condo' && <small>{size >= 60 ? 'Units of 60 m² or more need one car space each.' : 'Under 60 m², parking follows floor area instead of units.'}</small>}</label>}</section>
      <section><h2>Plot</h2><p className="big">{n0(Math.abs(ringArea(pts)))} m²<small>{rai(Math.abs(ringArea(pts)))}</small></p>
        {cleared > 0 && <p className="dim">{cleared} existing building{cleared > 1 ? 's' : ''} on the plot treated as cleared.</p>}
        <ul className="sides">{plot.edges.map((e, i) => <li key={i} className={sel === i ? 'on' : ''}>
          <button className="row" aria-expanded={sel === i} onClick={() => setSel(sel === i ? null : i)}><i className={'sw ' + e.kind} /><span>{e.kind === 'neighbour' ? 'Neighbour' : e.name ?? KL[e.kind]}</span><em>{e.kind === 'neighbour' ? '' : `${e.width} m wide${e.est ? ' (est.)' : ''}`}</em><b>{n1(dist(pts[i], pts[(i + 1) % pts.length]))} m</b></button>
          {sel === i && <div className="ed"><div className="seg s">{(['road', 'neighbour', 'canal'] as const).map(k => <button key={k} aria-pressed={e.kind === k} onClick={() => e.kind !== k && kind(i, k)}>{KL[k]}</button>)}</div>
            {e.kind !== 'neighbour' && <label className="rng"><span>{e.kind === 'road' ? 'Road reserve width' : 'Canal width'} <span className="num"><input type="number" min={2} max={120} step={.5} value={e.width} onChange={x => width(i, +x.target.value)} /> m</span></span><input type="range" min={3} max={60} step={.5} value={Math.min(60, e.width)} onChange={x => width(i, +x.target.value)} />{e.kind === 'road' && <small>Setback {n1(roadSetback(e.width))} m under cl.50. {e.est ? 'Width is estimated from the map. Confirm it with the district office.' : 'Width set by you.'}</small>}</label>}
            {plot.hints[i] && <small>{plot.hints[i]}</small>}</div>}</li>)}</ul>
        {roads.length > 0 && !res?.high && res && <p className="note">No tower here: {res.frontage < 12 ? `one side must run at least 12 m along a public road; this has ${n1(res.frontage)} m.` : `the road must be at least 10 m wide; this one is ${res.row} m.`}</p>}</section>
      <section><h2>Try another plot</h2><div className="ex">{EXAMPLES.map(x => <button key={x.name} onClick={() => { commit(make(x.pts)); setSel(null); setPlan(false); setTab(null); sc.current?.focus(x.pts, 60); }}><b>{x.name}</b><span>{x.note}</span></button>)}</div></section>
      <section className="src"><details><summary>Sources and limits</summary><p>Rules: Bangkok Comprehensive Plan MR 2556 (zone Y.9), Ministerial Regulation 33, BMA Building Ordinance 2544. The 4th plan revision is still a draft and is not used.</p><p>Zone edge comes from the official BMA map. Buildings © OpenStreetMap contributors, Overture Maps, Microsoft, Google (ODbL). Untagged heights are estimated from Google Open Buildings 2.5D (CC BY 4.0), typically within about 2 m.</p><p>Not covered: airport height limits, soil, private easements and basement floors. A concept study, not a permit check.</p></details></section>
    </aside>}

    {!draw && plot && <aside className={'right' + (tab === 'right' ? ' open' : '')} aria-live="polite">
      {bad ? <section><h2>Cannot study this plot</h2><p className="warn">{bad}</p>{road && <p><button className="btn" onClick={trim}>Trim to the road edge</button></p>}{road && <p className="dim">The road edge is estimated from the map. If you know the road is narrower, set its width in the list of sides.</p>}<button className="btn" onClick={undo} disabled={!hist.current.length}>Undo last change</button></section>
        : !roads.length ? <section><h2>Which side faces the road?</h2><p className="warn">No side of this plot touches a mapped public road, and the rules depend on it.</p>{near && <><p>The closest is <b>{near.name}</b>, {n0(near.gap)} m from the {n1(dist(pts[near.i], pts[(near.i + 1) % pts.length]))} m side.</p><button className="btn" onClick={() => { setEdge(near.i, { kind: 'road', width: near.width, name: near.name, est: true, set: true }); setSel(near.i); }}>Use that side as the road front</button></>}<p className="dim" style={{ marginTop: 10 }}>Or select any side in the list on the left and set it to Road.</p></section>
        : !res ? <section><p className="dim">Working it out…</p></section> : <Results {...{ res, design, use, size, rule, cut, klass, setRule }} onPick={d => { setPick(d.id); }} />}
    </aside>}
    {!draw && !tab && (bad || (plot && !roads.length)) && <button className="mobwarn" onClick={() => setTab('right')}>{bad || 'No side of this plot faces a mapped public road.'} <u>Show</u></button>}
    {toast && <div className="toast" role="status">{toast}</div>}
  </div>;
}

function Results({ res, design: d, use, size, rule, cut, klass, setRule, onPick }: { res: Result; design: Design | null; use: Use; size: number; rule: RuleId | null; cut: number | null; klass: 'low' | 'high'; setRule: (r: RuleId | null) => void; onPick: (d: Design) => void }) {
  const env = res.env[klass];
  return <>
    <section><h2>Designs that fit</h2>
      {res.designs.length === 0 && <p className="warn">No building worth putting up fits this plot under these rules.</p>}
      <div className="cards">{res.designs.map(x => <button key={x.id} aria-pressed={d?.id === x.id} onClick={() => onPick(x)}><b>{x.name}</b><span>{x.floors} floors, {n1(x.height)} m</span><strong>{n0(x.gfa)} m²</strong><i style={{ width: `${Math.min(100, x.gfa / res.maxGfa * 100)}%` }} /></button>)}</div>
      {res.rejected.length > 0 && <details className="rej" open={!res.designs.length || undefined}><summary>{res.rejected.length} option{res.rejected.length > 1 ? 's' : ''} ruled out</summary>{res.rejected.map((x, i) => <p key={i}><b>{x.name}.</b> {x.why}</p>)}</details>}</section>
    {d && <><section><p className="blurb">{d.blurb}</p>
      <dl className="kpi"><div><dt>Floor area</dt><dd>{n0(d.gfa)}<small> m²</small></dd></div><div><dt>FAR used</dt><dd>{d.far.toFixed(2)}<small> of 7</small></dd></div>{use === 'office' ? <div><dt>Office space</dt><dd>{n0(d.usable * .78)}<small> m² net</small></dd></div> : <div><dt>{use === 'condo' ? 'Units' : 'Rooms'}</dt><dd>{n0(d.units)}<small> of {size} m²</small></dd></div>}<div><dt>Cars</dt><dd>{n0(d.cars)}</dd></div></dl>
      <p className="limit"><b>What stops it growing</b>{d.limit.why}</p></section>
      <section><h2>Checks <span className="pill">{d.checks.filter(c => c.ok).length} of {d.checks.length} pass</span></h2><p className="dim">Select a rule to see it in the model.</p>
        <ul className="checks">{d.checks.map(c => <Row key={c.id} c={c} on={rule === c.id} cut={cut} klass={klass} far={env.farLevel} onClick={() => setRule(rule === c.id ? null : c.id)} />)}</ul></section>
      <section><h2>Floor areas</h2><Schedule d={d} use={use} /></section>
      <section><h2>Confirm before you rely on this</h2><ul className="todo"><li>Road width on the title deed or at the district office. It drives the height and setback rules.</li>{klass === 'high' && <li>That the {res.row} m width continues to another public road of the same width (MR33 cl.2).</li>}{((use !== 'office' && (d.units >= 80 || d.gfa >= 4000)) || (use === 'office' && (d.height >= 23 || d.gfa >= 10000))) && <li>An environmental impact assessment (EIA) is likely at this size.</li>}<li>Airport height limits for this site. We found no published figure either way.</li></ul></section></>}
  </>;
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
