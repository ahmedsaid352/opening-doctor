import { readFileSync } from 'node:fs';
import { parseChessComGame, type CcGame } from '../src/fetch/chesscom';
import type { GameRecord, Outcome } from '../src/games/types';
import { buildReport, classify } from '../src/stats/openings';

const mk = (moves: string, outcome: Outcome, color: 'white' | 'black' = 'white', i = 0): GameRecord => ({
  id: `${moves}-${outcome}-${color}-${i}`, site: 'lichess', url: '', userColor: color, outcome, timeClass: 'blitz',
  endTime: 0, moves: moves.split(' '), opponent: 'x',
});

describe('opening names', () => {
  it('finds the deepest named position', () => {
    expect(classify('e4 e5 Nf3 Nc6 Bb5 a6'.split(' '))!.family).toBe('Ruy Lopez');
    expect(classify('e4 c5 Nf3 d6'.split(' '))!.family).toBe('Sicilian Defense');
    expect(classify('e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5'.split(' '))!.name).toBe('Italian Game: Two Knights Defense, Knight Attack');
  });
  it('London System is its own opening', () => {
    expect(classify('d4 d5 Nf3 Nf6 Bf4'.split(' '))!.family).toBe('London System');
    expect(classify('d4 d5 Bf4'.split(' '))!.family).toBe('London System');
  });
});

describe('report', () => {
  const games = [
    ...Array.from({ length: 6 }, (_, i) => mk('d4 d5 Nf3 Nf6 Bf4', i < 4 ? 'loss' : 'win', 'white', i)),
    ...Array.from({ length: 3 }, (_, i) => mk('e4 e5 Nf3 Nc6 Bb5', 'win', 'white', i)),
    ...Array.from({ length: 5 }, (_, i) => mk('e4 c5 Nf3 d6', i === 0 ? 'draw' : 'win', 'black', i)),
  ];
  const r = buildReport(games);
  it('splits White and Black and counts W/D/L', () => {
    expect(r.total).toBe(14);
    expect(r.byColor.white.overall.games).toBe(9);
    const london = r.byColor.white.openings.find(o => o.name === 'London System')!;
    expect([london.games, london.win, london.loss, london.lossPct]).toEqual([6, 2, 4, 66.7]);
    const sic = r.byColor.black.openings[0];
    expect([sic.name, sic.draw, sic.scorePct]).toEqual(['Sicilian Defense', 1, 90]);
  });
  it('flags small samples (<5) and keeps them out of the weakest list', () => {
    const ruy = r.byColor.white.openings.find(o => o.name === 'Ruy Lopez')!;
    expect(ruy.smallSample).toBe(true);
    expect(r.weakest[0].name).toMatch(/London/);
    expect(r.weakest.some(w => w.name.includes('Ruy'))).toBe(false);
  });
  it('works on a real Chess.com month', () => {
    const month: { games: CcGame[] } = JSON.parse(readFileSync('tests/fixtures/chesscom_month.json', 'utf8'));
    const recs = month.games.map(g => parseChessComGame(g, 'hikaru')!);
    const rep = buildReport(recs);
    const named = rep.total - rep.unnamed;
    expect(named).toBeGreaterThan(rep.total * 0.9);
    const sum = (c: 'white' | 'black') => rep.byColor[c].openings.reduce((a, o) => a + o.games, 0);
    expect(sum('white') + sum('black')).toBe(named);
  });
});
