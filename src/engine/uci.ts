// Talks UCI to a Stockfish process (a Web Worker in the app, a child process in Node scripts/tests).
// Searches are limited by nodes, not time, so results don't depend on phone speed and can be cached.

import { scoreToCp, type Score } from './winpct';

export interface UciPort { send(cmd: string): void; onLine(cb: (line: string) => void): void; close(): void }

export interface PvLine { multipv: number; cp: number; mate?: number; depth: number; pv: string[] }
/** Engine result for one position; scores are from the side to move's point of view. */
export interface EvalResult { lines: PvLine[]; nodes: number }

export const ENGINE_ID = 'sf19-lite';

export class UciEngine {
  private listeners: ((l: string) => void)[] = [];
  private queue: Promise<unknown> = Promise.resolve();
  private multipv = 1;

  constructor(private port: UciPort) {
    port.onLine(l => this.listeners.slice().forEach(f => f(l)));
  }

  private waitFor(pred: (l: string) => boolean, onOther?: (l: string) => void): Promise<string> {
    return new Promise(resolve => {
      const f = (l: string) => {
        if (pred(l)) { this.listeners = this.listeners.filter(x => x !== f); resolve(l); }
        else onOther?.(l);
      };
      this.listeners.push(f);
    });
  }

  async init(hashMb = 32): Promise<void> {
    const ok = this.waitFor(l => l === 'uciok');
    this.port.send('uci');
    await ok;
    this.port.send(`setoption name Hash value ${hashMb}`);
    const ready = this.waitFor(l => l === 'readyok');
    this.port.send('isready');
    await ready;
  }

  /** Searches one position; calls run one after another. */
  analyse(fen: string, nodes: number, multipv = 1): Promise<EvalResult> {
    const run = async () => {
      if (multipv !== this.multipv) {
        this.port.send(`setoption name MultiPV value ${multipv}`);
        this.multipv = multipv;
      }
      const lines = new Map<number, PvLine>();
      const done = this.waitFor(l => l.startsWith('bestmove'), l => {
        const p = parseInfo(l);
        if (p) lines.set(p.multipv, p);
      });
      // a clean hash for every search: what earlier searches left in it changes the result, so the same position
      // could get a different verdict on another visit or on another engine of the pool
      const ready = this.waitFor(l => l === 'readyok');
      this.port.send('ucinewgame');
      this.port.send('isready');
      await ready;
      this.port.send(`position fen ${fen}`);
      this.port.send(`go nodes ${nodes}`);
      await done;
      return { lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv), nodes };
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  /** Nodes per second on this device (one short search). */
  async calibrate(): Promise<number> {
    const fen = 'r1bq1rk1/pp2bppp/2n1pn2/2pp4/3P4/2PBPN2/PP1N1PPP/R2QK2R w KQ - 0 8';
    const t = performance.now();
    await this.analyse(fen, 60_000);
    const ms = Math.max(1, performance.now() - t);
    return Math.round(60_000 / (ms / 1000));
  }

  close() { try { this.port.send('quit'); } catch { /* ignore */ } this.port.close(); }
}

export function parseInfo(line: string): PvLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) return null;
  if (line.includes(' lowerbound') || line.includes(' upperbound')) return null;
  const t = line.split(' ');
  const get = (k: string) => { const i = t.indexOf(k); return i >= 0 ? t[i + 1] : undefined; };
  const s: Score = {};
  const si = t.indexOf('score');
  if (t[si + 1] === 'cp') s.cp = Number(t[si + 2]); else if (t[si + 1] === 'mate') s.mate = Number(t[si + 2]);
  return {
    multipv: Number(get('multipv') ?? 1), depth: Number(get('depth') ?? 0),
    cp: scoreToCp(s), mate: s.mate, pv: t.slice(t.indexOf('pv') + 1),
  };
}

/** How many nodes to use, from the measured speed (keeps 30 games around 2-3 minutes on a phone). */
export function nodeBudget(nps: number): { passA: number; passB: number } {
  const round = (x: number) => Math.round(x / 5000) * 5000;
  return {
    passA: Math.max(15_000, Math.min(40_000, round(nps * 0.2))),
    passB: Math.max(80_000, Math.min(200_000, round(nps * 1.2))),
  };
}
