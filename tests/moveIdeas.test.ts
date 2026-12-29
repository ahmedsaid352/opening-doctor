import { Chess } from 'chess.js';
import { describe, expect, it } from 'vitest';
import { explainMove } from '../src/analysis/moveIdeas';

const fenAfter = (moves: string) => { const c = new Chess(); for (const m of moves.split(' ').filter(Boolean)) c.move(m); return c.fen(); };

describe('move ideas', () => {
  it('explains plain opening moves', () => {
    expect(explainMove(fenAfter(''), 'e4')).toEqual([{ k: 'center' }]);
    expect(explainMove(fenAfter('e4 e5'), 'Nf3')).toEqual([{ k: 'develop', p: 'n' }, { k: 'attack', p: 'p', sq: 'e5' }]);
    expect(explainMove(fenAfter('e4 e5 Nf3 Nc6 Bc4 Bc5'), 'O-O')[0]).toEqual({ k: 'castle' });
    expect(explainMove(fenAfter('d4 d5'), 'c4')).toContainEqual({ k: 'gambit' });
    expect(explainMove(fenAfter('e4 e5 Nf3 Nc6 Bb5 a6'), 'Bxc6')).toEqual([{ k: 'take', p: 'n' }]);
    expect(explainMove(fenAfter('e4 e5 Nf3 Nc6 Bb5 a6 Bxc6'), 'dxc6', { to: 'c6', captured: true })[0]).toEqual({ k: 'retake', p: 'b' });
    expect(explainMove(fenAfter('e4 e5 Nf3 Nc6 Bb5'), 'a6')).toContainEqual({ k: 'attack', p: 'b', sq: 'b5' });
    expect(explainMove(fenAfter('d4 Nf6 c4'), 'g6')).toEqual([{ k: 'fianchetto' }]);
  });
});
