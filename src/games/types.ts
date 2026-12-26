export type Site = 'chesscom' | 'lichess';
export type Color = 'white' | 'black';
export type Outcome = 'win' | 'draw' | 'loss';
export type TimeClass = 'bullet' | 'blitz' | 'rapid' | 'classical' | 'daily';

/** One finished game, the same shape whatever site it came from. */
export interface GameRecord {
  id: string;
  site: Site;
  url: string;
  userColor: Color;
  outcome: Outcome;
  timeClass: TimeClass;
  /** end time, ms since epoch */
  endTime: number;
  /** moves in SAN, from the normal start position */
  moves: string[];
  opponent: string;
  userRating?: number;
  opponentRating?: number;
}

export interface FetchOptions {
  /** how many most recent games: 50, 100 or 300 */
  count: number;
  timeClass?: TimeClass | 'all';
  color?: Color | 'both';
  onProgress?: (p: { games: number; step: string }) => void;
  signal?: AbortSignal;
}

export class FetchError extends Error {
  constructor(readonly code: 'user-not-found' | 'needs-lichess-login' | 'blocked' | 'rate-limited' | 'network', message?: string) {
    super(message ?? code);
  }
}
