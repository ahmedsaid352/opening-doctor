// openingdoctor.com: serves the built app (dist/) and forwards the few Chess.com Published-Data requests the
// app makes. Chess.com refuses browser requests (403, no CORS header), so the web app calls /cc/... on its own
// origin and this sends them on with an honest User-Agent. Nothing is stored or logged here.

interface Env { ASSETS: { fetch(req: Request): Promise<Response> } }

const UA = 'OpeningDoctor/1.0 (web app; open-source; +https://openingdoctor.com; support@openingdoctor.com)';
// only the endpoints the app uses: a player's archive list and one month of games
const ALLOWED = /^\/cc\/pub\/player\/[A-Za-z0-9_-]{2,30}(\/games\/archives|\/games\/\d{4}\/\d{2})?$/;

async function chesscom(req: Request, url: URL, ctx: ExecutionContext): Promise<Response> {
  if (req.method !== 'GET') return new Response('method not allowed', { status: 405 });
  if (!ALLOWED.test(url.pathname)) return new Response('not found', { status: 404 });
  const target = 'https://api.chess.com' + url.pathname.slice(3).toLowerCase();
  const cache = caches.default;
  const key = new Request(target);
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await fetch(target, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  // a finished month never changes; the archive list and the current month do
  const m = /\/games\/(\d{4})\/(\d{2})$/.exec(target);
  const now = new Date();
  const past = m && (Number(m[1]) * 12 + Number(m[2])) < (now.getUTCFullYear() * 12 + now.getUTCMonth() + 1);
  const out = new Response(res.body, { status: res.status, headers: {
    'Content-Type': res.headers.get('Content-Type') ?? 'application/json',
    'Cache-Control': res.ok ? `public, max-age=${past ? 86400 : 300}` : 'no-store',
    ...(res.headers.get('Retry-After') ? { 'Retry-After': res.headers.get('Retry-After')! } : {}),
  } });
  if (res.ok) ctx.waitUntil(cache.put(key, out.clone()));
  return out;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    if (url.hostname === 'www.openingdoctor.com') { url.hostname = 'openingdoctor.com'; return Response.redirect(url.toString(), 301); }
    if (url.pathname.startsWith('/cc/')) return chesscom(req, url, ctx);
    return env.ASSETS.fetch(req);
  },
};
