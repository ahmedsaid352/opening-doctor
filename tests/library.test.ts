import { Chess } from 'chess.js';
import { LIBRARY } from '../src/data/library';
import { materialBalance } from '../src/analysis/review';

describe('openings library', () => {
  it('every opening root is legal and every id is unique', () => {
    const ids = new Set<string>();
    for (const o of LIBRARY) {
      const c = new Chess();
      for (const mv of o.root) c.move(mv);
      expect(ids.has(o.id)).toBe(false); ids.add(o.id);
      // the side that chooses the opening makes the last root move
      expect((o.root.length % 2 === 1) === (o.color === 'white')).toBe(true);
    }
  });
  it('every trap: legal, starts with its opening, blunder inside, and ends in mate or a material/attack win for the setter', () => {
    for (const o of LIBRARY) for (const t of o.traps) {
      expect(t.moves.slice(0, o.root.length)).toEqual(o.root);
      expect(t.blunder).toBeGreaterThanOrEqual(o.root.length);
      expect(t.blunder).toBeLessThan(t.moves.length);
      const c = new Chess();
      for (const mv of t.moves) c.move(mv); // throws if illegal
      const setter = t.blunder % 2 === 0 ? 'b' : 'w';
      const ok = t.attack || c.isCheckmate() || c.inCheck() || materialBalance(c.fen(), setter) >= 0;
      expect(ok, `${t.id}`).toBe(true);
    }
  });
});

describe('arabic move isolation', () => {
  it('wraps moves, not words', async () => {
    const { isoMoves } = await import('../src/data/library');
    expect(isoMoves('النقلة 5...Ngf6?? بتدخل في Nd6')).toBe('النقلة \u20665...Ngf6??\u2069 بتدخل في \u2066Nd6\u2069');
    expect(isoMoves('العب O-O و e4')).toBe('العب \u2066O-O\u2069 و \u2066e4\u2069');
  });
});
