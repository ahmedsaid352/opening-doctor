// Checkable facts about a move, used to explain mistakes. Each one is verified with chess.js and,
// where it depends on a reply, by the engine's line. If none applies we only show the better move and line.
import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';

export type FactId = 'F1' | 'F2' | 'F3' | 'F4' | 'F9';
export interface Fact { id: FactId; params: Record<string, string | number> }

const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

export interface FactInput {
  fenBefore: string;
  /** move the player made (SAN) */
  played: string;
  /** engine best move from fenBefore (UCI) */
  best?: string;
  /** engine best reply after the played move (UCI) */
  reply?: string;
  /** full move number of the played move */
  moveNumber: number;
  /** known main move here, if the position was in book and the played move was not */
  bookMove?: string;
}

const uciToMove = (c: Chess, uci?: string): Move | null => {
  if (!uci) return null;
  try { return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] as PieceSymbol | undefined }); } catch { return null; }
};

function minorsAtHome(c: Chess, color: 'w' | 'b'): number {
  const r = color === 'w' ? '1' : '8';
  return (['b', 'c', 'f', 'g'] as const).filter(f => {
    const p = c.get(`${f}${r}` as Square);
    return p && p.color === color && (p.type === 'n' || p.type === 'b');
  }).length;
}

function defended(c: Chess, sq: Square, color: 'w' | 'b'): boolean {
  return c.attackers(sq, color).length > 0;
}

export function detectFacts(f: FactInput): Fact[] {
  const out: Fact[] = [];
  const before = new Chess(f.fenBefore);
  const me = before.turn(), them = me === 'w' ? 'b' : 'w';
  const after = new Chess(f.fenBefore);
  let played: Move;
  try { played = after.move(f.played); } catch { return out; }

  // F9: left the known line
  if (f.bookMove && f.bookMove !== played.san) out.push({ id: 'F9', params: { n: f.moveNumber, book: f.bookMove } });

  // F1: hanging piece — the engine's best reply captures a piece of ours that was undefended or worth more than the taker
  if (f.reply) {
    const t = new Chess(after.fen());
    const r = uciToMove(t, f.reply);
    if (r?.captured && r.captured !== 'p') {
      const sq = r.to as Square;
      const undefended = !defended(after, sq, me);
      if (undefended || VALUE[r.captured] > VALUE[r.piece]) {
        out.push({ id: 'F1', params: { move: played.san, piece: r.captured, sq, reply: r.san } });
      }
    }
  }

  // F2: missed free capture — the best move takes an undefended enemy piece, and we didn't play it
  if (f.best && f.best !== played.lan) {
    const t = new Chess(f.fenBefore);
    const b = uciToMove(t, f.best);
    if (b?.captured && !defended(before, b.to as Square, them)) {
      out.push({ id: 'F2', params: { target: b.captured, sq: b.to, best: b.san } });
    }
  }

  // F3: same minor piece moved twice before move 10 while 2+ minor pieces are still at home (not a capture, not escaping)
  if (f.moveNumber < 10 && !played.captured && (played.piece === 'n' || played.piece === 'b')) {
    const hist = new Chess(f.fenBefore);
    const wasAttacked = hist.isAttacked(played.from as Square, them);
    const fromHome = (me === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8']).includes(played.from);
    const home = minorsAtHome(before, me);
    if (!fromHome && !wasAttacked && home >= 2) out.push({ id: 'F3', params: { piece: played.piece, n: home } });
  }

  // F4: early queen move — queen out while fewer than 2 minors are developed, and the best reply attacks her
  if (played.piece === 'q' && f.moveNumber <= 10 && minorsAtHome(before, me) > 2 && f.reply) {
    const t = new Chess(after.fen());
    const r = uciToMove(t, f.reply);
    if (r && t.isAttacked(played.to as Square, them) && t.get(played.to as Square)?.type === 'q') {
      out.push({ id: 'F4', params: { reply: r.san } });
    }
  }

  // at most 2 facts, most important first
  const order: FactId[] = ['F1', 'F2', 'F4', 'F3', 'F9'];
  return out.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).slice(0, 2);
}
