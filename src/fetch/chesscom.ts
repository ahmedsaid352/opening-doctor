// Chess.com Published-Data API: list of monthly archives, newest month first, one request at a time.
// https://www.chess.com/news/view/published-data-api

import { Chess } from 'chess.js';
import { FetchError, type FetchOptions, type GameRecord, type Outcome, type TimeClass } from '../games/types';
import { APP_USER_AGENT, getWithRetry, type HttpGet } from './http';

const API = 'https://api.chess.com/pub/player/';
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

interface CcPlayer { username: string; rating?: number; result: string }
export interface CcGame {
  url: string; uuid?: string; pgn?: string; end_time: number; time_class: string; rules: string;
  initial_setup?: string; white: CcPlayer; black: CcPlayer;
}

const outcome = (r: string): Outcome => (r === 'win' ? 'win' : DRAWS.has(r) ? 'draw' : 'loss');

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Turns one archive entry into a GameRecord (null for variants / odd starts / unreadable PGN). */
export function parseChessComGame(g: CcGame, username: string): GameRecord | null {
  if (g.rules !== 'chess' || !g.pgn) return null;
  if (g.initial_setup && g.initial_setup !== START) return null;
  const u = username.toLowerCase();
  const color = g.white.username.toLowerCase() === u ? 'white' : g.black.username.toLowerCase() === u ? 'black' : null;
  if (!color) return null;
  const me = g[color], them = g[color === 'white' ? 'black' : 'white'];
  const chess = new Chess();
  try { chess.loadPgn(g.pgn); } catch { return null; }
  return {
    id: g.uuid ?? g.url, site: 'chesscom', url: g.url, userColor: color, outcome: outcome(me.result),
    timeClass: (['bullet', 'blitz', 'rapid', 'daily'].includes(g.time_class) ? g.time_class : 'rapid') as TimeClass,
    endTime: g.end_time * 1000, moves: chess.history(), opponent: them.username,
    userRating: me.rating, opponentRating: them.rating,
  };
}

export async function fetchChessComGames(username: string, opts: FetchOptions, get: HttpGet): Promise<GameRecord[]> {
  const headers = { Accept: 'application/json', 'User-Agent': APP_USER_AGENT };
  const user = encodeURIComponent(username.trim().toLowerCase());
  const res = await getWithRetry(get, `${API}${user}/games/archives`, headers, { signal: opts.signal });
  if (res.status === 404) throw new FetchError('user-not-found');
  if (res.status === 403) throw new FetchError('blocked', 'Chess.com refused the request');
  if (res.status !== 200) throw new FetchError('network', `archives: HTTP ${res.status}`);
  const months: string[] = JSON.parse(res.text).archives ?? [];

  const out: GameRecord[] = [];
  for (const m of months.reverse()) {
    if (out.length >= opts.count) break;
    opts.onProgress?.({ games: out.length, step: m.slice(-7) });
    const r = await getWithRetry(get, m, headers, { signal: opts.signal });
    if (r.status !== 200) throw new FetchError(r.status === 403 ? 'blocked' : 'network', `${m}: HTTP ${r.status}`);
    const games: CcGame[] = JSON.parse(r.text).games ?? [];
    // newest first inside the month too
    for (const g of games.sort((a, b) => b.end_time - a.end_time)) {
      const rec = parseChessComGame(g, username);
      if (!rec || !matches(rec, opts)) continue;
      out.push(rec);
      if (out.length >= opts.count) break;
    }
  }
  opts.onProgress?.({ games: out.length, step: 'done' });
  return out;
}

export function matches(g: GameRecord, o: FetchOptions) {
  return (!o.timeClass || o.timeClass === 'all' || g.timeClass === o.timeClass)
    && (!o.color || o.color === 'both' || g.userColor === o.color);
}
