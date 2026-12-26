// "Connect Lichess": OAuth PKCE. Android: system browser + custom-scheme redirect back into the app.
// Web: redirect to lichess.org and back to this page. The verifier is saved so a cold start can finish the login.
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { authorizeUrl, exchangeCode, makeVerifier } from '../fetch/lichessAuth';
import { isNative } from './native';
import { KEYS, load, remove, save } from './storage';

export const NATIVE_REDIRECT = 'app.chessanalyzer.coach://oauth';
const webRedirect = () => location.origin + location.pathname;
const redirectUri = () => (isNative() ? NATIVE_REDIRECT : webRedirect());

export async function startLichessLogin(): Promise<void> {
  const verifier = makeVerifier(), state = makeVerifier();
  await save(KEYS.pkce, { verifier, state });
  const url = await authorizeUrl(redirectUri(), verifier, state);
  if (isNative()) await Browser.open({ url }); else location.href = url;
}

async function finish(url: string): Promise<boolean> {
  const u = new URL(url);
  const code = u.searchParams.get('code'), state = u.searchParams.get('state');
  if (!code) return false;
  const pkce = await load<{ verifier: string; state: string } | null>(KEYS.pkce, null);
  if (!pkce || pkce.state !== state) return false;
  const token = await exchangeCode(code, pkce.verifier, redirectUri());
  await save(KEYS.lichessToken, token);
  await remove(KEYS.pkce);
  return true;
}

/** Call once at start-up; `done` runs after a successful login. */
export async function listenLichessLogin(done: () => void, failed: (e: unknown) => void): Promise<void> {
  if (isNative()) {
    App.addListener('appUrlOpen', async ({ url }) => {
      if (!url.startsWith(NATIVE_REDIRECT)) return;
      try { await Browser.close(); } catch { /* already closed */ }
      try { if (await finish(url)) done(); } catch (e) { failed(e); }
    });
    return;
  }
  if (new URLSearchParams(location.search).has('code')) {
    const url = location.href;
    history.replaceState(null, '', webRedirect());
    try { if (await finish(url)) done(); } catch (e) { failed(e); }
  }
}
