// Engines kept running for the interactive screens (game review, "try your own move", line practice).
// One engine answers single questions; a game review warms up a small pool (2-3 engines on phones with
// enough cores) and spreads the positions over them, which is close to 2-3x faster.
// Every answer is saved on the phone as soon as it comes, so an analysis cut short (the browser closed the
// page in the background, the phone ran out of memory) goes on from where it was, not from zero.
import { positionKey } from '../games/position';
import { KEYS, load, save } from '../platform/storage';
import { cacheKey, idbCache, memoryCache, type EvalCache } from './cache';
import type { EvalResult } from './uci';
import { nodeBudget, UciEngine } from './uci';
import { workerPort } from './workerPort';

interface Slot { engine: UciEngine; busy: number }
type Nodes = { passA: number; passB: number };
interface Live { slots: Slot[]; nodes: Nodes }
let live: Promise<Live> | null = null;
let warming: Promise<void> | null = null;
const memo = new Map<string, Promise<EvalResult>>();

/** How many engines a game review may use on this device. */
export function poolSize(cores = globalThis.navigator?.hardwareConcurrency ?? 2): number {
  return cores >= 6 ? 3 : cores >= 4 ? 2 : 1;
}

/**
 * The search size for this device, measured once and then kept: saved results are found by position *and*
 * search size, so a new measurement each time (it varies a little) would make every saved result useless.
 */
export async function stableNodes(nps?: number): Promise<Nodes> {
  const saved = await load<Nodes | null>(KEYS.nodes, null);
  if (saved?.passA && saved.passB) return saved;
  if (!nps) throw new Error('no measurement');
  const n = nodeBudget(nps);
  await save(KEYS.nodes, n);
  return n;
}

let store: EvalCache | null = null;
async function saved(): Promise<EvalCache> {
  if (store) return store;
  try { const c = idbCache(); await c.get('probe'); store = c; } catch { store = memoryCache(); }
  return store;
}

export function liveEngine(): Promise<Live> {
  return (live ??= (async () => {
    const engine = new UciEngine(workerPort());
    await engine.init(16); // the same hash size as the pool's engines, so every engine gives the same answer
    // measure the device only the first time
    const known = await load<Nodes | null>(KEYS.nodes, null);
    const nodes = known?.passA ? known : await stableNodes(await engine.calibrate());
    return { slots: [{ engine, busy: 0 }], nodes };
  })().catch(e => { live = null; throw e; }));
}

/** Starts the extra engines for a review (once). If one fails to start, the review just uses fewer. */
export function warmPool(): Promise<void> {
  return (warming ??= (async () => {
    const l = await liveEngine();
    const extra = poolSize() - l.slots.length;
    await Promise.all(Array.from({ length: Math.max(0, extra) }, async () => {
      try {
        const engine = new UciEngine(workerPort());
        await engine.init(16);
        l.slots.push({ engine, busy: 0 });
      } catch { /* fewer engines */ }
    }));
  })());
}

/** Evaluation with an exact node count: from the phone's saved results, else on the least busy engine (then saved). */
export async function liveEvalNodes(fen: string, nodes: number, multipv = 1): Promise<EvalResult> {
  const key = cacheKey(positionKey(fen), nodes, multipv);
  let p = memo.get(key);
  if (!p) {
    p = (async () => {
      const db = await saved();
      const hit = await db.get(key).catch(() => undefined);
      if (hit) return hit;
      const l = await liveEngine();
      const slot = l.slots.reduce((a, b) => (b.busy < a.busy ? b : a));
      slot.busy++;
      try {
        const r = await slot.engine.analyse(fen, nodes, multipv);
        void db.set(key, r).catch(() => undefined);
        return r;
      } finally { slot.busy--; }
    })();
    memo.set(key, p);
    p.catch(() => memo.delete(key));
  }
  return p;
}

/** Cached evaluation (same position, nodes and lines → same answer). */
export async function liveEval(fen: string, depth: 'quick' | 'deep', multipv = 1): Promise<EvalResult> {
  const { nodes } = await liveEngine();
  return liveEvalNodes(fen, depth === 'quick' ? nodes.passA : nodes.passB, multipv);
}

export async function liveNodes() { return (await liveEngine()).nodes; }
export async function livePoolCount() { return (await liveEngine()).slots.length; }
