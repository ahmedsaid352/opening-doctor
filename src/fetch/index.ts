// One entry point for the UI: fetch from the chosen site, cached on the device per username+options.

import type { FetchOptions, GameRecord, Site } from '../games/types';
import { fetchChessComGames } from './chesscom';
import { browserGet, type HttpGet } from './http';
import { fetchLichessGames } from './lichess';

export async function fetchGames(
  site: Site, username: string, opts: FetchOptions,
  deps: { get?: HttpGet; lichessToken?: string } = {},
): Promise<GameRecord[]> {
  const get = deps.get ?? browserGet;
  return site === 'chesscom'
    ? fetchChessComGames(username, opts, get)
    : fetchLichessGames(username, opts, get, deps.lichessToken);
}
