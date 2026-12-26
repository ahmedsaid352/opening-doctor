// The app: screens, navigation, the analysis run. Plain DOM, no framework.
import { App as CapApp } from '@capacitor/app';
import { buildCoachReport, type CoachReport, type Drill } from '../analysis/coach';
import { checkMove, emptyQueue, recordResult, startDrill, todaysDrills, type DrillState, type QueueState } from '../analysis/drill';
import { explain, factText, lineText } from '../analysis/explain';
import { analyseMoves, extractUserMoves, type Progress } from '../analysis/pipeline';
import { APP_VERSION, PRIVACY_URL, SOURCE_URL } from '../config';
import { idbCache, memoryCache } from '../engine/cache';
import { nodeBudget, UciEngine } from '../engine/uci';
import { workerPort } from '../engine/workerPort';
import { fetchGames } from '../fetch';
import { FetchError, type Color, type Site, type TimeClass } from '../games/types';
import { initAds, maybeInterstitialOnAnalyze, privacyOptionsAvailable, setBanner, showPrivacyOptions } from '../platform/ads';
import { listenLichessLogin, startLichessLogin } from '../platform/lichessLogin';
import { httpGet, isNative } from '../platform/native';
import { KEYS, load, remove, save } from '../platform/storage';
import type { OpeningStat } from '../stats/openings';
import { Board, type Arrow } from './board';
import { defaultLang, getLang, setLang, t, type Lang } from './i18n';

interface Profile { site: Site; username: string; count: number; timeClass: TimeClass | 'all' }
type Screen = 'onboard' | 'progress' | 'report' | 'drill' | 'settings' | 'about';

const root = document.getElementById('app')!;
const esc = (s: string | number) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ltr = (s: string | number) => `<bdi dir="ltr">${esc(s)}</bdi>`;

let profile: Profile = { site: 'chesscom', username: '', count: 30, timeClass: 'all' };
let report: CoachReport | null = null;
let prevBlunder: number | null = null;
let queue: QueueState = emptyQueue();
let stack: Screen[] = [];
let boards: Board[] = [];
let abort: AbortController | null = null;
let notice = '';

function clearBoards() { boards.forEach(b => b.destroy()); boards = []; }

function go(s: Screen, replace = false) {
  if (replace) stack[stack.length - 1] = s; else stack.push(s);
  render();
}

function back(): boolean {
  if (stack[stack.length - 1] === 'progress') { abort?.abort(); }
  if (stack.length <= 1) return false;
  stack.pop();
  render();
  return true;
}

function render() {
  clearBoards();
  const s = stack[stack.length - 1];
  window.scrollTo(0, 0);
  void setBanner(s === 'report');
  document.body.classList.toggle('has-banner', isNative() && s === 'report');
  ({ onboard: renderOnboard, progress: renderProgress, report: renderReport, drill: renderDrill, settings: renderSettings, about: renderAbout })[s]();
}

const topbar = (title: string, withBack: boolean, extra = '') => `
  <header class="topbar">
    ${withBack ? `<button class="icon-btn" data-act="back" aria-label="${esc(t().back)}"><svg viewBox="0 0 24 24" class="flip"><path d="M15 5l-7 7 7 7"/></svg></button>` : '<span class="mark" aria-hidden="true"></span>'}
    <h1>${esc(title)}</h1>
    ${extra}
  </header>`;

const gear = () => `<button class="icon-btn" data-act="settings" aria-label="${esc(t().settings)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/></svg></button>`;

function bindCommon() {
  root.querySelectorAll<HTMLElement>('[data-act="back"]').forEach(b => (b.onclick = () => back()));
  root.querySelectorAll<HTMLElement>('[data-act="settings"]').forEach(b => (b.onclick = () => go('settings')));
}

// ---------- onboarding ----------
function renderOnboard() {
  const T = t();
  const seg = (name: string, opts: [string, string][], val: string) =>
    `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  root.innerHTML = `
  ${topbar(T.appName, stack.length > 1, gear())}
  <main class="onboard">
    <section class="intro">
      <svg class="route-art" viewBox="0 0 320 120" aria-hidden="true">
        <path class="contour" d="M0 96 C60 80 90 104 150 88 S250 60 320 72"/><path class="contour" d="M0 70 C70 54 110 82 170 64 S260 34 320 44"/>
        <path class="route" d="M18 104 C70 100 80 60 130 58 S190 86 232 52 S280 28 292 26"/>
        <circle class="pin" cx="292" cy="26" r="7"/><circle class="pin-dot" cx="292" cy="26" r="2.4"/>
      </svg>
      <p class="tagline">${esc(T.tagline)}</p>
    </section>
    <form id="f" class="form" autocomplete="off">
      <fieldset><legend>${esc(T.site)}</legend>${seg('site', [['chesscom', 'Chess.com'], ['lichess', 'Lichess']], profile.site)}</fieldset>
      <label class="field"><span>${esc(T.username)}</span><input name="user" required dir="ltr" spellcheck="false" autocapitalize="none" placeholder="${esc(T.usernamePh)}" value="${esc(profile.username)}"></label>
      <fieldset><legend>${esc(T.games)}</legend>${seg('count', [['30', '30'], ['50', '50'], ['100', '100'], ['300', '300']], String(profile.count))}</fieldset>
      <label class="field"><span>${esc(T.time)}</span><select name="tc">${(['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'] as const).map(v => `<option value="${v}" ${v === profile.timeClass ? 'selected' : ''}>${esc(T[v])}</option>`).join('')}</select></label>
      ${notice ? `<p class="notice" role="status">${notice}</p>` : ''}
      <button class="primary" type="submit">${esc(T.analyze)}</button>
    </form>
    <p class="fine">${esc(T.notAffiliated)}</p>
  </main>`;
  bindCommon();
  root.querySelector<HTMLButtonElement>('[data-act="lichess"]')?.addEventListener('click', () => void startLichessLogin());
  (root.querySelector('#f') as HTMLFormElement).onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    profile = { site: fd.get('site') as Site, username: String(fd.get('user')).trim(), count: Number(fd.get('count')), timeClass: fd.get('tc') as TimeClass | 'all' };
    if (!profile.username) return;
    notice = '';
    void save(KEYS.profile, profile);
    void runAnalysis();
  };
}

// ---------- progress / analysis run ----------
let progressState = { step: 'fetch' as 'fetch' | 'engine' | 'A' | 'B', games: 0, done: 0, total: 0, eta: null as number | null };

function renderProgress() {
  const T = t(), p = progressState;
  const label = p.step === 'fetch' ? T.fetching : p.step === 'engine' ? T.loadingEngine : p.step === 'A' ? T.passA : T.passB;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const steps = (['fetch', 'engine', 'A', 'B'] as const);
  const idx = steps.indexOf(p.step);
  root.innerHTML = `
  ${topbar(T.appName, false)}
  <main class="progress" aria-live="polite">
    <ol class="route-steps">${steps.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}"><span></span></li>`).join('')}</ol>
    <h2>${esc(label)}</h2>
    <p class="sub">${p.step === 'fetch' ? esc(T.fetched(p.games)) : p.total ? `${ltr(`${p.done} / ${p.total}`)}` : ''}</p>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="inline-size:${p.step === 'fetch' || p.step === 'engine' ? 8 : pct}%"></i></div>
    <p class="eta">${p.eta !== null && p.step !== 'fetch' ? esc(T.eta(p.eta)) : ''}</p>
    <p class="fine">${esc(T.keepOpen)}</p>
    <button class="ghost-btn" data-act="cancel">${esc(T.cancel)}</button>
  </main>`;
  root.querySelector<HTMLButtonElement>('[data-act="cancel"]')!.onclick = () => { abort?.abort(); };
}

const updateProgress = (patch: Partial<typeof progressState>) => {
  progressState = { ...progressState, ...patch };
  if (stack[stack.length - 1] === 'progress') renderProgress();
};

async function runAnalysis() {
  progressState = { step: 'fetch', games: 0, done: 0, total: 0, eta: null };
  go('progress');
  abort = new AbortController();
  const signal = abort.signal;
  await maybeInterstitialOnAnalyze();
  let engine: UciEngine | null = null;
  try {
    const token = await load<string | null>(KEYS.lichessToken, null);
    const games = await fetchGames(profile.site, profile.username, {
      count: profile.count, timeClass: profile.timeClass, signal,
      onProgress: p => updateProgress({ games: p.games }),
    }, { get: httpGet(), lichessToken: token ?? undefined });
    if (!games.length) throw new FetchError('network', 'none');
    updateProgress({ step: 'engine' });
    engine = new UciEngine(workerPort());
    await engine.init();
    const nps = await engine.calibrate();
    const nodes = nodeBudget(nps);
    const t0 = performance.now();
    let cache;
    try { cache = idbCache(); await cache.get('probe'); } catch { cache = memoryCache(); }
    const verdicts = await analyseMoves(extractUserMoves(games), {
      evaluate: (f, n, m) => engine!.analyse(f, n, m), cache, nodes, signal,
      onProgress: (p: Progress) => updateProgress({ step: p.pass, done: p.done, total: p.total, eta: p.etaSec }),
    });
    const rep = buildCoachReport(games, verdicts, {
      site: profile.site, username: profile.username, engine: { nps, ...nodes, seconds: Math.round((performance.now() - t0) / 1000) },
    });
    prevBlunder = report && report.username === rep.username ? report.blunder.pctGames : prevBlunder;
    await save(KEYS.prevBlunder, prevBlunder);
    report = rep;
    await save(KEYS.report, rep);
    stack = ['report'];
    render();
  } catch (e) {
    const T = t();
    if ((e as Error).name === 'AbortError') notice = '';
    else if (e instanceof FetchError) {
      notice = e.code === 'user-not-found' ? esc(T.errUser)
        : e.code === 'needs-lichess-login' ? `${esc(T.lichessWhy)} <button type="button" class="link-btn" data-act="lichess">${esc(T.connectLichess)}</button>`
        : e.code === 'blocked' ? esc(T.errBlocked) : e.code === 'rate-limited' ? esc(T.errRate)
        : e.message === 'none' ? esc(T.errNone) : esc(T.errNet);
    } else notice = esc(T.errNet);
    stack = report ? ['report', 'onboard'] : ['onboard'];
    render();
  } finally {
    engine?.close();
    abort = null;
  }
}

// ---------- report ----------
function bars(o: OpeningStat) {
  return `<div class="wdl" aria-hidden="true"><i class="w" style="inline-size:${o.winPct}%"></i><i class="d" style="inline-size:${o.drawPct}%"></i><i class="l" style="inline-size:${o.lossPct}%"></i></div>`;
}

function openingTable(color: Color) {
  const T = t();
  const c = report!.openings.byColor[color];
  if (!c.overall.games) return '';
  const rows = c.openings.map(o => `
    <tr${o.smallSample ? ' class="small"' : ''}>
      <th scope="row">${ltr(o.name)}${o.smallSample ? `<small>${esc(T.smallSample)}</small>` : ''}${bars(o)}</th>
      <td>${ltr(o.games)}</td><td>${ltr(o.winPct + '%')}</td><td>${ltr(o.drawPct + '%')}</td><td>${ltr(o.lossPct + '%')}</td>
    </tr>`).join('');
  return `<section class="block"><h3>${esc(color === 'white' ? T.asWhite : T.asBlack)} <span class="count">${ltr(c.overall.games)}</span></h3>
    <div class="table-wrap"><table><thead><tr><th>${esc(T.opening)}</th><th>${esc(T.gamesShort)}</th><th>${esc(T.win)}</th><th>${esc(T.draw)}</th><th>${esc(T.loss)}</th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

function topItemText(it: CoachReport['top3'][number]): string {
  const T = t();
  if (it.kind === 'repeat') return T.topRepeat(it.params);
  if (it.kind === 'line') return T.topLine(it.opening, it.params);
  if (it.kind === 'fact') return T.topFact(it.params);
  return T.topSingle(it.params);
}

function renderReport() {
  const T = t(), r = report!;
  const lang = getLang() as Lang;
  const hero = r.hero ? r.drills[r.hero.drillId] : null;
  const delta = prevBlunder !== null ? Math.round((r.blunder.pctGames - prevBlunder) * 10) / 10 : null;
  const todays = todaysDrills(r, queue);
  root.innerHTML = `
  ${topbar(T.appName, false, gear())}
  <main class="report">
    <section class="who">
      <p class="player">${ltr(r.username)} <span>${ltr(r.site === 'chesscom' ? 'Chess.com' : 'Lichess')}</span></p>
      <p class="meta">${esc(T.quickCheck)}. ${esc(T.gamesChecked(r.gameCount))}</p>
      <div class="row-btns"><button class="ghost-btn" data-act="rerun">${esc(T.reanalyze)}</button><button class="ghost-btn" data-act="change">${esc(T.changeUser)}</button></div>
    </section>
    ${r.gameCount < 5 ? `<p class="notice">${esc(T.smallReport)}</p>` : ''}
    ${hero && r.hero ? `
    <section class="hero">
      <h2>${esc(T.heroTitle)}</h2>
      <div class="hero-board" id="hero-board"></div>
      <p class="hero-line">${esc(T.heroBody(r.hero.count, r.hero.lost, r.hero.san, r.hero.moveNumber))}</p>
      <p class="better">${esc(T.better(hero.bestSan))}</p>
      <ul class="why">${[...hero.facts.map(f => factText(lang, f)), lineText(lang, hero.lineSan.slice(0, 6))].map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <button class="primary" data-drill="${esc(hero.id)}">${esc(T.trainIt)}</button>
    </section>` : `<p class="notice">${esc(T.noLeaks)}</p>`}
    ${r.top3.length ? `
    <section class="block top3">
      <h3>${esc(T.top3)}</h3>
      <ol>${r.top3.map(it => `<li><p>${esc(topItemText(it))}</p>${it.drillId ? `<button class="link-btn" data-drill="${esc(it.drillId)}">${esc(T.trainIt)}</button>` : ''}</li>`).join('')}</ol>
    </section>` : ''}
    <section class="block drills-today">
      <h3>${esc(T.drillsToday)} <span class="count">${ltr(todays.length)}</span></h3>
      ${todays.length ? `<button class="primary" data-act="drills">${esc(T.startDrills)}</button>` : `<p class="sub">${esc(T.noDrills)}</p>`}
    </section>
    <section class="block blunder">
      <h3>${esc(T.blunderTitle)}</h3>
      <p class="big">${ltr(r.blunder.pctGames + '%')}</p>
      <p>${esc(T.blunderGames(r.blunder.pctGames))}. ${esc(T.blunderPer100(r.blunder.per100))}.</p>
      ${delta !== null ? `<p class="delta ${delta <= 0 ? 'good' : 'bad'}">${esc(T.vsLast(delta))}</p>` : ''}
    </section>
    ${r.weakLines.length ? `
    <section class="block weak">
      <h3>${esc(T.weakLines)}</h3>
      <ul>${r.weakLines.map(w => `<li><p class="wl">${esc(T.weakLine(w))}</p>${w.deviation ? `<p class="dev">${esc(T.deviation(w.deviation.moveNumber, w.deviation.san, w.deviation.bestSan, w.deviation.count))}</p><button class="link-btn" data-drill="${esc(w.deviation.drillId)}">${esc(T.trainIt)}</button>` : ''}</li>`).join('')}</ul>
    </section>` : ''}
    ${openingTable('white')}
    ${openingTable('black')}
    <p class="fine">${esc(T.notAffiliated)}</p>
  </main>`;
  bindCommon();
  if (hero) {
    const b = new Board(root.querySelector('#hero-board')!, { orientation: hero.color, label: T.heroTitle });
    b.setFen(hero.fen);
    const arrows: Arrow[] = [{ from: hero.playedUci.slice(0, 2), to: hero.playedUci.slice(2, 4), color: 'played' }];
    if (hero.line[0]) arrows.push({ from: hero.line[0].slice(0, 2), to: hero.line[0].slice(2, 4), color: 'best' });
    b.setArrows(arrows);
    boards.push(b);
  }
  root.querySelectorAll<HTMLElement>('[data-drill]').forEach(b => (b.onclick = () => openDrills([b.dataset.drill!])));
  root.querySelector<HTMLElement>('[data-act="drills"]')?.addEventListener('click', () => openDrills(todays));
  root.querySelector<HTMLElement>('[data-act="rerun"]')!.onclick = () => void runAnalysis();
  root.querySelector<HTMLElement>('[data-act="change"]')!.onclick = () => go('onboard');
}

// ---------- drills ----------
let drillList: string[] = [];
let drillIdx = 0;
let drillState: DrillState | null = null;
let drillMsg = '';

function openDrills(ids: string[]) {
  drillList = ids; drillIdx = 0;
  drillState = startDrill(report!.drills[ids[0]]);
  drillMsg = '';
  go('drill');
}

function renderDrill() {
  const T = t();
  const s = drillState!, d: Drill = s.drill;
  const finished = s.status !== 'playing';
  root.innerHTML = `
  ${topbar(`${drillIdx + 1} / ${drillList.length}`, true)}
  <main class="drill">
    <p class="opening-name">${ltr(d.opening)}</p>
    <div id="drill-board" class="drill-board"></div>
    <div class="drill-msg" aria-live="polite">
      <p class="prompt">${esc(finished ? (s.status === 'solved' ? T.drillSolved : T.drillFailed) : s.step === 0 ? T.drillFind : T.drillContinue)}</p>
      <p class="sub">${drillMsg || esc(T.drillYouPlayed(d.played))}</p>
    </div>
  </main>
  <nav class="thumbbar">
    <button class="ghost-btn" data-act="hint" ${finished ? 'disabled' : ''}>${esc(T.hint)}</button>
    <button class="primary" data-act="next" ${finished ? '' : 'disabled'}>${esc(drillIdx + 1 < drillList.length ? T.next : T.done)}</button>
  </nav>`;
  bindCommon();
  const board = new Board(root.querySelector('#drill-board')!, {
    orientation: d.color, interactive: !finished, label: T.drillFind,
    onMove: uci => {
      const res = checkMove(s, uci);
      if (res.ok) {
        board.play(uci);
        board.setArrows([]);
        drillMsg = '';
        if (res.reply && !res.finished) { board.locked = true; setTimeout(() => { board.play(res.reply!); board.locked = false; refreshMsg(); }, 380); }
        if (res.finished) finish(true);
        else refreshMsg();
      } else if (res.finished) {
        const ans = res.answer!;
        board.setArrows([{ from: ans.slice(0, 2), to: ans.slice(2, 4), color: 'best' }]);
        drillMsg = esc(T.drillAnswer(ans));
        finish(false);
      } else {
        drillMsg = esc(T.drillWrong);
        if (res.hint) board.setArrows([{ from: res.hint, to: res.hint, color: 'hint' }]);
        refreshMsg();
        navigator.vibrate?.(30);
      }
    },
  });
  boards.push(board);
  // replay the line so far
  board.setFen(d.fen);
  for (let i = 0; i < s.step * 2; i++) board.play(d.line[i]);
  if (s.step === 0 && !finished) board.setArrows([{ from: d.playedUci.slice(0, 2), to: d.playedUci.slice(2, 4), color: 'played' }]);

  function refreshMsg() {
    const box = root.querySelector('.drill-msg');
    if (!box) return;
    box.querySelector('.prompt')!.textContent = s.status !== 'playing' ? (s.status === 'solved' ? T.drillSolved : T.drillFailed) : s.step === 0 ? T.drillFind : T.drillContinue;
    box.querySelector('.sub')!.innerHTML = drillMsg;
  }
  function finish(ok: boolean) {
    queue = recordResult(queue, d.id, ok && s.misses === 0);
    void save(KEYS.queue, queue);
    board.locked = true;
    refreshMsg();
    root.querySelector<HTMLButtonElement>('[data-act="next"]')!.disabled = false;
    root.querySelector<HTMLButtonElement>('[data-act="hint"]')!.disabled = true;
  }
  root.querySelector<HTMLElement>('[data-act="hint"]')!.onclick = () => {
    const exp = d.line[s.step * 2];
    if (exp) board.setArrows([{ from: exp.slice(0, 2), to: exp.slice(0, 2), color: 'hint' }]);
    drillMsg = esc(explain(getLang(), s.step === 0 ? d.facts.filter(f => f.id !== 'F9') : [], d.bestSan, []).join(' '));
    if (s.step !== 0 || !d.facts.length) drillMsg = '';
    refreshMsg();
  };
  root.querySelector<HTMLElement>('[data-act="next"]')!.onclick = () => {
    if (drillIdx + 1 >= drillList.length) { back(); return; }
    drillIdx++;
    drillState = startDrill(report!.drills[drillList[drillIdx]]);
    drillMsg = '';
    render();
  };
}

// ---------- settings / about ----------
async function renderSettings() {
  const T = t();
  const privacy = await privacyOptionsAvailable();
  root.innerHTML = `
  ${topbar(T.settings, true)}
  <main class="settings">
    <label class="field"><span>${esc(T.language)}</span>
      <select id="lang"><option value="en" ${getLang() === 'en' ? 'selected' : ''}>English</option><option value="ar" ${getLang() === 'ar' ? 'selected' : ''}>العربية</option></select></label>
    ${privacy ? `<button class="ghost-btn wide" data-act="privacy">${esc(T.privacy)}</button>` : ''}
    <button class="ghost-btn wide" data-act="about">${esc(T.about)}</button>
    <a class="ghost-btn wide" href="${esc(PRIVACY_URL)}" target="_blank" rel="noopener">${esc(T.privacy)} (web)</a>
    <button class="ghost-btn wide danger" data-act="reset">${esc(T.reset)}</button>
    <p class="fine">${ltr('v' + APP_VERSION)}</p>
  </main>`;
  bindCommon();
  (root.querySelector('#lang') as HTMLSelectElement).onchange = e => {
    const l = (e.target as HTMLSelectElement).value as Lang;
    setLang(l); void save(KEYS.settings, { lang: l }); render();
  };
  root.querySelector<HTMLElement>('[data-act="privacy"]')?.addEventListener('click', () => void showPrivacyOptions());
  root.querySelector<HTMLElement>('[data-act="about"]')!.onclick = () => go('about');
  root.querySelector<HTMLElement>('[data-act="reset"]')!.onclick = async () => {
    for (const k of Object.values(KEYS)) await remove(k);
    try { indexedDB.deleteDatabase('chess-analyzer'); } catch { /* ignore */ }
    report = null; prevBlunder = null; queue = emptyQueue();
    profile = { site: 'chesscom', username: '', count: 30, timeClass: 'all' };
    notice = esc(T.resetDone);
    stack = ['onboard']; render();
  };
}

function renderAbout() {
  const T = t();
  root.innerHTML = `
  ${topbar(T.licensesTitle, true)}
  <main class="about" dir="ltr">
    <h2>Chess Analyzer ${esc(APP_VERSION)}</h2>
    <p>Free software under the GNU General Public License v3 or later. You may copy, change and share it under that license. Source code: <a href="${esc(SOURCE_URL)}" target="_blank" rel="noopener">${esc(SOURCE_URL)}</a>.</p>
    <p>Written offer: for at least three years from the date you received this app, the complete corresponding source code of any version we distributed is available at the address above, or on request by email at no charge beyond the cost of shipping.</p>
    <p>Additional permission (GPL section 7): as the copyright holder of the Chess Analyzer code, the author permits linking it with the Google Mobile Ads SDK and Google Play services. This permission does not apply to third-party GPL code such as Stockfish, which runs as a separate program.</p>
    <h3>Included software</h3>
    <ul>
      <li><b>Stockfish 19</b> chess engine, GPL-3.0, by the Stockfish developers. <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noopener">github.com/official-stockfish/Stockfish</a>. Runs unmodified as a separate program.</li>
      <li><b>stockfish.js</b> (WebAssembly build) by Nathan Rugg and contributors, GPL-3.0. <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noopener">github.com/nmrugg/stockfish.js</a></li>
      <li><b>chess.js</b> by Jeff Hlywa, BSD-2-Clause.</li>
      <li><b>Opening names</b>: lichess-org/chess-openings, CC0-1.0.</li>
      <li><b>Chess pieces</b> "cburnett" by Colin M.L. Burnett, GPLv2 or later.</li>
      <li><b>IBM Plex Sans / Plex Sans Arabic</b> fonts, SIL Open Font License 1.1.</li>
      <li><b>Capacitor</b> (MIT) and the AdMob plugin by capacitor-community (MIT).</li>
    </ul>
    <p>${esc(t().notAffiliated)} Chess.com and Lichess are trademarks of their owners; this app reads public game data through their published APIs.</p>
    <p>This program comes with ABSOLUTELY NO WARRANTY. Full license text: <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">gnu.org/licenses/gpl-3.0</a> (also in the source repository as COPYING).</p>
  </main>`;
  bindCommon();
}

// ---------- start ----------
export async function start() {
  const settings = await load<{ lang?: Lang }>(KEYS.settings, {});
  setLang(settings.lang ?? defaultLang());
  profile = await load(KEYS.profile, profile);
  report = await load<CoachReport | null>(KEYS.report, null);
  prevBlunder = await load<number | null>(KEYS.prevBlunder, null);
  queue = await load(KEYS.queue, emptyQueue());
  stack = [report ? 'report' : 'onboard'];
  render();
  void initAds();
  void listenLichessLogin(() => { notice = esc(t().lichessConnected); profile.site = 'lichess'; stack = report ? ['report', 'onboard'] : ['onboard']; render(); }, e => { notice = esc(String(e)); render(); });
  if (isNative()) CapApp.addListener('backButton', () => { if (!back()) void CapApp.exitApp(); });
}
