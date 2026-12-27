// Names each game's opening (deepest known position in the first moves) and builds per-opening results,
// separately for White and Black.

import { Chess } from 'chess.js';
import table from '../data/openings.json';
import { positionKey } from '../games/position';
import type { Color, GameRecord, Outcome } from '../games/types';

const OPENINGS = table as unknown as Record<string, [string, string]>;
const MAX_PLY = 30;
/** Fewer games than this → say the sample is small and don't judge. */
export const MIN_GAMES = 5;

/**
 * Well-known setups that the database files under a parent name ("Queen's Pawn Game: London System").
 * Players think of them as openings of their own, so they get their own group.
 */
const SYSTEMS = [
  'Jobava London System', 'London System', 'Colle System', 'Torre Attack', 'Stonewall Attack',
  'Barry Attack', 'Veresov Attack', 'Blackmar-Diemer Gambit',
];

export interface OpeningTag { eco: string; name: string; family: string; variation: string; ply: number }

export function classify(moves: string[]): OpeningTag | null {
  const chess = new Chess();
  let best: OpeningTag | null = null;
  for (let i = 0; i < Math.min(moves.length, MAX_PLY); i++) {
    try { chess.move(moves[i]); } catch { break; }
    const hit = OPENINGS[positionKey(chess.fen())];
    if (hit) {
      const [eco, name] = hit;
      const [base, variation = ''] = name.split(/:\s*/, 2);
      const family = SYSTEMS.find(s => variation.includes(s)) ?? base;
      best = { eco, name, family, variation, ply: i + 1 };
    }
  }
  return best;
}

export interface Tally { games: number; win: number; draw: number; loss: number }
export interface OpeningStat extends Tally {
  key: string;
  name: string;
  eco: string;
  color: Color;
  winPct: number; drawPct: number; lossPct: number;
  /** points per game, win 1, draw ½ (0..100) */
  scorePct: number;
  smallSample: boolean;
  /** the opening is the opponent's choice (Englund Gambit in your 1.d4 games): show it as "vs …" */
  theirs?: boolean;
  variations: OpeningStat[];
  gameIds: string[];
}

const addOutcome = (t: Tally, o: Outcome) => { t.games++; t[o]++; };

function finish(t: Tally & { key: string; name: string; eco: string; color: Color; gameIds: string[]; theirs?: boolean }, variations: OpeningStat[] = []): OpeningStat {
  const pct = (x: number) => (t.games ? Math.round((x / t.games) * 1000) / 10 : 0);
  return {
    ...t, winPct: pct(t.win), drawPct: pct(t.draw), lossPct: pct(t.loss),
    scorePct: pct(t.win + t.draw / 2), smallSample: t.games < MIN_GAMES, variations,
  };
}

export interface OpeningReport {
  total: number;
  unnamed: number;
  byColor: Record<Color, { overall: OpeningStat; openings: OpeningStat[] }>;
  /** lines with enough games, worst score first */
  weakest: OpeningStat[];
}

export function buildReport(games: GameRecord[]): OpeningReport {
  type Acc = Tally & { key: string; name: string; eco: string; color: Color; gameIds: string[]; theirs?: boolean };
  const fam = new Map<string, Acc>();
  const vars = new Map<string, Acc>();
  const overall: Record<Color, Acc> = {
    white: { key: 'white', name: 'All games', eco: '', color: 'white', games: 0, win: 0, draw: 0, loss: 0, gameIds: [] },
    black: { key: 'black', name: 'All games', eco: '', color: 'black', games: 0, win: 0, draw: 0, loss: 0, gameIds: [] },
  };
  let unnamed = 0;
  const familyOf = new Map<string, string>();
  const get = (m: Map<string, Acc>, key: string, name: string, eco: string, color: Color) => {
    let a = m.get(key);
    if (!a) m.set(key, (a = { key, name, eco, color, games: 0, win: 0, draw: 0, loss: 0, gameIds: [] }));
    return a;
  };

  for (const g of games) {
    addOutcome(overall[g.userColor], g.outcome);
    const tag = classify(g.moves);
    if (!tag) { unnamed++; continue; }
    const f = get(fam, `${g.userColor}|${tag.family}`, tag.family, tag.eco.slice(0, 1), g.userColor);
    if (f.theirs === undefined) {
      // whoever played the move that first names the opening chose it
      const root = familyRoot(g.moves, tag.family);
      if (root) f.theirs = (root.length % 2 === 1 ? 'white' : 'black') !== g.userColor;
    }
    addOutcome(f, g.outcome); f.gameIds.push(g.id);
    familyOf.set(`${g.userColor}|${tag.name}`, tag.family);
    const v = get(vars, `${g.userColor}|${tag.name}`, tag.name, tag.eco, g.userColor);
    addOutcome(v, g.outcome); v.gameIds.push(g.id);
  }

  const varStats = [...vars.values()].map(v => finish(v));
  const byColor = {} as OpeningReport['byColor'];
  for (const color of ['white', 'black'] as Color[]) {
    const openings = [...fam.values()].filter(f => f.color === color).map(f =>
      finish(f, varStats.filter(v => v.color === color && familyOf.get(`${color}|${v.name}`) === f.name).sort((a, b) => b.games - a.games)),
    ).sort((a, b) => b.games - a.games || a.name.localeCompare(b.name));
    byColor[color] = { overall: finish(overall[color]), openings };
  }
  // weakest: families and variations with enough games, by score then by number of losses
  const candidates = [...byColor.white.openings, ...byColor.black.openings, ...varStats].filter(s => !s.smallSample);
  const seen = new Set<string>();
  const weakest = candidates
    .sort((a, b) => a.scorePct - b.scorePct || b.loss - a.loss)
    .filter(s => (seen.has(s.color + s.name) ? false : (seen.add(s.color + s.name), true)))
    .slice(0, 5);
  return { total: games.length, unnamed, byColor, weakest };
}

/** The moves that first reach a position of `family` in this game (the opening's own start), or null. */
export function familyRoot(moves: string[], family: string): string[] | null {
  const chess = new Chess();
  for (let i = 0; i < Math.min(moves.length, MAX_PLY); i++) {
    try { chess.move(moves[i]); } catch { return null; }
    const hit = OPENINGS[positionKey(chess.fen())];
    if (!hit) continue;
    const [base, variation = ''] = hit[1].split(/:\s*/, 2);
    if ((SYSTEMS.find(s => variation.includes(s)) ?? base) === family) return moves.slice(0, i + 1);
  }
  return null;
}
