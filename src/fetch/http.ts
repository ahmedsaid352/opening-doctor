// Sequential HTTP with polite retry on 429. The actual GET is injected so Android can use
// Capacitor's native HTTP (which can send our own User-Agent; Chess.com requires one) and tests can mock it.

import { APP_VERSION, SUPPORT_EMAIL } from '../config';
import { FetchError } from '../games/types';

export interface HttpResponse { status: number; text: string; headers: Record<string, string> }
export type HttpGet = (url: string, headers: Record<string, string>, signal?: AbortSignal) => Promise<HttpResponse>;

/** Identifies the app to the APIs, as Chess.com asks (no personal data). */
export const APP_USER_AGENT = `OpeningDoctor/${APP_VERSION} (Android; open-source; contact: ${SUPPORT_EMAIL})`;

export const browserGet: HttpGet = async (url, headers, signal) => {
  // Browsers send their own User-Agent; setting one would add a CORS preflight in some browsers.
  const { 'User-Agent': _ua, ...rest } = headers;
  // Chess.com refuses browser requests: the web app asks its own server (/cc/: the Vite dev proxy, or
  // worker/index.ts on openingdoctor.com), which forwards them with the app's User-Agent
  url = url.replace('https://api.chess.com/', '/cc/');
  try {
    const res = await fetch(url, { headers: rest, signal });
    const h: Record<string, string> = {};
    res.headers.forEach((v, k) => (h[k.toLowerCase()] = v));
    return { status: res.status, text: await res.text(), headers: h };
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new FetchError('network', String(e));
  }
};

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); });
  });

/**
 * GET with retry: on 429 waits (Retry-After, else `waitMs`, doubling) and tries again, max `tries` times.
 * Never runs requests in parallel: callers await each one.
 */
export async function getWithRetry(
  get: HttpGet, url: string, headers: Record<string, string>,
  opts: { tries?: number; waitMs?: number; signal?: AbortSignal; wait?: (ms: number) => Promise<void> } = {},
): Promise<HttpResponse> {
  const tries = opts.tries ?? 4;
  let wait = opts.waitMs ?? 60_000;
  const pause = opts.wait ?? ((ms: number) => sleep(ms, opts.signal));
  for (let i = 0; ; i++) {
    const res = await get(url, headers, opts.signal);
    if (res.status !== 429) return res;
    if (i + 1 >= tries) throw new FetchError('rate-limited');
    const ra = Number(res.headers['retry-after']);
    await pause(ra > 0 ? ra * 1000 : wait);
    wait *= 2;
  }
}
