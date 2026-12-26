/** Open land in the zone: pieces with no building on them, found from the map and checked one by one on satellite imagery (scripts/bake_open.py). */
import { dist, type Pt, type Ring } from './engine/geom'; import { pairs } from './site';
export type Kind = 'green' | 'bare' | 'park';
export interface Lot { id: number; kind: Kind; area: number; road: string; width: number; pts: Ring; at: Pt }
export const KINDS: Record<Kind, { name: string; one: string; color: number }> = { green: { name: 'Overgrown', one: 'overgrown', color: 0x1f9d57 }, bare: { name: 'Cleared', one: 'cleared ground', color: 0xc9780a }, park: { name: 'Car park', one: 'used as a car park', color: 0x6b4fd0 } };
export const SEEN = '5 March 2026';
interface Raw { plots: { k: Kind; a: number; r: string; w: number; p: number[]; c: Pt }[] }
export const lots = (d: Raw): Lot[] => d.plots.map((x, id) => ({ id, kind: x.k, area: x.a, road: x.r || 'Unnamed soi', width: x.w, pts: pairs(x.p), at: x.c }));
export async function loadLots(): Promise<Lot[]> { const r = await fetch('/data/open.json', { signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(String(r.status)); return lots(await r.json()); }
/** Is this plot still the outline of a listed piece? Links round corners to 0.1 m. */
export const lotOf = (l: Lot[], pts: Ring): Lot | null => l.find(x => x.pts.length === pts.length && x.pts.every((p, i) => dist(p, pts[i]) < .2)) ?? null;
