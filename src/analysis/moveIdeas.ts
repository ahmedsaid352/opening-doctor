// Why a known opening move is played, in plain words for beginners: what the move does on the board
// (takes the centre, brings out a piece, castles, attacks something...). Pure rules on the position, no engine.
import { Chess, type Square } from 'chess.js';

export type Idea =
  | { k: 'castle' }
  | { k: 'take'; p: string }
  | { k: 'retake'; p: string }
  | { k: 'check' }
  | { k: 'center' }
  | { k: 'develop'; p: string }
  | { k: 'fianchetto' }
  | { k: 'stop'; sq: string }
  | { k: 'attack'; p: string; sq: string }
  | { k: 'gambit' }
  | { k: 'space' }
  | { k: 'improve'; p: string };

const VAL: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const CENTER = new Set(['d4', 'e4', 'd5', 'e5', 'c4', 'c5', 'f4', 'f5']);
/** a pawn move on the edge that keeps an enemy knight or bishop off the square next to it */
const STOPS: Record<string, string> = { h3: 'g4', h6: 'g5', a3: 'b4', a6: 'b5' };

/** Up to two ideas for `san` played in `fen`; `prev` is the move just before it (to tell a recapture). */
export function explainMove(fen: string, san: string, prev?: { to: string; captured?: boolean }): Idea[] {
  const c = new Chess(fen);
  let mv;
  try { mv = c.move(san); } catch { return []; }
  const out: Idea[] = [];
  const home = mv.color === 'w' ? '1' : '8';
  if (mv.flags.includes('k') || mv.flags.includes('q')) out.push({ k: 'castle' });
  if (mv.captured) out.push(prev?.captured && prev.to === mv.to ? { k: 'retake', p: mv.captured } : { k: 'take', p: mv.captured });
  if (mv.piece === 'p' && CENTER.has(mv.to) && !mv.captured) out.push({ k: 'center' });
  if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === home) out.push({ k: 'develop', p: mv.piece });
  if (mv.piece === 'p' && ['g3', 'g6', 'b3', 'b6'].includes(mv.to)) out.push({ k: 'fianchetto' });
  if (mv.piece === 'p' && STOPS[mv.to]) out.push({ k: 'stop', sq: STOPS[mv.to] });
  if (san.includes('+')) out.push({ k: 'check' });
  // the moved piece now attacks something worth more, or something nobody defends
  const enemy = mv.color === 'w' ? 'b' : 'w';
  for (const row of c.board()) for (const x of row) {
    if (!x || x.color !== enemy || x.type === 'k' || out.length >= 2) continue;
    if (!c.attackers(x.square as Square, mv.color).includes(mv.to as Square)) continue;
    const loose = c.attackers(x.square as Square, enemy).length === 0;
    if (VAL[x.type] > VAL[mv.piece] || loose) out.push({ k: 'attack', p: x.type, sq: x.square });
  }
  // a pawn left where the opponent can take it for free: a gambit
  if (mv.piece === 'p' && !mv.captured && out.length < 2 && c.attackers(mv.to as Square, enemy).length > 0 && c.attackers(mv.to as Square, mv.color).length === 0) out.push({ k: 'gambit' });
  if (!out.length) out.push(mv.piece === 'p' ? { k: 'space' } : { k: 'improve', p: mv.piece });
  return out.slice(0, 2);
}
