// Analysis pipeline: the player's moves through move 15 (ply 30), engine-checked in two passes.
// Pass A: every unique non-book position, small node budget. Pass B: the worst flagged moves again, deeper, MultiPV 2.
import { Chess, type PieceSymbol } from 'chess.js';
import { cacheKey, type EvalCache } from '../engine/cache';
import type { EvalResult } from '../engine/uci';
import { classifyLoss, CLASS_RANK, winPct, MATE_CP, type MoveClass } from '../engine/winpct';
import { positionKey } from '../games/position';
import type { Color, GameRecord } from '../games/types';
import { bookMoves, isBookMove } from './book';
import { detectFacts, type Fact } from './facts';

export const MAX_PLY = 30;
export const PASS_B_COUNT = 15;
/** extra deep checks for moves that leave the opening book */
export const PASS_B_BOOK = 12;
/** a move within this win% of the best is accepted in drills */
export const ACCEPT_WITHIN = 5;

export interface UserMove {
  gameId: string; ply: number; moveNumber: number; color: Color; endTime: number;
  fenBefore: string; keyBefore: string; san: string; uci: string; fenAfter: string; keyAfter: string;
  book: boolean; bookMove?: string;
}

export interface MoveVerdict extends UserMove {
  loss: number; cls: MoveClass;
  bestUci: string; bestSan: string;
  /** engine line from fenBefore, starting with the best move (UCI) */
  pv: string[];
  replyUci?: string;
  /** moves accepted in a drill (UCI) */
  accepted: string[];
  facts: Fact[];
  deep: boolean;
}

export type Evaluate = (fen: string, nodes: number, multipv: number) => Promise<EvalResult>;

export interface Progress { done: number; total: number; pass: 'A' | 'B'; etaSec: number | null }

export function extractUserMoves(games: GameRecord[]): UserMove[] {
  const out: UserMove[] = [];
  for (const g of games) {
    const c = new Chess();
    const me = g.userColor === 'white' ? 'w' : 'b';
    for (let i = 0; i < Math.min(MAX_PLY, g.moves.length); i++) {
      const fenBefore = c.fen(), keyBefore = positionKey(fenBefore);
      const mover = c.turn();
      let m;
      try { m = c.move(g.moves[i]); } catch { break; }
      if (mover !== me) continue;
      const book = isBookMove(keyBefore, m.san);
      const known = bookMoves(keyBefore);
      out.push({
        gameId: g.id, ply: i + 1, moveNumber: Math.floor(i / 2) + 1, color: g.userColor, endTime: g.endTime,
        fenBefore, keyBefore, san: m.san, uci: m.lan, fenAfter: c.fen(), keyAfter: positionKey(c.fen()),
        book, bookMove: !book && known ? known[0] : undefined,
      });
    }
  }
  return out;
}

/** Score (cp, side to move) of a position that has no legal moves, else null. */
function terminalCp(fen: string): number | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return -MATE_CP;
  if (c.isStalemate() || c.isInsufficientMaterial()) return 0;
  return null;
}

export function uciLineToSan(fen: string, line: string[]): string[] {
  const c = new Chess(fen);
  const out: string[] = [];
  for (const u of line) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceSymbol | undefined }).san); } catch { break; }
  }
  return out;
}

export interface AnalyseOptions {
  evaluate: Evaluate;
  cache: EvalCache;
  nodes: { passA: number; passB: number };
  onProgress?: (p: Progress) => void;
  signal?: AbortSignal;
  now?: () => number;
  /** how many positions may be searched at the same time (one per engine) */
  parallel?: number;
}

/** Runs fn over the items, at most `limit` at a time. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const runner = async () => { while (next < items.length) await fn(items[next++]); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, runner));
}

export async function analyseMoves(moves: UserMove[], o: AnalyseOptions): Promise<MoveVerdict[]> {
  const now = o.now ?? (() => performance.now());
  const evalCached = async (fen: string, nodes: number, multipv: number) => {
    const key = cacheKey(positionKey(fen), nodes, multipv);
    const hit = await o.cache.get(key);
    if (hit) return { r: hit, cached: true };
    const r = await o.evaluate(fen, nodes, multipv);
    await o.cache.set(key, r);
    return { r, cached: false };
  };

  const todo = moves.filter(m => !m.book);
  // unique positions for pass A (before and after each move)
  const fens = new Map<string, string>();
  for (const m of todo) { fens.set(m.keyBefore, m.fenBefore); fens.set(m.keyAfter, m.fenAfter); }
  const evals = new Map<string, EvalResult>();
  let done = 0, workDone = 0;
  const t0 = now();
  const report = (pass: 'A' | 'B', total: number) => {
    const rate = workDone ? (now() - t0) / workDone : null;
    o.onProgress?.({ done, total, pass, etaSec: rate ? Math.round(((total - done) * rate) / 1000) : null });
  };
  const totalA = fens.size;
  report('A', totalA);
  await eachLimit([...fens], o.parallel ?? 1, async ([key, fen]) => {
    if (o.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const t = terminalCp(fen);
    if (t !== null) evals.set(key, { lines: [{ multipv: 1, cp: t, depth: 0, pv: [] }], nodes: 0 });
    else {
      const { r, cached } = await evalCached(fen, o.nodes.passA, 1);
      evals.set(key, r);
      if (!cached) workDone++;
    }
    done++;
    report('A', totalA);
  });

  const verdict = (m: UserMove, pre: EvalResult, post: EvalResult, deep: boolean): MoveVerdict => {
    const best = pre.lines[0];
    const bestCp = best?.cp ?? 0;
    const afterCp = -(post.lines[0]?.cp ?? 0);
    const playedIsBest = best?.pv[0] === m.uci;
    const loss = playedIsBest ? 0 : Math.max(0, winPct(bestCp) - winPct(afterCp));
    const cls = classifyLoss(loss, m.book);
    const close = pre.lines.filter(l => l.pv[0] && winPct(l.cp) >= winPct(bestCp) - ACCEPT_WITHIN);
    // the move we teach: among the moves about as good as the best, a known (book) move, and never an odd-looking
    // engine move (walking the king, an early queen trip) when a natural one is just as good
    const sanOf = (l: { pv: string[] }) => uciLineToSan(m.fenBefore, [l.pv[0]])[0] ?? '';
    const odd = (san: string) => /^K[a-h]/.test(san) || (m.moveNumber <= 10 && /^Q/.test(san));
    const shown = close.find(l => isBookMove(m.keyBefore, sanOf(l))) ?? (best && odd(sanOf(best)) ? close.find(l => !odd(sanOf(l))) : undefined) ?? best;
    const bestUci = shown?.pv[0] ?? m.uci;
    const accepted = close.map(l => l.pv[0]);
    if (!accepted.includes(bestUci)) accepted.unshift(bestUci);
    return {
      ...m, loss: Math.round(loss * 10) / 10, cls, bestUci, bestSan: uciLineToSan(m.fenBefore, [bestUci])[0] ?? '',
      pv: shown?.pv ?? [], replyUci: post.lines[0]?.pv[0], accepted, facts: [], deep,
    };
  };

  const verdicts: MoveVerdict[] = moves.map(m => m.book
    ? { ...m, loss: 0, cls: 'ok' as MoveClass, bestUci: m.uci, bestSan: m.san, pv: [m.uci], accepted: [m.uci], facts: [], deep: false }
    : verdict(m, evals.get(m.keyBefore)!, evals.get(m.keyAfter)!, false));

  // Pass B: the worst flagged moves (unique positions), deeper with 2 lines
  const flagged = verdicts.filter(v => CLASS_RANK[v.cls] >= 1).sort((a, b) => b.loss - a.loss);
  const deepKeys: string[] = [];
  for (const v of flagged) {
    const k = `${v.keyBefore}|${v.uci}`;
    if (!deepKeys.includes(k)) deepKeys.push(k);
    if (deepKeys.length >= PASS_B_COUNT) break;
  }
  // also every costly departure from the opening book: the report leads with these, so they must be sure
  const departures = verdicts.filter(v => v.bookMove && v.loss >= 4).sort((a, b) => b.loss - a.loss);
  let extra = 0;
  for (const v of departures) {
    const k = `${v.keyBefore}|${v.uci}`;
    if (deepKeys.includes(k)) continue;
    deepKeys.push(k);
    if (++extra >= PASS_B_BOOK) break;
  }
  const deepPos = new Map<string, string>();
  for (const v of verdicts) if (deepKeys.includes(`${v.keyBefore}|${v.uci}`)) { deepPos.set(v.keyBefore, v.fenBefore); deepPos.set(v.keyAfter, v.fenAfter); }
  const deepEvals = new Map<string, EvalResult>();
  done = 0;
  const totalB = deepPos.size;
  await eachLimit([...deepPos], o.parallel ?? 1, async ([key, fen]) => {
    if (o.signal?.aborted) throw new DOMException('aborted', 'AbortError');
    const t = terminalCp(fen);
    if (t !== null) deepEvals.set(key, { lines: [{ multipv: 1, cp: t, depth: 0, pv: [] }], nodes: 0 });
    else {
      const { r, cached } = await evalCached(fen, o.nodes.passB, 2);
      deepEvals.set(key, r);
      if (!cached) workDone++;
    }
    done++;
    report('B', totalB);
  });
  return verdicts.map(v => {
    const pre = deepEvals.get(v.keyBefore), post = deepEvals.get(v.keyAfter);
    const out = pre && post && deepKeys.includes(`${v.keyBefore}|${v.uci}`) ? verdict(v, pre, post, true) : v;
    if (CLASS_RANK[out.cls] >= 1) {
      out.facts = detectFacts({
        fenBefore: out.fenBefore, played: out.san, best: out.bestUci, reply: out.replyUci,
        moveNumber: out.moveNumber, bookMove: out.bookMove,
      });
    }
    return out;
  });
}
