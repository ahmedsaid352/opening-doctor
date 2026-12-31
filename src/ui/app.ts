// The app: screens, navigation, the analysis run. Plain DOM, no framework.
import { App as CapApp } from '@capacitor/app';
import { Chess } from 'chess.js';
import { isBookMove } from '../analysis/book';
import { buildCoachReport, type CoachReport, type Drill, type MainOpening } from '../analysis/coach';
import { checkMove, creditDay, currentStreak, dayOf, dayProgress, drillById, ensurePlan, normalizeQueue, progressOf, recordResult, startDrill, todaysDrills, emptyQueue, LEARNED_BOX, type DrillState, type QueueState } from '../analysis/drill';
import { factText, lineText } from '../analysis/explain';
import { bookLines, diverseLines, diverseTopLines, explorer, formatLine, lineFit, ownBranch, uciToSan, type LinesResult, type PopularLine } from '../analysis/lines';
import { analyseMoves, extractUserMoves, type Progress } from '../analysis/pipeline';
import { fullLine, gainOf, loadPunish, mistakesOnLine, rank, punisherOf, punishForOpening, punishInGames, punishNow, sharePct, type PunishEntry, type PunishInGames } from '../analysis/punish';
import { libText, LIBRARY, MOVE_RE, type LibOpening } from '../data/library';
import LIB_LINES from '../data/libLines.json';
import { BAD, CLASS_SYMBOL, judgeMove, lineTrade, reviewGame, REVIEW_CLASSES, type GameReview, type ReviewClass, type ReviewedMove } from '../analysis/review';
import { APP_VERSION, PRIVACY_URL, SOURCE_URL } from '../config';
import { idbCache, memoryCache } from '../engine/cache';
import { liveEval, liveEvalNodes, liveNodes, livePoolCount, poolSize, stableNodes, warmPool } from '../engine/live';
import { UciEngine } from '../engine/uci';
import { winPct } from '../engine/winpct';
import { workerPort } from '../engine/workerPort';
import { fetchGames } from '../fetch';
import { positionKey } from '../games/position';
import { FetchError, type Color, type GameRecord, type Site, type TimeClass } from '../games/types';
import { sanSound, setSoundOn, sound, soundOn } from './sound';
import { ANONYMOUS } from '../fetch/lichess';
import { keepAwake } from '../platform/awake';
import { blockPassLeft, freeReviewLeft, initAds, isTestAds, useBlockPass, lastAdError, privacyOptionsAvailable, showPrivacyOptions, showRewarded, useFreeReview } from '../platform/ads';
import { listenLichessLogin, startLichessLogin } from '../platform/lichessLogin';
import { httpGet, isNative } from '../platform/native';
import { KEYS, load, remove, removePrefix, save } from '../platform/storage';
import { buildReport, classify, type OpeningReport, type OpeningStat } from '../stats/openings';
import { explainMove } from '../analysis/moveIdeas';
import { Board, type Arrow } from './board';
import { defaultLang, getLang, setLang, t, type Lang } from './i18n';
import { funNote, type FunNote } from '../analysis/fun';

interface Profile { site: Site; username: string; count: number; timeClass: TimeClass | 'all' }
type Screen = 'onboard' | 'progress' | 'report' | 'drill' | 'mistakes' | 'settings' | 'about' | 'games' | 'review' | 'explore' | 'lines' | 'line' | 'library' | 'opening';

const root = document.getElementById('app')!;
const esc = (s: string | number) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ltr = (s: string | number) => `<bdi dir="ltr">${esc(s)}</bdi>`;
/** Opening names in the reader's language when we know the Arabic name (the data names openings in English). */
const AR_NAMES: Record<string, string> = {
  "Queen's Pawn Game": 'افتتاح بيدق الوزير', "King's Pawn Game": 'افتتاح بيدق الملك', 'English Defense': 'الدفاع الإنجليزي',
  'Four Knights Game': 'افتتاح الأحصنة الأربعة', 'Three Knights Opening': 'افتتاح الأحصنة الثلاثة', "Bishop's Opening": 'افتتاح الفيل',
  'Modern Defense': 'الدفاع الحديث', 'Pirc Defense': 'دفاع بيرك', 'Alekhine Defense': 'دفاع أليخين', 'Indian Defense': 'الدفاع الهندي',
  "Queen's Gambit Declined": 'جامبيت الوزير المرفوض', "Queen's Gambit Accepted": 'جامبيت الوزير المقبول', 'Italian Game': 'الافتتاح الإيطالي',
  'Center Game': 'افتتاح المركز', 'Ponziani Opening': 'افتتاح بونزياني', "King's Gambit": 'جامبيت الملك', 'Nimzo-Indian Defense': 'الدفاع النمزو هندي',
  "Queen's Indian Defense": 'دفاع الوزير الهندي', 'Grünfeld Defense': 'دفاع جرونفيلد', 'Benoni Defense': 'دفاع بينوني', 'Owen Defense': 'دفاع أوين',
  'Zukertort Opening': 'افتتاح زوكرتورت', 'Réti Opening': 'افتتاح ريتي', 'Bird Opening': 'افتتاح بيرد', 'Nimzo-Larsen Attack': 'هجوم نمزو لارسن',
  'Trompowsky Attack': 'هجوم ترومبوفسكي', 'Sodium Attack': 'هجوم الصوديوم', 'St. George Defense': 'دفاع سانت جورج', 'Amar Opening': 'افتتاح أمار',
  'Horwitz Defense': 'دفاع هورفيتز', 'Australian Defense': 'الدفاع الأسترالي', 'Van Geet Opening': 'افتتاح فان جيت', 'Van\'t Kruijs Opening': 'افتتاح فانت كرويس',
  'Hungarian Opening': 'الافتتاح المجري', 'Polish Opening': 'الافتتاح البولندي', 'Grob Opening': 'افتتاح جروب', 'Mieses Opening': 'افتتاح ميسيس',
  'Ware Defense': 'دفاع وير', 'Borg Defense': 'دفاع بورج', 'Rat Defense': 'دفاع الفار', 'Elephant Gambit': 'جامبيت الفيل', 'Latvian Gambit': 'الجامبيت اللاتفي',
  'Danish Gambit': 'الجامبيت الدنماركي', 'Englund Gambit': 'جامبيت إنجلوند', 'Blackmar-Diemer Gambit': 'جامبيت بلاكمار ديمر', 'Rapport-Jobava System': 'نظام جوبافا',
  'Nimzowitsch Defense': 'دفاع نمزوفيتش', 'Old Indian Defense': 'الدفاع الهندي القديم', 'Bogo-Indian Defense': 'الدفاع البوجو هندي', 'Catalan Opening': 'الافتتاح الكتالوني',
  'Benko Gambit': 'جامبيت بنكو', 'Torre Attack': 'هجوم توري', 'Colle System': 'نظام كولي', 'Vienna Game': 'افتتاح فيينا', 'Petrov\'s Defense': 'دفاع بتروف',
};
const openingName = (name: string) => {
  if (getLang() !== 'ar' || !name) return name;
  const lib = LIBRARY.find(o => o.name === name);
  return lib?.nameAr ?? AR_NAMES[name] ?? name;
};
/** an opening name in running text: its own direction (Arabic or Latin) */
const nm = (name: string, theirs = false) => `<bdi>${esc(theirs ? t().vsOpening(openingName(name)) : openingName(name))}</bdi>`;
/** Escaped text with every chess move kept left-to-right (needed inside Arabic sentences). */
const rich = (s: string) => esc(s).replace(MOVE_RE, x => `<bdi dir="ltr" class="mv">${x}</bdi>`);
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

let profile: Profile = { site: 'chesscom', username: '', count: 30, timeClass: 'all' };
let report: CoachReport | null = null;
let games: GameRecord[] = [];
let prevBlunder: number | null = null;
let queue: QueueState = emptyQueue();
let stack: Screen[] = [];
let boards: Board[] = [];
let abort: AbortController | null = null;
let notice = '';
/** Each account keeps its own drills and streak (a friend's report must not take over yours). */
const queueKey = (site = report?.site ?? profile.site, user = report?.username ?? profile.username) => `${KEYS.queue}:${site}:${user.toLowerCase()}`;
/** The saved drills of the account on screen; the one queue of older versions goes to the first account that opens. */
async function loadQueue(): Promise<QueueState> {
  const own = await load<Partial<QueueState> | null>(queueKey(), null);
  if (own) return normalizeQueue(own);
  const old = await load<Partial<QueueState> | null>(KEYS.queue, null);
  if (old) { await save(queueKey(), old); await remove(KEYS.queue); }
  return normalizeQueue(old);
}
/** bumps on every render, so timers and engine answers from a screen that is gone do nothing */
let epoch = 0;

function clearBoards() { boards.forEach(b => b.destroy()); boards = []; }

function go(s: Screen, replace = false) {
  if (s === 'line' && stack[stack.length - 1] !== 'line') lineReturn.length = 0;
  if (replace) stack[stack.length - 1] = s;
  else {
    stack.push(s);
    // in a browser each screen gets a history entry (made right after a tap, so the back gesture really uses it)
    if (!isNative()) history.pushState({ app: stack.length }, '');
  }
  render();
}
/** The app's own back buttons: in a browser go through the history, so it stays in step with the screens. */
function uiBack() {
  if (!isNative() && history.state?.app) history.back();
  else back();
}

function back(): boolean {
  if (stack[stack.length - 1] === 'drill' && celebrate) {
    const show = celebrate; celebrate = null;
    // stay on the drill screen for the day's screen (a browser back has already left its history entry: put it back)
    if (!isNative()) history.pushState({ app: stack.length }, '');
    show(); return true;
  }
  if (stack[stack.length - 1] === 'progress') { abort?.abort(); }
  if (stack.length <= 1) return false;
  const left = stack.pop();
  // a line opened from another line (a punishment from the main line): back to that line where it was
  if (left === 'line' && stack[stack.length - 1] === 'line' && lineReturn.length) lineSel = lineReturn.pop()!;
  render();
  return true;
}

function render() {
  epoch++;
  clearBoards();
  const s = stack[stack.length - 1];
  window.scrollTo(0, 0);
  ({
    onboard: renderOnboard, progress: renderProgress, report: renderReport, drill: renderDrill, mistakes: renderMistakes, settings: renderSettings,
    about: renderAbout, games: renderGames, review: renderReview, explore: renderExplore, lines: renderLines, line: renderLine,
    library: renderLibrary, opening: renderOpening,
  })[s]();
  // the three main parts of the app, as tabs, on their root screens
  const tab = TABS.find(x => x.screens.includes(s));
  document.body.classList.toggle('has-tabs', !!tab && stack.length === 1);
  if (tab && stack.length === 1) {
    const T = t();
    root.insertAdjacentHTML('beforeend', `<nav class="tabbar" aria-label="${esc(T.appName)}">${TABS.map(x => `
      <button class="tab ${x === tab ? 'on' : ''}" data-tab="${x.id}" ${x === tab ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" aria-hidden="true">${x.icon}</svg><span>${esc(T[x.label])}</span></button>`).join('')}</nav>`);
    root.querySelectorAll<HTMLElement>('[data-tab]').forEach(b => (b.onclick = () => {
      const id = b.dataset.tab;
      stack = [id === 'openings' ? (report ? 'report' : 'onboard') : id === 'games' ? 'games' : 'library'];
      render();
    }));
  }
}

const TABS: { id: string; label: 'tabOpenings' | 'tabGames' | 'tabLibrary'; screens: Screen[]; icon: string }[] = [
  { id: 'openings', label: 'tabOpenings', screens: ['report', 'onboard'], icon: '<path d="M4 20V10l4-3 4 3v10M12 20v-6l4-3 4 3v6M3 20h18"/>' },
  { id: 'games', label: 'tabGames', screens: ['games'], icon: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>' },
  { id: 'library', label: 'tabLibrary', screens: ['library'], icon: '<path d="M4 5.5C6.5 4 9.5 4 12 5.5v14c-2.5-1.5-5.5-1.5-8 0zM20 5.5C17.5 4 14.5 4 12 5.5v14c2.5-1.5 5.5-1.5 8 0z"/>' },
];

const topbar = (title: string, withBack: boolean, extra = '') => `
  <header class="topbar">
    ${withBack ? `<button class="icon-btn" data-act="back" aria-label="${esc(t().back)}"><svg viewBox="0 0 24 24" class="flip"><path d="M15 5l-7 7 7 7"/></svg></button>` : '<span class="mark" aria-hidden="true"></span>'}
    <h1>${title}</h1>
    ${extra}
  </header>`;

const gear = () => `<button class="icon-btn" data-act="settings" aria-label="${esc(t().settings)}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>`;

/** A small action button with an icon (used instead of bare text links). */
const ICONS = {
  train: '<path d="M5 12h4l2-5 3 10 2-5h3"/>',
  try: '<path d="M4 20l4-1 10-10-3-3L5 16z"/><path d="M13 7l3 3"/>',
  lines: '<path d="M5 19V5M5 7c5 0 5 5 10 5M5 7c5 0 5-2 10-2M15 5h4M15 12h4"/>',
  review: '<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>',
  why: '<circle cx="12" cy="12" r="8"/><path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.7.3-1 .8-1 1.5M12 16.5v.1"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  retry: '<path d="M5 12a7 7 0 1 0 2-5"/><path d="M5 4v4h4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><path d="M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2"/>',
};
const chip = (label: string, icon: keyof typeof ICONS, attrs: string, kind = '') =>
  `<button class="chip ${kind}" ${attrs}><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[icon]}</svg>${/^[\x20-\x7E]+$/.test(label) ? `<bdi dir="ltr">${esc(label)}</bdi>` : `<span>${rich(label)}</span>`}</button>`;

const clsBadge = (c: ReviewClass) => `<span dir="ltr" class="badge cls-${c}" title="${esc(t().cls[c])}">${esc(CLASS_SYMBOL[c])}</span>`;


function bindCommon() {
  root.querySelectorAll<HTMLElement>('[data-act="library"]').forEach(b => (b.onclick = () => go('library')));
  root.querySelectorAll<HTMLElement>('[data-act="back"]').forEach(b => (b.onclick = () => uiBack()));
  root.querySelectorAll<HTMLElement>('[data-act="settings"]').forEach(b => (b.onclick = () => go('settings')));
  // the browser's own "Please fill out this field" is in the browser's language, not the app's
  root.querySelectorAll<HTMLInputElement>('input[required]').forEach(i => {
    i.addEventListener('invalid', () => i.setCustomValidity(t().usernameNeeded));
    i.addEventListener('input', () => i.setCustomValidity(''));
  });
}

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => root.querySelector<T>(sel);
const on = (sel: string, fn: () => void) => { const el = $(sel); if (el) el.onclick = fn; };

// ---------- explanations shared by review, explore and drills ----------
function moverOf(m: ReviewedMove): 'w' | 'b' { return m.color === 'white' ? 'w' : 'b'; }

/** "If you play it, your opponent wins a piece" / mates / position gets worse. */
/**
 * What is won (or lost) in words: "the queen for a bishop" when one piece goes for one, "the queen" when nothing comes back,
 * else the net amount ("two pawns", "material worth 6 pawns").
 */
function tradeText(gone: string[], back: string[], net: number): string {
  const T = t();
  if (gone.length === 1 && back.length === 0) return T.pieceName(gone[0]);
  if (gone.length === 1 && back.length === 1) return T.pieceFor(T.pieceName(gone[0]), T.pieceName(back[0]));
  // several pieces change hands: never name one piece for a sum (6 is not "a rook"); pawns stay pawns
  return net < 3 ? T.material(net) : T.materialWorth(net);
}

/** `them`: the move was the opponent's (in a game review), so the sentences talk about them. */
function punishText(m: ReviewedMove, them = false): string {
  const T = t(), S = them ? T.them : T;
  const me = moverOf(m);
  if (m.mateAfter !== undefined && (me === 'w' ? m.mateAfter < 0 : m.mateAfter > 0)) return S.punishMate(Math.abs(m.mateAfter));
  const tr = lineTrade(m.fenAfter, m.punishLine, me);
  if (tr.net <= -1) return S.punishMaterial(tradeText(tr.lost, tr.won, -tr.net));
  return S.punishPosition(Math.round(winPct(m.afterCp)));
}

function bestText(m: ReviewedMove, them = false): string {
  const T = t(), S = them ? T.them : T;
  if (m.bestMate) return S.bestMate(m.bestMate);
  const tr = lineTrade(m.fenBefore, m.bestLine, moverOf(m));
  if (tr.net >= 1) return S.bestMaterial(tradeText(tr.won, tr.lost, tr.net));
  return S.bestPosition(Math.round(winPct(m.bestCp)));
}

/** The card under the board: class, why, best move, what the punishment is, and buttons. */
function moveCard(m: ReviewedMove, opts: { tryHere?: boolean; fun?: FunNote | null; them?: boolean } = {}): string {
  const T = t(), lang = getLang() as Lang, them = !!opts.them, S = them ? T.them : T;
  const bad = BAD.includes(m.cls);
  const notBest = m.uci !== m.bestUci && m.cls !== 'book';
  return `<div class="move-card cls-edge-${m.cls}">
    <p class="mc-head">${clsBadge(m.cls)}<b>${ltr(`${m.moveNumber}${m.color === 'white' ? '.' : '...'}${m.san}`)}</b> <span>${esc(T.cls[m.cls])}</span></p>
    <p class="mc-why">${esc(S.clsWhy[m.cls])}</p>
    ${opts.fun && T.fun[opts.fun] ? `<p class="mc-fun">${esc(T.fun[opts.fun])}</p>` : ''}
    ${bad ? `<p class="mc-punish">${esc(punishText(m, them))}</p>` : ''}
    ${m.facts.map(f => `<p class="mc-fact">${esc(factText(lang, f, them))}</p>`).join('')}
    ${notBest ? `<p class="mc-best">${esc(S.bestWas(m.bestSan))} ${esc(bestText(m, them))}</p>` : ''}
    <div class="chips">
      ${bad && m.punishLine.length ? chip(S.showPunish, 'why', 'data-line="punish"', 'warn') : ''}
      ${notBest && m.bestLine.length ? chip(T.showBest, 'play', 'data-line="best"') : ''}
      ${opts.tryHere ? chip(T.tryHere, 'try', 'data-act="try-here"') : ''}
    </div>
  </div>`;
}

/** Judges one move with the live engine, the same way a game review does. */
const JUDGE_MS = 12_000;
async function judgeAt(fenBefore: string, uci: string): Promise<ReviewedMove | null> {
  const c = new Chess(fenBefore);
  let mv;
  try { mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as never) || 'q' }); } catch { return null; }
  // both positions at once (the pool has several engines), and never longer than JUDGE_MS
  const both = Promise.all([liveEval(fenBefore, 'deep', 2), liveEval(c.fen(), 'deep', 1)]);
  const timeout = new Promise<null>(r => setTimeout(() => r(null), JUDGE_MS));
  const got = await Promise.race([both, timeout]);
  if (!got) return null;
  const [pre, post] = got;
  const [, side, , , , full] = fenBefore.split(' ');
  const ply = (Number(full) - 1) * 2 + (side === 'w' ? 1 : 2);
  return judgeMove(fenBefore, mv, pre, post, { ply, book: isBookMove(positionKey(fenBefore), mv.san), prevCls: null });
}
const GOODISH: ReviewClass[] = ['brilliant', 'great', 'best', 'excellent', 'book'];

/**
 * The line to study for an opening leak, checked by the deep engine (the same judge as the game review): from the
 * fix on, it ends before the first move that is not excellent, so the app never teaches a move it would call
 * "good, X was better". Done once per leak, then saved.
 */
/** The user's real game behind a leak, opened on the first move the corrected line changes. */
function leakGame(l: CoachReport['openingLeaks'][number], notes: Record<number, unknown>): { id: string; ply: number } | undefined {
  const g = games.find(x => x.userColor === l.color && [...l.prefix, l.played].every((m, k) => x.moves[k] === m));
  if (!g) return undefined;
  const at = Object.keys(notes).map(Number);
  return { id: g.id, ply: (at.length ? Math.min(...at) : l.prefix.length) + 1 };
}
const LINE_CHECK_KEY = 'ca.lineCheck';
type LineNotes = CoachReport['openingLeaks'][number]['yours'];
let lineChecks: Record<string, { line: string[]; notes: LineNotes }> | null = null;
async function verifiedLine(l: CoachReport['openingLeaks'][number], onStep: (done: number, total: number) => void): Promise<{ line: string[]; notes: LineNotes }> {
  lineChecks ??= await load<Record<string, { line: string[]; notes: LineNotes }>>(LINE_CHECK_KEY, {});
  const key = `v2|${l.drillId}|${l.practice.join(' ')}`;
  const hit = lineChecks[key];
  if (hit?.line) return hit;
  let moves = [...l.practice];
  let notes: LineNotes = { ...l.yours };
  const mine = (i: number) => (i % 2 === 0) === (l.color === 'white');
  // the fix move and the answer to it always stay: the line is about that move
  let keep = Math.min(moves.length, Math.max(0, l.focusPly) + 2);
  // every move of the user's side is book or (nearly) the best, from move 1: a move of the user's own game that the
  // engine calls only "good" is replaced by the best one, and the line goes on with the engine's line from there;
  // the opponent's moves before the fix are what really happened. After the fix, the line ends before the first
  // move (of either side) that is not excellent.
  const fenAt = (i: number) => { const c = new Chess(); for (const m of moves.slice(0, i)) c.move(m); return c.fen(); };
  const todo = () => moves.map((_, i) => i).filter(i => (i >= keep || mine(i)) && !isBookMove(positionKey(fenAt(i)), moves[i]));
  let total = todo().length, done = 0;
  for (let i = 0; i < moves.length; i++) {
    if (i < keep && !mine(i)) continue;
    const fen = fenAt(i);
    if (isBookMove(positionKey(fen), moves[i])) continue;
    onStep(done, Math.max(total, done + 1));
    let j: ReviewedMove | null = null;
    try { const mv = new Chess(fen).move(moves[i]); j = await judgeAt(fen, mv.lan); } catch { j = null; }
    done++;
    if (!j) break; // no engine: keep the line as it is
    if (GOODISH.includes(j.cls)) continue;
    if (i >= keep || !j.bestSan) { moves = moves.slice(0, i); break; }
    // a move of the user's own game before the fix that is not the best: learn the best one instead
    const c = new Chess(fen), rest: string[] = [];
    for (const u of j.bestLine.length ? j.bestLine : [j.bestUci]) {
      if (i + rest.length >= 20) break;
      try { rest.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: (u[4] as never) || 'q' }).san); } catch { break; }
    }
    if (!rest.length) { moves = moves.slice(0, i); break; }
    const played = moves[i];
    moves = [...moves.slice(0, i), ...rest];
    // the game's notes after this move are about other positions now
    notes = Object.fromEntries(Object.entries(notes).filter(([k]) => Number(k) < i));
    notes[i] = { san: played, cls: j.cls as never };
    keep = Math.min(moves.length, i + 2);
    total = done + todo().filter(k => k > i).length;
  }
  const out = { line: moves, notes };
  lineChecks[key] = out;
  void save(LINE_CHECK_KEY, lineChecks);
  return out;
}
const noteCls = (c: string) => (c === 'ok' ? t().notBestMove : t().cls[c as ReviewClass] ?? c);
/** A short verdict under the board: badge, move, class and one line of why (and the punishment when bad). */
function verdictHtml(cls: ReviewClass, san: string, m?: ReviewedMove, why?: string): string {
  const T = t();
  const bad = BAD.includes(cls);
  // an inaccuracy is "not a disaster": a line about pieces lost under it would contradict its own label
  return `<div class="verdict cls-edge-${cls}"><p class="mc-head">${clsBadge(cls)}<b>${ltr(san)}</b> <span>${esc(T.cls[cls])}</span></p>
    <p class="mc-why">${rich(why ?? T.clsWhy[cls])}</p>${m && bad && cls !== 'inaccuracy' ? `<p class="mc-punish">${esc(punishText(m))}</p>` : ''}</div>`;
}
/** "A known move: it brings out a knight and attacks the pawn on e5." for a move of a line we teach. */
function ideaText(cls: ReviewClass, fen: string, san: string, prevSan?: string, prevFen?: string): string | undefined {
  if (cls !== 'book' && cls !== 'best') return undefined;
  const T = t();
  let prev: { to: string; captured?: boolean } | undefined;
  if (prevSan && prevFen) { try { const pm = new Chess(prevFen).move(prevSan); prev = { to: pm.to, captured: !!pm.captured }; } catch { /* none */ } }
  const ideas = explainMove(fen, san, prev).map(i => T.idea(i, k => T.piece(k, 1))).filter(Boolean);
  if (!ideas.length) return undefined;
  const list = ideas.join(T.and);
  return cls === 'book' ? T.ideaBook(list) : T.ideaBest(list);
}
/** Class of a move that is in the line we teach: book when the book knows it, else best. */
const lineCls = (fenBefore: string, san: string): ReviewClass => (isBookMove(positionKey(fenBefore), san) ? 'book' : 'best');


/** Plays a line on the board, one move at a time. Stops when the screen changes or `stop()` is called. */
function playLine(board: Board, fen: string, uciLine: string[], first?: string) {
  const my = epoch;
  let stopped = false;
  board.setFen(fen);
  board.clearDecor();
  (async () => {
    if (first) { await sleep(350); if (stopped || my !== epoch) return; board.play(first); }
    for (const u of uciLine.slice(0, 8)) {
      await sleep(750);
      if (stopped || my !== epoch) return;
      if (!board.play(u)) return;
      board.setArrows([{ from: u.slice(0, 2), to: u.slice(2, 4), color: 'line' }]);
    }
  })();
  return { stop: () => { stopped = true; } };
}

// ---------- onboarding ----------
function renderOnboard() {
  const T = t();
  const seg = (name: string, opts: [string, string][], val: string) =>
    `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  root.innerHTML = `
  ${topbar(esc(T.appName), stack.length > 1, `<button class="lang-btn" data-act="lang" lang="${getLang() === 'ar' ? 'en' : 'ar'}">${getLang() === 'ar' ? 'English' : 'عربي'}</button>${gear()}`)}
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
      ${notice ? `<p class="notice" role="status">${notice}</p>` : ''}
      <fieldset><legend>${esc(T.games)}</legend>${seg('count', [['30', '30'], ['50', '50'], ['100', '100'], ['300', '300']], String(profile.count))}</fieldset>
      <label class="field"><span>${esc(T.time)}</span><select name="tc">${(['all', 'bullet', 'blitz', 'rapid', 'classical', 'daily'] as const).map(v => `<option value="${v}" ${v === profile.timeClass ? 'selected' : ''}>${esc(T[v])}</option>`).join('')}</select></label>
      <button class="primary" type="submit">${esc(T.analyze)}</button>
    </form>
    <p class="fine">${esc(T.notAffiliated)}</p>
  </main>`;
  bindCommon();
  on('[data-act="lang"]', () => {
    setLang(getLang() === 'ar' ? 'en' : 'ar');
    void save(KEYS.settings, { lang: getLang(), theme: themeMode, sound: soundOn() });
    render();
  });
  // a problem with the last try: show it where the eye is (next to the name), not below the fold
  if (notice) $('.onboard .notice')?.scrollIntoView({ block: 'center' });
  $('[data-act="lichess"]')?.addEventListener('click', () => void startLichessLogin());
  ($('#f') as HTMLFormElement).onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(e.target as HTMLFormElement);
    // usernames have no spaces (a phone keyboard likes to add one): drop them, and a pasted profile link too
    const user = String(fd.get('user')).trim().replace(/^.*\/(member|@)\//i, '').replace(/[\s/]+/g, '');
    profile = { site: fd.get('site') as Site, username: user, count: Number(fd.get('count')), timeClass: fd.get('tc') as TimeClass | 'all' };
    if (!profile.username) return;
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(user)) { notice = esc(t().errUser); render(); return; }
    notice = '';
    void save(KEYS.profile, profile);
    gatedRun();
  };
}

// ---------- progress / analysis run ----------
let progressState = { step: 'fetch' as 'fetch' | 'engine' | 'A' | 'B', games: 0, done: 0, total: 0, eta: null as number | null };
/** What the games already say while the engine works (no engine needed): shown one by one during the wait. */
let waitFacts: { list: string[]; at: number; shown: number } | null = null;
function makeWaitFacts(rep: OpeningReport): string[] {
  const T = t(), out: string[] = [];
  const all: OpeningStat[] = [];
  for (const c of ['white', 'black'] as Color[]) {
    const top = rep.byColor[c].openings.filter(o => o.games >= 2)[0];
    if (top) out.push(T.waitTop(c === 'white', openingName(top.name), top.games, top.winPct));
    all.push(...rep.byColor[c].openings.filter(o => o.games >= 3));
  }
  const best = [...all].sort((a, b) => b.winPct - a.winPct)[0], worst = [...all].sort((a, b) => a.winPct - b.winPct)[0];
  if (best && best.winPct >= 50) out.push(T.waitBest(openingName(best.name), best.color === 'white', best.winPct));
  if (worst && worst !== best && worst.winPct < 50) out.push(T.waitWorst(openingName(worst.name), worst.color === 'white', worst.winPct, worst.games));
  if (out.length) out.push(T.waitTease);
  return out;
}

function renderProgress() {
  const T = t(), p = progressState;
  const label = p.step === 'fetch' ? T.fetching : p.step === 'engine' ? T.loadingEngine : p.step === 'A' ? T.passA : T.passB;
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const steps = (['fetch', 'engine', 'A', 'B'] as const);
  const idx = steps.indexOf(p.step);
  root.innerHTML = `
  ${topbar(esc(T.appName), false)}
  <main class="progress" aria-live="polite">
    <ol class="route-steps">${steps.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'now' : ''}"><span></span></li>`).join('')}</ol>
    <h2>${esc(label)}</h2>
    <p class="sub">${p.step === 'fetch' ? esc(T.fetched(p.games)) : p.total ? esc(T.movesChecked(p.done, p.total)) : ''}</p>
    <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><i style="inline-size:${p.step === 'fetch' || p.step === 'engine' ? 8 : pct}%"></i></div>
    <p class="eta">${p.eta !== null && p.step !== 'fetch' ? esc(T.eta(p.eta)) : ''}</p>
    ${(() => {
      // findings from the games, one more every few seconds (the newest fades in once)
      if (!waitFacts || p.step === 'fetch') return '';
      const n = Math.min(waitFacts.list.length, 1 + Math.floor((Date.now() - waitFacts.at) / 3500));
      const fresh = n > waitFacts.shown; waitFacts.shown = n;
      return `<ul class="wait-facts"><li class="wf-title">${esc(T.waitTitle)}</li>${waitFacts.list.slice(0, n).map((f, i) => `<li class="${fresh && i === n - 1 ? 'new' : ''}">${esc(f)}</li>`).join('')}</ul>`;
    })()}
    <p class="fine">${esc(T.keepOpen)}</p>
    <button class="ghost-btn" data-act="cancel">${esc(T.cancel)}</button>
  </main>`;
  on('[data-act="cancel"]', () => { abort?.abort(); });
}

const updateProgress = (patch: Partial<typeof progressState>) => {
  progressState = { ...progressState, ...patch };
  if (stack[stack.length - 1] === 'progress') renderProgress();
};

/** A run of the openings report already went through the ad gate (kept until it finishes: a retry after an error is free). */
let runCredit = false;
/** The Analyze and "check new games" buttons: through the ad gate, unless this run was already paid for. */
function gatedRun() {
  if (runCredit) { void runAnalysis(); return; }
  // the credit is kept (saved) until a report comes out: a fetch that fails, then a reload, does not use up the free run
  void adGate('report', () => { runCredit = true; void save(KEYS.runCredit, true); void runAnalysis(); });
}

async function runAnalysis() {
  progressState = { step: 'fetch', games: 0, done: 0, total: 0, eta: null };
  waitFacts = null;
  go('progress');
  // if the page is closed or reloaded now, the next start says so (the saved positions make the rerun quick)
  void save(KEYS.running, true);
  void keepAwake(true);
  abort = new AbortController();
  const signal = abort.signal;
  // several engines at once (2-3 on phones with enough cores): the positions are spread over them
  const engines: { e: UciEngine; busy: number }[] = [];
  try {
    const token = await load<string | null>(KEYS.lichessToken, null);
    const fetched = await fetchGames(profile.site, profile.username, {
      count: profile.count, timeClass: profile.timeClass, signal,
      onProgress: p => updateProgress({ games: p.games }),
    }, { get: httpGet(), lichessToken: token ?? undefined });
    if (!fetched.length) throw new FetchError('network', 'none');
    try { const list = makeWaitFacts(buildReport(fetched)); waitFacts = list.length ? { list, at: Date.now(), shown: 0 } : null; } catch { waitFacts = null; }
    updateProgress({ step: 'engine' });
    const first = new UciEngine(workerPort());
    engines.push({ e: first, busy: 0 });
    await first.init(16);
    const nps = await first.calibrate();
    // the same search size every run, so saved results are reused when a run is repeated or was cut short
    const nodes = await stableNodes(nps);
    await Promise.all(Array.from({ length: poolSize() - 1 }, async () => {
      try { const e = new UciEngine(workerPort()); await e.init(16); engines.push({ e, busy: 0 }); } catch { /* fewer engines */ }
    }));
    const t0 = performance.now();
    let cache;
    try { cache = idbCache(); await cache.get('probe'); } catch { cache = memoryCache(); }
    const verdicts = await analyseMoves(extractUserMoves(fetched), {
      evaluate: async (f, n, m) => {
        const slot = engines.reduce((a, b) => (b.busy < a.busy ? b : a));
        slot.busy++;
        try { return await slot.e.analyse(f, n, m); } finally { slot.busy--; }
      },
      cache, nodes, signal, parallel: engines.length,
      onProgress: (p: Progress) => updateProgress({ step: p.pass, done: p.done, total: p.total, eta: p.etaSec }),
    });
    const rep = buildCoachReport(fetched, verdicts, {
      site: profile.site, username: profile.username, engine: { nps, ...nodes, seconds: Math.round((performance.now() - t0) / 1000) },
    });
    prevBlunder = report && report.username === rep.username ? report.blunder.pctGames : prevBlunder;
    await save(KEYS.prevBlunder, prevBlunder);
    report = rep;
    games = fetched;
    await save(KEYS.report, rep);
    queue = await loadQueue();
    runCredit = false; void remove(KEYS.runCredit); // done: the next run is a new one
    // no story after the wait: the findings were shown while it loaded, the report comes straight away (owner)
    await save(KEYS.games, fetched);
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
    const keepReport = report && (e as Error).name !== 'AbortError' && !(e instanceof FetchError && (e.code === 'user-not-found' || e.code === 'needs-lichess-login'));
    if (keepReport) {
      // no network (or the site is busy): stay on the last report and offer a retry, instead of the start form
      const msg = notice.replace(/<[^>]+>/g, '');
      notice = '';
      stack = ['report'];
      render();
      document.querySelector('.toast')?.remove();
      document.body.insertAdjacentHTML('beforeend', `<div class="toast" role="alert"><span>${esc(msg)}</span><button class="ghost-btn" data-toast="retry">${esc(T.retry)}</button><button class="icon-btn" data-toast="x" aria-label="${esc(T.close)}">×</button></div>`);
      const el = document.querySelector<HTMLElement>('.toast')!;
      el.querySelector<HTMLElement>('[data-toast="retry"]')!.onclick = () => { el.remove(); void runAnalysis(); };
      el.querySelector<HTMLElement>('[data-toast="x"]')!.onclick = () => el.remove();
    } else {
      stack = report ? ['report', 'onboard'] : ['onboard'];
      render();
    }
  } finally {
    void save(KEYS.running, false);
    void keepAwake(false);
    for (const x of engines) x.e.close();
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
  // an opening played once tells nothing yet: those go in one folded row instead of a 0% or 100% line each
  const once = c.openings.filter(o => o.games < 2);
  const rows = c.openings.filter(o => o.games >= 2).map(o => `
    <tr${o.smallSample ? ' class="small"' : ''}>
      <th scope="row">${nm(o.name, o.theirs)}${o.smallSample ? `<small>${esc(T.smallSample)}</small>` : ''}${bars(o)}</th>
      <td>${ltr(o.games)}</td><td>${ltr(o.winPct + '%')}</td><td>${ltr(o.drawPct + '%')}</td><td>${ltr(o.lossPct + '%')}</td>
    </tr>`).join('');
  // one line first (won / drew / lost, the strongest and weakest opening); the full table is one tap away
  const two = c.openings.filter(o => o.games >= 3);
  const weak = [...two].sort((a, b) => a.winPct - b.winPct)[0], strong = [...two].sort((a, b) => b.winPct - a.winPct)[0];
  const o = c.overall;
  return `<section class="block" id="s-${color}"><h3>${esc(color === 'white' ? T.asWhite : T.asBlack)} <span class="count">${ltr(c.overall.games)}</span></h3>
    <p class="tbl-line">${esc(T.tableLine(o.win, o.draw, o.loss))}</p>${bars(o)}
    ${strong && strong.winPct >= 50 ? `<p class="small tbl-good">${esc(T.tableStrong(openingName(strong.name), strong.winPct))}</p>` : ''}
    ${weak && weak !== strong && weak.winPct < 50 ? `<p class="small tbl-weak">${esc(T.tableWeak(openingName(weak.name), weak.winPct, weak.games))}</p>` : ''}
    <details class="tbl"><summary>${esc(T.showTable)}</summary>
    ${rows ? `<div class="table-wrap"><table><thead><tr><th>${esc(T.opening)}</th><th>${esc(T.gamesShort)}</th><th>${esc(T.win)}</th><th>${esc(T.draw)}</th><th>${esc(T.loss)}</th></tr></thead><tbody>${rows}</tbody></table></div>` : ''}
    ${once.length ? `<details class="once"><summary>${esc(T.playedOnce(once.length))}</summary><p class="small">${once.map(o => nm(o.name, o.theirs)).join(' · ')}</p></details>` : ''}
    </details>
</section>`;
}

function topItemText(it: CoachReport['top3'][number]): string {
  const T = t();
  if (it.kind === 'repeat') return T.topRepeat(it.params);
  if (it.kind === 'line') return T.topLine(openingName(it.opening), { ...it.params, scorePct: openingWin(it.color, it.opening, Number(it.params.scorePct)) });
  if (it.kind === 'fact') return T.topFact(it.params);
  return T.topSingle(it.params);
}

const resultLetter = (g: GameRecord) => t().resLetter[g.outcome];

/** The opponent as shown: a guest or Lichess's computer in the player's language. */
function oppName(g: GameRecord): string {
  const T = t();
  if (g.opponent === ANONYMOUS) return T.anonymous;
  const ai = /^Stockfish (\d)$/.exec(g.opponent);
  return ai ? T.computer(Number(ai[1])) : g.opponent;
}
function gameRow(g: GameRecord): string {
  const T = t(), st = report?.gameStats[g.id];
  const date = new Date(g.endTime).toLocaleDateString(getLang() === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' });
  return `<li><button class="game-row" data-game="${esc(g.id)}">
    <span class="res res-${g.outcome}" aria-label="${esc(T[g.outcome])}" title="${esc(T[g.outcome])}">${resultLetter(g)}</span>
    <span class="gr-main"><b>${esc(T.vs(oppName(g)))}${g.opponentRating ? ` ${ltr(`(${g.opponentRating})`)}` : ''}</b>
      <small>${[openingName(st?.opening || classify(g.moves)?.family || ''), g.userColor === 'white' ? T.white : T.black, T[g.timeClass], g.userRating ? T.yourRating(g.userRating) : '', date].filter(Boolean).map(x => `<bdi>${esc(x)}</bdi>`).join(' · ')}</small>
      ${st && st.mistakes + st.blunders ? `<small class="warn-text">${esc(T.openingErrors(st.mistakes, st.blunders))}</small>` : ''}
      <small class="gr-status"></small></span>
    <span class="gr-go" aria-hidden="true"><svg viewBox="0 0 24 24" class="flip"><path d="M9 5l7 7-7 7"/></svg></span>
  </button></li>`;
}

/** The win % the tables show for an opening (or one of its lines), so every number on the report agrees. */
function openingWin(color: Color | undefined, name: string, fallback: number): number {
  const by = report?.openings.byColor;
  if (!by) return fallback;
  for (const c of (color ? [color] : ['white', 'black']) as Color[]) for (const o of by[c].openings) {
    if (o.name === name) return o.winPct;
    const v = o.variations.find(x => x.name === name);
    if (v) return v.winPct;
  }
  return fallback;
}

/**
 * The diagnosis in a few lines above the report (the owner's sections stay below, in their order): what costs you
 * in the opening, and where you do well. Each line jumps to its section.
 */
/** A new report starts with its story (once): who you are, your mistake, what it costs, the fix, then try it. */
let storyPending = false;
function showStory(r: CoachReport) {
  const T = t(), leak = r.openingLeaks[0];
  if (!leak) return;
  const d = r.drills[leak.drillId];
  if (!d) return;
  const bookUci = (() => { try { return new Chess(d.fen).move(leak.bookMove).lan; } catch { return ''; } })();
  const cards = [
    // no "who you are" card: the wait screen already showed what you play, the story starts with the mistake
    { k: 'mistake', h: T.stMistakeTitle, body: [T.stMistake(openingName(leak.family), leak.color === 'white', leak.moveNumber, leak.played, leak.count)], board: 'played' },
    { k: 'cost', h: T.stCostTitle, big: leak.count > 1 ? `${leak.lost}/${leak.count}` : `${Math.max(1, Math.round(leak.avgLoss))}%`, body: [leak.count > 1 ? T.stCostLost(leak.lost, leak.count) : '', T.stCostDrop(Math.max(1, Math.round(leak.avgLoss)))].filter(Boolean), board: '' },
    { k: 'fix', h: T.stFixTitle, body: [T.stFix(leak.bookMove)], board: 'best' },
    { k: 'go', h: T.stGoTitle, body: [T.stGo], board: '' },
  ];
  let i = 0;
  const el = document.createElement('div');
  el.className = 'story'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  root.appendChild(el);
  const close = () => { el.remove(); };
  const draw = () => {
    const c = cards[i];
    el.innerHTML = `<div class="st-dots">${cards.map((_, j) => `<i class="${j <= i ? 'on' : ''}"></i>`).join('')}</div>
      <button class="st-skip ghost-btn" data-st="skip">${esc(T.stSkip)}</button>
      <section class="st-card st-${c.k}">
        <h2>${esc(c.h)}</h2>
        ${'big' in c && c.big ? `<p class="st-big">${ltr(c.big)}</p>` : ''}
        ${c.board ? '<div class="st-board" id="st-board"></div>' : ''}
        ${c.body.map(b => `<p>${rich(b)}</p>`).join('')}
      </section>
      <div class="st-btns">${i < cards.length - 1
        ? `<button class="primary" data-st="next">${esc(T.stNext)}</button>`
        : `<button class="primary" data-st="try">${esc(T.stTry)}</button><button class="ghost-btn" data-st="report">${esc(T.stReport)}</button>`}</div>`;
    if (c.board) {
      const b = new Board(el.querySelector<HTMLElement>('#st-board')!, { orientation: leak.color, label: c.h });
      b.setFen(d.fen);
      b.setArrows(c.board === 'played' || !bookUci ? [{ from: d.playedUci.slice(0, 2), to: d.playedUci.slice(2, 4), color: 'played' }] : [{ from: bookUci.slice(0, 2), to: bookUci.slice(2, 4), color: 'best' }]);
      boards.push(b);
    }
    el.querySelector<HTMLElement>('[data-st="skip"]')!.onclick = close;
    el.querySelector<HTMLElement>('[data-st="next"]')?.addEventListener('click', () => { i++; draw(); });
    el.querySelector<HTMLElement>('[data-st="report"]')?.addEventListener('click', close);
    el.querySelector<HTMLElement>('[data-st="try"]')?.addEventListener('click', () => { close(); root.querySelector<HTMLElement>('[data-leak="0"]')?.click(); });
  };
  draw();
}

/** A line's name kept short for the summary: the last, most precise part, without "Variation" or "Line"
 * ("Giuoco Piano, Italian Four Knights Variation" → "Italian Four Knights"). */
function shortLine(v: string): string {
  const last = v.split(/[,:]\s*/).map(x => x.trim()).filter(Boolean).pop() ?? '';
  const short = last.replace(/\s+(Variation|Line)$/i, '').trim();
  return getLang() === 'ar' ? AR_LINES[short] ?? short : short;
}
/** Arabic names of the lines players at 900-1600 meet most (a name with no entry stays in English). */
const AR_LINES: Record<string, string> = {
  Advance: 'خط التقدم', Exchange: 'خط التبادل', Classical: 'الخط الكلاسيكي', Main: 'الخط الرئيسي', 'Two Knights': 'خط الحصانين',
  'Italian Four Knights': 'الأحصنة الأربعة الإيطالي', 'Four Knights': 'الأحصنة الأربعة', 'Fried Liver Attack': 'هجوم الكبدة المقلية',
  'Traxler Counterattack': 'هجوم تراكسلر المضاد', 'Knight Attack': 'هجوم الحصان', 'Evans Gambit': 'جامبيت إيفانز', 'Giuoco Pianissimo': 'جوكو بيانيسيمو',
  'Giuoco Piano': 'جوكو بيانو', 'Panov Attack': 'هجوم بانوف', 'Panov-Botvinnik Attack': 'هجوم بانوف بوتفينيك', 'Two Knights Attack': 'هجوم الحصانين',
  'Ulysses Gambit': 'جامبيت يوليسيس', 'Fantasy': 'خط الفانتازيا', 'Tartakower': 'خط تارتاكوفر', 'Karpov': 'خط كاربوف', 'Bronstein-Larsen': 'خط برونشتاين لارسن',
  'Accelerated London System': 'لندن المبكر', 'London System': 'نظام لندن', 'Jobava London System': 'لندن جوبافا', 'Accelerated Dragon': 'التنين المبكر',
  Dragon: 'خط التنين', Najdorf: 'خط نايدورف', Alapin: 'خط ألابين', 'Closed': 'الخط المغلق', 'Open': 'الخط المفتوح', 'Smith-Morra Gambit': 'جامبيت سميث مورا',
  'Grand Prix Attack': 'هجوم الجراند بري', Rossolimo: 'خط روسوليمو', 'Morphy Defense': 'دفاع مورفي', 'Berlin Defense': 'الدفاع البرليني',
  'Scotch Gambit': 'الجامبيت الاسكتلندي', 'Mieses': 'خط ميسيس', 'Winawer': 'خط فيناور', Tarrasch: 'خط تاراش', Rubinstein: 'خط روبنشتاين',
  'Mainline': 'الخط الرئيسي', 'Modern': 'الخط الحديث', 'Old Main Line': 'الخط الرئيسي القديم', 'Hennig-Schara Gambit': 'جامبيت هينيج شارا',
  'Albin Countergambit': 'جامبيت ألبين المضاد', 'Slav Defense': 'الدفاع السلافي', 'Baltic Defense': 'دفاع البلطيق', 'Marshall Defense': 'دفاع مارشال',
  'Chigorin Defense': 'دفاع تشيجورين', 'Stonewall Attack': 'هجوم الجدار الحجري', 'Stonewall': 'الجدار الحجري', 'Wing Gambit': 'جامبيت الجناح',
  'Blackmar-Diemer Gambit': 'جامبيت بلاكمار ديمر', 'Steinitz Defense': 'دفاع شتاينتز', 'Philidor Defense': 'دفاع فيليدور', 'Hungarian Defense': 'الدفاع المجري',
  'Lolli Attack': 'هجوم لولي', 'Max Lange Attack': 'هجوم ماكس لانج', 'Scandinavian Defense': 'الدفاع الإسكندنافي', 'Modern Variation': 'الخط الحديث',
  'Caro-Kann Defense': 'دفاع كارو كان', 'Hillbilly Attack': 'هجوم هيلبيلي', 'Breyer': 'خط براير', 'Rousseau Gambit': 'جامبيت روسو',
};

function summaryHtml(r: CoachReport, leaks: CoachReport['openingLeaks']): string {
  // short on purpose (half a screen): the good news first, then one row per opening. An opening with several lines
  // that cost you says so in one row, each line a button that opens it to study. No move numbers or notation:
  // without a board they mean nothing (the sections below show the moves).
  const T = t();
  const lineOf = (l: CoachReport['openingLeaks'][number]) => {
    // the line by its name (Ulysses Gambit), or, with no name of its own, by the move that starts it (2.f4 line)
    const tag = classify(l.prefix);
    if (!tag) return '';
    const at = tag.variation ? tag.ply - 1 : Math.min(l.prefix.length - 1, tag.ply);
    const san = l.prefix[at];
    if (!san) return tag.variation;
    const num = `${Math.floor(at / 2) + 1}.${at % 2 ? '..' : ''}${san}`;
    void num;
    // no move text under it (without a board it means nothing): the name, or "a rare line" when it has none
    return shortLine(tag.variation) || T.sumRareLine;
  };
  // one entry per opening, one per line inside it (two mistakes in the same line are one line to study)
  const groups = new Map<string, { l: CoachReport['openingLeaks'][number]; line: string }[]>();
  for (const l of leaks.slice(0, 5)) {
    const k = `${l.color}|${l.family}`, line = lineOf(l), g = groups.get(k) ?? [];
    if (!g.some(x => x.line === line)) g.push({ l, line });
    groups.set(k, g);
  }
  const row = (ls: { l: CoachReport['openingLeaks'][number]; line: string }[]) => {
    const f = ls[0].l, games_ = ls.reduce((n, x) => n + x.l.count, 0), lost = ls.reduce((n, x) => n + x.l.lost, 0);
    const lines = ls.map(x => {
      const [name, hint = ''] = x.line.split('\u0000');
      return `<button class="line-chip" data-leak="${r.openingLeaks.indexOf(x.l)}"><span class="lc-t"><bdi>${esc(name || T.sumStudy)}</bdi>${hint ? `<small>${rich(hint)}</small>` : ''}</span><span class="lc-go">${esc(T.sumFixGame)} <span aria-hidden="true">‹</span></span></button>`;
    }).join('');
    return `<li class="sum-row">
      <p class="sum-name"><b>${nm(f.family)}</b> <span>${esc(f.color === 'white' ? T.asWhite : T.asBlack)}</span></p>
      <p class="small">${esc(ls.length > 1 ? T.sumManyLines(ls.length) : T.sumOneLine)}${games_ > 1 && lost ? ` ${esc(T.sumLostOf(lost, games_))}` : ''}</p>
      <div class="sum-lines">${lines}</div>
      </li>`;
  };
  const gs = [...groups.values()];
  const shown = gs.slice(0, 2).map(row), rest = gs.slice(2).map(row);
  const all = (['white', 'black'] as Color[]).flatMap(c => r.openings.byColor[c].openings.filter(o => o.games >= 3));
  const worst = [...all].sort((a, b) => a.winPct - b.winPct)[0], best = [...all].sort((a, b) => b.winPct - a.winPct)[0];
  if (worst && worst.winPct < 50 && !gs.some(g => g[0].l.family === worst.name && g[0].l.color === worst.color)) {
    const mi = r.mainOpenings.findIndex(o => o.family === worst.name && o.color === worst.color);
    const lib = LIBRARY.find(o => o.name === worst.name);
    const lost = games.find(g => g.userColor === worst.color && g.outcome === 'loss' && (r.gameStats[g.id]?.opening || classify(g.moves)?.family) === worst.name);
    const attr = mi >= 0 ? `data-lines="${mi}"` : lib ? `data-open="${lib.id}"` : '';
    const it = `<li class="sum-row"><p class="sum-name"><b>${nm(worst.name)}</b> <span>${esc(worst.color === 'white' ? T.asWhite : T.asBlack)}</span></p>
      <p class="small">${esc(T.sumWorstWhy(Math.round(worst.winPct), worst.games))}</p>
      ${attr ? `<div class="sum-lines"><button class="line-chip" ${attr}><span class="lc-t"><bdi>${esc(T.sumStudyOpening)}</bdi></span><span class="lc-go">${esc(T.sumStudyShort)} <span aria-hidden="true">‹</span></span></button></div>` : ''}
      ${lost ? `<button class="ex-link" data-game="${esc(lost.id)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z M9 9l6 3-6 3z"/></svg>${esc(T.sumExample)}</button>` : ''}</li>`;
    (shown.length < 2 ? shown : rest).push(it);
  }
  if (!shown.length) return '';
  const good = best && best.winPct >= 50 ? `<p class="sum-good">${esc(T.sumBest(openingName(best.name), best.color === 'white', best.winPct))}</p>` : '';
  return `<section class="summary">${good}<h2>${esc(T.sumTitle(shown.length))}</h2><ol class="sum-list">${shown.join('')}</ol>
    ${rest.length ? `<ol class="sum-list sum-rest" hidden>${rest.join('')}</ol><button class="sum-toggle" data-more="${esc(T.sumMore(rest.length))}" data-less="${esc(T.sumLess)}" aria-expanded="false">${esc(T.sumMore(rest.length))}<span aria-hidden="true">⌄</span></button>` : ''}</section>`;
}

function renderReport() {
  const T = t(), r = report!;
  const lang = getLang() as Lang;
  const delta = prevBlunder !== null ? Math.round((r.blunder.pctGames - prevBlunder) * 10) / 10 : null;
  // a day with nothing left to do still counts for the streak
  const credited = creditDay(queue, r);
  const planned = ensurePlan(r, credited);
  if (planned !== queue) { queue = planned; void save(queueKey(), queue); }
  const todays = todaysDrills(r, queue);
  const leak = r.openingLeaks[0];
  // each mistake once on the report: the first section that shows it keeps it (same drill, or same move in the same opening)
  const seen = new Set<string>();
  const mark = (id?: string) => {
    const d = id ? r.drills[id] : undefined;
    if (!d) return true;
    const keys = [id!, `${d.opening}|${d.moveNumber}|${d.played}|${d.color}`];
    if (keys.some(k => seen.has(k))) return false;
    keys.forEach(k => seen.add(k));
    return true;
  };
  if (leak) mark(leak.drillId);
  const leaks = r.openingLeaks.filter((l, i) => i === 0 || (i < 4 && mark(l.drillId)));
  const showHero = !!r.hero && mark(r.hero.drillId);
  const hero = showHero && r.hero ? r.drills[r.hero.drillId] : null;
  const top3 = r.top3.filter(it => !it.drillId || mark(it.drillId));
  const weakLines = r.weakLines.map(w => (w.deviation && !mark(w.deviation.drillId) ? { ...w, deviation: undefined } : w));
  const later = r.later.filter(l => mark(l.drillId));
  const tactics = `
    ${hero && r.hero ? `
    <section class="hero ${leak ? 'secondary' : ''}">
      <h2>${esc(leak ? T.tacticTitle : T.heroTitle)}</h2>
      <p class="opening-name">${nm(hero.opening)}</p>
      <div class="hero-board" id="hero-board"></div>
      <p class="hero-line">${rich(T.heroBody(r.hero.count, r.hero.lost, r.hero.san, r.hero.moveNumber))}</p>
      <p class="better">${esc(T.better(hero.bestSan))}</p>
      <ul class="why">${[...hero.facts.map(f => factText(lang, f)), lineText(lang, hero.lineSan.slice(0, 6))].map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <button class="primary" data-drill="${esc(hero.id)}">${esc(T.trainIt)}</button>
      <div class="chips">${chip(T.whyNotMine(hero.played), 'why', `data-why="${esc(hero.id)}"`, 'warn')}${chip(T.tryMove, 'try', `data-try="${esc(hero.id)}"`)}</div>
    </section>` : leak ? '' : `<p class="notice">${esc(T.noLeaks)}</p>`}
    ${top3.length ? `
    <section class="block top3">
      <h3>${esc(leak ? T.otherMistakes : T.top3)}</h3>
      <ol>${top3.map(it => `<li><p>${esc(topItemText(it))}</p>${it.drillId ? `<div class="chips">${chip(T.trainIt, 'train', `data-drill="${esc(it.drillId)}"`)}</div>` : ''}</li>`).join('')}</ol>
    </section>` : ''}`;
  root.innerHTML = `
  ${topbar(esc(T.appName), false, gear())}
  <main class="report">
    <section class="who">
      <p class="player">${ltr(r.username)} <span>${ltr(r.site === 'chesscom' ? 'Chess.com' : 'Lichess')}</span></p>
      <p class="meta">${esc(T.quickCheck)}. ${esc(T.gamesChecked(r.gameCount))}</p>
      <div class="row-btns"><button class="ghost-btn" data-act="rerun">${esc(T.reanalyze)}</button><button class="ghost-btn" data-act="change">${esc(T.changeUser)}</button></div>
    </section>
    ${r.gameCount < 5 ? `<p class="notice">${esc(T.smallReport)}</p>` : ''}
    ${summaryHtml(r, leaks)}
    ${leak ? `
    <section class="hero" id="s-leak">
      <h2>${esc(T.leakTitle(leak.count))}</h2>
      <p class="hero-line">${esc(T.leakIntro(openingName(leak.family), leak.color === 'white', leak.familyGames, leak.avgLoss, leak.count))}</p>
      <div class="hero-board" id="leak-board"></div>
      <p class="arrow-key small"><span class="k-played"></span>${esc(T.keyPlayed)}<span class="k-best"></span>${esc(T.keyBest)}</p>
      <p class="hero-line">${rich(T.leakBody(leak.moveNumber, leak.played, leak.count, leak.lost, leak.inBook))}</p>
      <p class="better">${esc(T.leakBook(leak.bookMove, leak.inBook))}</p>
      ${leak.slip ? `<p class="sub">${esc(T.leakSlip(leak.slip.moveNumber, leak.slip.played, leak.slip.best))}</p>` : ''}
      <button class="primary" data-leak="0">${esc(T.practiseOpening)}</button>
      <div class="chips">${chip(T.whyNotMine(leak.played), 'why', `data-why="${esc(leak.drillId)}"`, 'warn')}${chip(T.trainPosition, 'train', `data-drill="${esc(leak.drillId)}"`)}</div>
    </section>
` : ''}
    ${leak ? '' : tactics}
    ${drillsTodayHtml(todays)}
    ${openingTable('white')}
    ${openingTable('black')}
    ${leak ? `
${leaks.length > 1 ? `<section class="block weak" id="s-more">
      <h3>${esc(T.moreLeaks)}</h3>
      <ul>${leaks.slice(1).map(l => [l, r.openingLeaks.indexOf(l)] as const).map(([l, i]) => `<li><p class="wl">${esc(T.leakShort(openingName(l.family), l.moveNumber, l.played, l.bookMove, l.count, l.inBook))}</p>
        <div class="chips">${chip(T.practiseOpening, 'train', `data-leak="${i}"`)}${chip(T.whyNotMine(l.played), 'why', `data-why="${esc(l.drillId)}"`, 'warn')}</div></li>`).join('')}</ul>
    </section>` : ''}` : ''}
    <section class="block punish-block" id="punish-mine" hidden></section>
    ${r.mainOpenings.length ? `
    <section class="block lines-block">
      <h3>${esc(T.linesTitle)}</h3>
      <p class="sub">${esc(T.linesSub)}</p>
      <details class="tbl"><summary>${esc(T.showLines(r.mainOpenings.length))}</summary>
      <ul class="cards">${r.mainOpenings.map((o, i) => `<li class="card">
        <div><b>${nm(o.family, o.theirs)}</b><small>${esc(o.color === 'white' ? T.asWhite : T.asBlack)} · ${esc(T.openingCard(o.games, openingWin(o.color, o.family, o.scorePct)))}</small></div>
        ${chip(T.topLinesBtn, 'lines', `data-lines="${i}"`)}</li>`).join('')}</ul></details>
    </section>` : ''}
    <details class="more-details" ${leak || hero ? "" : "open"}>
    <summary><span class="md-text">${esc(T.moreDetails)}<small>${esc(T.moreDetailsSub)}</small></span></summary>
    ${leak ? tactics : ''}
    <section class="block blunder">
      <h3>${esc(T.blunderTitle)}</h3>
      <p class="big">${ltr(r.blunder.pctGames + '%')}</p>
      <p>${esc(T.blunderGames(r.blunder.pctGames))}. ${esc(T.blunderPer100(r.blunder.per100))}.</p>
      ${delta !== null ? `<p class="delta ${delta <= 0 ? 'good' : 'bad'}">${esc(T.vsLast(delta))}</p>` : ''}
    </section>
    ${weakLines.length ? `
    <section class="block weak">
      <h3>${esc(T.weakLines)}</h3>
      <ul>${weakLines.map(w => `<li><p class="wl">${esc(T.weakLine({ ...w, scorePct: openingWin(w.color, w.name, w.scorePct), name: openingName(w.name) }))}</p>${w.deviation ? `<p class="dev">${rich(T.deviation(w.deviation.moveNumber, w.deviation.san, w.deviation.bestSan, w.deviation.count))}</p><div class="chips">${chip(T.trainIt, 'train', `data-drill="${esc(w.deviation.drillId)}"`)}</div>` : ''}</li>`).join('')}</ul>
    </section>` : ''}
    ${later.length ? `
    <section class="block later">
      <h3>${esc(T.laterTitle)}</h3>
      <p class="sub">${esc(T.laterSub)}</p>
      <ul>${later.map(l => `<li><p><b>${nm(l.opening)}</b><br>${rich(T.laterItem(l.moveNumber, l.san, l.bestSan))}</p><div class="chips">${chip(T.trainIt, 'train', `data-drill="${esc(l.drillId)}"`)}${chip(T.whyNotMine(l.san), 'why', `data-why="${esc(l.drillId)}"`, 'warn')}</div></li>`).join('')}</ul>
    </section>` : ''}
    </details>
    <p class="fine">${esc(T.notAffiliated)}</p>
  </main>`;
  bindCommon();
  if (leak) {
    const d = r.drills[leak.drillId];
    const b = new Board($('#leak-board')!, { orientation: leak.color, label: T.leakTitle(leak.count) });
    b.setFen(d.fen);
    const bookUci = (() => { try { return new Chess(d.fen).move(leak.bookMove).lan; } catch { return ''; } })();
    const arrows: Arrow[] = [{ from: d.playedUci.slice(0, 2), to: d.playedUci.slice(2, 4), color: 'played' }];
    if (bookUci) arrows.push({ from: bookUci.slice(0, 2), to: bookUci.slice(2, 4), color: 'best' });
    b.setArrows(arrows);
    boards.push(b);
  }
  root.querySelectorAll<HTMLElement>('[data-leak]').forEach(b => (b.onclick = async () => {
    if (b.dataset.busy) return;
    const l = r.openingLeaks[Number(b.dataset.leak)];
    // the line is checked once by the deep engine and ends before the first move that is not excellent
    b.dataset.busy = '1';
    const label = b.innerHTML, my = epoch;
    const { line, notes } = await verifiedLine(l, (done, total) => { if (my === epoch) b.innerHTML = `<span>${esc(T.lineChecking(done, total))}</span>`; });
    delete b.dataset.busy;
    if (my !== epoch) return;
    b.innerHTML = label;
    // watch the clean line first (with what you played in your game), then play it all from move 1
    lineSel = { lines: [line], tasks: [{ line: 0, mode: 'watch', start: 0, kind: 'watch' }, { line: 0, mode: 'practice', start: 0, kind: 'full' }], idx: 0, name: l.family, color: l.color, notes, game: leakGame(l, notes) };
    go('line');
  }));
  if (hero) {
    const b = new Board($('#hero-board')!, { orientation: hero.color, label: T.heroTitle });
    b.setFen(hero.fen);
    const arrows: Arrow[] = [{ from: hero.playedUci.slice(0, 2), to: hero.playedUci.slice(2, 4), color: 'played' }];
    if (hero.line[0]) arrows.push({ from: hero.line[0].slice(0, 2), to: hero.line[0].slice(2, 4), color: 'best' });
    b.setArrows(arrows);
    boards.push(b);
  }
  fillPunishMine($('#punish-mine')!);
  if (storyPending) { storyPending = false; showStory(r); }
  $('.sum-toggle')?.addEventListener('click', e => {
    const b = e.currentTarget as HTMLElement, list = $('.sum-rest')!, open = list.hidden;
    list.hidden = !open; b.setAttribute('aria-expanded', String(open));
    b.firstChild!.textContent = open ? b.dataset.less! : b.dataset.more!;
  });
  root.querySelectorAll<HTMLElement>('.summary [data-open]').forEach(b => (b.onclick = () => { libOpening = LIBRARY.find(o => o.id === b.dataset.open)!; go('opening'); }));
  root.querySelectorAll<HTMLElement>('[data-drill]').forEach(b => (b.onclick = () => openDrills([b.dataset.drill!])));
  root.querySelectorAll<HTMLElement>('[data-why]').forEach(b => (b.onclick = () => { const d = r.drills[b.dataset.why!]; openExplore(d.fen, d.color, d.playedUci); }));
  root.querySelectorAll<HTMLElement>('[data-try]').forEach(b => (b.onclick = () => { const d = r.drills[b.dataset.try!]; openExplore(d.fen, d.color); }));
  root.querySelectorAll<HTMLElement>('[data-lines]').forEach(b => (b.onclick = () => openLines(r.mainOpenings[Number(b.dataset.lines)])));
  root.querySelectorAll<HTMLElement>('[data-game]').forEach(b => (b.onclick = () => void openReview(b.dataset.game!, Number(b.dataset.ply ?? 0))));
  $('[data-act="drills"]')?.addEventListener('click', () => openDrills(todays, true));
  on('[data-act="mistakes"]', () => go('mistakes'));
  on('[data-act="games"]', () => go('games'));
  on('[data-act="rerun"]', () => gatedRun());
  on('[data-act="change"]', () => go('onboard'));
}

// ---------- drills: today's set, the streak and the list of the player's mistakes ----------
/** Whole days from today to t (0 = today or earlier). */
const daysUntil = (t: number) => Math.max(0, Math.round((t - new Date(new Date().setHours(0, 0, 0, 0)).getTime()) / 86_400_000));
const FLAME = '<svg class="flame" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c1 4 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2-4.5.2 1.6.9 2.6 2 3 0-3 .5-5.8 1-8.5z"/></svg>';

function streakHtml() {
  const T = t(), n = currentStreak(queue), today = queue.streak.day === dayOf(Date.now());
  return `<div class="streak ${n ? 'on' : ''}">${FLAME}<div><p class="streak-n">${esc(n ? T.streakDays(n) : T.streakNone)}</p>
    <p class="sub">${esc(today ? T.streakToday : n ? T.streakKeep : T.streakStart)}</p>${queue.streak.best > n ? `<p class="sub">${esc(T.streakBest(queue.streak.best))}</p>` : ''}</div></div>`;
}

function drillsTodayHtml(todays: string[]) {
  const T = t(), p = progressOf(report, queue), dp = dayProgress(report, queue);
  if (!todays.length) {
    // nothing left today: one line, not the whole card (the streak and the list stay one tap away)
    const n = currentStreak(queue);
    const line = dp.played || n ? T.doneTodayLine(Math.max(1, n)) : p.items.length ? T.noDrills : T.noDrillsYet;
    return `<section class="block drills-today compact"><h3>${esc(T.drillsToday)}</h3>
      <p class="done-line">${dp.played || n ? FLAME : ''}<span>${esc(line)}</span></p>
      <div class="chips">${chip(T.myMistakes, 'list', 'data-act="mistakes"')}</div></section>`;
  }
  return `<section class="block drills-today">
      <h3>${esc(T.drillsToday)}</h3>
      ${streakHtml()}
      ${todays.length && dp.played ? `<p class="sub drills-part">${esc(T.dayPartial(dp.played, dp.total))}</p>` : ''}
      ${todays.length ? `<p class="sub drills-left">${esc(T.drillsLeft(todays.length))}</p><button class="primary" data-act="drills">${esc(T.startDrills)}</button>` : `<p class="sub">${esc(T.noDrills)}</p>`}
      ${p.items.length ? `<p class="sub progress-line">${esc(T.progressLine(p.learned, p.learning + p.due, p.fresh))}</p>` : ''}
      <div class="chips">${chip(T.myMistakes, 'list', 'data-act="mistakes"')}</div>
    </section>`;
}

function renderMistakes() {
  const T = t(), p = progressOf(report, queue);
  const todays = todaysDrills(report, queue);
  const groups: [string, typeof p.items][] = [
    // what is left of today's set, new ones included, so the heading's count is the "left today" box's
    [T.stageToday, todays.map(id => p.items.find(i => i.id === id) ?? { id, drill: drillById(report, queue, id)!, stage: 'due' as const, box: 0, due: 0, last: 'new' as never })],
    [T.stageLearning, p.items.filter(i => i.stage === 'learning')],
    [T.stageLearned, p.items.filter(i => i.stage === 'learned')],
  ];
  const item = (i: typeof p.items[number]) => `<li class="mistake">
      <p><b>${nm(i.drill.opening)}</b></p>
      <p>${rich(T.mistakeItem(i.drill.moveNumber, i.drill.played, i.drill.bestSan))}</p>
      <p class="sub">${esc(i.stage === 'due' ? (i.last === ('new' as never) ? T.newToday : i.last === 'miss' ? T.lastMissed : T.dueNow) : T.comesBack(daysUntil(i.due)))} ${boxDots(i.box)}</p>
      <div class="chips">${chip(T.trainIt, 'train', `data-drill="${esc(i.id)}"`)}</div>
    </li>`;
  root.innerHTML = `
  ${topbar(esc(T.myMistakes), true)}
  <main class="mistakes">
    ${streakHtml()}
    <div class="stats">
      <div><b>${ltr(todays.length)}</b><span>${esc(T.stageToday)}</span></div>
      <div><b>${ltr(p.learning)}</b><span>${esc(T.stageLearning)}</span></div>
      <div><b>${ltr(p.learned)}</b><span>${esc(T.stageLearned)}</span></div>
      <div><b>${ltr(p.fresh)}</b><span>${esc(T.stageNew)}</span></div>
    </div>
    <p class="sub">${esc(T.howItWorks)}</p>
    ${todays.length ? `<button class="primary" data-act="drills">${esc(T.startDrills)} (${ltr(todays.length)})</button>` : ''}
    ${p.items.length ? groups.filter(g => g[1].length).map(([h, list]) => `<section class="block"><h3>${esc(h)} <span class="count">${ltr(list.length)}</span></h3><ul class="mistake-list">${list.map(item).join('')}</ul></section>`).join('')
      : `<p class="notice">${esc(T.noMistakesYet)}</p>`}
  </main>`;
  bindCommon();
  on('[data-act="drills"]', () => openDrills(todays, true));
  root.querySelectorAll<HTMLElement>('[data-drill]').forEach(b => (b.onclick = () => openDrills([b.dataset.drill!])));
}

/** Clean solves in a row, out of the ones needed to learn a drill. */
const boxDots = (box: number) => `<span class="dots" aria-label="${esc(t().boxLabel(Math.min(box, LEARNED_BOX), LEARNED_BOX))}">${Array.from({ length: LEARNED_BOX }, (_, k) => `<i class="${k < box ? 'on' : ''}"></i>`).join('')}</span>`;

// ---------- drills ----------
let drillList: string[] = [];
let drillIdx = 0;
let drillState: DrillState | null = null;
/** the session is today's set (counts for the day, ends with the day's screen) rather than one drill from a chip */
let drillToday = false;
/** Set when the last drill of the day's set was just finished: the back arrow shows the day's screen first. */
let celebrate: (() => void) | null = null;
/** The day's set is all played (from its button or from a chip) and its screen was not shown yet. */
const dayDoneDue = () => !!queue.plan?.played.length && !queue.plan.celebrated && !todaysDrills(report, queue).length;
/** today's set: how many were already played when this session started (for the "3 / 5" counter) */
let drillOffset = 0;
/**
 * Help and wrong tries on a drill left halfway (back arrow, another tab), kept for the day so that starting it again
 * does not wipe them: an answer seen once is not solved "without help".
 */
const drillTaint = new Map<string, { day: string; misses: number; helped: boolean }>();

/** `today`: the day's set (from its start button), not a single drill picked from a list. */
function openDrills(ids: string[], today = false) {
  drillList = ids.filter(id => drillById(report, queue, id)); drillIdx = 0;
  if (!drillList.length) return;
  drillToday = today; celebrate = null;
  drillOffset = today ? dayProgress(report, queue).played : 0;
  drillState = startDrill(drillById(report, queue, drillList[0])!);
  go('drill');
}

function renderDrill() {
  const T = t(), lang = getLang() as Lang;
  const today = dayOf(Date.now());
  // coming back to a drill already finished (from "why not my move?"): its result is shown again, it is not restarted
  const wasDone = drillState!.status === 'solved';
  if (drillState!.status === 'failed') drillState = startDrill(drillState!.drill);
  const s = drillState!;
  let d: Drill = s.drill;
  const taint = drillTaint.get(d.id);
  if (!wasDone && taint?.day === today) s.misses = Math.max(s.misses, taint.misses);
  let hintLevel = 0;
  /** a hint was used at some step (or before, in a try left halfway) */
  let helped = wasDone ? !!s.helped : taint?.day === today && taint.helped;
  let recorded = wasDone;
  let checking = false, swapped = false;
  let lastVerdict = '';
  /** the verdict on the drill's key move (the first one), shown on the result rather than the line's last move */
  let keyVerdict = '';
  const total = drillToday ? dayProgress(report, queue).total : drillList.length;
  const pos = Math.min(total, (drillToday ? drillOffset : 0) + drillIdx + 1);
  root.innerHTML = `
  ${topbar(ltr(`${pos} / ${total}`), true)}
  <main class="drill">
    <p class="opening-name">${nm(d.opening)}</p>
    <div id="drill-board" class="drill-board"></div>
    <div class="drill-msg" aria-live="polite"></div>
  </main>
  <nav class="thumbbar"></nav>`;
  bindCommon();
  const my = epoch;
  const board = new Board($('#drill-board')!, { orientation: d.color, interactive: !wasDone, label: T.drillFind, onMove: uci => void onMove(uci) });
  boards.push(board);
  board.setFen(d.fen);
  for (let i = 0; i < s.step * 2 && d.line[i]; i++) board.play(d.line[i]);
  if (s.step === 0) board.setArrows([{ from: d.playedUci.slice(0, 2), to: d.playedUci.slice(2, 4), color: 'played' }]);
  const msg = $('.drill-msg')!, bar = $('.thumbbar')!;
  const nextLabel = drillIdx + 1 < drillList.length ? T.next : T.done;
  const expected = () => d.line[s.step * 2];
  const remember = () => drillTaint.set(d.id, { day: today, misses: s.misses, helped });

  function showPlaying(extra = '') {
    msg.innerHTML = `
      <p class="prompt">${esc(s.step === 0 ? T.drillFind : T.drillContinue)}</p>
      ${s.step === 0 ? `<p class="sub">${esc(T.drillYouPlayed(d.played))}</p>` : ''}
      ${lastVerdict}${extra}`;
    bar.innerHTML = `
      <button class="ghost-btn" data-act="hint" ${hintLevel >= 2 ? 'disabled' : ''}>${esc(hintLevel === 0 ? T.hint1 : T.hint2)}</button>
      <button class="ghost-btn" data-act="skip">${esc(T.skip)}</button>`;
    on('[data-act="hint"]', () => { hint(hintLevel + 1); helped = true; remember(); showPlaying(`<p class="hint-msg">${esc(hintLevel >= 2 ? T.hint2Done : T.hint1Done)}</p>`); });
    // a skip is not a try: nothing is recorded, the drill stays in today's set for later
    on('[data-act="skip"]', () => { if (s.misses || helped) remember(); next(); });
  }

  function hint(level: number) {
    const exp = expected();
    if (!exp) return;
    hintLevel = Math.max(hintLevel, Math.min(2, level));
    board.setMarks([[exp.slice(0, 2), 'hint']]);
    board.setArrows(hintLevel >= 2 ? [{ from: exp.slice(0, 2), to: exp.slice(2, 4), color: 'best' }] : []);
  }

  function showDone(extraLine = '', verdict = '') {
    const facts = d.facts.filter(f => f.id !== 'F9').map(f => `<li>${esc(factText(lang, f))}</li>`).join('');
    const clean = s.misses === 0 && !helped;
    const res = queue.results[d.id];
    const back = res ? daysUntil(res.due) : 1;
    // a retry the same day is practice: the result of the first try stands
    const practice = !!res && res.firstToday === today && res.at !== s.doneAt;
    msg.innerHTML = `${verdict}<div class="result ${clean ? 'ok' : 'soso'}"><p class="prompt">${esc(clean ? T.drillSolved : T.drillSolvedHelp(s.misses))}</p>
      ${extraLine ? `<p>${esc(extraLine)}</p>` : ''}
      ${facts ? `<ul class="why">${facts}</ul>` : ''}
      <p class="sub">${esc(practice ? T.drillPractice : res?.last === 'ok' ? (res.box >= LEARNED_BOX ? T.drillLearned(back) : T.drillBack(back)) : T.drillFailed)}</p></div>
      <div class="chips">${chip(T.retry, 'retry', 'data-act="retry"')}${chip(T.whyNotMine(d.played), 'why', 'data-act="why"', 'warn')}${chip(T.tryMove, 'try', 'data-act="try"')}</div>`;
    bar.innerHTML = `<button class="primary" data-act="next">${esc(nextLabel)}</button>`;
    on('[data-act="next"]', next);
    on('[data-act="retry"]', () => { drillState = startDrill(d); render(); });
    on('[data-act="why"]', () => openExplore(d.fen, d.color, d.playedUci));
    on('[data-act="try"]', () => openExplore(d.fen, d.color));
  }

  function finish() {
    if (recorded) return;
    recorded = true;
    const before = queue.results[d.id];
    queue = recordResult(queue, d.id, s.misses === 0 && !helped, Date.now(), d, report);
    void save(queueKey(), queue);
    s.helped = helped;
    // the result that counted is this try's only when it was the first of the day
    s.doneAt = queue.results[d.id] !== before ? queue.results[d.id].at : -1;
    drillTaint.delete(d.id);
    // the back arrow on this result also shows the day's screen when this drill finished the set
    celebrate = dayDoneDue() ? dayDone : null;
  }

  function next() {
    // a drill that is gone (the report changed meanwhile) is skipped, never a reason to leave the set
    while (drillIdx + 1 < drillList.length && !drillById(report, queue, drillList[drillIdx + 1])) drillIdx++;
    if (drillIdx + 1 >= drillList.length) {
      // the day's screen once, when the day's own set (started from its button) is all played
      if (dayDoneDue()) dayDone(); else uiBack();
      return;
    }
    drillIdx++; celebrate = null; // the next drill's end shows it (dayDoneDue still holds)
    drillState = startDrill(drillById(report, queue, drillList[drillIdx])!);
    render();
  }

  /** The day's set is finished: say so, with the streak, before going back. */
  function dayDone() {
    celebrate = null;
    queue = { ...queue, plan: { ...queue.plan!, celebrated: true } };
    void save(queueKey(), queue);
    const n = currentStreak(queue), p = dayProgress(report, queue);
    $('.topbar h1') && ($('.topbar h1')!.textContent = '');
    $('main.drill')!.innerHTML = `<section class="day-done">
      <div class="streak on big">${FLAME}</div>
      <h2>${esc(T.dayDoneTitle)}</h2>
      <p class="dd-score">${esc(T.dayDoneScore(p.clean, p.total))}</p>
      <p class="sub">${esc(T.dayDoneStreak(Math.max(1, n)))}</p>
    </section>`;
    bar.innerHTML = `<button class="primary" data-act="dd-back">${esc(T.dayDoneBack)}</button>`;
    on('[data-act="dd-back"]', () => uiBack());
    sound('brilliant');
    navigator.vibrate?.([40, 60, 40]);
  }

  /** Puts the position back after a wrong try, with the arrow and hint it had before. */
  function restore(fen: string) {
    board.setFen(fen);
    board.clearDecor();
    if (s.step === 0) board.setArrows([{ from: d.playedUci.slice(0, 2), to: d.playedUci.slice(2, 4), color: 'played' }]);
    if (hintLevel) hint(hintLevel);
  }

  /** A good move that is not the drill's: praised, taken back, no miss; the drill goes on along its own line. */
  function alsoGood(uci: string, fenBefore: string, san: string, judged: ReviewedMove | null) {
    if (!(board.fen !== fenBefore)) board.play(uci);
    board.locked = true;
    board.setMarks([[uci.slice(2, 4), 'good']]);
    if (judged) board.setBadge({ sq: uci.slice(2, 4), cls: judged.cls, label: CLASS_SYMBOL[judged.cls] });
    showPlaying(`${judged ? verdictHtml(judged.cls, san, judged) : ''}<p class="hint-msg">${rich(T.alsoGoodGoOn(san))}</p>`);
    setTimeout(() => {
      if (my !== epoch || s.status !== 'playing') return;
      restore(fenBefore);
      board.locked = false;
    }, 1400);
  }

  async function onMove(uci: string) {
    if (checking || s.status !== 'playing') return;
    let judged: ReviewedMove | null = null;
    const fenBefore = board.fen;
    const san = uciToSan(fenBefore, uci) ?? uci;
    const exp = expected();
    const offLine = !!exp && uci !== exp;
    if (offLine) {
      // not the engine's line: show the move at once, then ask the engine whether it is just as good
      checking = true;
      board.locked = true;
      board.clearDecor();
      board.play(uci);
      msg.insertAdjacentHTML('beforeend', `<p class="thinking">${esc(T.thinking)}</p>`);
      try { judged = await judgeAt(fenBefore, uci); } catch { judged = null; /* no engine: judge by the line only */ }
      if (my !== epoch) return;
      checking = false;
      msg.querySelector('.thinking')?.remove();
      // the player's own mistake from the game is never "just as good", whatever a quick look says
      // a move the engine calls best or excellent is right: the drill goes on along the engine's line after it
      // (the line keeps its length, so the drill is still several moves)
      if (judged && GOODISH.includes(judged.cls) && !(s.step === 0 && uci === d.playedUci)) {
        const at = s.step * 2;
        const line = [...d.line.slice(0, at), uci, ...judged.punishLine].slice(0, Math.max(d.line.length, at + 1));
        d = { ...d, line };
        s.drill = d;
        if (s.step === 0) swapped = true;
      }
    }
    const res = checkMove(s, uci);
    if (res.alt) { board.clearDecor(); alsoGood(uci, fenBefore, san, null); return; }
    if (res.ok) {
      const cls = judged && judged.cls !== 'book' && !isBookMove(positionKey(fenBefore), san) ? judged.cls : lineCls(fenBefore, san);
      board.play(uci);
      board.clearDecor();
      board.setMarks([[uci.slice(2, 4), 'good']]);
      board.setBadge({ sq: uci.slice(2, 4), cls, label: CLASS_SYMBOL[cls] });
      hintLevel = 0;
      // a real reason for each move (what it does), never a bare "the engine's first choice"
      const key = s.step === 1;
      const why = (key && !swapped ? d.facts.filter(f => f.id !== 'F9').map(f => factText(lang, f))[0] : undefined) ?? ideaText(cls, fenBefore, san) ?? T.drillRightMove;
      const v = verdictHtml(cls, san, undefined, why);
      if (key) keyVerdict = `<p class="sub key-label">${esc(T.drillKeyMove)}</p>${v}`;
      if (res.finished) {
        if (res.reply) board.play(res.reply);
        board.setInteractive(false);
        finish();
        showDone('', keyVerdict || v);
        return;
      }
      lastVerdict = v;
      if (res.reply) {
        board.locked = true;
        setTimeout(() => { if (my !== epoch) return; board.play(res.reply!); board.locked = false; }, 420);
      }
      showPlaying();
      return;
    }
    lastVerdict = '';
    remember();
    navigator.vibrate?.(30);
    // wrong: never a dead end. The move stays on the board for a moment with its mark, then it is taken back.
    // 2nd miss at this move shows the piece, 3rd shows the move (it still has to be played).
    if (!offLine) { board.clearDecor(); board.play(uci); }
    board.locked = true;
    board.setMarks([[uci.slice(2, 4), 'bad']]);
    if (judged) board.setBadge({ sq: uci.slice(2, 4), cls: judged.cls, label: CLASS_SYMBOL[judged.cls] });
    const auto = s.stepMisses >= 2 && hintLevel < (s.stepMisses >= 3 ? 2 : 1);
    if (s.stepMisses >= 2) hintLevel = Math.max(hintLevel, s.stepMisses >= 3 ? 2 : 1);
    const answer = res.answer ? `<p class="hint-msg">${rich(T.playTheAnswer(uciToSan(fenBefore, res.answer) ?? res.answer))}</p>`
      : auto ? `<p class="hint-msg">${esc(T.hint1Done)}</p>` : '';
    showPlaying(`${judged ? verdictHtml(judged.cls, san, judged) : ''}<p class="wrong">${rich(T.wrongTry(san))} ${esc(T.tryAgain)}</p>${answer}`);
    setTimeout(() => {
      if (my !== epoch || s.status !== 'playing') return;
      restore(fenBefore);
      board.locked = false;
    }, 1100);
  }

  if (wasDone) showDone('', '');
  else showPlaying();
}

// ---------- analyse a game (its own tab: anyone can open a game, with or without the openings report) ----------
let tabGames: { site: Site; username: string; list: GameRecord[] } | null = null;
let gamesForm = false;
let gamesNotice = '';
const allGames = () => [...(tabGames?.list ?? []), ...games.filter(g => !tabGames?.list.some(x => x.id === g.id))];

function renderGames() {
  const T = t();
  const list = tabGames?.list ?? games;
  const who = tabGames ? { site: tabGames.site, username: tabGames.username } : report ? { site: report.site, username: report.username } : null;
  const showForm = gamesForm || !list.length;
  const sorted = [...list].sort((a, b) => b.endTime - a.endTime);
  const seg = (name: string, opts: [string, string][], val: string) =>
    `<div class="seg" role="radiogroup">${opts.map(([v, l]) => `<label><input type="radio" name="${name}" value="${v}" ${v === val ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
  root.innerHTML = `
  ${topbar(esc(T.gamesTabTitle), stack.length > 1, gear())}
  <main class="games">
    <p class="sub">${esc(T.gamesTabIntro)}</p>
    ${showForm ? `
    <form id="gf" class="form" autocomplete="off">
      <fieldset><legend>${esc(T.site)}</legend>${seg('site', [['chesscom', 'Chess.com'], ['lichess', 'Lichess']], who?.site ?? profile.site)}</fieldset>
      <label class="field"><span>${esc(T.username)}</span><input name="user" required dir="ltr" spellcheck="false" autocapitalize="none" placeholder="${esc(T.usernamePh)}" value="${esc(gamesForm ? '' : who?.username ?? profile.username)}"></label>
      ${gamesNotice ? `<p class="notice" role="status">${gamesNotice}</p>` : ''}
      <button class="primary" type="submit">${esc(T.showGames)}</button>
    </form>` : `
    <section class="who">
      <p class="player">${ltr(who?.username ?? '')} <span>${ltr(who?.site === 'lichess' ? 'Lichess' : 'Chess.com')}</span></p>
      <div class="row-btns"><button class="ghost-btn" data-act="latest">${esc(T.loadLatest)}</button><button class="ghost-btn" data-act="another">${esc(T.anotherPlayer)}</button></div>
      ${gamesNotice ? `<p class="notice" role="status">${gamesNotice}</p>` : ''}
    </section>
    <ul class="game-list">${sorted.map(gameRow).join('')}</ul>`}
    <p class="fine">${esc(T.freeFirst)}</p>
  </main>`;
  bindCommon();
  const my = epoch;
  const load = async (site: Site, username: string) => {
    gamesNotice = '';
    const main = $('main.games')!;
    main.querySelectorAll('form button, .row-btns button').forEach(b => ((b as HTMLButtonElement).disabled = true));
    main.insertAdjacentHTML('beforeend', `<p class="thinking">${esc(T.loadingGames)}</p>`);
    try {
      const token = await load_token();
      const list = await fetchGames(site, username, { count: 30, timeClass: 'all' }, { get: httpGet(), lichessToken: token ?? undefined });
      if (!list.length) throw new FetchError('network', 'none');
      tabGames = { site, username, list };
      gamesForm = false;
      void save(KEYS.tabGames, tabGames);
    } catch (e) {
      gamesNotice = e instanceof FetchError
        ? (e.code === 'user-not-found' ? esc(T.errUser) : e.code === 'needs-lichess-login' ? esc(T.lichessWhy) : e.code === 'rate-limited' ? esc(T.errRate) : e.message === 'none' ? esc(T.errNone) : esc(T.errNet))
        : esc(T.errNet);
    }
    if (my === epoch) render();
  };
  const f = $('#gf') as HTMLFormElement | null;
  if (f) f.onsubmit = e => {
    e.preventDefault();
    const fd = new FormData(f);
    const username = String(fd.get('user')).trim();
    if (username) void load(fd.get('site') as Site, username);
  };
  on('[data-act="latest"]', () => { if (who) void load(who.site, who.username); });
  on('[data-act="another"]', () => { gamesForm = true; gamesNotice = ''; render(); });
  root.querySelectorAll<HTMLElement>('[data-game]').forEach(b => { b.onclick = () => void openReview(b.dataset.game!); paintJob(b.dataset.game!); });
}
const load_token = () => load<string | null>(KEYS.lichessToken, null);

/** A game analysis: a game already analysed opens at once; a new one goes through the ad gate. */
async function openReview(id: string, ply = 0) {
  // from the summary: opens on the move where it went wrong, not at move 1
  const start = () => { reviewId = id; reviewPly = ply; go('review'); };
  if (reviews.has(id) || jobs.has(id)) { start(); return; }
  await adGate('game', start);
}

/**
 * The one ad of the app (owner's decision): the very first analysis (a game or the openings report) is free;
 * every new one after that asks for a short rewarded ad. An ad blocker gets one pass a day, shared by both.
 * Old reports and games already analysed never need an ad.
 */
async function adGate(kind: 'game' | 'report', start: () => void) {
  const T = t();
  // the website has no ads (yet): no gate there (the dev server keeps it, with a stand-in ad, to try the flow)
  if (!isNative() && !import.meta.env.DEV) { start(); return; }
  if (await freeReviewLeft()) { await useFreeReview(); start(); return; }
  const my = epoch;
  document.querySelector('.ad-gate')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="ad-gate" role="dialog" aria-modal="true" aria-labelledby="ag-t"><div class="ag-box">
    <h2 id="ag-t">${esc(kind === 'game' ? T.adGateTitle : T.adGateTitleReport)}</h2><p>${esc(kind === 'game' ? T.adGateBody : T.adGateBodyReport)}</p><p class="notice" hidden></p>
    <div class="ag-btns"><button class="ghost-btn" data-ag="no">${esc(T.notNow)}</button><button class="primary" data-ag="yes">${esc(T.watchAd)}</button></div></div></div>`);
  const gate = document.querySelector<HTMLElement>('.ad-gate')!;
  const close = () => gate.remove();
  gate.querySelector<HTMLElement>('[data-ag="no"]')!.onclick = close;
  const yes = gate.querySelector<HTMLElement>('[data-ag="yes"]')!;
  yes.onclick = async () => {
    // the ad can take a few seconds: show that something is happening
    const label = yes.textContent;
    yes.textContent = T.adLoading; (yes as HTMLButtonElement).disabled = true;
    const r = await showRewarded(fakeAd);
    yes.textContent = label; (yes as HTMLButtonElement).disabled = false;
    if (my !== epoch) { close(); return; }
    if (r === 'closed') { const n = gate.querySelector<HTMLElement>('.notice')!; n.hidden = false; n.textContent = T.adClosed; return; }
    if (r === 'blocked') {
      // an ad blocker: one game a day still goes through, then a friendly stop (never a dead end: "try again" stays)
      const n = gate.querySelector<HTMLElement>('.notice')!;
      n.hidden = false;
      yes.textContent = T.tryAgainBtn;
      const pass = await blockPassLeft();
      n.textContent = pass ? T.adBlocked : T.adBlockedDone;
      n.insertAdjacentHTML('beforeend', `<small class="ag-dns">${esc(T.adBlockedDns)}</small>`);
      gate.querySelector('[data-ag="pass"]')?.remove();
      if (pass) {
        gate.querySelector('.ag-btns')!.insertAdjacentHTML('afterbegin', `<button class="ghost-btn" data-ag="pass">${esc(T.goOnOnce)}</button>`);
        gate.querySelector<HTMLElement>('[data-ag="pass"]')!.onclick = async () => { await useBlockPass(); close(); start(); };
      }
      return;
    }
    // test builds: say why no ad came (on the owner's phone), then the next tap goes on
    if (r === 'unavailable' && isTestAds && !gate.dataset.told) {
      gate.dataset.told = '1';
      const n = gate.querySelector<HTMLElement>('.notice')!; n.hidden = false; n.textContent = `Test build: no ad. ${lastAdError || 'ads not started'}`;
      return;
    }
    close();
    start();
  };
}

/** Dev server only: a stand-in for the rewarded ad, so the flow can be tried in a browser. */
function fakeAd(): Promise<boolean> {
  const T = t();
  return new Promise(resolve => {
    document.body.insertAdjacentHTML('beforeend', `<div class="fake-ad"><p>${esc(T.fakeAd)}</p><p class="big" id="fa-n">3</p><button class="ghost-btn" id="fa-x">${esc(T.fakeAdSkip)}</button></div>`);
    const el = document.querySelector<HTMLElement>('.fake-ad')!;
    let n = 3;
    const timer = setInterval(() => { n--; el.querySelector('#fa-n')!.textContent = String(n); if (n <= 0) { clearInterval(timer); el.remove(); resolve(true); } }, 1000);
    el.querySelector<HTMLElement>('#fa-x')!.onclick = () => { clearInterval(timer); el.remove(); resolve(false); };
  });
}

// ---------- game review ----------
const reviews = new Map<string, GameReview>();

// ---- game analysis jobs: one per game, shared by every screen, with progress shown wherever the game is ----
interface ReviewJob { done: number; total: number; started: number; p: Promise<GameReview> }
const jobs = new Map<string, ReviewJob>();

function startReviewJob(g: GameRecord): ReviewJob {
  const old = jobs.get(g.id);
  if (old) return old;
  const job: ReviewJob = { done: 0, total: 0, started: Date.now(), p: Promise.resolve(null as never) };
  job.p = (async () => {
    void keepAwake(true);
    try {
    const nodes = await liveNodes();
    await warmPool();
    const res = await reviewGame(g, (f, n, m) => liveEvalNodes(f, n, m), nodes.passA, {
      parallel: await livePoolCount(),
      onProgress: (d, tot) => { job.done = d; job.total = tot; paintJob(g.id); },
    });
    reviews.set(g.id, res);
    saveReviews();
    return res;
    } finally { void keepAwake(false); }
  })();
  job.p.then(() => { jobs.delete(g.id); savePending(); paintJob(g.id); readyToast(g); }, () => { jobs.delete(g.id); savePending(); paintJob(g.id); });
  jobs.set(g.id, job);
  savePending();
  return job;
}

/** Games still being analysed, kept on the phone: if the browser closes the page, they go on at the next start. */
function savePending() { void save(KEYS.pendingReviews, [...jobs.keys()]); }

/** Shows a job's progress on whatever is on screen: the analysis screen, or the game's row in a list. */
function paintJob(id: string) {
  const T = t(), job = jobs.get(id);
  const pct = job && job.total ? Math.round((job.done / job.total) * 100) : 0;
  if (stack[stack.length - 1] === 'review' && reviewId === id && job) {
    const p = $('#rv-p'), bar = $('#rv-bar'), h = $('main.progress h2');
    if (h && job.done > 0) h.textContent = T.reviewing;
    if (p) {
      // time left from the speed so far
      const secs = job.done > 3 ? Math.round(((Date.now() - job.started) / job.done) * (job.total - job.done) / 1000) : null;
      p.innerHTML = `${ltr(`${job.done} / ${job.total || '…'}`)}${secs !== null ? ` · ${esc(T.secondsLeft(secs))}` : ''}`;
    }
    if (bar) bar.style.inlineSize = `${Math.max(4, pct)}%`;
  }
  const row = document.querySelector<HTMLElement>(`.game-row[data-game="${CSS.escape(id)}"] .gr-status`);
  if (row) row.innerHTML = job ? `<span class="busy">${esc(T.analysingPct(pct))}</span>` : reviews.has(id) ? `<span class="ready">${esc(T.analysed)}</span>` : '';
}

/** "Analysis ready" with a button to open it, when the player is somewhere else. */
function readyToast(g: GameRecord) {
  if (stack[stack.length - 1] === 'review' && reviewId === g.id) return;
  const T = t();
  document.querySelector('.toast')?.remove();
  document.body.insertAdjacentHTML('beforeend', `<div class="toast" role="status"><span>${esc(T.analysisReady(oppName(g)))}</span><button class="ghost-btn" data-toast="open">${esc(T.open)}</button><button class="icon-btn" data-toast="x" aria-label="${esc(T.close)}">×</button></div>`);
  const el = document.querySelector<HTMLElement>('.toast')!;
  const timer = setTimeout(() => el.remove(), 12000);
  el.querySelector<HTMLElement>('[data-toast="open"]')!.onclick = () => { clearTimeout(timer); el.remove(); void openReview(g.id); };
  el.querySelector<HTMLElement>('[data-toast="x"]')!.onclick = () => { clearTimeout(timer); el.remove(); };
}
const MAX_SAVED_REVIEWS = 20;
/** Analysed games stay analysed (no new ad, no new wait), the newest 20 of them. */
function saveReviews() {
  const keep = [...reviews.entries()].slice(-MAX_SAVED_REVIEWS);
  void save(KEYS.reviews, Object.fromEntries(keep));
}
let reviewId = '';
let reviewPly = 0;


/**
 * Eval bar: White's share of the bar, and the number. The number sits at the end of the side that is ahead,
 * in that side's contrasting colour, so it is always readable (dark on white, light on dark).
 */
function setEvalBar(whitePct: number, label: string) {
  const bar = $('.evalbar');
  if (!bar) return;
  bar.querySelector<HTMLElement>('i')!.style.blockSize = `${whitePct}%`;
  const span = bar.querySelector<HTMLElement>('span')!;
  span.textContent = label;
  const whiteAhead = whitePct >= 50;
  const flipped = bar.classList.contains('flipped'); // White's end is at the top
  span.classList.toggle('on-white', whiteAhead);
  span.classList.toggle('at-top', whiteAhead === flipped);
}

function evalLabel(cp: number, mate?: number, over?: string): string {
  if (over) return over;
  if (mate !== undefined) return `M${Math.abs(mate)}`;
  const v = cp / 100;
  return `${v > 0 ? '+' : ''}${v.toFixed(1)}`;
}

function renderReview() {
  const T = t();
  const g = allGames().find(x => x.id === reviewId);
  if (!g) { uiBack(); return; }
  const title = `${esc(T.vs(oppName(g)))}`;
  const rv = reviews.get(g.id);
  if (!rv) {
    root.innerHTML = `${topbar(title, true)}
    <main class="progress" aria-live="polite"><h2>${esc(T.needEngine)}</h2><p class="sub" id="rv-p"></p>
    <div class="bar"><i id="rv-bar" style="inline-size:4%"></i></div></main>`;
    bindCommon();
    // the analysis runs as a job of its own: leaving this screen does not stop it, coming back shows where it is
    const my = epoch;
    const job = startReviewJob(g);
    $('main.progress')!.insertAdjacentHTML('beforeend', `<p class="fine">${esc(T.reviewBackground)}</p>`);
    paintJob(g.id);
    job.p.then(() => { if (my === epoch) render(); }, () => { if (my === epoch) $('h2')!.textContent = T.engineFail; });
    return;
  }

  const userIsWhite = g.userColor === 'white';
  // the user's own mistakes: shown as chips that jump to them
  const keyMoves = rv.moves.filter(m => m.color === g.userColor && (m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'miss')).slice(0, 8);
  root.innerHTML = `
  ${topbar(title, true)}
  <main class="review">
    <div class="rv-sticky">
      <div class="board-wrap"><div class="evalbar" aria-hidden="true"><i></i><span></span></div><div id="rv-board"></div></div>
      <nav class="stepper" aria-label="moves" dir="ltr">
        <button class="icon-btn" data-step="first" aria-label="${esc(T.first)}"><svg viewBox="0 0 24 24"><path d="M6 5v14M18 5l-8 7 8 7"/></svg></button>
        <button class="icon-btn" data-step="prev" aria-label="${esc(T.prev)}"><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button>
        <span class="ply"></span>
        <button class="icon-btn" data-step="next" aria-label="${esc(T.nextMove)}"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
        <button class="icon-btn" data-step="last" aria-label="${esc(T.last)}"><svg viewBox="0 0 24 24"><path d="M18 5v14M6 5l8 7-8 7"/></svg></button>
      </nav>
      <div class="movestrip" dir="ltr">${rv.moves.map(m => `${m.color === 'white' ? `<span class="n">${m.moveNumber}.</span>` : ''}<button class="mv cls-t-${m.cls}" data-ply="${m.ply}">${esc(m.san)}${BAD.includes(m.cls) || m.cls === 'brilliant' || m.cls === 'great' ? `<sup>${esc(CLASS_SYMBOL[m.cls])}</sup>` : ''}</button>`).join('')}</div>
    </div>
    ${keyMoves.length ? `<div class="key-moves"><span class="small">${esc(T.keyMoments)}</span>${keyMoves.map(m => `<button class="chip warn" data-ply="${m.ply}"><bdi dir="ltr">${esc(`${m.moveNumber}${m.color === 'white' ? '.' : '...'}${m.san}${CLASS_SYMBOL[m.cls]}`)}</bdi></button>`).join('')}</div>` : ''}
    <div id="rv-card"></div>
    <section class="block summary">
      <table class="sum"><thead><tr><th></th><th>${esc(userIsWhite ? `${T.white} (${T.you})` : T.white)}</th><th>${esc(!userIsWhite ? `${T.black} (${T.you})` : T.black)}</th></tr></thead>
      <tbody><tr class="acc"><th>${esc(T.accuracy)}</th><td>${ltr(rv.accuracy.white)}</td><td>${ltr(rv.accuracy.black)}</td></tr>
      ${REVIEW_CLASSES.map(c => `<tr><th>${clsBadge(c)} ${esc(T.cls[c])}</th><td>${ltr(rv.counts.white[c] ?? 0)}</td><td>${ltr(rv.counts.black[c] ?? 0)}</td></tr>`).join('')}</tbody></table>
    </section>
  </main>`;
  bindCommon();
  $('.evalbar')!.classList.toggle('flipped', g.userColor === 'black');
  let trying: { fen: string; history: string[] } | null = null;
  const board = new Board($('#rv-board')!, { orientation: g.userColor, label: title, onMove: uci => void tryHere(uci) });
  boards.push(board);
  let lineCtl: { stop(): void } | null = null;

  // try your own move right here, on the review board: the place in the game is kept
  const startTry = (fen: string, history = [fen]) => {
    lineCtl?.stop(); lineCtl = null;
    trying = { fen: history[0], history };
    board.setFen(history[history.length - 1]);
    board.clearDecor();
    board.setInteractive(true);
    $('#rv-card')!.innerHTML = `<p class="prompt">${esc(T.tryOnBoard)}</p><div class="chips">${chip(T.backToGame, 'retry', 'data-act="back-game"')}</div>`;
    on('[data-act="back-game"]', show);
  };
  async function tryHere(uci: string) {
    if (!trying) return;
    const fen = trying.history[trying.history.length - 1];
    const mine = trying;
    lineCtl?.stop(); lineCtl = null;
    board.setFen(fen); board.clearDecor(); board.play(uci);
    board.locked = true;
    $('#rv-card')!.innerHTML = `<p class="thinking">${esc(T.thinking)}</p>`;
    let m: ReviewedMove | null = null;
    try { m = await judgeAt(fen, uci); } catch { m = null; }
    if (trying !== mine || !$('#rv-card')) return;
    board.locked = false;
    if (!m) { $('#rv-card')!.innerHTML = `<p class="notice">${esc(T.engineFail)}</p><div class="chips">${chip(T.backToGame, 'retry', 'data-act="back-game"')}</div>`; on('[data-act="back-game"]', show); return; }
    const c = new Chess(fen); c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as never) || 'q' });
    mine.history.push(c.fen());
    board.setMarks([[m.uci.slice(0, 2), BAD.includes(m.cls) ? 'bad' : 'good'], [m.uci.slice(2, 4), BAD.includes(m.cls) ? 'bad' : 'good']]);
    board.setBadge({ sq: m.uci.slice(2, 4), cls: m.cls, label: CLASS_SYMBOL[m.cls] });
    const cp = m.evalAfter, mate = m.mateAfter, over = m.over;
    setEvalBar(over === '1-0' ? 100 : over === '0-1' ? 0 : over ? 50 : mate !== undefined ? (mate > 0 ? 100 : 0) : winPct(cp), evalLabel(cp, mate, over));
    const card = $('#rv-card')!;
    card.innerHTML = moveCard(m);
    card.querySelector('.chips')!.insertAdjacentHTML('beforeend', chip(T.undo, 'retry', 'data-act="try-undo"') + chip(T.backToGame, 'retry', 'data-act="back-game"'));
    card.querySelectorAll<HTMLElement>('[data-line]').forEach(b => (b.onclick = () => {
      lineCtl?.stop();
      board.setInteractive(false);
      lineCtl = b.dataset.line === 'punish' ? playLine(board, m!.fenBefore, m!.punishLine, m!.uci) : playLine(board, m!.fenBefore, m!.bestLine);
    }));
    on('[data-act="try-undo"]', () => { mine.history.pop(); startTry(mine.history[0], mine.history); });
    on('[data-act="back-game"]', show);
  }

  const show = () => {
    lineCtl?.stop(); lineCtl = null;
    trying = null;
    board.setInteractive(false);
    const m = reviewPly > 0 ? rv.moves[reviewPly - 1] : null;
    board.setFen(m ? m.fenAfter : new Chess().fen());
    board.clearDecor();
    if (m) {
      board.setMarks([[m.uci.slice(0, 2), BAD.includes(m.cls) ? 'bad' : 'good'], [m.uci.slice(2, 4), BAD.includes(m.cls) ? 'bad' : 'good']]);
      board.setBadge({ sq: m.uci.slice(2, 4), cls: m.cls, label: CLASS_SYMBOL[m.cls] });
      if (m.uci !== m.bestUci && m.cls !== 'book') board.setArrows([{ from: m.bestUci.slice(0, 2), to: m.bestUci.slice(2, 4), color: 'best' }]);
    }
    const cp = m ? m.evalAfter : 30, mate = m?.mateAfter, over = m?.over;
    const whitePct = over === '1-0' ? 100 : over === '0-1' ? 0 : over ? 50 : mate !== undefined ? (mate > 0 ? 100 : 0) : winPct(cp);
    setEvalBar(whitePct, evalLabel(cp, mate, over));
    $('.ply')!.innerHTML = ltr(`${reviewPly} / ${rv.moves.length}`);
    $('#rv-card')!.innerHTML = m ? moveCard(m, { tryHere: true, fun: funNote(rv.moves, reviewPly - 1, g.userColor), them: m.color !== g.userColor }) : `<p class="sub">${esc(T.gamesSub)}</p>`;
    root.querySelectorAll('.mv.now').forEach(x => x.classList.remove('now'));
    const cur = $(`.mv[data-ply="${reviewPly}"]`);
    cur?.classList.add('now');
    const strip = $('.movestrip')!;
    strip.scrollLeft = cur ? cur.offsetLeft - strip.clientWidth / 2 + cur.clientWidth / 2 : 0;
    if (!m) return;
    root.querySelectorAll<HTMLElement>('[data-line]').forEach(b => (b.onclick = () => {
      const punish = b.dataset.line === 'punish';
      lineCtl?.stop();
      lineCtl = punish ? playLine(board, m.fenBefore, m.punishLine, m.uci) : playLine(board, m.fenBefore, m.bestLine);
      const chips = $('#rv-card .chips')!;
      if (!chips.querySelector('[data-act="hide"]')) chips.insertAdjacentHTML('beforeend', chip(T.hideLine, 'retry', 'data-act="hide"'));
      on('[data-act="hide"]', show);
    }));
    on('[data-act="try-here"]', () => startTry(m.fenBefore));
  };
  const step = (k: string) => {
    const was = reviewPly;
    reviewPly = k === 'first' ? 0 : k === 'last' ? rv.moves.length : Math.max(0, Math.min(rv.moves.length, reviewPly + (k === 'next' ? 1 : -1)));
    show();
    if (reviewPly === was + 1) sanSound(rv.moves[was].san, rv.moves[was].cls);
  };
  root.querySelectorAll<HTMLElement>('[data-step]').forEach(b => (b.onclick = () => step(b.dataset.step!)));
  root.querySelectorAll<HTMLElement>('[data-ply]').forEach(b => (b.onclick = () => { reviewPly = Number(b.dataset.ply); show(); }));
  show();
}

// ---------- explore: try your own moves ----------
let exploreCtx = { fen: '', orientation: 'white' as Color, first: '' as string | undefined };

function openExplore(fen: string, orientation: Color, first?: string) { exploreCtx = { fen, orientation, first }; go('explore'); }

function renderExplore() {
  const T = t();
  root.innerHTML = `
  ${topbar(esc(T.exploreTitle), true)}
  <main class="explore">
    <p class="sub">${esc(T.exploreIntro)}</p>
    <div id="ex-board"></div>
    <div id="ex-card" aria-live="polite"></div>
  </main>
  <nav class="thumbbar">
    <button class="ghost-btn" data-act="undo">${esc(T.undo)}</button>
    <button class="ghost-btn" data-act="reset">${esc(T.resetPos)}</button>
  </nav>`;
  bindCommon();
  const history: string[] = [exploreCtx.fen];
  let lineCtl: { stop(): void } | null = null;
  let busy = false;
  const board = new Board($('#ex-board')!, { orientation: exploreCtx.orientation, interactive: true, onMove: uci => void tryMove(uci) });
  boards.push(board);
  board.setFen(exploreCtx.fen);
  const card = $('#ex-card')!;
  const my = epoch;

  let gen = 0; // bumped by undo / start again: a judgement that comes back later is for an old position
  async function tryMove(uci: string) {
    if (busy) return;
    lineCtl?.stop();
    const mine = ++gen;
    const fenBefore = history[history.length - 1];
    board.setFen(fenBefore);
    const c = new Chess(fenBefore);
    let mv;
    try { mv = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: (uci[4] as never) || 'q' }); } catch { return; }
    board.play(uci);
    history.push(c.fen());
    busy = true;
    board.locked = true;
    card.innerHTML = `<p class="thinking">${esc(T.thinking)}</p>`;
    try {
      const [pre, post] = [await liveEval(fenBefore, 'deep', 2), await liveEval(c.fen(), 'deep', 1)];
      if (my !== epoch) return;
      if (mine !== gen) return; // taken back while the engine was thinking
      const ply = (Number(fenBefore.split(' ')[5]) - 1) * 2 + (fenBefore.split(' ')[1] === 'w' ? 1 : 2);
      const m = judgeMove(fenBefore, mv, pre, post, { ply, book: isBookMove(positionKey(fenBefore), mv.san), prevCls: null });
      board.setMarks([[m.uci.slice(0, 2), BAD.includes(m.cls) ? 'bad' : 'good'], [m.uci.slice(2, 4), BAD.includes(m.cls) ? 'bad' : 'good']]);
      board.setBadge({ sq: m.uci.slice(2, 4), cls: m.cls, label: CLASS_SYMBOL[m.cls] });
      card.innerHTML = moveCard(m) ;
      const reply = post.lines[0]?.pv[0];
      if (reply) card.querySelector('.chips')!.insertAdjacentHTML('beforeend', chip(T.oppReply, 'play', 'data-act="reply"'));
      card.querySelectorAll<HTMLElement>('[data-line]').forEach(b => (b.onclick = () => {
        lineCtl?.stop();
        lineCtl = b.dataset.line === 'punish' ? playLine(board, m.fenBefore, m.punishLine, m.uci) : playLine(board, m.fenBefore, m.bestLine);
        board.locked = true;
        if (!card.querySelector('[data-act="hide"]')) card.querySelector('.chips')!.insertAdjacentHTML('beforeend', chip(T.hideLine, 'retry', 'data-act="hide"'));
        on('[data-act="hide"]', () => { lineCtl?.stop(); board.setFen(history[history.length - 1]); board.locked = false; });
      }));
      on('[data-act="reply"]', () => {
        lineCtl?.stop();
        const cur = history[history.length - 1];
        board.setFen(cur);
        const cc = new Chess(cur);
        try { cc.move({ from: reply!.slice(0, 2), to: reply!.slice(2, 4), promotion: (reply![4] as never) || undefined }); } catch { return; }
        board.play(reply!);
        history.push(cc.fen());
        board.locked = false;
        card.innerHTML = `<p class="sub">${esc(T.exploreIntro)}</p>`;
      });
    } catch {
      if (mine === gen) card.innerHTML = `<p class="notice">${esc(T.engineFail)}</p>`;
    } finally {
      if (mine === gen) { busy = false; board.locked = false; }
    }
  }

  // a shown line locks the board: going back (one move or to the start) must always unlock it
  const backTo = (n: number) => {
    lineCtl?.stop(); lineCtl = null;
    gen++; busy = false;
    history.length = Math.max(1, n);
    // never stop on the other side's turn (after "their reply"): you could not move any of your pieces
    while (history.length > 1 && new Chess(history[history.length - 1]).turn() !== exploreCtx.orientation[0]) history.length--;
    board.setFen(history[history.length - 1]);
    board.clearDecor();
    board.locked = false;
    card.innerHTML = '';
  };
  on('[data-act="undo"]', () => backTo(history.length - 1));
  on('[data-act="reset"]', () => backTo(1));
  if (exploreCtx.first) void tryMove(exploreCtx.first);
}

// ---------- top 5 lines of an opening ----------
let linesFor: MainOpening | null = null;
const linesMemo = new Map<string, LinesResult>();
type LineTrap = { blunder: number; idea: string; cls?: ReviewClass; note?: string };
interface LineTask { line: number; mode: 'watch' | 'practice'; start: number; kind: 'watch' | 'full' | 'middle' | 'quiz' | 'punish'; trap?: LineTrap }
type LineSel = { lines: string[][]; tasks: LineTask[]; idx: number; name: string; color: Color; focusPly?: number; played?: string; notes?: Record<number, { san: string; cls: string }>; trap?: LineTrap; game?: { id: string; ply: number } };
let lineSel: LineSel | null = null;
/** line screens under the current one (a punishment opened from a main line) */
const lineReturn: LineSel[] = [];

/** The library's openings ship with their lines (scripts/build-lib-lines.ts): no waiting, no network. */
const bundledMemo = new Map<string, LinesResult | null>();
/** Masters' lines from an opening's first moves that turn into another opening (the King's Indian start also leads to the Grünfeld). */
const LINES_NOT: Record<string, string[]> = { 'd4 Nf6 c4 g6': ['Grünfeld Defense'] };
function bundledLines(rootMoves: string[]): LinesResult | null {
  const key = rootMoves.join(' ');
  if (bundledMemo.has(key)) return bundledMemo.get(key)!;
  const b = (LIB_LINES as unknown as Record<string, LinesResult>)[key];
  const not = LINES_NOT[key] ?? [];
  const keep = (l: PopularLine) => !not.includes(classify(l.moves)?.family ?? '');
  let res: LinesResult | null = null;
  if (b?.lines.length) {
    res = { ...b, lines: b.lines.filter(keep) };
    // openings that masters rarely play: fill up to 5 from the opening book, other branches only
    if (res.lines.length < 5) {
      const head = (l: PopularLine) => l.moves.slice(0, rootMoves.length + 5).join(' ');
      const extra = diverseLines(bookLines(rootMoves, 60).filter(keep), 5, rootMoves.length).filter(l => !res!.lines.some(x => head(x) === head(l)));
      res.lines = [...res.lines, ...extra].slice(0, 5);
    }
  }
  bundledMemo.set(key, res);
  return res;
}

function openLines(o: MainOpening) { linesFor = o; go('lines'); }

async function getLines(o: MainOpening): Promise<LinesResult> {
  const key = `${o.root.join(' ')}`;
  const hit = linesMemo.get(key);
  if (hit) return hit;
  const b = bundledLines(o.root);
  if (b) {
    const res: LinesResult = { ...b };
    const branch = ownBranch(res.lines, o.root.length, games, o.color);
    if (branch) { const l = bookLines(branch, 3); if (l.length) res.own = { prefix: branch, lines: l }; }
    linesMemo.set(key, res);
    return res;
  }
  const saved = await load<Record<string, LinesResult & { at: number; v?: number }>>(KEYS.lines, {});
  const s = saved[key];
  if (s && s.v === 3 && Date.now() - s.at < 30 * 86400_000 && s.source !== 'book') { linesMemo.set(key, s); return s; }
  let res: LinesResult;
  try {
    const token = await load<string | null>(KEYS.lichessToken, null);
    const source = token ? 'lichess' : 'masters';
    const ex = explorer(httpGet(), source, token ?? undefined);
    // the main lines that really differ (not five copies of the most played one)
    const r = await diverseTopLines(o.root, ex);
    if (!r.lines.length) throw new Error('empty');
    res = { source, ...r };
    const branch = ownBranch(r.lines, o.root.length, games, o.color);
    if (branch) {
      try {
        const own = await diverseTopLines(branch, ex, { limit: 3, maxRequests: 15 });
        if (own.lines.length) res.own = { prefix: branch, lines: own.lines };
      } catch { /* the main lines are enough */ }
    }
    saved[key] = { ...res, at: Date.now(), v: 3 };
    void save(KEYS.lines, saved);
  } catch {
    res = { source: 'book', rootGames: 0, lines: diverseLines(bookLines(o.root, 25), 5, o.root.length) };
    const branch = ownBranch(res.lines, o.root.length, games, o.color);
    if (branch) { const l = bookLines(branch, 3); if (l.length) res.own = { prefix: branch, lines: l }; }
  }
  linesMemo.set(key, res);
  return res;
}

function renderLines() {
  const T = t(), o = linesFor!;
  root.innerHTML = `
  ${topbar(esc(T.linesFor(openingName(o.family), o.color === 'white')), true)}
  <main class="lines"><p class="thinking">${esc(T.loadingLines)}</p></main>`;
  bindCommon();
  const my = epoch;
  void Promise.all([getLines(o), loadPunish().catch(() => null)]).then(([res, tb]) => {
    if (my !== epoch) return;
    const main = $('main')!;
    if (!res.lines.length) { main.innerHTML = `<p class="notice">${esc(T.linesNone)}</p>`; return; }
    const all: PopularLine[] = [...res.lines, ...(res.own?.lines ?? [])];
    const mist = all.map(l => (tb ? mistakesOnLine(tb, l.moves, o.color, 6) : []));
    // a mistake on the moves several lines share is shown once, above the lines; each card keeps its own
    const mkey = (x: { e: PunishEntry }) => `${x.e.k} ${x.e.m}`;
    const lineCount = new Map<string, number>();
    mist.slice(0, res.lines.length).forEach(ms => new Set(ms.map(mkey)).forEach(k => lineCount.set(k, (lineCount.get(k) ?? 0) + 1)));
    const shared: { at: number; e: PunishEntry }[] = [];
    for (const ms of mist) for (const x of ms) if ((lineCount.get(mkey(x)) ?? 0) >= 2 && !shared.some(y => mkey(y) === mkey(x))) shared.push(x);
    shared.sort((a, b) => a.at - b.at);
    const ownM = mist.map(ms => ms.filter(x => (lineCount.get(mkey(x)) ?? 0) < 2).slice(0, 3));
    const card = (l: PopularLine, i: number, from: number) => {
      const fit = lineFit(l, from, games, o.color);
      const ms = ownM[i];
      const tag = classify(l.moves), lname = tag ? (tag.variation ? tag.variation.split(', ').slice(0, 2).join(', ') : tag.name) : '';
      return `<li class="card line-card">
          ${lname ? `<p class="line-name"><bdi dir="ltr">${esc(lname)}</bdi></p>` : ''}
          <p class="line-moves" dir="ltr"><span class="root">${esc(formatLine(l.moves).split(' ').slice(0, from).join(' '))}</span> ${esc(formatLine(l.moves).split(' ').slice(from).join(' '))}</p>
          ${l.games ? `<p class="small">${esc(T.lineStats(l.share, l.whitePct, l.drawPct, l.blackPct))}</p>` : ''}
          <p class="small">${esc(T.yourFit(fit.games, fit.full))}</p>
          ${fit.deviation ? `<p class="small warn-text">${esc(T.yourDev(fit.deviation.moveNumber, fit.deviation.played, fit.deviation.expected, fit.deviation.count))}</p>` : ''}
          <div class="chips">${chip(T.practice, 'train', `data-practice="${i}"`)}${chip(T.watch, 'play', `data-watch="${i}"`)}</div>
          ${ms.length ? `<div class="line-mist"><p class="small">${esc(T.lineMistakes)}</p><div class="chips">${ms.map((x, j) =>
            chip(`${moveLabel(x.at, x.e.m)}${CLASS_SYMBOL[x.e.cls]} ${sharePct(x.e)}%`, 'why', `data-lmist="${i}:${j}"`, 'warn')).join('')}</div></div>` : ''}
        </li>`;
    };
    const own = res.own;
    main.innerHTML = `
      <p class="sub">${esc(res.source === 'masters' ? T.srcMasters : res.source === 'lichess' ? T.srcLichess : T.srcBook)}</p>
      <button class="primary" data-act="course">${esc(T.startCourse(res.lines.length))}</button>
      <p class="sub small-gap">${esc(T.courseHow)}</p>
      ${shared.length ? `<div class="card line-mist shared-mist"><p class="small">${esc(T.sharedMistakes)}</p><div class="chips">${shared.map((x, j) =>
        chip(`${moveLabel(x.at, x.e.m)}${CLASS_SYMBOL[x.e.cls]} ${sharePct(x.e)}%`, 'why', `data-smist="${j}"`, 'warn')).join('')}</div></div>` : ''}
      <ol class="line-list">${res.lines.map((l, i) => card(l, i, o.root.length)).join('')}</ol>
      ${own ? `<h3 class="own-h">${esc(T.ownLines(formatLine(own.prefix, own.prefix.length - 1)))}</h3><p class="sub">${esc(T.ownLinesSub)}</p>
      <ol class="line-list">${own.lines.map((l, i) => card(l, res.lines.length + i, own.prefix.length)).join('')}</ol>` : ''}`;
    const pick = (i: number, mode: 'watch' | 'practice') => { lineSel = { lines: [all[i].moves], tasks: [{ line: 0, mode, start: 0, kind: mode === 'watch' ? 'watch' : 'full' }], idx: 0, name: o.family, color: o.color }; go('line'); };
    on('[data-act="course"]', () => {
      const ls = res.lines.map(l => l.moves);
      const tasks = buildCourse(ls, o.color);
      // after learning each line: punish the most common mistake the opponent makes on it
      const used = new Set<string>();
      res.lines.forEach((_, i) => {
        // a mistake on the moves the lines share is practised once, with the first line
        const top = [...mist[i]].sort((a, b) => rank(b.e) - rank(a.e)).find(x => !used.has(`${x.e.k} ${x.e.m}`));
        if (!top) return;
        used.add(`${top.e.k} ${top.e.m}`);
        ls.push(fullLine(top.e));
        const at = tasks.reduce((k, x, j) => (x.line === i && x.kind !== 'quiz' ? j : k), -1);
        tasks.splice(at + 1, 0, { line: ls.length - 1, mode: 'practice', start: top.at, kind: 'punish', trap: punishTrap(top.e) });
      });
      lineSel = { lines: ls, tasks, idx: 0, name: o.family, color: o.color }; go('line');
    });
    main.querySelectorAll<HTMLElement>('[data-lmist]').forEach(b => (b.onclick = () => { const [i, j] = b.dataset.lmist!.split(':').map(Number); openPunish(ownM[i][j].e, 'practice'); }));
    main.querySelectorAll<HTMLElement>('[data-smist]').forEach(b => (b.onclick = () => openPunish(shared[Number(b.dataset.smist)].e, 'practice')));
    main.querySelectorAll<HTMLElement>('[data-practice]').forEach(b => (b.onclick = () => pick(Number(b.dataset.practice), 'practice')));
    main.querySelectorAll<HTMLElement>('[data-watch]').forEach(b => (b.onclick = () => pick(Number(b.dataset.watch), 'watch')));
  });
}

function renderLine() {
  const T = t(), sel = lineSel!;
  const task = sel.tasks[sel.idx];
  const trap = task.trap ?? sel.trap;
  const moves = sel.lines[task.line];
  const color = sel.color;
  const fens: string[] = [];
  const ucis: string[] = [];
  { const c = new Chess(); fens.push(c.fen()); for (const s of moves) { const m = c.move(s); ucis.push(m.lan); fens.push(c.fen()); } }
  // where the opponent often goes wrong instead of the line move (main lines only)
  const tb = punishNow();
  const alts = new Map((!trap && tb ? mistakesOnLine(tb, moves, color, 6) : []).map(x => [x.at, x.e] as [number, PunishEntry]));
  const userTurn = (i: number) => (i % 2 === 0) === (color === 'white');
  // class of move i of the line: in a trap the victim's move is the blunder, and the moves before it that the book
  // does not know are only tricks (no label); everywhere else a line move is a book move or the best move
  // a line move the book does not know is never called "best" untested: the engine judges it, like the game review
  // does, so the same move gets the same label in both places (no label until the engine answers)
  const judged = new Map<number, ReviewedMove>();
  const clsAt = (i: number): ReviewClass | null => {
    if (trap && i === trap.blunder) return trap.cls ?? 'blunder';
    const c = lineCls(fens[i], moves[i]);
    if (trap) return c !== 'book' && i < trap.blunder ? null : c;
    if (c === 'book') return c;
    return judged.get(i)?.cls ?? null;
  };
  const sanAt = (i: number) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${moves[i]}`;
  const verdictAt = (i: number) => {
    const c = clsAt(i);
    if (!c) return '';
    const j = judged.get(i);
    const why = ideaText(c, fens[i], moves[i], moves[i - 1], fens[i - 1]) ?? (j && j.bestSan && j.bestSan !== moves[i] && !GOODISH.includes(c) ? `${T.clsWhy[c]} ${T.bestWas(j.bestSan)}` : undefined);
    return verdictHtml(c, sanAt(i), undefined, why);
  };
  let onJudged: (i: number) => void = () => {};
  if (!trap) void (async (ep: number) => {
    for (let i = 0; i < moves.length; i++) {
      if (lineCls(fens[i], moves[i]) === 'book') continue;
      let j: ReviewedMove | null = null;
      try { j = await judgeAt(fens[i], ucis[i]); } catch { j = null; }
      if (ep !== epoch) return;
      if (j) { judged.set(i, j); onJudged(i); }
    }
  })(epoch);
  const badgeAt = (i: number) => { const c = clsAt(i); if (c) board.setBadge({ sq: ucis[i].slice(2, 4), cls: c, label: CLASS_SYMBOL[c] }); };
  const course = sel.tasks.length > 1;
  const isLast = sel.idx + 1 >= sel.tasks.length;
  let idx = task.start;
  let hintLevel = 0, wrongHere = 0;
  const title = !course ? (task.mode === 'practice' ? T.linePractice : T.lineWatch)
    : task.kind === 'quiz' ? T.quizTitle(sel.tasks.filter((x, i) => x.kind === 'quiz' && i <= sel.idx).length, sel.tasks.filter(x => x.kind === 'quiz').length)
    : T.courseStep(sel.idx + 1, sel.tasks.length, task.line + 1);
  root.innerHTML = `
  ${topbar(esc(title), true)}
  <main class="line">
    <div class="line-head"><p class="opening-name">${nm(sel.name)}${course && task.kind !== 'quiz' ? ` · ${esc(T[`task_${task.kind}`])}` : ''}</p>${sel.game ? `<button class="ghost-btn orig-game" data-act="orig-game"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4z M9 9l6 3-6 3z"/></svg>${esc(T.origGame)}</button>` : ''}</div>
    <div id="ln-board"></div>
    <p class="line-moves chips-moves" dir="ltr">${moves.map((s, i) => `<span data-i="${i + 1}">${i % 2 === 0 ? `${i / 2 + 1}.` : ''}${esc(s)}</span>`).join(' ')}</p>
    <div class="drill-msg" aria-live="polite"></div>
  </main>
  <nav class="thumbbar"></nav>`;
  bindCommon();
  const board = new Board($('#ln-board')!, { orientation: color, interactive: task.mode === 'practice', onMove: uci => onMove(uci) });
  boards.push(board);
  const msg = $('.drill-msg')!, bar = $('.thumbbar')!;
  const my = epoch;
  on('[data-act="orig-game"]', () => { if (sel.game) void openReview(sel.game.id, sel.game.ply); });

  const mark = () => root.querySelectorAll<HTMLElement>('.chips-moves span').forEach(s => {
    const i = Number(s.dataset.i);
    s.classList.toggle('done', i <= idx);
    s.classList.toggle('now', i === idx);
    if (task.mode === 'practice') s.classList.toggle('hidden', i > idx);
  });
  const goNext = () => { if (isLast) { uiBack(); return; } lineSel = { ...sel, idx: sel.idx + 1 }; render(); };
  const nextBtn = () => `<button class="primary" data-act="next-task">${esc(isLast ? T.done : T.nextStep)}</button>`;

  if (task.mode === 'watch') {
    const show = () => {
      board.setFen(fens[idx]);
      board.clearDecor();
      if (idx > 0) { board.setArrows([{ from: ucis[idx - 1].slice(0, 2), to: ucis[idx - 1].slice(2, 4), color: 'line' }]); badgeAt(idx - 1); }
      const end = idx >= ucis.length;
      const note = idx > 0 ? sel.notes?.[idx - 1] : undefined;
      const noteHtml = note ? `<p class="wrong">${rich(T.yourMoveHere(moves[idx - 1], note.san, noteCls(note.cls)))}</p>` : '';
      const trapNote = trap && idx === trap.blunder + 1 ? `<p class="wrong">${rich(trap.note ?? T.trapBlunder(moves[trap.blunder]))}</p>` : '';
      const alt = !trap && idx < ucis.length ? alts.get(idx) : undefined;
      const altHtml = alt ? `<div class="alt-here"><p class="hint-msg">${rich(T.altHere(moveLabel(idx, alt.m), sharePct(alt), T.cls[alt.cls], moveLabel(idx + 1, alt.pv[0])))}</p><div class="chips">${chip(T.punishIt, 'train', 'data-act="alt"')}</div></div>` : '';
      msg.innerHTML = end ? `${noteHtml}<p class="prompt">${esc(T.lineEnd)}</p>${trap ? `<p>${rich(trap.idea)}</p>` : ''}${course ? '' : `<div class="chips">${chip(T.practice, 'train', 'data-act="to-practice"')}</div>`}`
        : `${idx > 0 ? verdictAt(idx - 1) : ''}${trapNote}${noteHtml}${altHtml}<p class="sub">${esc(T.watchHow)}</p>`;
      bar.innerHTML = `
        <button class="ghost-btn" data-k="-1" aria-label="${esc(T.prev)}" ${idx === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24" class="flip"><path d="M15 5l-7 7 7 7"/></svg></button>
        ${end && course ? nextBtn() : `<button class="primary" data-k="1" ${end ? 'disabled' : ''}>${esc(T.nextMove)}</button>`}`;
      root.querySelectorAll<HTMLElement>('[data-k]').forEach(b => (b.onclick = () => {
        const was = idx;
        idx = Math.max(0, Math.min(ucis.length, idx + Number(b.dataset.k)));
        show();
        if (idx === was + 1) sanSound(moves[was]);
      }));
      on('[data-act="next-task"]', goNext);
      on('[data-act="alt"]', () => { if (alt) { lineReturn.push({ ...sel, tasks: sel.tasks.map((x, j) => (j === sel.idx ? { ...x, start: idx } : x)) }); openPunish(alt, 'practice', true); } });
      on('[data-act="to-practice"]', () => { lineSel = { ...sel, tasks: [{ ...task, mode: 'practice', kind: 'full' }], idx: 0 }; render(); });
      mark();
    };
    root.querySelectorAll<HTMLElement>('.chips-moves span').forEach(s => (s.onclick = () => { idx = Number(s.dataset.i); show(); }));
    onJudged = i => { if (i === idx - 1) show(); };
    show();
    return;
  }

  // practice: the app plays the other side, the user plays theirs; no try limit, the answer comes after 3 misses
  let mistakes = 0;
  const autoplay = async () => {
    while (idx < ucis.length && !userTurn(idx)) {
      board.locked = true;
      await sleep(450);
      if (my !== epoch) return;
      board.play(ucis[idx]);
      badgeAt(idx);
      idx++;
    }
    board.locked = false;
    mark();
    prompt();
  };
  const prompt = (extra = '') => {
    if (idx >= ucis.length) {
      board.setInteractive(false);
      msg.innerHTML = `${lastNote}<div class="result ${mistakes ? 'soso' : 'ok'}"><p class="prompt">${esc(mistakes ? T.lineDoneErrors(mistakes) : T.lineDone)}</p>${trap ? `<p>${rich(trap.idea)}</p>` : ''}
        ${course && isLast && sel.tasks.some(x => x.kind === 'quiz') ? `<p>${esc(T.courseDone)}</p>` : ''}</div>`;
      bar.innerHTML = `<button class="ghost-btn" data-act="again">${esc(T.retry)}</button>${course ? nextBtn() : `<button class="primary" data-act="back2">${esc(T.done)}</button>`}`;
      on('[data-act="again"]', () => render());
      on('[data-act="back2"]', () => uiBack());
      on('[data-act="next-task"]', goNext);
      return;
    }
    const mine = ucis.filter((_, i) => userTurn(i) && i >= task.start).length;
    const done = ucis.slice(0, idx).filter((_, i) => userTurn(i) && i >= task.start).length;
    const yours = sel.notes?.[idx];
    const focus = yours ? `<p class="hint-msg">${rich(T.focusHere(yours.san))}</p>` : '';
    const trapHere = trap?.note && idx === trap.blunder + 1 ? `<p class="wrong">${rich(trap.note)}</p>` : '';
    msg.innerHTML = `${extra ? '' : lastNote}<p class="prompt">${esc(task.start > 0 && done === 0 ? T.continueLine : T.linePractice)}</p><p class="sub">${ltr(`${done} / ${mine}`)}</p>${trapHere}${focus}${extra}`;
    bar.innerHTML = `<button class="ghost-btn" data-act="hint" ${hintLevel >= 2 ? 'disabled' : ''}>${esc(hintLevel === 0 ? T.hint1 : T.hint2)}</button>`;
    on('[data-act="hint"]', () => { hint(hintLevel + 1); prompt(`<p class="hint-msg">${esc(hintLevel >= 2 ? T.hint2Done : T.hint1Done)}</p>`); });
  };
  const hint = (level: number) => {
    const exp = ucis[idx];
    hintLevel = Math.max(hintLevel, Math.min(2, level));
    board.setMarks([[exp.slice(0, 2), 'hint']]);
    board.setArrows(hintLevel >= 2 ? [{ from: exp.slice(0, 2), to: exp.slice(2, 4), color: 'best' }] : []);
  };
  let badHere = false;
  let lastNote = '';
  let judging = false, shownLine: { stop(): void } | null = null;
  function onMove(uci: string) {
    const exp = ucis[idx];
    if (!exp || !userTurn(idx) || judging) return;
    shownLine?.stop(); shownLine = null;
    if (uci.slice(0, 4) === exp.slice(0, 4)) {
      board.setFen(fens[idx]);
      board.clearDecor();
      board.play(exp);
      badgeAt(idx);
      lastNote = verdictAt(idx);
      idx++;
      hintLevel = 0; wrongHere = 0; badHere = false;
      void autoplay();
      return;
    }
    // another move: show it and judge it like in a game review, then let the user take it back
    const here = idx, fen = fens[here];
    board.setFen(fen);
    board.clearDecor();
    board.play(uci);
    board.locked = true;
    judging = true;
    msg.innerHTML = `<p class="thinking">${esc(T.thinking)}</p>`;
    bar.innerHTML = '';
    void (async () => {
      let m: ReviewedMove | null = null;
      try { m = await judgeAt(fen, uci); } catch { m = null; }
      judging = false;
      if (my !== epoch || idx !== here) return;
      const good = !!m && GOODISH.includes(m.cls);
      // every try moves the hints on; only a bad move counts as a mistake (once per move)
      wrongHere++;
      if (!good) { navigator.vibrate?.(30); if (!badHere) { badHere = true; mistakes++; } }
      const san = m?.san ?? uciToSan(fen, uci) ?? uci;
      if (m) board.setBadge({ sq: m.uci.slice(2, 4), cls: m.cls, label: CLASS_SYMBOL[m.cls] });
      board.setMarks([[uci.slice(2, 4), good ? 'good' : 'bad']]);
      // a book move: another line of the same opening (Karpov 4...Nd7 in the Caro-Kann), or a real change of opening
      const otherBook = () => {
        const now = classify([...moves.slice(0, here), san]), was = classify(moves.slice(0, here + 1));
        return !now || !was || now.family === was.family || now.family === lineSel?.name
          ? T.lineOtherBook(san, now?.variation ? now.variation.split(',')[0] : '') : T.lineOtherOpening(san);
      };
      const head = !m ? `<p class="wrong">${rich(T.lineWrong(san))}</p>`
        : good && m.cls === 'book' ? `<p class="hint-msg">${rich(otherBook())}</p>`
        : good ? `<p class="hint-msg">${rich(T.lineAlsoGood(san, T.cls[m.cls]))}</p>`
        : `<p class="wrong">${esc(T.lineNotIt(san, T.cls[m.cls]))}</p>${moveCard(m)}`;
      const answer = wrongHere >= 3 ? `<p class="hint-msg">${rich(T.playTheAnswer(moves[here]))}</p>` : '';
      msg.innerHTML = head + answer;
      bar.innerHTML = `<button class="primary" data-act="take-back">${esc(T.retry)}</button>`;
      msg.querySelectorAll<HTMLElement>('[data-line]').forEach(b => (b.onclick = () => {
        if (!m) return;
        shownLine?.stop();
        shownLine = b.dataset.line === 'punish' ? playLine(board, fen, m.punishLine, m.uci) : playLine(board, fen, m.bestLine);
      }));
      on('[data-act="take-back"]', () => {
        shownLine?.stop(); shownLine = null;
        board.setFen(fen);
        board.clearDecor();
        if (here > 0) board.setArrows([{ from: ucis[here - 1].slice(0, 2), to: ucis[here - 1].slice(2, 4), color: 'line' }]);
        board.locked = false;
        if (wrongHere >= 2) hint(wrongHere >= 3 ? 2 : 1);
        prompt(answer || (wrongHere >= 2 ? `<p class="hint-msg">${esc(T.hint1Done)}</p>` : ''));
      });
    })();
  }
  board.setFen(fens[idx]);
  if (idx > 0) board.setArrows([{ from: ucis[idx - 1].slice(0, 2), to: ucis[idx - 1].slice(2, 4), color: 'line' }]);
  mark();
  void autoplay();
}

/** The learning path for a set of lines: watch, play it all, finish it from the middle; then a mixed test. */
function buildCourse(lines: string[][], color: Color): LineTask[] {
  const userPly = (i: number) => (i % 2 === 0) === (color === 'white');
  const mid = (len: number) => { let p = Math.floor(len / 2); while (p > 0 && !userPly(p)) p--; return p; };
  const tasks: LineTask[] = [];
  lines.forEach((l, i) => {
    tasks.push({ line: i, mode: 'watch', start: 0, kind: 'watch' });
    tasks.push({ line: i, mode: 'practice', start: 0, kind: 'full' });
    if (l.length >= 6) tasks.push({ line: i, mode: 'practice', start: mid(l.length), kind: 'middle' });
  });
  // test: 3 lines in a shuffled order, from a random point, as one would meet them in a game
  const order = lines.map((_, i) => i).sort(() => Math.random() - 0.5).slice(0, Math.min(3, lines.length));
  for (const i of order) {
    const userPlies = lines[i].map((_, p) => p).filter(p => userPly(p) && p >= 2 && p <= lines[i].length - 3);
    tasks.push({ line: i, mode: 'practice', start: userPlies.length ? userPlies[Math.floor(Math.random() * userPlies.length)] : 0, kind: 'quiz' });
  }
  return tasks;
}

// ---------- punish the opponent's common mistakes ----------
const moveLabel = (i: number, san: string) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${san}`;
function gainText(e: PunishEntry): string {
  const T = t(), g = gainOf(e);
  switch (g.kind) {
    case 'mate': return T.gainMate(g.n);
    case 'material': {
      const list = (o: Partial<Record<string, number>>) => ['q', 'r', 'b', 'n', 'p'].filter(k => o[k]).map(k => T.piece(k, o[k]!)).join(T.and);
      return g.back ? T.gainBack(list(g.won)) : T.gainMat(list(g.won), list(g.lost));
    }
    default: return T.gainEdge(g.pawns);
  }
}
function punishIdea(e: PunishEntry): string {
  const T = t();
  const mv = moveLabel(e.p.length, e.m), ans = moveLabel(e.p.length + 1, e.pv[0]);
  const found = e.f === undefined ? '' : ' ' + (e.f < 50 ? T.punishFound(e.f) : T.punishFoundMany(e.f));
  return `${T.punishCard(mv, sharePct(e), T.cls[e.cls])} ${T.punishHow(ans, gainText(e))}${found}`;
}
function punishTrap(e: PunishEntry): LineTrap {
  const T = t(), at = e.p.length;
  return { blunder: at, cls: e.cls, idea: punishIdea(e), note: T.punishNote(moveLabel(at, e.m), T.cls[e.cls], sharePct(e)) };
}
/** `fromLine`: opened on top of a line screen (the caller saved that line in lineReturn). */
function openPunish(e: PunishEntry, mode: 'watch' | 'practice', fromLine = false) {
  lineSel = {
    lines: [fullLine(e)], tasks: [{ line: 0, mode, start: e.p.length, kind: mode === 'watch' ? 'watch' : 'middle' }], idx: 0,
    name: classify(e.p)?.family ?? '', color: punisherOf(e), trap: punishTrap(e),
  };
  go('line');
}
/** One card: where it happens, the mistake, the punishment; boards are drawn after the HTML is in place. */
function punishCard(e: PunishEntry, id: string, extra = '', title = ''): string {
  const T = t();
  return `<li class="card punish-card">
    <div class="punish-board" data-pboard="${esc(id)}"></div>
    <div class="pc-body">
      ${title ? `<p class="pc-title">${esc(openingName(title))}</p>` : ''}
      <p class="line-moves small" dir="ltr">${esc(formatLine([...e.p, e.m]))}${esc(CLASS_SYMBOL[e.cls])}</p>
      <p class="small">${rich(punishIdea(e))}</p>
      ${extra}
    </div>
    <div class="chips">${chip(T.punishIt, 'train', `data-punish="${esc(id)}"`)}${chip(T.watch, 'play', `data-punish-watch="${esc(id)}"`)}</div>
  </li>`;
}
function bindPunish(scope: HTMLElement, byId: Map<string, PunishEntry>) {
  scope.querySelectorAll<HTMLElement>('[data-pboard]').forEach(el => {
    const e = byId.get(el.dataset.pboard!)!;
    const c = new Chess();
    for (const s of e.p) c.move(s);
    const mv = c.move(e.m);
    const b = new Board(el, { orientation: punisherOf(e), label: e.m });
    b.setFen(c.fen());
    b.setArrows([{ from: mv.from, to: mv.to, color: 'played' }]);
    b.setBadge({ sq: mv.to, cls: e.cls, label: CLASS_SYMBOL[e.cls] });
    boards.push(b);
  });
  scope.querySelectorAll<HTMLElement>('[data-punish]').forEach(b => (b.onclick = () => openPunish(byId.get(b.dataset.punish!)!, 'practice')));
  scope.querySelectorAll<HTMLElement>('[data-punish-watch]').forEach(b => (b.onclick = () => openPunish(byId.get(b.dataset.punishWatch!)!, 'watch')));
}

/** Report: the opponent mistakes in the positions the user's own games reach. */
function fillPunishMine(el: HTMLElement) {
  const T = t(), my = epoch;
  void loadPunish().then(tb => {
    if (my !== epoch || !games.length) return;
    const res = punishInGames(tb, games, m => classify(m)?.family);
    const byId = new Map<string, PunishEntry>();
    const group = (color: Color, list: PunishInGames[]) => list.length ? `<h4 class="punish-as">${esc(T.punishAs(color === 'white'))}</h4>
      <ul class="cards">${list.map((x, i) => {
        const id = `${color}${i}`; byId.set(id, x.e);
        return punishCard(x.e, id, `<p class="small sub">${esc(T.punishInYour(x.reached, x.met, x.punished))}</p>`, x.family ?? classify(x.e.p)?.family ?? '');
      }).join('')}</ul>` : '';
    const html = group('white', res.white) + group('black', res.black);
    if (!html) return;
    el.innerHTML = `<h3>${esc(T.punishMineTitle)}</h3><p class="sub">${esc(T.punishShort)}</p>
      <details class="once"><summary>${esc(T.punishWhere)}</summary><p class="small">${esc(T.punishMineSub(tb.band))}</p></details>${html}`;
    // the first card of each colour; the rest one tap away
    const cards = [...el.querySelectorAll<HTMLElement>('.punish-card')];
    const extra = cards.filter(c => c.previousElementSibling);
    if (extra.length) {
      extra.forEach(c => (c.hidden = true));
      el.querySelectorAll<HTMLElement>('.punish-as').forEach(h => { const ul = h.nextElementSibling as HTMLElement; if (ul && [...ul.children].every(c => (c as HTMLElement).hidden)) { h.hidden = true; ul.hidden = true; } });
      el.insertAdjacentHTML('beforeend', `<button class="ghost-btn wide more-btn" data-act="punish-more">${esc(T.punishMore)}</button>`);
      el.querySelector<HTMLElement>('[data-act="punish-more"]')!.onclick = ev => { el.querySelectorAll<HTMLElement>('[hidden]').forEach(x => (x.hidden = false)); (ev.currentTarget as HTMLElement).remove(); };
    }
    el.hidden = false;
    bindPunish(el, byId);
  });
}

// ---------- openings library ----------
let libOpening: LibOpening | null = null;
const libName = (o: LibOpening) => (getLang() === 'ar' ? o.nameAr : o.name);

function renderLibrary() {
  const T = t();
  const mine = new Set((report?.mainOpenings ?? []).map(o => `${o.color}|${o.family}`));
  const group = (color: Color) => LIBRARY.filter(o => o.color === color).map(o => `
    <li><button class="card lib-card" data-open="${esc(o.id)}">
      <span class="lib-main"><b>${esc(libName(o))}</b>${mine.has(`${o.color}|${o.name}`) ? ` <span class="tag">${esc(T.youPlay)}</span>` : ''}
        <small dir="ltr">${esc(formatLine(o.root))}</small><small>${rich(libText(o.idea, getLang() as Lang))}</small>
        <small class="lib-meta">${esc(T.libMeta(bundledLines(o.root)?.lines.length ?? 5, o.traps.length))}</small></span>
      <span class="gr-go" aria-hidden="true"><svg viewBox="0 0 24 24" class="flip"><path d="M9 5l7 7-7 7"/></svg></span>
    </button></li>`).join('');
  root.innerHTML = `
  ${topbar(esc(T.libraryTitle), stack.length > 1, stack.length > 1 ? "" : gear())}
  <main class="library">
    <p class="sub">${esc(T.librarySub)}</p>
    <h3 class="lib-h">${esc(T.forWhite)}</h3><ul class="cards">${group('white')}</ul>
    <h3 class="lib-h">${esc(T.forBlack)}</h3><ul class="cards">${group('black')}</ul>
  </main>`;
  bindCommon();
  root.querySelectorAll<HTMLElement>('[data-open]').forEach(b => (b.onclick = () => { libOpening = LIBRARY.find(o => o.id === b.dataset.open)!; go('opening'); }));
}

function renderOpening() {
  const T = t(), o = libOpening!, lang = getLang() as Lang;
  root.innerHTML = `
  ${topbar(esc(libName(o)), true)}
  <main class="opening">
    <p class="opening-name">${esc(o.color === 'white' ? T.forWhite : T.forBlack)}</p>
    <div id="op-board" class="hero-board"></div>
    <p class="line-moves" dir="ltr">${esc(formatLine(o.root))}</p>
    <p>${rich(libText(o.idea, lang))}</p>
    <button class="primary" data-act="op-lines">${esc(T.mainLinesBtn(bundledLines(o.root)?.lines.length ?? 5))}</button>
    <p class="op-summary" hidden></p>
    <section class="block punish-block" id="op-punish"><h3>${esc(T.punishTitle)}</h3><p class="thinking">${esc(T.punishLoading)}</p></section>
    ${o.traps.length ? `<section class="block" id="op-traps">
      <h3>${esc(T.trapsTitle)} <span class="count">${ltr(o.traps.length)}</span></h3>
      ${o.traps.length ? `<ul class="cards">${o.traps.map((tr, i) => {
        const setterWhite = tr.blunder % 2 === 1;
        const forYou = (setterWhite ? 'white' : 'black') === o.color;
        return `<li class="card trap-card">
          <p><b>${rich(libText(tr.name, lang))}</b> <span class="tag ${forYou ? '' : 'warn'}">${esc(forYou ? T.trapYouSet : T.trapAvoid)}</span></p>
          <p class="small">${rich(libText(tr.idea, lang))}</p>
          <div class="chips">${chip(T.watch, 'play', `data-trap-watch="${i}"`)}${chip(setterWhite ? T.trapPlayWhite : T.trapPlayBlack, 'train', `data-trap-practice="${i}"`)}</div>
        </li>`;
      }).join('')}</ul>` : `<p class="sub">${esc(T.noTraps)}</p>`}
    </section>` : ''}
  </main>`;
  bindCommon();
  const b = new Board($('#op-board')!, { orientation: o.color, label: libName(o) });
  const c = new Chess(); for (const mv of o.root) c.move(mv);
  b.setFen(c.fen());
  boards.push(b);
  on('[data-act="op-lines"]', () => openLines({ family: o.name, color: o.color, games: 0, scorePct: 0, root: o.root }));
  const openTrap = (i: number, mode: 'watch' | 'practice') => {
    const tr = o.traps[i];
    lineSel = {
      lines: [tr.moves], tasks: [{ line: 0, mode, start: 0, kind: mode === 'watch' ? 'watch' : 'full' }], idx: 0,
      name: libText(tr.name, lang), color: tr.blunder % 2 === 1 ? 'white' : 'black', trap: { blunder: tr.blunder, idea: libText(tr.idea, lang) },
    };
    go('line');
  };
  {
    const my = epoch, el = $('#op-punish')!;
    void loadPunish().then(tb => {
      if (my !== epoch) return;
      const list = punishForOpening(tb, o.root, o.color, 3);
      const byId = new Map(list.map((e, i) => [`o${i}`, e] as [string, PunishEntry]));
      el.innerHTML = `<h3>${esc(T.punishTitle)}</h3>
        ${list.length ? `<p class="sub">${esc(T.punishShort)}</p><details class="once"><summary>${esc(T.punishWhere)}</summary><p class="small">${esc(T.punishSub(tb.games, tb.band))}</p></details>
        <ul class="cards">${list.map((e, i) => punishCard(e, `o${i}`)).join('')}</ul>` : `<p class="sub">${esc(T.punishNone)}</p>`}`;
      // the first card open; the others one tap away
      const more = [...el.querySelectorAll<HTMLElement>('.punish-card')].slice(1);
      if (more.length) {
        more.forEach(c => (c.hidden = true));
        el.insertAdjacentHTML('beforeend', `<button class="ghost-btn wide more-btn" data-act="op-punish-more">${esc(T.punishMore)}</button>`);
        el.querySelector<HTMLElement>('[data-act="op-punish-more"]')!.onclick = ev => { more.forEach(c => (c.hidden = false)); (ev.currentTarget as HTMLElement).remove(); };
      }
      // one line under the main button says what the page holds, each part a jump to its section
      const sum = $('.op-summary');
      const txt = T.opSummary(list.length, o.traps.length);
      if (sum && txt) {
        sum.innerHTML = txt.split(' · ').map((x, i) => `<button class="link-btn" data-jump="${i === 0 && list.length ? 'op-punish' : 'op-traps'}">${esc(x)}</button>`).join('<span aria-hidden="true"> · </span>');
        sum.hidden = false;
        sum.querySelectorAll<HTMLElement>('[data-jump]').forEach(b => (b.onclick = () => document.getElementById(b.dataset.jump!)?.scrollIntoView({ behavior: 'smooth', block: 'start' })));
      }
      bindPunish(el, byId);
    }).catch(() => { if (my === epoch) el.hidden = true; });
  }
  root.querySelectorAll<HTMLElement>('[data-trap-watch]').forEach(x => (x.onclick = () => openTrap(Number(x.dataset.trapWatch), 'watch')));
  root.querySelectorAll<HTMLElement>('[data-trap-practice]').forEach(x => (x.onclick = () => openTrap(Number(x.dataset.trapPractice), 'practice')));
}

// ---------- settings / about ----------
async function renderSettings() {
  const T = t();
  const privacy = await privacyOptionsAvailable();
  root.innerHTML = `
  ${topbar(esc(T.settings), true)}
  <main class="settings">
    <label class="field"><span>${esc(T.language)}</span>
      <select id="lang"><option value="en" ${getLang() === 'en' ? 'selected' : ''}>English</option><option value="ar" ${getLang() === 'ar' ? 'selected' : ''}>العربية</option></select></label>
    <fieldset class="field"><legend>${esc(T.theme)}</legend>
      <div class="seg" role="radiogroup">${(['auto', 'light', 'dark'] as const).map(v => `<label><input type="radio" name="theme" value="${v}" ${themeMode === v ? 'checked' : ''}><span>${esc(T[`theme_${v}`])}</span></label>`).join('')}</div></fieldset>
    <label class="toggle"><input type="checkbox" id="sound" ${soundOn() ? 'checked' : ''}><span>${esc(T.sounds)}</span></label>
    ${privacy ? `<button class="ghost-btn wide" data-act="privacy">${esc(T.privacy)}</button>` : ''}
    <button class="ghost-btn wide" data-act="about">${esc(T.about)}</button>
    <a class="ghost-btn wide" href="${esc(PRIVACY_URL)}" target="_blank" rel="noopener">${esc(T.privacyPolicy)}</a>
    <button class="ghost-btn wide danger" data-act="reset">${esc(T.reset)}</button>
    <p class="fine">${ltr('v' + APP_VERSION)}</p>
  </main>`;
  bindCommon();
  ($('#lang') as HTMLSelectElement).onchange = e => {
    const l = (e.target as HTMLSelectElement).value as Lang;
    setLang(l); void save(KEYS.settings, { lang: l, theme: themeMode, sound: soundOn() }); render();
  };
  root.querySelectorAll<HTMLInputElement>('input[name="theme"]').forEach(r => (r.onchange = () => {
    themeMode = r.value as ThemeMode;
    applyTheme();
    void save(KEYS.settings, { lang: getLang(), theme: themeMode, sound: soundOn() });
  }));
  ($('#sound') as HTMLInputElement).onchange = e => {
    setSoundOn((e.target as HTMLInputElement).checked);
    void save(KEYS.settings, { lang: getLang(), theme: themeMode, sound: soundOn() });
  };
  $('[data-act="privacy"]')?.addEventListener('click', () => void showPrivacyOptions());
  on('[data-act="about"]', () => go('about'));
  on('[data-act="reset"]', async () => {
    for (const k of Object.values(KEYS)) if (k !== KEYS.ads) await remove(k); // the free analysis is not given again
    await removePrefix(`${KEYS.queue}:`);
    await remove(LINE_CHECK_KEY); lineChecks = null;
    try { indexedDB.deleteDatabase('chess-analyzer'); } catch { /* ignore */ }
    report = null; prevBlunder = null; queue = emptyQueue(); games = []; tabGames = null; reviews.clear(); linesMemo.clear();
    profile = { site: 'chesscom', username: '', count: 30, timeClass: 'all' };
    notice = esc(T.resetDone);
    stack = ['onboard']; render();
  });
}

function renderAbout() {
  const T = t();
  root.innerHTML = `
  ${topbar(esc(T.licensesTitle), true)}
  <main class="about" dir="ltr">
    ${getLang() === 'ar' ? `<div dir="rtl" lang="ar"><h2>دكتور الافتتاحيات</h2><p>التطبيق برنامج حر ومفتوح المصدر تحت رخصة GPL-3.0: تقدر تنسخه وتعدّله وتشاركه بنفس الرخصة. محرك التحليل هو Stockfish. مش تابع لـ Chess.com ولا Lichess. النص القانوني الكامل والتراخيص تحت بالإنجليزي.</p></div><hr>` : ''}
    <h2>Opening Doctor ${esc(APP_VERSION)}</h2>
    <p>Free software under the GNU General Public License v3 or later. You may copy, change and share it under that license. Source code: <a href="${esc(SOURCE_URL)}" target="_blank" rel="noopener">${esc(SOURCE_URL)}</a>.</p>
    <p>Written offer: for at least three years from the date you received this app, the complete corresponding source code of any version we distributed is available at the address above, or on request by email at no charge beyond the cost of shipping.</p>
    <p>Additional permission (GPL section 7): as the copyright holder of the Opening Doctor code, the author permits linking it with the Google Mobile Ads SDK and Google Play services. This permission does not apply to third-party GPL code such as Stockfish, which runs as a separate program.</p>
    <h3>Included software</h3>
    <ul>
      <li><b>Stockfish 19</b> chess engine, GPL-3.0, by the Stockfish developers. <a href="https://github.com/official-stockfish/Stockfish" target="_blank" rel="noopener">github.com/official-stockfish/Stockfish</a>. Runs unmodified as a separate program.</li>
      <li><b>stockfish.js</b> (WebAssembly build) by Nathan Rugg and contributors, GPL-3.0. <a href="https://github.com/nmrugg/stockfish.js" target="_blank" rel="noopener">github.com/nmrugg/stockfish.js</a></li>
      <li><b>chess.js</b> by Jeff Hlywa, BSD-2-Clause.</li>
      <li><b>Opening names</b>: lichess-org/chess-openings, CC0-1.0. <b>Popular lines</b>: Lichess opening explorer (explorer.lichess.ovh).</li>
      <li><b>Chess pieces</b> "cburnett" by Colin M.L. Burnett, GPLv2 or later.</li>
      <li><b>IBM Plex Sans / Plex Sans Arabic</b> fonts, SIL Open Font License 1.1.</li>
      <li><b>Capacitor</b> (MIT) and the AdMob plugin by capacitor-community (MIT).</li>
    </ul>
    <p>${esc(t().notAffiliated)} Chess.com and Lichess are trademarks of their owners; this app reads public game data through their published APIs.</p>
    <p>This program comes with ABSOLUTELY NO WARRANTY. Full license text: <a href="https://www.gnu.org/licenses/gpl-3.0.html" target="_blank" rel="noopener">gnu.org/licenses/gpl-3.0</a> (also in the source repository as COPYING).</p>
  </main>`;
  bindCommon();
}

// ---------- theme: automatic (follows the phone), light or dark ----------
type ThemeMode = 'auto' | 'light' | 'dark';
let themeMode: ThemeMode = 'auto';
const darkQuery = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
function applyTheme() {
  const dark = themeMode === 'dark' || (themeMode === 'auto' && !!darkQuery?.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#11171D' : '#F1F4F2');
}
darkQuery?.addEventListener?.('change', () => { if (themeMode === 'auto') applyTheme(); });

// ---------- start ----------
export async function start() {
  const settings = await load<{ lang?: Lang; theme?: ThemeMode; sound?: boolean }>(KEYS.settings, {});
  themeMode = settings.theme ?? 'auto';
  setSoundOn(settings.sound ?? true);
  applyTheme();
  // links from the site's opening pages: /?lang=ar&open=carokann opens that opening in that language
  const qs = new URLSearchParams(location.search);
  const qLang = qs.get('lang') === 'ar' || qs.get('lang') === 'en' ? (qs.get('lang') as Lang) : null;
  setLang(qLang ?? settings.lang ?? defaultLang());
  profile = await load(KEYS.profile, profile);
  report = await load<CoachReport | null>(KEYS.report, null);
  if (report && report.version !== 9) { report = null; notice = esc(t().oldReport); }
  games = await load<GameRecord[]>(KEYS.games, []);
  tabGames = await load<typeof tabGames>(KEYS.tabGames, null);
  for (const [k, v] of Object.entries(await load<Record<string, GameReview>>(KEYS.reviews, {}))) reviews.set(k, v);
  // analyses that were cut short (the page was closed in the background): go on from the saved positions
  const pending = await load<string[]>(KEYS.pendingReviews, []);
  for (const id of pending) { const g = allGames().find(x => x.id === id); if (g && !reviews.has(id)) startReviewJob(g); }
  if (!jobs.size && pending.length) savePending();
  prevBlunder = await load<number | null>(KEYS.prevBlunder, null);
  queue = await loadQueue();
  stack = [report ? 'report' : 'onboard'];
  const openId = qs.get('open'), deep = openId ? LIBRARY.find(o => o.id === openId) : undefined;
  if (deep) { libOpening = deep; stack = ['library', 'opening']; }
  // the site's "from your own games" box: /?user=name&site=lichess fills the form, ready to press Analyze
  const qUser = (qs.get('user') ?? '').trim().slice(0, 40);
  if (qUser && !deep) {
    profile = { ...profile, username: qUser, site: qs.get('site') === 'lichess' ? 'lichess' : 'chesscom' };
    stack = report ? ['report', 'onboard'] : ['onboard'];
  }
  if (qs.has('open') || qs.has('lang') || qs.has('user')) history.replaceState(null, '', location.pathname);
  if (await load<boolean>(KEYS.runCredit, false)) runCredit = true; // paid for, but no report came out yet
  if (!deep && await load<boolean>(KEYS.running, false)) {
    // the last analysis was cut off (page reloaded or closed): back to the form, ready to go on
    void save(KEYS.running, false);
    runCredit = true; void save(KEYS.runCredit, true); // the cut-off run goes on without a new ad (also after another reload)
    notice = esc(t().resumeRun);
    stack = report ? ['report', 'onboard'] : ['onboard'];
  }
  render();
  void initAds();
  void listenLichessLogin(() => { notice = esc(t().lichessConnected); profile.site = 'lichess'; stack = report ? ['report', 'onboard'] : ['onboard']; render(); }, e => { notice = esc(String(e)); render(); });
  if (isNative()) CapApp.addListener('backButton', () => { if (!back()) void CapApp.exitApp(); });
  else {
    // the phone's back gesture: one screen back (go() made a history entry for every screen)
    addEventListener('popstate', () => { back(); });
    // desktop: arrow keys step through the moves of a review or a line (forward is always the right arrow, like a chess board)
    addEventListener('keydown', e => {
      const tgt = e.target as HTMLElement;
      if (e.altKey || e.ctrlKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(tgt.tagName)) return;
      const sel = ({ ArrowRight: '[data-step="next"], [data-k="1"]', ArrowLeft: '[data-step="prev"], [data-k="-1"]', Home: '[data-step="first"]', End: '[data-step="last"]' } as Record<string, string>)[e.key];
      const btn = sel ? root.querySelector<HTMLButtonElement>(sel) : null;
      if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
    });
  }
}
