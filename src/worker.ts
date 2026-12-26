import { solve, ruleCut, type Input } from './engine';
import type { Klass, RuleId } from './engine/rules';
import type { Ring } from './engine/geom';
export type Req = { id: number; t: 'solve'; input: Input; zone: Ring } | { id: number; t: 'cut'; input: Input; k: Klass; rule: RuleId };
self.onmessage = (e: MessageEvent<Req>) => {
  const m = e.data;
  try { postMessage({ id: m.id, r: m.t === 'solve' ? solve(m.input, m.zone) : ruleCut(m.input, m.k, m.rule) }); }
  catch (x) { postMessage({ id: m.id, err: String(x) }); }
};
