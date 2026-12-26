import type { Req } from './worker';
type Body = Req extends infer R ? R extends { id: number } ? Omit<R, 'id'> : never : never;
/** One job at a time; while busy only the newest request is kept, so dragging never builds a queue. */
export function client() {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
  let id = 0, busy: { cb: (r: any, e?: string) => void } | null = null; const wait = new Map<string, { b: Body; cb: (r: any, e?: string) => void }>();
  const go = () => { if (busy) return; const k = wait.has('solve') ? 'solve' : wait.keys().next().value; if (!k) return; const j = wait.get(k)!; wait.delete(k); busy = j; w.postMessage({ ...j.b, id: ++id }); };
  w.onmessage = e => { const b = busy; busy = null; b?.cb(e.data.r, e.data.err); go(); };
  w.onerror = () => { const b = busy; busy = null; b?.cb(null, 'The solver stopped.'); go(); };
  return (b: Body, cb: (r: any, e?: string) => void) => { wait.set(b.t, { b, cb }); go(); };
}
