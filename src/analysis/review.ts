// Full game review: every move of both players gets a class (book, best, excellent, good, inaccuracy, mistake,
// miss, blunder, plus "great" for the only good move and "brilliant" for a sound piece sacrifice), and every
// bad move gets the line that punishes it. Built on the same win% formula as the opening check.
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { EvalResult } from '../engine/uci';
import { MATE_CP, winPct } from '../engine/winpct';
import { positionKey } from '../games/position';
import type { GameRecord } from '../games/types';
import { isBookMove } from './book';
import { detectFacts, type Fact } from './facts';
import { uciLineToSan } from './pipeline';

export type ReviewClass = 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'inaccuracy' | 'mistake' | 'miss' | 'blunder';
export const REVIEW_CLASSES: ReviewClass[] = ['brilliant', 'great', 'best', 'excellent', 'good', 'book', 'inaccuracy', 'mistake', 'miss', 'blunder'];
export const BAD: ReviewClass[] = ['inaccuracy', 'mistake', 'miss', 'blunder'];
/** short symbol shown on the board and in the move list */
export const CLASS_SYMBOL: Record<ReviewClass, string> = {
  brilliant: '!!', great: '!', best: '★', excellent: '✓', good: '•', book: '≡', inaccuracy: '?!', mistake: '?', miss: '×', blunder: '??',
};

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Material of `color` minus the opponent's, in pawns. */
export function materialBalance(fen: string, color: 'w' | 'b'): number {
  let s = 0;
  for (const row of new Chess(fen).board()) for (const p of row) if (p) s += (p.color === color ? 1 : -1) * VALUE[p.type];
  return s;
}

export interface ClassifyInput {
  /** best score before the move, mover's point of view (cp) */
  bestCp: number;
  /** second-best line's score, if known */
  secondCp?: number;
  /** score after the move, mover's point of view */
  afterCp: number;
  playedIsBest: boolean;
  book: boolean;
  sacrifice: boolean;
  /** the opponent's previous move was a mistake or blunder (a chance to punish) */
  chance: boolean;
}

export function classifyMove(i: ClassifyInput): { cls: ReviewClass; loss: number } {
  const loss = i.playedIsBest ? 0 : Math.max(0, winPct(i.bestCp) - winPct(i.afterCp));
  const r = Math.round(loss * 10) / 10;
  if (i.book && loss < 10) return { cls: 'book', loss: r };
  if (loss >= 30) return { cls: 'blunder', loss: r };
  if (i.chance && loss >= 10 && winPct(i.bestCp) >= 60) return { cls: 'miss', loss: r };
  if (loss >= 20) return { cls: 'mistake', loss: r };
  if (loss >= 10) return { cls: 'inaccuracy', loss: r };
  const after = winPct(i.afterCp);
  if (loss <= 1) {
    if (i.sacrifice && after >= 50 && winPct(i.bestCp) < 97) return { cls: 'brilliant', loss: r };
    if (i.playedIsBest && i.secondCp !== undefined && winPct(i.bestCp) - winPct(i.secondCp) >= 15 && after >= 40) return { cls: 'great', loss: r };
    if (i.playedIsBest) return { cls: 'best', loss: r };
  }
  if (loss <= 3) return { cls: 'excellent', loss: r };
  return { cls: 'good', loss: r };
}

/** A piece (not a pawn) is left where it can be taken for less than it is worth, on purpose. */
export function isSacrifice(fenBefore: string, m: Move): boolean {
  const after = new Chess(fenBefore);
  after.move(m.san);
  const me = m.color, them = me === 'w' ? 'b' : 'w';
  const gained = m.captured ? VALUE[m.captured] : 0;
  for (const row of after.board()) for (const p of row) {
    if (!p || p.color !== me || p.type === 'p' || p.type === 'k') continue;
    const sq = p.square as Square;
    const attackers = after.attackers(sq, them);
    if (!attackers.length) continue;
    const cheapest = Math.min(...attackers.map(a => VALUE[after.get(a)!.type] || 100));
    const defended = after.attackers(sq, me).length > 0;
    const net = defended ? VALUE[p.type] - cheapest : VALUE[p.type];
    if (net - gained >= 2) return true;
  }
  return false;
}

/**
 * Material swing for `forColor` along a line (pawns), read at the first quiet point after up to `plies` plies
 * (not in the middle of an exchange). Negative = `forColor` loses material.
 */
export function lineMaterial(fen: string, pv: string[], forColor: 'w' | 'b', plies = 8): number {
  const c = new Chess(fen);
  const start = materialBalance(fen, forColor);
  let last = start;
  const moves: Move[] = [];
  for (const u of pv.slice(0, plies)) {
    try { moves.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceSymbol | undefined })); } catch { break; }
  }
  const b = new Chess(fen);
  for (let i = 0; i < moves.length; i++) {
    b.move(moves[i].san);
    const next = moves[i + 1];
    if (!next || !next.captured) last = materialBalance(b.fen(), forColor);
  }
  return last - start;
}

/**
 * What is really traded along a line (same stopping point as lineMaterial): the pieces `forColor` loses and wins,
 * with equal values cancelled out (a knight for a bishop is even). So a queen lost for a bishop reads as that,
 * not as "a rook" (the net 6).
 */
export function lineTrade(fen: string, pv: string[], forColor: 'w' | 'b', plies = 8): { net: number; lost: PieceSymbol[]; won: PieceSymbol[] } {
  const c = new Chess(fen);
  const moves: Move[] = [];
  for (const u of pv.slice(0, plies)) {
    try { moves.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] as PieceSymbol | undefined })); } catch { break; }
  }
  // stop where lineMaterial settles: after the last move that is not followed by a capture
  let end = -1;
  for (let i = 0; i < moves.length; i++) if (!moves[i + 1]?.captured) end = i;
  const lost: PieceSymbol[] = [], won: PieceSymbol[] = [];
  for (let i = 0; i <= end; i++) {
    const m = moves[i];
    if (m.captured) (m.color === forColor ? won : lost).push(m.captured);
    if (m.promotion) (m.color === forColor ? won : lost).push(m.promotion); // a new queen counts as won (minus the pawn below)
    if (m.promotion) (m.color === forColor ? lost : won).push('p');
  }
  // cancel equal values (knight for bishop, rook for rook...)
  for (let i = lost.length - 1; i >= 0; i--) {
    const j = won.findIndex(w => VALUE[w] === VALUE[lost[i]]);
    if (j >= 0) { won.splice(j, 1); lost.splice(i, 1); }
  }
  const sum = (xs: PieceSymbol[]) => xs.reduce((a, x) => a + VALUE[x], 0);
  return { net: sum(won) - sum(lost), lost, won };
}

export interface ReviewedMove {
  ply: number; moveNumber: number; color: 'white' | 'black'; san: string; uci: string;
  fenBefore: string; fenAfter: string;
  cls: ReviewClass; loss: number;
  bestUci: string; bestSan: string;
  /** engine line from fenBefore starting with the best move (UCI) */
  bestLine: string[];
  /** the opponent's best answer to the move played, and what follows (UCI, from fenAfter) */
  punishLine: string[];
  /** best score before the move, mover's point of view (cp), and mate in n for the mover if the best line mates */
  bestCp: number; bestMate?: number;
  /** score after the move, mover's point of view (cp) */
  afterCp: number;
  /** evaluation after the move, White's point of view, cp (mate = ±1000) */
  evalAfter: number;
  /** mate in n after the move, White's point of view sign */
  mateAfter?: number;
  /** the game is over after this move: checkmate (1-0 / 0-1) or a draw on the board */
  over?: '1-0' | '0-1' | '½-½';
  facts: Fact[];
}

export interface GameReview { gameId: string; moves: ReviewedMove[]; counts: Record<'white' | 'black', Partial<Record<ReviewClass, number>>>; accuracy: Record<'white' | 'black', number> }

export type Evaluate = (fen: string, nodes: number, multipv: number) => Promise<EvalResult>;

function terminal(fen: string): EvalResult | null {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { lines: [{ multipv: 1, cp: -MATE_CP, mate: 0, depth: 0, pv: [] }], nodes: 0 };
  if (c.isStalemate() || c.isInsufficientMaterial() || c.isThreefoldRepetition()) return { lines: [{ multipv: 1, cp: 0, depth: 0, pv: [] }], nodes: 0 };
  return null;
}

export const REVIEW_MAX_PLY = 160;

/** Judges one move from the engine results before (`pre`, 2 lines if possible) and after (`post`) it. */
export function judgeMove(fenBefore: string, m: Move, pre: EvalResult, post: EvalResult, o: { ply: number; book: boolean; prevCls: ReviewClass | null }): ReviewedMove {
  const best = pre.lines[0];
  const bestCp = best?.cp ?? 0;
  const afterCp = -(post.lines[0]?.cp ?? 0);
  const playedIsBest = best?.pv[0] === m.lan;
  const { cls, loss } = classifyMove({
    bestCp, secondCp: pre.lines[1]?.cp, afterCp, playedIsBest, book: o.book,
    sacrifice: !o.book && isSacrifice(fenBefore, m), chance: o.prevCls === 'mistake' || o.prevCls === 'blunder' || o.prevCls === 'miss',
  });
  const color = m.color === 'w' ? 'white' : 'black';
  const white = m.color === 'w' ? 1 : -1;
  const postMate = post.lines[0]?.mate;
  const bestUci = best?.pv[0] ?? m.lan;
  const moveNumber = Math.floor((o.ply - 1) / 2) + 1;
  const fenAfter = new Chess(fenBefore);
  fenAfter.move(m.san);
  return {
    ply: o.ply, moveNumber, color, san: m.san, uci: m.lan,
    fenBefore, fenAfter: fenAfter.fen(), cls, loss,
    bestUci, bestSan: uciLineToSan(fenBefore, [bestUci])[0] ?? m.san, bestLine: best?.pv.slice(0, 10) ?? [],
    bestCp, bestMate: best?.mate && best.mate > 0 ? best.mate : undefined, afterCp,
    punishLine: post.lines[0]?.pv.slice(0, 10) ?? [],
    over: fenAfter.isCheckmate() ? (m.color === 'w' ? '1-0' : '0-1') : fenAfter.isStalemate() || fenAfter.isInsufficientMaterial() ? '½-½' : undefined,
    evalAfter: afterCp * white, mateAfter: postMate !== undefined && postMate !== 0 ? -postMate * white : undefined,
    facts: BAD.includes(cls) ? detectFacts({ fenBefore, played: m.san, best: bestUci, reply: post.lines[0]?.pv[0], moveNumber }).filter(f => f.id !== 'F9') : [],
  };
}

export async function reviewGame(
  g: GameRecord, evaluate: Evaluate, nodes: number,
  o: { onProgress?: (done: number, total: number) => void; signal?: AbortSignal; parallel?: number } = {},
): Promise<GameReview> {
  const c = new Chess();
  const fens = [c.fen()];
  const played: Move[] = [];
  for (const san of g.moves.slice(0, REVIEW_MAX_PLY)) {
    try { played.push(c.move(san)); } catch { break; }
    fens.push(c.fen());
  }
  // book moves: known theory, judged as "book" anyway, so the positions before the first move out of book
  // get a lighter search; the position where the game leaves the book gets the full one
  const book: boolean[] = [];
  for (let i = 0, on = true; i < played.length; i++) { on = on && i < 30 && isBookMove(positionKey(fens[i]), played[i].san); book.push(on); }
  const bookEnd = book.indexOf(false) < 0 ? book.length : book.indexOf(false);
  const nodesAt = (i: number) => (i < bookEnd ? Math.max(5000, Math.round(nodes / 3)) : nodes);
  // spread the positions over the engines (each engine still searches one position at a time)
  const evals: EvalResult[] = new Array(fens.length);
  let next = 0, done = 0;
  const runner = async () => {
    while (next < fens.length) {
      const i = next++;
      if (o.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      evals[i] = terminal(fens[i]) ?? await evaluate(fens[i], nodesAt(i), 2);
      o.onProgress?.(++done, fens.length);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(o.parallel ?? 1, fens.length)) }, runner));
  const moves: ReviewedMove[] = [];
  let prevCls: ReviewClass | null = null;
  for (let i = 0; i < played.length; i++) {
    const r = judgeMove(fens[i], played[i], evals[i], evals[i + 1], { ply: i + 1, book: book[i], prevCls });
    moves.push(r);
    prevCls = r.cls;
  }
  const counts: GameReview['counts'] = { white: {}, black: {} };
  const losses: Record<'white' | 'black', number[]> = { white: [], black: [] };
  for (const m of moves) {
    counts[m.color][m.cls] = (counts[m.color][m.cls] ?? 0) + 1;
    losses[m.color].push(m.loss);
  }
  // accuracy: per-move score from win% lost (Lichess formula), averaged
  const perMove = (l: number) => Math.max(0, Math.min(100, 103.1668 * Math.exp(-0.04354 * l) - 3.1669));
  const acc = (xs: number[]) => xs.length ? Math.round(xs.reduce((a, l) => a + perMove(l), 0) / xs.length) : 0;
  return { gameId: g.id, moves, counts, accuracy: { white: acc(losses.white), black: acc(losses.black) } };
}
