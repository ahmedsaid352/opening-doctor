// "Punish their mistakes": the opening mistakes club players really make (counted in real games), with the
// engine's punishment. The table is built by scripts/build-punish.ts and loaded only when needed.
import { Chess } from 'chess.js';
import type { Color, GameRecord } from '../games/types';
import { positionKey } from '../games/position';

export interface PunishEntry {
  /** position before the mistake */ k: string;
  /** the most common move order to it (SAN) */ p: string[];
  /** games that reached it */ n: number;
  /** the mistake, and in how many of those games it was played */ m: string; c: number;
  /** winning chances lost (%), and the class */ l: number; cls: 'inaccuracy' | 'mistake' | 'blunder';
  /** the punishment from the position after the mistake (SAN, punisher first) */ pv: string[];
  /** score for the punisher after the mistake (cp), mate in N */ e: number; mt?: number;
  /** material won along the punishment (pawns) */ g: number;
  /** players who found the first move of the punishment (%) */ f?: number;
}
export interface PunishTable { games: number; band: string; source: string; entries: PunishEntry[] }

let table: Promise<PunishTable> | null = null;
let loaded: PunishTable | null = null;
export function loadPunish(): Promise<PunishTable> {
  table ??= import('../data/punish.json').then(m => { const t = tidy((m.default ?? m) as unknown as PunishTable); loaded = t; return t; });
  return table;
}

/**
 * Two corrections on the raw table, so the cards read right:
 * - a move nearly everyone plays (80%+) is the line, not a common slip: the real mistake came earlier;
 * - the class comes from winning chances, which hardly move once a side is already better, so a move that hands
 *   over +2.5 can come out as an "inaccuracy": call that at least a mistake.
 */
export function tidy(t: PunishTable): PunishTable {
  const entries = t.entries
    .filter(e => e.c / e.n < 0.8)
    .map(e => (e.cls === 'inaccuracy' && (e.mt || e.e >= 250) ? { ...e, cls: 'mistake' as const } : e));
  return { ...t, entries };
}

/** Share of the games in that position where the mistake was played (%). */
export const sharePct = (e: PunishEntry) => Math.round((e.c / e.n) * 100);
/** Side that makes the mistake / side that punishes it. */
export const victimOf = (e: PunishEntry): Color => (e.p.length % 2 === 0 ? 'white' : 'black');
export const punisherOf = (e: PunishEntry): Color => (e.p.length % 2 === 0 ? 'black' : 'white');
/** The whole line to play through: the way to the position, the mistake, the punishment. */
export const fullLine = (e: PunishEntry) => [...e.p, e.m, ...e.pv];

type Piece = 'p' | 'n' | 'b' | 'r' | 'q';
const VAL: Record<Piece, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
export type Gain =
  | { kind: 'mate'; n: number }
  /** what the punisher ends up with, after equal trades cancel out (counts per piece type) */
  /** back: the punisher only wins back material it was down (a gambit pawn), so it is not ahead afterwards */
  | { kind: 'material'; won: Partial<Record<Piece, number>>; lost: Partial<Record<Piece, number>>; back?: boolean }
  | { kind: 'edge'; pawns: number };
/**
 * What the punishment wins: the captures from the mistake itself (it may grab a pawn) until the fight settles, that is
 * until two quiet moves in a row. A pawn lost many moves later in the engine line is not part of the punishment.
 * Claimed only when the engine score backs it up.
 */
export function gainOf(e: PunishEntry): Gain {
  if (e.mt) return { kind: 'mate', n: e.mt };
  const edge: Gain = { kind: 'edge', pawns: Math.round(e.e / 10) / 10 };
  const c = new Chess();
  try { for (const m of e.p) c.move(m); } catch { return edge; }
  const caps: { by: 'v' | 'p'; piece: Piece }[] = [];
  const seq = [e.m, ...e.pv];
  const played: { captured?: string }[] = [];
  let end = -1, quiet = 0, endFen = c.fen();
  for (const m of seq) {
    let mv;
    try { mv = c.move(m); } catch { break; }
    played.push(mv);
    if (mv.captured) { end = played.length - 1; quiet = 0; endFen = c.fen(); }
    else if (++quiet >= 2 && end >= 1) break;
  }
  for (let i = 0; i <= end; i++) {
    const cap = played[i].captured as Piece | undefined;
    if (cap && cap in VAL) caps.push({ by: i % 2 === 0 ? 'v' : 'p', piece: cap });
  }
  const won: Partial<Record<Piece, number>> = {}, lost: Partial<Record<Piece, number>> = {};
  for (const x of caps) { const o = x.by === 'p' ? won : lost; o[x.piece] = (o[x.piece] ?? 0) + 1; }
  let value = 0;
  // a knight for a bishop is an even trade too: "you win a bishop and a pawn for a knight" is just "you win a pawn"
  for (const [x, y] of [['n', 'b'], ['b', 'n']] as [Piece, Piece][]) {
    const both = Math.min(won[x] ?? 0, lost[y] ?? 0);
    if (both) { won[x] = (won[x] ?? 0) - both; lost[y] = (lost[y] ?? 0) - both; }
  }
  for (const k of Object.keys(VAL) as Piece[]) {
    const both = Math.min(won[k] ?? 0, lost[k] ?? 0);
    if (both) { won[k]! -= both; lost[k]! -= both; }
    if (!won[k]) delete won[k];
    if (!lost[k]) delete lost[k];
    value += VAL[k] * ((won[k] ?? 0) - (lost[k] ?? 0));
  }
  // a real gain, and one the engine agrees with (a line cut short can look like more than it is)
  if (value < 1 || value * 100 > e.e + 150 || !Object.keys(won).length) return edge;
  // material on the board afterwards, from the punisher's side: not ahead means the capture only won it back
  const punisher = e.p.length % 2 === 0 ? 'b' : 'w';
  let board = 0;
  for (const ch of endFen.split(' ')[0]) {
    const k = ch.toLowerCase() as Piece;
    if (k in VAL) board += (ch === k ? 1 : -1) * (punisher === 'b' ? 1 : -1) * VAL[k];
  }
  return board <= 0 ? { kind: 'material', won, lost, back: true } : { kind: 'material', won, lost };
}

/** Severity: a rare blunder is worth as much as a common inaccuracy. */
const SEV: Record<PunishEntry['cls'], number> = { inaccuracy: 1, mistake: 2, blunder: 4 };
/** How much it is worth knowing: games where it happened, times how bad it is. */
const weight = (e: PunishEntry) => e.c * SEV[e.cls];
/** The same per game reaching the position (for a fixed position: share times severity). */
export const rank = (e: PunishEntry) => (e.c / e.n) * SEV[e.cls];

/** The positions on the way are the same as other entries: keep one mistake per position, the most common. */
function pick(list: PunishEntry[], limit: number): PunishEntry[] {
  const seen = new Set<string>(), out: PunishEntry[] = [];
  for (const e of [...list].sort((a, b) => weight(b) - weight(a))) {
    if (seen.has(e.k)) continue;
    seen.add(e.k);
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The most common mistakes of the opponent in an opening (given by its first moves), for the side that plays it.
 * Only lines where that side itself plays no known mistake on the way.
 */
export function punishForOpening(t: PunishTable, rootMoves: string[], color: Color, limit = 3): PunishEntry[] {
  // your own moves on the way must not be club mistakes themselves (the table knows them)
  const bad = new Set(t.entries.map(e => `${e.k} ${e.m}`));
  const list = t.entries.filter(e => {
    if (punisherOf(e) !== color || e.p.length < rootMoves.length) return false;
    for (let i = 0; i < rootMoves.length; i++) if (e.p[i] !== rootMoves[i]) return false;
    const c = new Chess();
    for (let i = 0; i < e.p.length; i++) {
      const mine = (i % 2 === 0) === (color === 'white');
      if (mine && bad.has(`${positionKey(c.fen())} ${e.p[i]}`)) return false;
      try { c.move(e.p[i]); } catch { return false; }
    }
    return true;
  });
  return pick(list, limit);
}

export interface PunishInGames {
  e: PunishEntry;
  /** your games that reached the position (with the opponent to move) */ reached: number;
  /** of those, games where the opponent made the mistake */ met: number;
  /** and where you then played the punishment's first move */ punished: number;
  /** the opening of those games (most common family name) */ family?: string;
}

/** The common opponent mistakes in the positions your own games reach (one list per colour). */
export function punishInGames(t: PunishTable, games: GameRecord[], familyOf: (moves: string[]) => string | undefined, limit = 3): Record<Color, PunishInGames[]> {
  const byKey = new Map<string, PunishEntry[]>();
  for (const e of t.entries) { const l = byKey.get(e.k) ?? []; l.push(e); byKey.set(e.k, l); }
  const stats = new Map<PunishEntry, PunishInGames & { fam: Map<string, number> }>();
  for (const g of games) {
    const me = g.userColor;
    const c = new Chess();
    const sans = g.moves.slice(0, 18);
    for (let i = 0; i < sans.length; i++) {
      const theirTurn = (i % 2 === 0) !== (me === 'white');
      if (theirTurn) {
        const hits = byKey.get(positionKey(c.fen()));
        for (const e of hits ?? []) {
          if (punisherOf(e) !== me) continue;
          const s = stats.get(e) ?? { e, reached: 0, met: 0, punished: 0, fam: new Map() };
          s.reached++;
          if (sans[i] === e.m) { s.met++; if (sans[i + 1] === e.pv[0]) s.punished++; }
          const fam = familyOf(g.moves);
          if (fam) s.fam.set(fam, (s.fam.get(fam) ?? 0) + 1);
          stats.set(e, s);
        }
      }
      try { c.move(sans[i]); } catch { break; }
    }
  }
  const out: Record<Color, PunishInGames[]> = { white: [], black: [] };
  for (const color of ['white', 'black'] as Color[]) {
    const list = [...stats.values()].filter(s => punisherOf(s.e) === color)
      // what you will really meet: positions your games reach again and again, how often you reach it x how often club players go wrong there; the ones that
      // already happened in your games first
      // a position reached in one game only is not yet something you meet: those come last
      .sort((a, b) => Number(b.reached >= 2) - Number(a.reached >= 2) || b.met - a.met || b.reached * rank(b.e) - a.reached * rank(a.e));
    const seen = new Set<string>();
    for (const s of list) {
      if (seen.has(s.e.k)) continue;
      seen.add(s.e.k);
      const family = [...s.fam.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
      out[color].push({ e: s.e, reached: s.reached, met: s.met, punished: s.punished, family });
      if (out[color].length >= limit) break;
    }
  }
  return out;
}

/** The table if it is already loaded (for code that cannot wait). */
export const punishNow = () => loaded;

/**
 * Along one line: where club players leave it with a common mistake (on the opponent's moves), and the punishment.
 * `at` is the ply of the line where the mistake is played instead of the line move.
 */
export function mistakesOnLine(t: PunishTable, line: string[], color: Color, limit = 3): { at: number; e: PunishEntry }[] {
  const byKey = new Map<string, PunishEntry[]>();
  for (const e of t.entries) { const l = byKey.get(e.k) ?? []; l.push(e); byKey.set(e.k, l); }
  const out: { at: number; e: PunishEntry }[] = [];
  const c = new Chess();
  for (let i = 0; i < line.length; i++) {
    const theirs = (i % 2 === 0) !== (color === 'white');
    if (theirs) {
      const best = (byKey.get(positionKey(c.fen())) ?? []).filter(e => e.m !== line[i] && punisherOf(e) === color).sort((a, b) => rank(b) - rank(a))[0];
      // the way to it is this line, not the most common move order
      if (best) out.push({ at: i, e: { ...best, p: line.slice(0, i) } });
    }
    try { c.move(line[i]); } catch { break; }
  }
  return out.sort((a, b) => rank(b.e) - rank(a.e)).slice(0, limit).sort((a, b) => a.at - b.at);
}
