import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { funNote, isHorusGambit } from '../src/analysis/fun';
import type { ReviewedMove, ReviewClass } from '../src/analysis/review';

/** Review moves for a line from a FEN, with the classes given (only the fields the notes use). */
function line(fen: string, sans: string[], cls: ReviewClass[], punish: string[][] = []): ReviewedMove[] {
  const c = new Chess(fen);
  return sans.map((san, i) => {
    const fenBefore = c.fen(), color = c.turn() === 'w' ? 'white' : 'black';
    const mv = c.move(san);
    return { ply: i + 1, moveNumber: 1, color, san: mv.san, uci: mv.lan, fenBefore, fenAfter: c.fen(), cls: cls[i], punishLine: punish[i] ?? [] } as unknown as ReviewedMove;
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
    const plain = line('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['Qg4', 'Nc6'], ['blunder', 'miss'], [['d7d5']]);
    expect(funNote(plain, 0, 'white')).toBe('luckyBlunder');
    // punished: no note
    const punished = line('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', ['Qg4', 'd5'], ['blunder', 'best'], [['d7d5']]);
    expect(funNote(punished, 0, 'white')).toBeNull();
  });
});
