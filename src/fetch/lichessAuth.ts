// "Connect Lichess": OAuth 2 with PKCE. Lichess needs no app registration and no server for this;
// the token is kept only on the player's device. No scope is requested: reading games needs none.
// https://lichess.org/api#section/Introduction/Authentication

export const LICHESS_CLIENT_ID = 'chess-analyzer-app';

const b64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function makeVerifier(): string {
  const a = new Uint8Array(32);
  crypto.getRandomValues(a);
  return b64url(a);
}

export async function challengeFor(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return b64url(new Uint8Array(hash));
}

export async function authorizeUrl(redirectUri: string, verifier: string, state: string): Promise<string> {
  const p = new URLSearchParams({
    response_type: 'code', client_id: LICHESS_CLIENT_ID, redirect_uri: redirectUri,
    code_challenge_method: 'S256', code_challenge: await challengeFor(verifier), state,
  });
  return `https://lichess.org/oauth?${p}`;
}

export async function exchangeCode(code: string, verifier: string, redirectUri: string): Promise<string> {
  const res = await fetch('https://lichess.org/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirectUri, client_id: LICHESS_CLIENT_ID }),
  });
  if (!res.ok) throw new Error(`Lichess login failed (HTTP ${res.status})`);
  return (await res.json()).access_token;
}
