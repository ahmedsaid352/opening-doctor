import { Chess } from 'chess.js';
import { fullLine, gainOf, punisherOf, punishForOpening, punishInGames, sharePct, type PunishEntry, type PunishTable } from '../src/analysis/punish';
import { positionKey } from '../src/games/position';
import type { GameRecord } from '../src/games/types';
import data from '../src/data/punish.json';

const key = (moves: string[]) => { const c = new Chess(); for (const m of moves) c.move(m); return positionKey(c.fen()); };
const entry = (p: string[], m: string, pv: string[], extra: Partial<PunishEntry> = {}): PunishEntry =>
  ({ k: key(p), p, n: 1000, m, c: 200, l: 25, cls: 'mistake', pv, e: 300, g: 3, ...extra });

// Italian: 3...Nd4 4.Nxe5? is a classic; a black mistake in the Italian: 4...Nxe4? (after 4.Nc3 Nf6)
const whiteSide = entry('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3'.split(' '), 'Nxe4', ['Nxe4', 'd5', 'Bxd5', 'Qxd5', 'Nc3'], { c: 300 });
const blackSide = entry('e4 e5 Nf3 Nc6 Bc4 Nd4'.split(' '), 'Nxe5', ['Qg5', 'Nxf7', 'Qxg2'], { c: 100, g: 0, e: 250 });
const table: PunishTable = { games: 5000, band: '1100-1700', source: 'test', entries: [whiteSide, blackSide] };

describe('punish table', () => {
  it('knows who makes the mistake and who punishes it', () => {
    expect(punisherOf(whiteSide)).toBe('white');
    expect(punisherOf(blackSide)).toBe('black');
    expect(fullLine(whiteSide).slice(7, 9)).toEqual(['Nxe4', 'Nxe4']);
    expect(sharePct(whiteSide)).toBe(30);
    // 5.Bxd5 Qxd5 wins the piece back (fork trick): no material claimed
    expect(gainOf(whiteSide)).toEqual({ kind: 'edge', pawns: 3 });
    // Caro-Kann 5.Nh4?? Qxh4: a free knight (the h5 pawn White takes 7 moves later is not part of it)
    const nh4 = entry('e4 c6 d4 d5 e5 Bf5 Nf3 e6'.split(' '), 'Nh4', 'Qxh4 Nc3 h5 Be2 Nd7 g3 Qd8 Bxh5'.split(' '), { e: 250 });
    expect(gainOf(nh4)).toEqual({ kind: 'material', won: { n: 1 }, lost: {} });
    // King's Gambit: White taking the f4 pawn back only evens the material
    const kga = entry('e4 e5 f4 exf4 Nf3'.split(' '), 'Qe7', 'd4 d6 Bxf4 Nf6 Nc3'.split(' '), { e: 150 });
    expect(gainOf(kga)).toEqual({ kind: 'material', won: { p: 1 }, lost: {}, back: true });
    // a gain the engine score does not back up is not claimed
    expect(gainOf({ ...nh4, e: 40 }).kind).toBe('edge');
    expect(gainOf(blackSide)).toEqual({ kind: 'edge', pawns: 2.5 });
    expect(gainOf({ ...whiteSide, mt: 3 })).toEqual({ kind: 'mate', n: 3 });
  });

  it('lists an opening\'s mistakes for the side that plays it', () => {
    const italian = 'e4 e5 Nf3 Nc6 Bc4'.split(' ');
    expect(punishForOpening(table, italian, 'white')).toEqual([whiteSide]);
    expect(punishForOpening(table, italian, 'black')).toEqual([blackSide]);
    expect(punishForOpening(table, 'd4 d5'.split(' '), 'white')).toEqual([]);
  });

  it('counts the positions your own games reach, the mistakes met and punished', () => {
    const g = (moves: string, color: 'white' | 'black'): GameRecord => ({ id: moves, site: 'lichess', url: '', userColor: color, outcome: 'win', timeClass: 'blitz', endTime: 0, moves: moves.split(' '), opponent: 'x' });
    const games = [
      g('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Nxe4 Nxe4 d5', 'white'),  // met, punished
      g('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Nxe4 Bxf7+ Kxf7', 'white'), // met, not punished
      g('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Bc5 d3 d6', 'white'),     // reached only
      g('e4 e5 Nf3 Nc6 Bc4 Nf6 Nc3 Nxe4 Nxe4 d5', 'black'),  // the user is the one who errs: not counted
    ];
    const res = punishInGames(table, games, () => 'Italian Game');
    expect(res.white).toHaveLength(1);
    expect(res.white[0]).toMatchObject({ reached: 3, met: 2, punished: 1, family: 'Italian Game' });
    expect(res.black).toEqual([]);
  });

  it('the shipped table is well formed: every line is legal and the mistake is played by the other side', () => {
    const t = data as unknown as PunishTable;
    for (const e of t.entries) {
      const c = new Chess();
      for (const s of e.p) c.move(s);
      expect(positionKey(c.fen())).toBe(e.k);
      for (const s of [e.m, ...e.pv]) c.move(s);
      expect(e.l).toBeGreaterThanOrEqual(10);
      expect(['inaccuracy', 'mistake', 'blunder']).toContain(e.cls);
    }
  });
});
