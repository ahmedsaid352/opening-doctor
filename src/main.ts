// Phase 2 test page: fetch games and show per-opening results. No styling work yet (phase 5).

import { fetchGames } from './fetch';
import { authorizeUrl, exchangeCode, makeVerifier } from './fetch/lichessAuth';
import { FetchError, type Color, type Site, type TimeClass } from './games/types';
import { buildReport, MIN_GAMES, type OpeningStat } from './stats/openings';

const out = document.getElementById('out')!;
const form = document.getElementById('f') as HTMLFormElement;
const TOKEN_KEY = 'ca.lichessToken';
const redirectUri = location.origin + location.pathname;

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const show = (html: string) => (out.innerHTML = html);

// Back from the Lichess login page?
(async () => {
  const p = new URLSearchParams(location.search);
  const code = p.get('code'), state = p.get('state');
  if (!code) return;
  history.replaceState(null, '', redirectUri);
  if (state !== sessionStorage.getItem('ca.state')) return show('<p class="msg">Lichess login: state mismatch, try again.</p>');
  try {
    localStorage.setItem(TOKEN_KEY, await exchangeCode(code, sessionStorage.getItem('ca.verifier')!, redirectUri));
    show('<p class="msg">Lichess connected. Press Analyze again.</p>');
  } catch (e) { show(`<p class="msg">${esc(String(e))}</p>`); }
})();

async function connectLichess() {
  const verifier = makeVerifier(), state = makeVerifier();
  sessionStorage.setItem('ca.verifier', verifier);
  sessionStorage.setItem('ca.state', state);
  location.href = await authorizeUrl(redirectUri, verifier, state);
}

function row(o: OpeningStat, cls = '') {
  return `<tr class="${cls}"><td>${esc(o.name)}${o.smallSample ? ` <span class="small">(small sample)</span>` : ''}</td>
    <td class="n">${o.games}</td><td class="n">${o.winPct}%</td><td class="n">${o.drawPct}%</td><td class="n">${o.lossPct}%</td></tr>`;
}

function table(color: Color, rep: ReturnType<typeof buildReport>) {
  const c = rep.byColor[color];
  if (!c.overall.games) return '';
  const body = c.openings.map(o => row(o) + (o.variations.length > 1 ? o.variations.map(v => row(v, 'var')).join('') : '')).join('');
  return `<h2>As ${color} (${c.overall.games} games, score ${c.overall.scorePct}%)</h2>
    <table><thead><tr><th>Opening</th><th>Games</th><th>Win</th><th>Draw</th><th>Loss</th></tr></thead><tbody>${body}</tbody></table>`;
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const fd = new FormData(form);
  const site = fd.get('site') as Site, user = String(fd.get('user')).trim();
  show('<p class="msg">Fetching games…</p>');
  try {
    const games = await fetchGames(site, user, {
      count: Number(fd.get('count')), timeClass: fd.get('tc') as TimeClass | 'all', color: fd.get('color') as Color | 'both',
      onProgress: p => show(`<p class="msg">Fetching games… ${p.games} so far (${esc(p.step)})</p>`),
    }, { lichessToken: localStorage.getItem(TOKEN_KEY) ?? undefined });
    if (!games.length) return show('<p class="msg">No finished games found with these filters.</p>');
    const rep = buildReport(games);
    const weak = rep.weakest.length
      ? `<h2>Weakest openings (${MIN_GAMES}+ games)</h2><ol>${rep.weakest.map(w => `<li>${esc(w.name)} as ${w.color}: ${w.games} games, ${w.lossPct}% lost</li>`).join('')}</ol>`
      : `<p class="msg">No opening has ${MIN_GAMES}+ games yet, so no verdict.</p>`;
    show(`<p class="msg">${rep.total} games analysed${rep.unnamed ? `, ${rep.unnamed} without a known opening name` : ''}.</p>
      ${weak}${table('white', rep)}${table('black', rep)}`);
  } catch (err) {
    if (err instanceof FetchError && err.code === 'needs-lichess-login') {
      show('<p class="msg">Lichess now asks for a login before it shares game lists. <button id="li">Connect Lichess</button></p>');
      document.getElementById('li')!.onclick = connectLichess;
    } else if (err instanceof FetchError && err.code === 'user-not-found') show('<p class="msg">User not found.</p>');
    else if (err instanceof FetchError && err.code === 'blocked') show('<p class="msg">The site refused the request. Try again later.</p>');
    else show(`<p class="msg">Error: ${esc(String(err))}</p>`);
  }
});
