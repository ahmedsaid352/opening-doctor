// The most played lines of an opening, from the Lichess opening explorer (masters database, or the Lichess
// player database when the user connected Lichess), found best-first so the first finished lines are the most
// played ones. Offline or on error: lines from the built-in opening list (no popularity numbers).
import { Chess, type PieceSymbol } from 'chess.js';
import { getWithRetry, type HttpGet } from '../fetch/http';
import { positionKey } from '../games/position';
import type { Color, GameRecord } from '../games/types';
import { bookMoves } from './book';

export interface ExplorerMove { uci: string; san: string; white: number; draws: number; black: number }
export interface ExplorerResult { white: number; draws: number; black: number; moves: ExplorerMove[] }

export interface PopularLine {
  /** SAN from the start position */
  moves: string[];
  games: number;
  /** share of the opening's games that follow this line, % */
  share: number;
  whitePct: number; drawPct: number; blackPct: number;
}

export interface LinesResult {
  source: 'masters' | 'lichess' | 'book'; rootGames: number; lines: PopularLine[];
  /** main lines after the user's own usual move, when it is not one of the lines above */
  own?: { prefix: string[]; lines: PopularLine[] };
}

/** The user's most common own move that leaves all of `lines` (seen in 2+ games), as the moves up to and with it. */
export function ownBranch(lines: PopularLine[], rootLen: number, games: GameRecord[], color: Color): string[] | null {
  const userParity = color === 'white' ? 0 : 1;
  const counts = new Map<string, number>();
  for (const g of games) {
    if (g.userColor !== color) continue;
    // deepest agreement with any line
    let best = -1, bestLine: PopularLine | null = null;
    for (const l of lines) {
      let i = 0;
      while (i < l.moves.length && g.moves[i] === l.moves[i]) i++;
      if (i > best) { best = i; bestLine = l; }
    }
    if (!bestLine || best < rootLen || best >= bestLine.moves.length || best % 2 !== userParity || !g.moves[best]) continue;
    const k = g.moves.slice(0, best + 1).join(' ');
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return top && top[1] >= 2 ? top[0].split(' ') : null;
}

export const LINE_PLIES = 14;
const EXPLORER = 'https://explorer.lichess.ovh';

const toUci = (sans: string[]) => {
  const c = new Chess();
  return sans.map(s => c.move(s).lan);
};

export function explorerUrl(sans: string[], source: 'masters' | 'lichess'): string {
  const play = toUci(sans).join(',');
  return source === 'masters'
    ? `${EXPLORER}/masters?play=${play}&moves=8&topGames=0`
    : `${EXPLORER}/lichess?variant=standard&speeds=blitz,rapid,classical&ratings=1400,1600,1800,2000,2200&play=${play}&moves=8&topGames=0&recentGames=0`;
}

export type Explore = (sans: string[]) => Promise<ExplorerResult>;

export function explorer(get: HttpGet, source: 'masters' | 'lichess', token?: string, signal?: AbortSignal): Explore {
  const memo = new Map<string, Promise<ExplorerResult>>();
  return sans => {
    const url = explorerUrl(sans, source);
    let p = memo.get(url);
    if (!p) {
      p = (async () => {
        const headers: Record<string, string> = { Accept: 'application/json' };
        if (token) headers.Authorization = `Bearer ${token}`;
        const r = await getWithRetry(get, url, headers, { tries: 2, waitMs: 5000, signal });
        if (r.status !== 200) throw new Error(`explorer ${r.status}`);
        return JSON.parse(r.text) as ExplorerResult;
      })();
      memo.set(url, p);
      p.catch(() => memo.delete(url));
    }
    return p;
  };
}

const total = (x: { white: number; draws: number; black: number }) => x.white + x.draws + x.black;
const pct = (x: number, t: number) => (t ? Math.round((x / t) * 100) : 0);

/** Best-first search: lines end at LINE_PLIES, or earlier when no move is played often enough. */
export async function topLines(root: string[], explore: Explore, o: { limit?: number; plies?: number; maxRequests?: number } = {}): Promise<{ rootGames: number; lines: PopularLine[] }> {
  const limit = o.limit ?? 5, plies = Math.max(o.plies ?? LINE_PLIES, root.length + 2), maxReq = o.maxRequests ?? 40;
  const first = await explore(root);
  const rootGames = total(first);
  const minGames = Math.max(5, rootGames * 0.01);
  // frac: the share of the root's games that follow this path, move by move. Position counts include games that
  // arrive by other move orders, so games / rootGames can pass 100%; the product of move frequencies cannot.
  type Node = { moves: string[]; games: number; frac: number; stats: { white: number; draws: number; black: number }; res?: ExplorerResult };
  const open: Node[] = [{ moves: root, games: rootGames, frac: 1, stats: first, res: first }];
  const out: PopularLine[] = [];
  let requests = 1;
  const finish = (n: Node) => {
    const t = total(n.stats);
    out.push({ moves: n.moves, games: n.games, share: Math.round(n.frac * 100), whitePct: pct(n.stats.white, t), drawPct: pct(n.stats.draws, t), blackPct: pct(n.stats.black, t) });
  };
  while (open.length && out.length < limit) {
    open.sort((a, b) => b.games - a.games);
    const n = open.shift()!;
    if (n.moves.length >= plies || requests >= maxReq) { finish(n); continue; }
    if (!n.res) { n.res = await explore(n.moves); requests++; }
    const kids = n.res.moves.filter(m => total(m) >= minGames).slice(0, 4);
    if (!kids.length) { finish(n); continue; }
    const all = total(n.res) || 1;
    for (const k of kids) open.push({ moves: [...n.moves, k.san], games: total(k), frac: n.frac * Math.min(1, total(k) / all), stats: k });
  }
  return { rootGames, lines: out };
}

/** Offline fallback: walk the opening list's known moves (first choices first). */
export function bookLines(root: string[], limit = 5, plies = LINE_PLIES): PopularLine[] {
  const out: PopularLine[] = [];
  const walk = (moves: string[], c: Chess) => {
    if (out.length >= limit) return;
    const known = bookMoves(positionKey(c.fen()))?.slice(0, 3) ?? [];
    if (moves.length >= plies || !known.length) {
      if (moves.length > root.length) out.push({ moves, games: 0, share: 0, whitePct: 0, drawPct: 0, blackPct: 0 });
      return;
    }
    for (const s of known) {
      const n = new Chess(c.fen());
      try { n.move(s); } catch { continue; }
      walk([...moves, s], n);
      if (out.length >= limit) return;
    }
  };
  const c = new Chess();
  for (const s of root) c.move(s);
  walk(root, c);
  return out;
}

export interface LineFit {
  /** user's games that reached this line's first move after the root */
  games: number;
  /** of those, how many followed it to the end */
  full: number;
  /** the user's most common own deviation from this line */
  deviation?: { ply: number; moveNumber: number; played: string; expected: string; count: number };
}

/** How the user's games compare with a popular line (only the user's own moves count as leaving it). */
export function lineFit(line: PopularLine, rootLen: number, games: GameRecord[], color: Color): LineFit {
  const userParity = color === 'white' ? 0 : 1;
  let reached = 0, full = 0;
  const devs = new Map<string, { ply: number; played: string; expected: string; count: number }>();
  for (const g of games) {
    if (g.userColor !== color) continue;
    let ok = true;
    for (let i = 0; i < rootLen; i++) if (g.moves[i] !== line.moves[i]) { ok = false; break; }
    if (!ok || g.moves.length <= rootLen) continue;
    let i = rootLen;
    while (i < line.moves.length && g.moves[i] === line.moves[i]) i++;
    if (i === rootLen && i % 2 !== userParity) continue; // opponent left the line right away: not this line
    reached++;
    if (i >= line.moves.length) { full++; continue; }
    if (i % 2 === userParity && g.moves[i]) {
      const k = `${i}|${g.moves[i]}`;
      const d = devs.get(k) ?? { ply: i, played: g.moves[i], expected: line.moves[i], count: 0 };
      d.count++;
      devs.set(k, d);
    }
  }
  const top = [...devs.values()].sort((a, b) => b.count - a.count)[0];
  return { games: reached, full, deviation: top ? { ...top, moveNumber: Math.floor(top.ply / 2) + 1 } : undefined };
}

/** SAN moves → "1.e4 c5 2.Nf3 d6" (from ply `from`, numbered correctly). */
export function formatLine(sans: string[], from = 0): string {
  const out: string[] = [];
  for (let i = from; i < sans.length; i++) {
    if (i % 2 === 0) out.push(`${i / 2 + 1}.${sans[i]}`);
    else out.push(i === from ? `${(i + 1) / 2}...${sans[i]}` : sans[i]);
  }
  return out.join(' ');
}

export const sanToUci = (fen: string, san: string): string | null => {
  try { return new Chess(fen).move(san).lan; } catch { return null; }
};
export const uciToSan = (fen: string, uci: string): string | null => {
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] as PieceSymbol | undefined }).san; } catch { return null; }
};

/** Pawn squares at the end of a line ("wP@e4"...), the skeleton that decides what kind of game it is. */
function pawnSkeleton(moves: string[]): Set<string> {
  const c = new Chess();
  for (const m of moves) { try { c.move(m); } catch { break; } }
  const out = new Set<string>();
  for (const row of c.board()) for (const p of row) if (p?.type === 'p') out.add(`${p.color}${p.square}`);
  return out;
}

const commonPrefix = (a: string[], b: string[]) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };

/**
 * Picks up to `limit` lines that are really different from each other: most played first, but a line is skipped
 * when it shares almost all of its moves with one already chosen, or ends in nearly the same pawn structure.
 * If that leaves too few, the rule is relaxed step by step.
 */
export function diverseLines(cands: PopularLine[], limit: number, rootLen: number): PopularLine[] {
  const sk = new Map(cands.map(l => [l, pawnSkeleton(l.moves)]));
  const similar = (a: PopularLine, b: PopularLine, strict: number) => {
    const shared = commonPrefix(a.moves, b.moves) - rootLen;
    const rest = Math.min(a.moves.length, b.moves.length) - rootLen;
    const sa = sk.get(a)!, sb = sk.get(b)!;
    let diff = 0;
    for (const x of sa) if (!sb.has(x)) diff++;
    for (const x of sb) if (!sa.has(x)) diff++;
    // strict 0: must part ways in the first half and end with a different pawn structure
    if (strict === 0) return shared > rest / 2 || diff < 3;
    if (strict === 1) return shared > rest - 4 || diff < 2;
    return shared >= rest;
  };
  const chosen: PopularLine[] = [];
  for (const strict of [0, 1, 2]) {
    for (const l of cands) {
      if (chosen.length >= limit) break;
      if (chosen.includes(l) || chosen.some(c => similar(c, l, strict))) continue;
      chosen.push(l);
    }
  }
  return chosen.sort((a, b) => b.games - a.games);
}

/** Lengthens a short line by following the most played move until `plies` (or until nobody plays on). */
export async function extendLine(l: PopularLine, explore: Explore, plies = LINE_PLIES): Promise<PopularLine> {
  const moves = [...l.moves];
  while (moves.length < plies) {
    let r: ExplorerResult;
    try { r = await explore(moves); } catch { break; }
    const top = r.moves[0];
    if (!top || total(top) < 5) break;
    moves.push(top.san);
  }
  return { ...l, moves };
}

const finalKey = (moves: string[]) => { const c = new Chess(); for (const m of moves) { try { c.move(m); } catch { break; } } return positionKey(c.fen()); };

/**
 * The opening's main, clearly different lines: map the branch points of the first `branchPlies` plies after the
 * root (moves played in 3%+ of games), keep the most played branches that part ways early, then follow each
 * branch along its most played moves up to `plies`. Lines that transpose into the same position are dropped.
 */
export async function diverseTopLines(root: string[], explore: Explore, o: { limit?: number; branchPlies?: number; plies?: number; maxRequests?: number; accept?: (moves: string[]) => boolean } = {}): Promise<{ rootGames: number; lines: PopularLine[] }> {
  const limit = o.limit ?? 5, branchPlies = o.branchPlies ?? 4, plies = o.plies ?? LINE_PLIES, maxReq = o.maxRequests ?? 30;
  const first = await explore(root);
  const rootGames = total(first);
  const minGames = Math.max(10, rootGames * 0.03);
  type Node = { moves: string[]; games: number; frac: number; stats: { white: number; draws: number; black: number } };
  let frontier: Node[] = [{ moves: root, games: rootGames, frac: 1, stats: first }];
  const leaves: Node[] = [];
  let requests = 1;
  for (let depth = 0; depth < branchPlies && frontier.length; depth++) {
    const next: Node[] = [];
    for (const n of frontier.sort((a, b) => b.games - a.games)) {
      if (requests >= maxReq && n.moves !== root) { leaves.push(n); continue; }
      const r = n.moves === root ? first : await explore(n.moves);
      if (n.moves !== root) requests++;
      const kids = r.moves.filter(m => total(m) >= minGames).slice(0, 4);
      if (!kids.length) { leaves.push(n); continue; }
      const all = total(r) || 1;
      for (const k of kids) next.push({ moves: [...n.moves, k.san], games: total(k), frac: n.frac * Math.min(1, total(k) / all), stats: k });
    }
    frontier = next;
  }
  const cands = [...leaves, ...frontier].filter(n => n.moves.length > root.length).sort((a, b) => b.games - a.games);
  const chosen: Node[] = [];
  for (const earlyOnly of [true, false]) {
    for (const c of cands) {
      if (chosen.length >= limit * (o.accept ? 4 : 2)) break;
      if (chosen.includes(c)) continue;
      if (earlyOnly && chosen.some(x => commonPrefix(x.moves, c.moves) - root.length > branchPlies / 2)) continue;
      chosen.push(c);
    }
  }
  const out: PopularLine[] = [];
  const seen = new Set<string>();
  for (const n of chosen) {
    if (out.length >= limit) break;
    const t = total(n.stats);
    const line = await extendLine({ moves: n.moves, games: n.games, share: Math.round(n.frac * 100), whitePct: pct(n.stats.white, t), drawPct: pct(n.stats.draws, t), blackPct: pct(n.stats.black, t) }, explore, plies);
    const k = finalKey(line.moves);
    if (seen.has(k)) continue; // transposes into a line we already have
    if (o.accept && !o.accept(line.moves)) continue; // ends in another opening (a transposition)
    seen.add(k);
    out.push(line);
  }
  return { rootGames, lines: out.sort((a, b) => b.share - a.share || b.games - a.games) };
}
