import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { funNote, isHorusGambit } from '../src/analysis/fun';
import type { ReviewedMove, ReviewClass } from '../src/analysis/review';

/** Review moves for a line from a FEN, with the classes given (only the fields the notes use). */
function line(fen: string, sans: string[], cls: ReviewClass[], punish: string[][] = [], after: number[] = []): ReviewedMove[] {
  const c = new Chess(fen);
  return sans.map((san, i) => {
    const fenBefore = c.fen(), color = c.turn() === 'w' ? 'white' : 'black';
    const mv = c.move(san);
    return { ply: i + 1, moveNumber: 1, color, san: mv.san, uci: mv.lan, fenBefore, fenAfter: c.fen(), cls: cls[i], punishLine: punish[i] ?? [], afterCp: after[i] ?? 0 } as unknown as ReviewedMove;
  });
}

// White's queen checks from h5 and the two queens see each other (h5-h8); nothing guards the white queen
const FEN = '4k2q/pppp2p1/8/8/8/8/PPP2PPP/3QK3 w - - 0 1';

describe('fun notes', () => {
  it('spots the Horus Gambit only when the checking queen is unprotected and the queens see each other', () => {
    const [m] = line(FEN, ['Qh5+'], ['blunder']);
    expect(isHorusGambit(m)).toBe(true);
    // protected by a knight on g3: a fair trade, not the gambit
    const [p] = line('4k2q/pppp2p1/8/8/8/6N1/PPP2PPP/3QK3 w - - 0 1', ['Qh5+'], ['blunder']);
    expect(isHorusGambit(p)).toBe(false);
    // the black queen elsewhere (no queen attacks the other): not the gambit
    const [q] = line('4k3/pppp2p1/1q6/8/8/8/PPP2PPP/3QK3 w - - 0 1', ['Qh5+'], ['blunder']);
    expect(isHorusGambit(q)).toBe(false);
  });

  it('says whether it worked, failed, or the blunder went unpunished', () => {
    expect(funNote(line(FEN, ['Qh5+', 'Qxh5'], ['blunder', 'best'], [['h8h5']]), 0, 'white')).toBe('horusLost');
    expect(funNote(line(FEN, ['Qh5+', 'Ke7', 'Qxh8'], ['blunder', 'blunder', 'best'], [['h8h5']]), 0, 'white')).toBe('horusWin');
    // only for the player's own moves
    expect(funNote(line(FEN, ['Qh5+', 'Ke7', 'Qxh8'], ['blunder', 'blunder', 'best'], [['h8h5']]), 0, 'black')).toBeNull();
    // an ordinary blunder the opponent let go
    const plain = line('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['Qg4', 'Nc6'], ['blunder', 'miss'], [['d7d5']], [-300, 40]);
    expect(funNote(plain, 0, 'white')).toBe('luckyBlunder');
    // not the best punishment, but the opponent is still clearly winning: punished all the same, no note
    const stillWinning = line('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['Qg4', 'Nc6'], ['blunder', 'miss'], [['d7d5']], [-600, 350]);
    expect(funNote(stillWinning, 0, 'white')).toBeNull();
    // punished: no note
    const punished = line('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['Qg4', 'd5'], ['blunder', 'best'], [['d7d5']]);
    expect(funNote(punished, 0, 'white')).toBeNull();
  });
});

describe('what a line wins or loses', () => {
  it('names a queen lost for a bishop as that, not as "a rook" (net 6)', async () => {
    const { lineTrade } = await import('../src/analysis/review');
    // the tester's game after 10...e4??: Bh5 pins the queen on g6 to the king on e8
    const fen = 'r1b1kb1r/ppp1n1pp/6q1/5p2/4p3/2PP1B2/PP3PPP/RNBQK2R w KQkq - 0 11';
    expect(lineTrade(fen, ['f3h5', 'g6h5', 'd1h5'], 'b')).toEqual({ net: -6, lost: ['q'], won: ['b'] });
    expect(lineTrade(fen, ['f3h5', 'g6h5', 'd1h5'], 'w')).toEqual({ net: 6, lost: ['b'], won: ['q'] });
    // equal trades cancel out
    expect(lineTrade('4k3/8/8/3n4/8/2B5/8/4K3 w - - 0 1', ['c3d4', 'd5c3'], 'w').net).toBeLessThanOrEqual(0);
  });
});
