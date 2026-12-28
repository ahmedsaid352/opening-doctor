import { readFileSync } from 'node:fs';
import { fetchChessComGames, parseChessComGame, type CcGame } from '../src/fetch/chesscom';
import { getWithRetry, type HttpGet, type HttpResponse } from '../src/fetch/http';
import { fetchLichessGames, lichessUrl, parseLichessGame } from '../src/fetch/lichess';
import { authorizeUrl, challengeFor } from '../src/fetch/lichessAuth';
import { FetchError } from '../src/games/types';

const month: { games: CcGame[] } = JSON.parse(readFileSync('tests/fixtures/chesscom_month.json', 'utf8'));
const liLine = readFileSync('tests/fixtures/lichess_game.ndjson', 'utf8').trim();
const ok = (body: unknown): HttpResponse => ({ status: 200, text: typeof body === 'string' ? body : JSON.stringify(body), headers: {} });

describe('chess.com', () => {
  it('parses real archive games', () => {
    const recs = month.games.map(g => parseChessComGame(g, 'HIKARU')).filter(Boolean);
    expect(recs.length).toBe(month.games.length);
    for (const r of recs) {
      expect(r!.moves.length).toBeGreaterThan(0);
      expect(['win', 'draw', 'loss']).toContain(r!.outcome);
    }
    const first = parseChessComGame(month.games[0], 'hikaru')!;
    expect(first.userColor).toBe('white');
    expect(first.outcome).toBe('win');
  });

  it('newest months first, stops at the count, one request at a time, sends the app User-Agent', async () => {
    const urls: string[] = []; let inFlight = 0, maxInFlight = 0;
    const get: HttpGet = async (url, headers) => {
      expect(headers['User-Agent']).toMatch(/OpeningDoctor/);
      urls.push(url); inFlight++; maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise(r => setTimeout(r, 1)); inFlight--;
      if (url.endsWith('/archives')) return ok({ archives: ['a/2026/10', 'a/2026/11', 'a/2026/12'].map(m => `https://x/${m}`) });
      return ok(month);
    };
    const games = await fetchChessComGames('Hikaru', { count: 50 }, get);
    expect(games.length).toBe(50);
    expect(urls).toEqual([expect.stringContaining('archives'), 'https://x/a/2026/12', 'https://x/a/2026/11']);
    expect(maxInFlight).toBe(1);
    for (let i = 1; i < 40; i++) expect(games[i - 1].endTime).toBeGreaterThanOrEqual(games[i].endTime);
  });

  it('filters by colour and time class', async () => {
    const get: HttpGet = async url => (url.endsWith('/archives') ? ok({ archives: ['https://x/m'] }) : ok(month));
    const black = await fetchChessComGames('hikaru', { count: 100, color: 'black' }, get);
    expect(black.every(g => g.userColor === 'black')).toBe(true);
    expect(await fetchChessComGames('hikaru', { count: 100, timeClass: 'rapid' }, get)).toEqual([]);
  });

  it('unknown user and blocked requests give clear errors', async () => {
    await expect(fetchChessComGames('nobody', { count: 50 }, async () => ({ status: 404, text: '', headers: {} })))
      .rejects.toMatchObject({ code: 'user-not-found' });
    await expect(fetchChessComGames('x', { count: 50 }, async () => ({ status: 403, text: '', headers: {} })))
      .rejects.toMatchObject({ code: 'blocked' });
  });
});

describe('retry on 429', () => {
  it('waits (Retry-After) and retries, then gives up', async () => {
    const waits: number[] = []; let n = 0;
    const get: HttpGet = async () => (++n < 3 ? { status: 429, text: '', headers: { 'retry-after': '2' } } : ok('fine'));
    const res = await getWithRetry(get, 'u', {}, { wait: async ms => void waits.push(ms) });
    expect(res.text).toBe('fine'); expect(waits).toEqual([2000, 2000]);
    const always: HttpGet = async () => ({ status: 429, text: '', headers: {} });
    await expect(getWithRetry(always, 'u', {}, { wait: async () => {} })).rejects.toBeInstanceOf(FetchError);
  });
});

describe('lichess', () => {
  it('parses an NDJSON game', () => {
    const r = parseLichessGame(JSON.parse(liLine), 'Lance5500')!;
    expect(r.userColor).toBe('white');
    expect(r.outcome).toBe('draw');
    expect(r.moves.slice(0, 4)).toEqual(['d4', 'd5', 'c4', 'c6']);
    expect(r.timeClass).toBe('blitz');
  });
  it('names the computer and guests as opponents', () => {
    const base = JSON.parse(liLine);
    const vs = (them: object) => parseLichessGame({ ...base, players: { ...base.players, black: them } }, 'Lance5500')!.opponent;
    expect(vs({ aiLevel: 3 })).toBe('Stockfish 3');
    expect(vs({})).toBe('Anonymous');
    expect(vs({ user: { name: 'Bob', id: 'bob' }, rating: 1500 })).toBe('Bob');
  });
  it('builds the export URL with filters', () => {
    const u = new URL(lichessUrl('Me', { count: 100, timeClass: 'blitz', color: 'black' }));
    expect(u.searchParams.get('max')).toBe('100');
    expect(u.searchParams.get('perfType')).toBe('blitz');
    expect(u.searchParams.get('color')).toBe('black');
  });
  it('404 without a token asks the player to connect Lichess; token is sent when given', async () => {
    await expect(fetchLichessGames('me', { count: 50 }, async () => ({ status: 404, text: '', headers: {} })))
      .rejects.toMatchObject({ code: 'needs-lichess-login' });
    const got = await fetchLichessGames('lance5500', { count: 50 }, async (_u, h) => {
      expect(h.Authorization).toBe('Bearer T');
      return ok(liLine + '\n');
    }, 'T');
    expect(got.length).toBe(1);
  });
  it('PKCE: S256 challenge matches the RFC 7636 example', async () => {
    expect(await challengeFor('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
    const u = new URL(await authorizeUrl('https://app/cb', 'v', 's'));
    expect(u.origin + u.pathname).toBe('https://lichess.org/oauth');
    expect(u.searchParams.get('code_challenge_method')).toBe('S256');
  });
});
