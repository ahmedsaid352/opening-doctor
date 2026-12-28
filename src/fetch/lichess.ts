// Lichess: export a user's games as NDJSON. Lichess now answers 404 to this endpoint without a login,
// so the player connects their Lichess account once (OAuth with PKCE, see lichessAuth.ts) and we send the token.
// https://lichess.org/api#tag/Games/operation/apiGamesUser

import { FetchError, type FetchOptions, type GameRecord, type TimeClass } from '../games/types';
import { matches } from './chesscom';
import { APP_USER_AGENT, getWithRetry, type HttpGet } from './http';

interface LiPlayer { user?: { name: string; id: string }; rating?: number; aiLevel?: number }

/** Opponent names that are not a Lichess account; the UI shows them in the player's language. */
export const ANONYMOUS = 'Anonymous';
export const aiName = (level: number) => `Stockfish ${level}`;
export interface LiGame {
  id: string; variant: string; speed: string; status: string; winner?: 'white' | 'black';
  lastMoveAt: number; createdAt: number; moves?: string; initialFen?: string;
  players: { white: LiPlayer; black: LiPlayer };
}

const SPEED: Record<string, TimeClass> = {
  ultraBullet: 'bullet', bullet: 'bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', correspondence: 'daily',
};
const PERF: Partial<Record<TimeClass, string>> = {
  bullet: 'ultraBullet,bullet', blitz: 'blitz', rapid: 'rapid', classical: 'classical', daily: 'correspondence',
};

export function parseLichessGame(g: LiGame, username: string): GameRecord | null {
  if (g.variant !== 'standard' || g.initialFen || !g.moves) return null;
  const u = username.toLowerCase();
  const color = g.players.white.user?.id === u ? 'white' : g.players.black.user?.id === u ? 'black' : null;
  if (!color) return null;
  if (['created', 'started', 'aborted', 'unknownFinish'].includes(g.status)) return null;
  const them = g.players[color === 'white' ? 'black' : 'white'];
  return {
    id: g.id, site: 'lichess', url: `https://lichess.org/${g.id}`, userColor: color,
    outcome: !g.winner ? 'draw' : g.winner === color ? 'win' : 'loss',
    timeClass: SPEED[g.speed] ?? 'rapid', endTime: g.lastMoveAt ?? g.createdAt,
    moves: g.moves.split(' '), opponent: them.user?.name ?? (them.aiLevel ? aiName(them.aiLevel) : ANONYMOUS),
    userRating: g.players[color].rating, opponentRating: them.rating,
  };
}

export function lichessUrl(username: string, o: FetchOptions): string {
  const p = new URLSearchParams({ max: String(o.count), moves: 'true', opening: 'false', clocks: 'false', evals: 'false', finished: 'true' });
  if (o.timeClass && o.timeClass !== 'all' && PERF[o.timeClass]) p.set('perfType', PERF[o.timeClass]!);
  if (o.color && o.color !== 'both') p.set('color', o.color);
  return `https://lichess.org/api/games/user/${encodeURIComponent(username.trim())}?${p}`;
}

export async function fetchLichessGames(username: string, opts: FetchOptions, get: HttpGet, token?: string): Promise<GameRecord[]> {
  const headers: Record<string, string> = { Accept: 'application/x-ndjson', 'User-Agent': APP_USER_AGENT };
  if (token) headers.Authorization = `Bearer ${token}`;
  opts.onProgress?.({ games: 0, step: 'lichess' });
  const res = await getWithRetry(get, lichessUrl(username, opts), headers, { signal: opts.signal });
  if (res.status === 404) {
    // 404 = no such user, or (without a token) Lichess wants a login
    throw new FetchError(token ? 'user-not-found' : 'needs-lichess-login');
  }
  if (res.status === 401) throw new FetchError('needs-lichess-login');
  if (res.status !== 200) throw new FetchError('network', `HTTP ${res.status}`);
  const out: GameRecord[] = [];
  for (const line of res.text.split('\n')) {
    if (!line.trim()) continue;
    const rec = parseLichessGame(JSON.parse(line), username);
    if (rec && matches(rec, opts)) out.push(rec);
  }
  opts.onProgress?.({ games: out.length, step: 'done' });
  return out.slice(0, opts.count);
}
