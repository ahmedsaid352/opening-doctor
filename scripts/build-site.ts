// After `vite build`: static, crawlable pages for openingdoctor.com, written into dist/.
// The app itself is client-rendered, so search engines would see an empty page. This adds:
// - a text block on the home page (the app replaces it when it starts), and an Arabic home page at /ar
// - one page per library opening in English (/openings/<id>) and Arabic (/ar/openings/<id>): idea, main lines,
//   traps, and the mistakes club players make there, all from the app's own data
// - openings index pages, a 404 page, sitemap.xml with hreflang alternates
// Run: npx tsx scripts/build-site.ts
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { LIBRARY, libText, type LibOpening } from '../src/data/library';
import LIB_LINES from '../src/data/libLines.json';
import PUNISH from '../src/data/punish.json';
import { formatLine, type LinesResult } from '../src/analysis/lines';
import { classify } from '../src/stats/openings';
import { gainOf, punishForOpening, sharePct, tidy, type PunishEntry, type PunishTable } from '../src/analysis/punish';
import { dict, type Lang } from '../src/ui/i18n';

const SITE = 'https://openingdoctor.com';
const DIST = new URL('../dist/', import.meta.url).pathname;
const table = tidy(PUNISH as unknown as PunishTable);
const LINES_NOT: Record<string, string[]> = { 'd4 Nf6 c4 g6': ['Grünfeld Defense'] };

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const mv = (s: string) => `<bdi dir="ltr">${esc(s)}</bdi>`;
const pc = (n: number) => `<bdi dir="ltr">${n}%</bdi>`;
const moveLabel = (i: number, san: string) => `${Math.floor(i / 2) + 1}${i % 2 ? '...' : '.'}${san}`;
const strip = (s: string) => s.replace(/[\u2066-\u2069]/g, '');

const S = {
  en: {
    home: 'Home', openings: 'Openings', lines: 'Main lines', linesSub: 'The most played continuations in master games.',
    traps: 'Traps to know', mistakes: 'Mistakes club players make here',
    mistakesSub: (n: number) => `From ${n.toLocaleString('en')} Lichess games between players rated 1100-1700, checked with Stockfish.`,
    cta: (name: string) => `Practice the ${name} in the app`,
    hookTitle: (name: string) => `Do you play the ${name}? See where YOU go wrong`,
    hookBody: 'Type your Chess.com or Lichess username: we go through your last 30 games and show the exact opening move that costs you, on a board, with the fix. Free, in about a minute, no sign-up.',
    hookUser: 'Your username', hookGo: 'Check my games', hookAlt: 'A real report: the costliest opening move in your games, and the right one', starts: 'Starts with', games: 'of master games',
    white: 'White wins', draw: 'draws', black: 'Black wins', forWhite: 'Openings for White', forBlack: 'Openings for Black',
    title: (name: string) => `${name}: main lines, traps and common mistakes | Opening Doctor`,
    desc: (name: string, idea: string) => `${name}: ${idea} Main lines from master games, the classic traps, and the mistakes club players really make, with how to punish them.`,
    idxTitle: 'Chess openings library: main lines, traps and club mistakes | Opening Doctor',
    idxDesc: '18 chess openings with their main lines, traps, and the mistakes players rated 1100-1700 really make, and how to punish them. Free, in English and Arabic.',
    other: 'Other openings', avoid: 'Avoid', play: 'Open the app', lang: 'العربية',
  },
  ar: {
    home: 'الرئيسية', openings: 'الافتتاحيات', lines: 'الخطوط الأساسية', linesSub: 'أكتر الاستمرارات اللي الأساتذة بيلعبوها.',
    traps: 'فخاخ لازم تعرفها', mistakes: 'أخطاء بيعملها لعيبة المستوى المتوسط هنا',
    mistakesSub: (n: number) => `من ${n.toLocaleString('en')} ماتش على Lichess بين لعيبة تقييمهم 1100-1700، ومتراجعة بمحرك Stockfish.`,
    cta: (name: string) => `اتمرّن على ${name} في التطبيق`,
    hookTitle: (name: string) => `بتلعب ${name}؟ اعرف إنت بتغلط فين`,
    hookBody: 'اكتب اسمك على Chess.com أو Lichess: هنراجع آخر 30 ماتش ليك، ونوريك على الرقعة النقلة بالظبط اللي بتخسّرك في الافتتاح، والصح بدالها. ببلاش، في حوالي دقيقة، ومن غير تسجيل.',
    hookUser: 'اسمك على الموقع', hookGo: 'افحص ماتشاتي', hookAlt: 'تقرير حقيقي: أغلى نقلة غلط في افتتاحياتك، والنقلة الصح', starts: 'بيبدأ بـ', games: 'من ماتشات الأساتذة',
    white: 'الأبيض بيكسب', draw: 'تعادل', black: 'الأسود بيكسب', forWhite: 'افتتاحيات للأبيض', forBlack: 'افتتاحيات للأسود',
    title: (name: string) => `${name}: الخطوط الأساسية والفخاخ والأخطاء الشائعة | دكتور الافتتاحيات`,
    desc: (name: string, idea: string) => `${name}: ${idea} الخطوط الأساسية من ماتشات الأساتذة، والفخاخ المشهورة، والأخطاء اللي اللعيبة بيعملوها فعلاً وإزاي تعاقبهم عليها.`,
    idxTitle: 'مكتبة افتتاحيات الشطرنج: الخطوط والفخاخ والأخطاء الشائعة | دكتور الافتتاحيات',
    idxDesc: '18 افتتاح شطرنج بخطوطهم الأساسية وفخاخهم، والأخطاء اللي لعيبة 1100-1700 بيعملوها فعلاً وإزاي تعاقبهم عليها. مجاني، بالعربي والإنجليزي.',
    other: 'افتتاحيات تانية', avoid: 'خلي بالك من', play: 'افتح التطبيق', lang: 'English',
  },
};

const nameOf = (o: LibOpening, l: Lang) => (l === 'ar' ? o.nameAr : o.name);
const pathOf = (l: Lang, rest: string) => (l === 'ar' ? `/ar${rest}` : rest || '/');

function gainText(e: PunishEntry, l: Lang): string {
  const T = dict(l), g = gainOf(e);
  if (g.kind === 'mate') return T.gainMate(g.n);
  if (g.kind === 'edge') return T.gainEdge(g.pawns);
  const list = (o: Partial<Record<string, number>>) => ['q', 'r', 'b', 'n', 'p'].filter(k => o[k]).map(k => T.piece(k, o[k]!)).join(T.and);
  return g.back ? T.gainBack(list(g.won)) : T.gainMat(list(g.won), list(g.lost));
}
function mistakeText(e: PunishEntry, l: Lang): string {
  const T = dict(l);
  const m = moveLabel(e.p.length, e.m), ans = moveLabel(e.p.length + 1, e.pv[0]);
  const found = e.f === undefined ? '' : ' ' + (e.f < 50 ? T.punishFound(e.f) : T.punishFoundMany(e.f));
  return strip(`${T.punishCard(m, sharePct(e), T.cls[e.cls])} ${T.punishHow(ans, gainText(e, l))}${found}`);
}
/** Moves inside a sentence kept left-to-right (Arabic pages). */
const richText = (s: string) => esc(s).replace(/(\d+\.{1,3})?(O-O(-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](=[QRBN])?)[+#]?[?!]*/g, x => `<bdi dir="ltr">${x}</bdi>`).replace(/\d+%/g, x => `<bdi dir="ltr">${x}</bdi>`);

const CSS = `
:root{--paper:#F1F4F2;--card:#fff;--ink:#1D2B3A;--ink2:#4A5866;--line:#D5DDD8;--teal:#0F7C78;--amber:#E0A019}
@media (prefers-color-scheme:dark){:root{--paper:#121A20;--card:#1A242C;--ink:#E6ECEA;--ink2:#A9B6BD;--line:#2B3842;--teal:#3DBDB4}}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);font:16px/1.6 "IBM Plex Sans","IBM Plex Sans Arabic",system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}
.wrap{max-width:720px;margin:0 auto;padding:16px 16px 48px}header.top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:8px 0 16px}
header.top a{color:var(--ink);text-decoration:none;font-weight:600}nav.crumbs{font-size:14px;color:var(--ink2);margin-bottom:8px}nav.crumbs a{color:var(--ink2)}
h1{font-size:28px;line-height:1.25;margin:8px 0 12px}h2{font-size:20px;margin:32px 0 8px}p.sub{color:var(--ink2);margin:0 0 12px;font-size:15px}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px;margin:12px 0}
ol,ul{padding-inline-start:20px}li{margin:8px 0}.moves{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:14px;color:var(--ink)}
.cta{display:inline-block;background:var(--teal);color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600;margin:12px 0}
.hook{border:2px solid var(--teal)}.hook h2{margin:0 0 8px}.hook img{display:block;width:100%;max-width:300px;height:auto;margin:8px auto 12px;border-radius:12px;border:1px solid var(--line)}
.hook-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center}.hook-row input,.hook-row select{font:inherit;padding:11px 12px;border-radius:10px;border:1px solid var(--line);background:var(--paper);color:var(--ink)}.hook-row input{flex:1;min-width:160px}.hook-row .cta{margin:0;border:0;cursor:pointer;font:inherit;font-weight:600}
.cta.ghost{background:none;color:var(--teal);border:1px solid var(--teal)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;padding:0;list-style:none}.grid a{display:block;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px;color:var(--ink);text-decoration:none}
.grid small{display:block;color:var(--ink2)}footer{margin-top:40px;font-size:14px;color:var(--ink2)}footer a{color:var(--ink2)}
`;

function page(l: Lang, o: { path: string; alt: string; title: string; desc: string; body: string; jsonld?: object[] }): string {
  const other: Lang = l === 'ar' ? 'en' : 'ar';
  const T = S[l];
  return `<!DOCTYPE html>
<html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="description" content="${esc(o.desc)}">
<link rel="canonical" href="${SITE}${o.path}">
<link rel="alternate" hreflang="${l}" href="${SITE}${o.path}">
<link rel="alternate" hreflang="${other}" href="${SITE}${o.alt}">
<link rel="alternate" hreflang="x-default" href="${SITE}${l === 'en' ? o.path : o.alt}">
<meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.desc)}">
<meta property="og:url" content="${SITE}${o.path}"><meta property="og:type" content="article"><meta property="og:locale" content="${l === 'ar' ? 'ar_EG' : 'en_US'}">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<meta name="google-adsense-account" content="ca-pub-9939843540754952">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9939843540754952" crossorigin="anonymous"></script>
<style>${CSS}</style>
${(o.jsonld ?? []).map(j => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('\n')}
</head>
<body><div class="wrap">
<header class="top"><a href="${pathOf(l, '')}">${l === 'ar' ? 'دكتور الافتتاحيات' : 'Opening Doctor'}</a><a href="${o.alt}" hreflang="${other}" lang="${other}">${T.lang}</a></header>
${o.body}
<footer><a href="${pathOf(l, '/openings')}">${T.openings}</a> · <a href="/privacy">${l === 'ar' ? 'سياسة الخصوصية' : 'Privacy policy'}</a> · <a href="https://github.com/ahmedsaid352/opening-doctor">GitHub</a><br>${l === 'ar' ? 'مش تابع لـ Chess.com ولا Lichess.' : 'Not affiliated with Chess.com or Lichess.'}</footer>
</div></body></html>
`;
}

const crumbs = (l: Lang, items: [string, string][]) => ({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE + path })),
});

const lineName = (moves: string[]) => {
  const tag = classify(moves);
  return tag ? (tag.variation ? tag.variation.split(', ').slice(0, 2).join(', ') : tag.name).replace(/[<>&]/g, '') : '';
};
function openingPage(o: LibOpening, l: Lang): string {
  const T = S[l], name = nameOf(o, l), idea = libText(o.idea, l), key = o.root.join(' ');
  const res = (LIB_LINES as unknown as Record<string, LinesResult>)[key];
  const not = LINES_NOT[key] ?? [];
  const lines = (res?.lines ?? []).filter(x => !not.includes(classify(x.moves)?.family ?? ''));
  const mistakes = punishForOpening(table, o.root, o.color, 5);
  const path = pathOf(l, `/openings/${o.id}`), alt = pathOf(l === 'ar' ? 'en' : 'ar', `/openings/${o.id}`);
  const app = `/?open=${o.id}${l === 'ar' ? '&lang=ar' : ''}`;
  const others = LIBRARY.filter(x => x.id !== o.id).map(x => `<li><a href="${pathOf(l, `/openings/${x.id}`)}">${esc(nameOf(x, l))}</a></li>`).join('');
  const body = `
<nav class="crumbs"><a href="${pathOf(l, '')}">${T.home}</a> › <a href="${pathOf(l, '/openings')}">${T.openings}</a> › ${esc(name)}</nav>
<h1>${esc(name)}</h1>
<p>${richText(idea)}</p>
<p class="sub">${T.starts} <span class="moves">${mv(formatLine(o.root))}</span></p>
<form class="hook card" action="/" method="get">
<h2>${esc(T.hookTitle(name))}</h2>
<p>${esc(T.hookBody)}</p>
<img src="/img/report-leak-${l}.jpg" width="390" height="546" alt="${esc(T.hookAlt)}" loading="lazy">
<div class="hook-row"><select name="site" aria-label="Site"><option value="chesscom">Chess.com</option><option value="lichess">Lichess</option></select>
<input name="user" required dir="ltr" autocapitalize="none" spellcheck="false" placeholder="${esc(T.hookUser)}" aria-label="${esc(T.hookUser)}">
${l === 'ar' ? '<input type="hidden" name="lang" value="ar">' : ''}<button type="submit" class="cta">${esc(T.hookGo)}</button></div>
</form>
<a class="cta ghost" href="${app}">${esc(T.cta(name))}</a>
${lines.length ? `<h2>${T.lines}</h2><p class="sub">${T.linesSub}</p><ol>${lines.map(x => `<li>${lineName(x.moves) ? `<b dir="ltr">${lineName(x.moves)}</b><br>` : ''}<span class="moves">${mv(formatLine(x.moves))}</span>${x.games ? `<br><small>${x.share < 1 ? (l === 'ar' ? 'أقل من ' : '&lt;') + pc(1) : pc(x.share)} ${T.games} · ${T.white} ${pc(x.whitePct)} · ${T.draw} ${pc(x.drawPct)} · ${T.black} ${pc(x.blackPct)}</small>` : ''}</li>`).join('')}</ol>` : ''}
${o.traps.length ? `<h2>${T.traps}</h2>${o.traps.map(tr => `<div class="card"><h3>${esc(libText(tr.name, l))}</h3><p class="moves">${mv(formatLine(tr.moves))}</p><p>${richText(libText(tr.idea, l))}</p></div>`).join('')}` : ''}
${mistakes.length ? `<h2>${T.mistakes}</h2><p class="sub">${esc(T.mistakesSub(table.games))}</p>${mistakes.map(e => `<div class="card"><p class="moves">${mv(formatLine([...e.p, e.m]))}</p><p>${richText(mistakeText(e, l))}</p></div>`).join('')}` : ''}
<a class="cta" href="${app}">${esc(T.cta(name))}</a>
<h2>${T.other}</h2><ul class="grid">${others}</ul>`;
  return page(l, {
    path, alt, title: T.title(name), desc: T.desc(name, idea).slice(0, 300), body,
    jsonld: [crumbs(l, [[T.home, pathOf(l, '')], [T.openings, pathOf(l, '/openings')], [name, path]]), {
      '@context': 'https://schema.org', '@type': 'Article', headline: T.title(name).split(' | ')[0], inLanguage: l,
      about: { '@type': 'Thing', name: o.name }, publisher: { '@type': 'Organization', name: 'Opening Doctor', url: SITE },
      mainEntityOfPage: SITE + path,
    }],
  });
}

function indexPage(l: Lang): string {
  const T = S[l];
  const group = (c: 'white' | 'black') => LIBRARY.filter(o => o.color === c).map(o =>
    `<li><a href="${pathOf(l, `/openings/${o.id}`)}">${esc(nameOf(o, l))}<small class="moves">${mv(formatLine(o.root))}</small></a></li>`).join('');
  const body = `<nav class="crumbs"><a href="${pathOf(l, '')}">${T.home}</a> › ${T.openings}</nav>
<h1>${l === 'ar' ? 'مكتبة افتتاحيات الشطرنج' : 'Chess openings library'}</h1><p>${esc(T.idxDesc)}</p>
<h2>${T.forWhite}</h2><ul class="grid">${group('white')}</ul><h2>${T.forBlack}</h2><ul class="grid">${group('black')}</ul>
<a class="cta" href="/${l === 'ar' ? '?lang=ar' : ''}">${T.play}</a>`;
  return page(l, { path: pathOf(l, '/openings'), alt: pathOf(l === 'ar' ? 'en' : 'ar', '/openings'), title: T.idxTitle, desc: T.idxDesc, body,
    jsonld: [crumbs(l, [[T.home, pathOf(l, '')], [T.openings, pathOf(l, '/openings')]])] });
}

// ---------- home page text (inside #app; the app replaces it when it starts) ----------
const HOME = {
  en: { h1: 'Find the opening move you keep getting wrong', p: 'Opening Doctor checks your recent Chess.com or Lichess games with the Stockfish engine, right in your browser, and shows the one opening move you repeat that costs you games, with the better move and a drill to fix it. Free, in English and Arabic.',
    li: ['Your #1 opening leak, on a board, with the better move', 'Punish their mistakes: the slips players rated 1100-1700 really make in your openings, from 1,000,000 games', 'An openings library: 18 openings with main lines, traps and a short course', 'Win, draw and loss for every opening you play'], start: 'Start: type your username', lib: 'Browse the openings library' },
  ar: { h1: 'اعرف النقلة اللي بتغلط فيها كل مرة في الافتتاح', p: 'دكتور الافتتاحيات بيفحص آخر ماتشاتك على Chess.com أو Lichess بمحرك Stockfish جوه المتصفح، ويقولك النقلة اللي بتكررها وبتخسّرك، والنقلة الأحسن، وتمرين يصلّحها. مجاني، بالعربي والإنجليزي.',
    li: ['أكبر ثغرة في افتتاحياتك على الرقعة، والنقلة الأحسن', 'عاقب أخطاء خصومك: الأخطاء اللي لعيبة 1100-1700 بيعملوها فعلاً في افتتاحياتك، من مليون ماتش', 'مكتبة افتتاحيات: 18 افتتاح بخطوطهم الأساسية وفخاخهم وكورس قصير', 'المكسب والتعادل والخسارة لكل افتتاح بتلعبه'], start: 'ابدأ: اكتب اسم المستخدم بتاعك', lib: 'تصفّح مكتبة الافتتاحيات' },
};
const homeBlock = (l: Lang, appHref: string) => {
  const h = HOME[l];
  return `<main class="seo-static" style="max-width:560px;margin:0 auto;padding:24px 16px">
<h1>${esc(h.h1)}</h1><p>${esc(h.p)}</p><ul>${h.li.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
<p><a href="${appHref}">${esc(h.start)}</a> · <a href="${pathOf(l, '/openings')}">${esc(h.lib)}</a></p>
<ul>${LIBRARY.map(o => `<li><a href="${pathOf(l, `/openings/${o.id}`)}">${esc(nameOf(o, l))}</a></li>`).join('')}</ul></main>`;
};
const appLd = (l: Lang) => ({
  '@context': 'https://schema.org', '@type': 'WebApplication', name: l === 'ar' ? 'دكتور الافتتاحيات' : 'Opening Doctor',
  alternateName: l === 'ar' ? 'Opening Doctor' : 'دكتور الافتتاحيات', url: SITE + pathOf(l, ''), applicationCategory: 'GameApplication',
  operatingSystem: 'Web, Android', inLanguage: ['en', 'ar'], description: HOME[l].p, offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
});

const write = (rel: string, html: string) => { const f = DIST + rel; mkdirSync(f.slice(0, f.lastIndexOf('/')), { recursive: true }); writeFileSync(f, html); };

// home (en): the built index.html with the text block and alternates
// AdSense goes on the web build only: the Android app is built from the same index.html and uses AdMob
const ADSENSE = '<meta name="google-adsense-account" content="ca-pub-9939843540754952">\n  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9939843540754952" crossorigin="anonymous"></script>';
let index = readFileSync(DIST + 'index.html', 'utf8');
index = index
  .replace('</head>', `  ${ADSENSE}\n</head>`)
  .replace('<div id="app"></div>', `<div id="app">${homeBlock('en', '/')}</div>`)
  .replace('<link rel="canonical" href="https://openingdoctor.com/" />',
    `<link rel="canonical" href="${SITE}/" />\n  <link rel="alternate" hreflang="en" href="${SITE}/" />\n  <link rel="alternate" hreflang="ar" href="${SITE}/ar" />\n  <link rel="alternate" hreflang="x-default" href="${SITE}/" />\n  <script type="application/ld+json">${JSON.stringify(appLd('en'))}</script>`);
writeFileSync(DIST + 'index.html', index);

// home (ar): a static page that sends people into the app in Arabic
write('ar.html', page('ar', { path: '/ar', alt: '/', title: 'دكتور الافتتاحيات: اعرف بتغلط فين في الافتتاح', desc: HOME.ar.p,
  body: homeBlock('ar', '/?lang=ar').replace('class="seo-static" style="max-width:560px;margin:0 auto;padding:24px 16px"', 'class="seo-static"')
    .replace(`<p><a href="/?lang=ar">`, `<a class="cta" href="/?lang=ar">${esc(HOME.ar.start)}</a><p><a href="/?lang=ar">`), jsonld: [appLd('ar')] }));

const urls: { path: string; alt: string }[] = [{ path: '/', alt: '/ar' }, { path: '/ar', alt: '/' }];
for (const l of ['en', 'ar'] as Lang[]) {
  write(`${l === 'ar' ? 'ar/' : ''}openings.html`, indexPage(l));
  urls.push({ path: pathOf(l, '/openings'), alt: pathOf(l === 'ar' ? 'en' : 'ar', '/openings') });
  for (const o of LIBRARY) {
    write(`${l === 'ar' ? 'ar/' : ''}openings/${o.id}.html`, openingPage(o, l));
    urls.push({ path: pathOf(l, `/openings/${o.id}`), alt: pathOf(l === 'ar' ? 'en' : 'ar', `/openings/${o.id}`) });
  }
}

write('404.html', page('en', { path: '/404', alt: '/ar', title: 'Page not found | Opening Doctor', desc: 'Page not found.',
  body: `<h1>Page not found · الصفحة مش موجودة</h1><p><a class="cta" href="/">Opening Doctor</a> <a class="cta" href="/?lang=ar">دكتور الافتتاحيات</a></p>` }).replace('<link rel="canonical"', '<meta name="robots" content="noindex">\n<link rel="x-canonical"'));

const today = new Date().toISOString().slice(0, 10);
const langOf = (p: string) => (p.startsWith('/ar') ? 'ar' : 'en');
writeFileSync(DIST + 'sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${urls.map(u => `  <url><loc>${SITE}${u.path}</loc><lastmod>${today}</lastmod>
    <xhtml:link rel="alternate" hreflang="${langOf(u.path)}" href="${SITE}${u.path}"/>
    <xhtml:link rel="alternate" hreflang="${langOf(u.alt)}" href="${SITE}${u.alt}"/>
  </url>`).join('\n')}
  <url><loc>${SITE}/privacy</loc><lastmod>${today}</lastmod></url>
</urlset>
`);
console.log(`site pages: ${urls.length} + privacy, 404`);
