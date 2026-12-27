import { Chess } from 'chess.js';
import { bookLines, formatLine, lineFit, topLines, type ExplorerResult } from '../src/analysis/lines';
import { classifyMove, isSacrifice, judgeMove, lineMaterial, reviewGame } from '../src/analysis/review';
import type { EvalResult } from '../src/engine/uci';
import type { GameRecord } from '../src/games/types';
import { familyRoot } from '../src/stats/openings';

const fenAfter = (moves: string) => { const c = new Chess(); for (const m of moves.split(' ').filter(Boolean)) c.move(m); return c.fen(); };
const ev = (cp: number, pv: string[] = [], second?: number): EvalResult => ({
  lines: [{ multipv: 1, cp, depth: 10, pv }, ...(second !== undefined ? [{ multipv: 2, cp: second, depth: 10, pv: ['a2a3'] }] : [])], nodes: 1,
});

describe('move classes', () => {
  const base = { secondCp: undefined, playedIsBest: false, book: false, sacrifice: false, chance: false };
  it('grades by win% lost', () => {
    expect(classifyMove({ ...base, bestCp: 30, afterCp: 30, playedIsBest: true }).cls).toBe('best');
    expect(classifyMove({ ...base, bestCp: 30, afterCp: 20 }).cls).toBe('excellent');
    expect(classifyMove({ ...base, bestCp: 30, afterCp: -20 }).cls).toBe('good');
    expect(classifyMove({ ...base, bestCp: 30, afterCp: -90 }).cls).toBe('inaccuracy');
    expect(classifyMove({ ...base, bestCp: 30, afterCp: -200 }).cls).toBe('mistake');
    expect(classifyMove({ ...base, bestCp: 30, afterCp: -600 }).cls).toBe('blunder');
    expect(classifyMove({ ...base, bestCp: 10, afterCp: 10, book: true }).cls).toBe('book');
  });
  it('great = only good move, brilliant = sound sacrifice, miss = chance not taken', () => {
    expect(classifyMove({ ...base, bestCp: 50, secondCp: -300, afterCp: 50, playedIsBest: true }).cls).toBe('great');
    expect(classifyMove({ ...base, bestCp: 50, afterCp: 50, playedIsBest: true, sacrifice: true }).cls).toBe('brilliant');
    expect(classifyMove({ ...base, bestCp: 250, afterCp: 60, chance: true }).cls).toBe('miss');
    expect(classifyMove({ ...base, bestCp: 250, afterCp: 60 }).cls).toBe('inaccuracy');
  });
  it('detects a piece left en prise on purpose', () => {
    const c = new Chess(fenAfter('e4 e5 Nf3 d6'));
    expect(isSacrifice(c.fen(), new Chess(c.fen()).move('Nc3'))).toBe(false);
    expect(isSacrifice(c.fen(), new Chess(c.fen()).move('Ng5'))).toBe(true); // Qxg5 takes it for free
    const c2 = new Chess(fenAfter('e4 e5 Nf3 Nc6 Bc4 d6'));
    expect(isSacrifice(c2.fen(), new Chess(c2.fen()).move('Bxf7+'))).toBe(true);
  });
  it('material along a line, read at a quiet point', () => {
    // 1.e4 b5?? 2.Bxb5: Black loses a pawn
    expect(lineMaterial(fenAfter('e4'), ['b7b5', 'f1b5'], 'b')).toBe(-1);
    // a capture-recapture is even
    expect(lineMaterial(fenAfter('e4 d5'), ['e4d5', 'd8d5'], 'w')).toBe(0);
  });
  it('judges one move and keeps the punishing line', () => {
    const fen = fenAfter('e4 e5 Nf3 Nc6');
    const m = new Chess(fen).move('Ba6');
    const r = judgeMove(fen, m, ev(40, ['f1b5']), ev(500, ['b7a6', 'd2d4']), { ply: 5, book: false, prevCls: null });
    expect(r.cls).toBe('blunder');
    expect(r.bestSan).toBe('Bb5');
    expect(r.punishLine[0]).toBe('b7a6');
    expect(r.evalAfter).toBe(-500);
  });
  it('reviews a whole game with both colours', async () => {
    const g: GameRecord = { id: 'g', site: 'lichess', url: '', userColor: 'white', outcome: 'win', timeClass: 'blitz', endTime: 0, moves: ['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], opponent: 'x' };
    // fake engine: a mate in one is +1000 for the side to move, everything else is level
    const engine = async (fen: string) => {
      const c = new Chess(fen);
      const mate = c.moves({ verbose: true }).find(m => { const x = new Chess(fen); x.move(m.san); return x.isCheckmate(); });
      return mate ? ev(1000, [mate.lan]) : ev(0, []);
    };
    const r = await reviewGame(g, engine, 1);
    expect(r.moves).toHaveLength(7);
    expect(r.moves[0].cls).toBe('book');
    expect(r.moves[5].cls).toBe('blunder'); // Nf6?? allows mate
    expect(r.counts.black.blunder).toBe(1);
    expect(r.moves[6].over).toBe('1-0'); // Qxf7# shows the result, not +10
    expect(r.moves[5].over).toBeUndefined();
  });
  it('spreading positions over several engines gives the same review; book positions get a lighter search', async () => {
    const g: GameRecord = { id: 'p', site: 'lichess', url: '', userColor: 'black', outcome: 'loss', timeClass: 'blitz', endTime: 0, moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nd4', 'Nxe5', 'Qg5', 'Nxf7', 'Qxg2', 'Rf1'], opponent: 'x' };
    const seen: number[] = [];
    // deterministic fake: score from the position text, with random delays so parallel answers come back out of order
    const engine = async (fen: string, nodes: number) => {
      seen.push(nodes);
      await new Promise(r => setTimeout(r, Math.random() * 5));
      const h = [...fen].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 997, 7);
      const c = new Chess(fen);
      return ev((h % 300) - 150, [c.moves({ verbose: true })[0].lan], (h % 300) - 200);
    };
    const one = await reviewGame(g, engine, 30000);
    const lightBook = seen.filter(n => n === 10000).length;
    seen.length = 0;
    const three = await reviewGame(g, engine, 30000, { parallel: 3 });
    expect(three).toEqual(one);
    expect(lightBook).toBeGreaterThanOrEqual(4); // 1.e4 e5 2.Nf3 Nc6 3.Bc4 are book
    expect(seen.filter(n => n === 30000).length).toBeGreaterThanOrEqual(5);
    let calls = 0;
    await reviewGame(g, engine, 30000, { parallel: 3, onProgress: (d, t) => { calls++; expect(d).toBeLessThanOrEqual(t); } });
    expect(calls).toBe(g.moves.length + 1);
  });
});

describe('popular lines', () => {
  const tree: Record<string, ExplorerResult> = {
    '': { white: 50, draws: 30, black: 20, moves: [{ uci: 'e2e4', san: 'e4', white: 30, draws: 20, black: 10 }, { uci: 'd2d4', san: 'd4', white: 20, draws: 10, black: 10 }] },
    'e4': { white: 30, draws: 20, black: 10, moves: [{ uci: 'c7c5', san: 'c5', white: 20, draws: 10, black: 5 }, { uci: 'e7e5', san: 'e5', white: 10, draws: 10, black: 5 }] },
    'd4': { white: 20, draws: 10, black: 10, moves: [{ uci: 'd7d5', san: 'd5', white: 20, draws: 10, black: 10 }] },
  };
  const explore = async (m: string[]) => tree[m.join(' ')] ?? { white: 0, draws: 0, black: 0, moves: [] };
  it('finds the most played lines first', async () => {
    const r = await topLines([], explore, { plies: 2, limit: 3 });
    expect(r.rootGames).toBe(100);
    expect(r.lines.map(l => l.moves.join(' '))).toEqual(['d4 d5', 'e4 c5', 'e4 e5']);
    expect(r.lines[1].share).toBe(35);
  });
  it('book fallback and formatting', () => {
    const l = bookLines(['e4', 'c5'], 3, 6);
    expect(l.length).toBe(3);
    expect(l[0].moves.slice(0, 2)).toEqual(['e4', 'c5']);
    expect(formatLine(['e4', 'c5', 'Nf3', 'd6'])).toBe('1.e4 c5 2.Nf3 d6');
    expect(formatLine(['e4', 'c5', 'Nf3', 'd6'], 1)).toBe('1...c5 2.Nf3 d6');
  });
  it('compares the user games with a line (own moves only)', () => {
    const line = { moves: ['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4'], games: 1, share: 1, whitePct: 0, drawPct: 0, blackPct: 0 };
    const mk = (id: string, moves: string): GameRecord => ({ id, site: 'lichess', url: '', userColor: 'white', outcome: 'loss', timeClass: 'blitz', endTime: 0, moves: moves.split(' '), opponent: 'x' });
    const fit = lineFit(line, 2, [mk('a', 'e4 c5 Nf3 d6 d4 cxd4 Nxd4'), mk('b', 'e4 c5 Nf3 d6 Bc4 Nf6'), mk('c', 'e4 c5 Nf3 d6 Bc4 e6'), mk('d', 'e4 e5 Nf3')], 'white');
    expect(fit).toMatchObject({ games: 3, full: 1, deviation: { played: 'Bc4', expected: 'd4', moveNumber: 3, count: 2 } });
  });
  it('finds where an opening starts in a game', () => {
    expect(familyRoot(['e4', 'c5', 'Nf3', 'd6', 'd4'], 'Sicilian Defense')).toEqual(['e4', 'c5']);
  });
});
