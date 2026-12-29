// Renderer: the binder (My cards or one album, with side tabs), the card window, search, and the parent view.
/* global api */                                 // provided by preload.js
const FLAG = { en: '🇬🇧', it: '🇮🇹', es: '🇪🇸', pt: '🇵🇹', fr: '🇫🇷', de: '🇩🇪', ja: '🇯🇵' };
const LANGS = { en: ['en', 'it', 'es', 'pt', 'fr', 'de'], ja: ['ja'] };
const DAY = 864e5;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = x => x == null ? '–' : '€' + x.toFixed(2);
const app = $('#app'), modal = $('#modal');

// The collection: albums on the shelf, one entry per physical card ("copy"), and his playing decks.
// A copy with "deck" (a deck's id) is in that deck, not in the binder: albums, the Pokédex and search count only
// binder copies; My cards and Prices count everything he owns. A deck: { id, name, energy: { Fighting: 18 },
// want: [{ db, id, n, name, img, qty }] } (cards still to get for it; basic Energy is only a count per type).
let col = { v: 1, albums: [], copies: [], decks: [] };
let view = { name: 'mine' };
let tick = 0;                                    // drops renders that were overtaken by a newer one
const setCache = {}, seen = {}, prices = {};
const getSet = async (db, id) => setCache[`${db}:${id}`] || (setCache[`${db}:${id}`] = await api.set(db, id));   // written out in full: the old iPad's Safari can't read the short form
const save = () => api.save(col);
const copiesOf = (db, id) => col.copies.filter(c => c.db === db && c.id === id);
const binderOf = (db, id) => col.copies.filter(c => c.db === db && c.id === id && !c.deck);
const deckOf = (db, id) => col.copies.filter(c => c.db === db && c.id === id && c.deck);
// Cards bought for him but not given yet (col.pending, filled by scripts/import-orders.mjs; Prices → "📬 To give"):
// { db, id, set, setName, n, name, img, order, paid, alt?, sure? }. He doesn't know about them: they never count as his.
// With the switch on (localStorage.pendDots), an empty album pocket of such a card gets a small dot after its number.
const pendingOf = (db, id) => (col.pending || []).filter(p => p.db === db && p.id === id);
const pendDots = () => localStorage.pendDots !== '0';
// The Pokédex numbers of those cards (for the Pokédex wish list); their details are looked up once.
async function pendingDex() {
  const l = col.pending || [], need = l.filter(p => !info[`${p.db}:${p.id}`]);
  for (const db of ['en', 'ja']) { const ids = [...new Set(need.filter(p => p.db === db).map(p => p.id))]; if (ids.length) await loadInfo(db, ids); }
  return new Set([].concat(...l.map(p => info[`${p.db}:${p.id}`]?.dex || [])));
}
// Copy source: 'pull' (default, packs/promos), 'sealed' (precon/battle deck, c.sealed = deck box name), or 'bought' (Cardmarket single, c.bought = true).
const copySrc = c => c.sealed ? 'sealed' : c.bought ? 'bought' : 'pull';
const takePending = (db, id) => { const l = col.pending || [], i = l.findIndex(p => p.db === db && p.id === id); return i > -1 ? l.splice(i, 1)[0] : null; };
const albumHave = a => new Set(col.copies.filter(c => c.db === a.db && c.set === a.id && c.main && !c.deck).map(c => c.id)).size;
// Albums in the side tabs: only those with at least one of his cards in the binder, plus the one open now
// (so a new album can be filled). Empty albums stay in the collection file, just hidden.
// Newest set first by release date (2026-12-12; sets without a date last, in the sets list's order).
const shelfAlbums = () => col.albums.filter(a => col.copies.some(c => c.db === a.db && c.set === a.id && !c.deck) || (view.name === 'album' && view.db === a.db && view.id === a.id))
  .sort((x, y) => { const a = setMeta[`${x.db}:${x.id}`] || {}, b = setMeta[`${y.db}:${y.id}`] || {}; return (b.date || '').localeCompare(a.date || '') || (a.rank === undefined ? 1e4 : a.rank) - (b.rank === undefined ? 1e4 : b.rank); });
// Each set's release date, list position and size with its secret cards, from api.sets (loadSetMeta at start).
let setMeta = {};
async function loadSetMeta() {
  for (const db of ['en', 'ja']) (await api.sets(db).catch(() => [])).forEach((s, i) => { setMeta[`${db}:${s.id}`] = Object.assign({}, s, { rank: i }); });
  // An album saved with size 0 (promo sets: TCGdex's list says 0, so "1/0" and a full bar) takes it from the set's own card list.
  let fixed = false;
  for (const a of col.albums.filter(x => !x.official)) { const s = await getSet(a.db, a.id).catch(() => null); if (s && s.official) { a.official = s.official; fixed = true; } }
  if (fixed && !window.VIEWER) save();
  render();
}
const secretHave = a => new Set(col.copies.filter(c => c.db === a.db && c.set === a.id && !c.main && !c.deck).map(c => c.id)).size;
// A set's bar in two parts (side column and album header): green = the set (up to its official number), gold = its secret cards;
// both together are the master set (2026-12-12).
const splitBar = (have, off, extra, sec) => `<span class="bar split"><span style="flex:${off || 1}"><i style="width:${off ? Math.max(3, have / off * 100) : 0}%"></i></span>${sec ? `<span class="gold" style="flex:${Math.max(sec, off * .15)}"><i style="width:${extra ? Math.max(8, extra / sec * 100) : 0}%"></i></span>` : ''}</span>`;
// The ⓘ beside an album's name (2026-12-12, option B of mockups/set-head.html without the rarity list): the set and the
// master set with %, release date, his cards of it in the binder, holos, doubles, in decks, languages.
function setInfo(set, a, have, extra) {
  const off = set.official, sec = set.cards.length - off, all = have + extra, tot = off + sec, pc = (h, t) => t ? Math.round(h / t * 100) : 0;
  const bin = col.copies.filter(c => c.db === a.db && c.set === a.id && !c.deck), inDeck = col.copies.filter(c => c.db === a.db && c.set === a.id && c.deck).length;
  const per = {}, langs = {}; bin.forEach(c => { per[c.id] = (per[c.id] || 0) + 1; langs[c.lang] = (langs[c.lang] || 0) + 1; });
  const doubles = Object.values(per).filter(n => n > 1).length, holo = bin.filter(c => c.ver === 'holo').length, m = setMeta[`${a.db}:${a.id}`] || {};
  const date = m.date ? new Date(m.date).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  const chip = s => `<span class="chip">${s}</span>`;
  const pop = menuOpen === 'info' ? `<div class="menu setinfo"><div class="tiles"><div><small>The set</small><b>${have} / ${off}</b><small>${pc(have, off)}%</small></div>`
    + (sec ? `<div class="g"><small>★ Master set</small><b>${all} / ${tot}</b><small>${pc(all, tot)}%</small></div>` : '') + '</div><div class="chips">'
    + (date ? chip(`📅 ${date}`) : '') + chip(`🃏 ${bin.length} card${bin.length === 1 ? '' : 's'} in the binder`) + (holo ? chip(`✨ ${holo} holo`) : '') + (doubles ? chip(`×2 ${doubles} double${doubles === 1 ? '' : 's'}`) : '')
    + (inDeck ? chip(`🎴 ${inDeck} in decks`) : '') + Object.entries(langs).map(([l, n]) => chip(`${FLAG[l] || l} ${n}`)).join('') + '</div></div>' : '';
  return `<div class="mwrap"><button class="info ${menuOpen === 'info' ? 'open' : ''}" data-menu="info" title="About this set">i</button>${pop}</div>`;
}
const mineCount = () => new Set(col.copies.map(c => `${c.db}:${c.id}`)).size;

// There is no shelf screen: "Albums" (header, logo, "← Albums" in search) goes back to the binder he was last in,
// on the same page; at the start, "My cards".
let lastAlbums = view;
function go(v) {
  if (['albums', 'shelf', 'decks'].includes(v.name)) v = lastAlbums;
  if (['mine', 'album', 'dex', 'deck'].includes(v.name)) lastAlbums = v;
  if (v.name !== 'search') deckAdd = null;          // "＋ Add cards" to a deck lasts only while searching for them
  typeOpen = false; menuOpen = null; closeTa();
  view = v; if (v.name !== 'search') $('#q').value = ''; window.scrollTo(0, 0); render(); }

// ---------- pictures ----------
// TCGdex pictures end in "/low.webp" or "/high.webp"; where TCGdex has none, pokemontcg.io's in ".png" / "_hires.png"
// and Pokellector's in ".thumb.png" / ".png". All go through "pic:", which keeps a copy on this Mac (main.js).
// The iPad site (ipad/ipad.js) sets window.PIC_URL instead: its pictures come straight from the web.
const onDisk = window.PIC_URL || (u => 'pic://c/x?u=' + encodeURIComponent(u));
// Pictures shipped with the app ("cards/mfb/10.jpg", saved from Bulbapedia, which blocks downloads) load as they are.
const picUrl = (img, q = 'low') => img.startsWith('cards/') ? img : onDisk(img.includes('pokemontcg.io') ? `${img}${q === 'high' ? '_hires' : ''}.png`
  : img.includes('pokellector.com') ? `${img}${q === 'high' ? '' : '.thumb'}.png` : `${img}/${q}.webp`);
const picSrc = (card, lang, q = 'low') => card.db === 'en' && lang && lang !== 'en' ? picUrl(card.img.replace('/en/', `/${lang}/`), q) : picUrl(card.img, q);
function pic(card, lang, q = 'low') {
  if (!card.img) return `<div class="noimg"><b>${esc(card.name)}</b><span>${esc(card.n || '')}</span></div>`;
  // q 'auto' (search results): the small picture on a normal screen, the big one only on a Retina one (it is 3–90× heavier).
  const hd = q === 'auto' ? ` srcset="${picSrc(card, lang)} 1x, ${picSrc(card, lang, 'high')} 2x"` : ''; if (hd) q = 'low';
  const en = picUrl(card.img, q), src = picSrc(card, lang, q);
  return `<img loading="lazy" decoding="async" src="${src}"${hd} ${src !== en ? `data-fb="${en}"` : ''} alt="${esc(card.name)}">`;
}
// A picture that fails to load falls back to the English one, then to a plain placeholder.
document.addEventListener('error', ev => {
  const t = ev.target; if (t.tagName === 'IMG' && t.closest('.setlist')) return t.remove();   // a missing set logo
  if (t.tagName === 'IMG' && t.closest('.rail .set')) return t.replaceWith(Object.assign(document.createElement('span'), { className: 'lg', textContent: '📘' }));
  if (t.tagName !== 'IMG' || !t.closest('.cd, .big, td')) return;
  if (t.dataset.fb) { t.removeAttribute('srcset'); t.src = t.dataset.fb; delete t.dataset.fb; }
  else t.outerHTML = `<div class="noimg"><b>${esc(t.alt)}</b></div>`;
}, true);

// opts: away (his only copies are in decks: faded, blue 🎴 and "in a deck"), inDecks (how many more are in decks: "🎴 2"),
// need (a deck still wants N: blue dashed frame), own (search: green ✓), plain (shown in colour though not owned).
function pocket(card, copies, label, opts = {}) {
  seen[`${card.db}:${card.id}`] = card;
  const have = copies.length > 0, langs = [...new Set(copies.map(c => c.lang))];
  const chips = (have ? langs.map(l => `<span>${FLAG[l] || l}</span>`).join('') + (copies.some(c => c.ver !== 'normal') ? '<span>✨</span>' : '') + (copies.length > 1 ? `<span class="x">×${copies.length}</span>` : '') : '')
    + (opts.away ? '<span class="dk">in a deck</span>' : '') + (opts.inDecks ? `<span class="dk">🎴 ${opts.inDecks}</span>` : '') + (opts.need ? `<span class="dk">need ${opts.need}</span>` : '');
  const attrs = opts.attrs || `data-card="${esc(card.db)}:${esc(card.id)}"`;
  const ghost = !have && !opts.plain && !opts.need;   // search results are shown in colour even when not owned
  const cls = (opts.need && !have ? 'want' : ghost ? `miss${opts.away ? ' indeck' : ''}` : 'have') + (have && fresh.has(`${card.db}:${card.id}`) ? ' fresh' : '');
  return `<button class="cd ${cls}" ${attrs}><div class="pic">${pic(card, have ? copies[0].lang : null, opts.q)}${ghost && !opts.away ? `<span class="num"><i>${esc(label)}${opts.dot ? '<b class="dt"></b>' : ''}</i></span>` : ''}${chips ? `<div class="bd">${chips}</div>` : ''}${opts.own ? '<span class="own">✓</span>' : opts.away ? '<span class="own dk">🎴</span>' : ''}</div>
    <div class="cap">${esc(opts.cap ?? `${label} ${card.name}`)}</div></button>`;
}

// ---------- binder (the only screen on the kid side: "My cards" or one album) ----------
// count: "4 of 196" or "38 cards"; ctrl: the show / sort buttons in the title bar; logo: the set's logo, before its name.
// The type filter is the "Types ▾" button in the title bar.
// 4 pockets a row (12-pocket pages) when the window is wide enough for the cards to stay nearly as big as with 3
// (the numbers match --chrome and --aside in app.css).
function colsNow() {
  const ch = c => Math.min((innerHeight - CHROME - (twoRows() ? TWO_ROWS : 0)) / 3, (innerWidth - 600 - c * 24) / (2 * c) * 1.37);
  return ch(4) >= ch(3) * 0.9 ? 4 : 3;
}
const CHROME = window.VIEWER ? 290 : 360;          // = --chrome in app.css / ipad.css
// An album's title bar on a smaller screen (the laptop): its buttons go on their own row under the name, so they don't
// cover "33 of 103 found · ★ 34 of 141 master set" (2026-12-13); the pages get that row's height less.
const TWO_ROWS = 64, twoRows = () => !window.VIEWER && view.name === 'album' && innerWidth < 2000;
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => ['album', 'mine', 'dex'].includes(view.name) && render(), 150); });
// Small drawn icons for the buttons.
const svg = (d, sz, w) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  l: svg('<path d="M15 5l-7 7 7 7"/>', 30, 2.6), r: svg('<path d="M9 5l7 7-7 7"/>', 30, 2.6),
  sort: svg('<path d="M7 4v16M3.5 16.5L7 20l3.5-3.5M17 20V4M13.5 7.5L17 4l3.5 3.5"/>', 16, 2.2), down: svg('<path d="M6 9l6 6 6-6"/>', 13, 3),
  euro: svg('<path d="M18 6.5A7 7 0 1 0 18 17.5M4 10h10M4 14h9"/>', 17, 2.2), plus: svg('<path d="M12 5v14M5 12h14"/>', 16, 3),
  trash: svg('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 16, 2.2), x: svg('<path d="M6 6l12 12M18 6L6 18"/>', 18, 2.6),
  back: svg('<path d="M15 5l-7 7 7 7"/>', 22, 2.6), pen: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 16, 2.2),
};
// Under the binder: one dot per spread (the open one long and yellow), or a slim track when there are too many to count.
function pageDots(spreads) {
  if (spreads < 2) return '<div class="dots"></div>';
  const label = `<span>Pages ${view.page * 2 + 1}–${view.page * 2 + 2} of ${spreads * 2}</span>`;
  if (spreads > 16) return `<div class="dots"><button class="track" data-track="${spreads}" title="Jump to a page"><i style="left:${view.page / spreads * 100}%;width:${Math.max(2, 100 / spreads)}%"></i></button>${label}</div>`;
  return `<div class="dots">${Array.from({ length: spreads }, (_, i) => `<button class="${i === view.page ? 'on' : ''}" data-pgto="${i}" title="Pages ${i * 2 + 1}–${i * 2 + 2}"></button>`).join('')}${label}</div>`;
}
let turn = 0;                                       // 1 / -1: the page was just turned that way (the pages slide in)
// have / total: a green progress bar under the title (albums, Pokédex); count: the text beside it.
function binderHtml({ title, slots, tabKey, count, ctrl = '', logo, have, total, bar: split, info = '' }) {
  const cols = colsNow(), per = cols * 3, spreads = Math.max(1, Math.ceil(slots.length / (2 * per)));
  view.page = Math.max(0, Math.min(spreads - 1, view.page || 0));
  // A slot may be a function (the Pokédex's 1025): only the pockets of the two pages shown are built.
  const pg = k => `<div class="pg">${slots.slice((view.page * 2 + k) * per, (view.page * 2 + k + 1) * per).map(s => typeof s === 'function' ? s() : s).join('')}</div>`;
  const prev = `<button data-pg="-1" ${view.page === 0 ? 'disabled' : ''} title="Previous pages">${ICON.l}</button>`, next = `<button data-pg="1" ${view.page >= spreads - 1 ? 'disabled' : ''} title="Next pages">${ICON.r}</button>`;
  const bar = split || (total ? `<span class="bar"><i style="width:${Math.max(2, Math.min(100, have / total * 100))}%"></i></span>` : '');
  // Slide only when the pages really changed (→ on the last pages, ← on the first ones: nothing moves).
  const moved = view.page !== view.shown, anim = !moved ? '' : turn > 0 ? 'turn-next' : turn < 0 ? 'turn-prev' : ''; turn = 0; view.shown = view.page;
  const two = twoRows();
  return `<div class="wrap" style="--cols:${cols}${two ? `;--chrome:${CHROME + TWO_ROWS}px` : ''}">
    ${rail(tabKey)}
    <div class="col"><div class="top ${two ? 'two' : ''}">${logo ? `<img class="logo" src="${logo}.png" alt="">` : ''}<div class="tt ${info && menuOpen === 'info' ? 'popped' : ''}">${info ?`<div class="hn"><h1>${esc(title)}</h1>${info}</div>` : `<h1>${esc(title)}</h1>`}<div class="prog">${bar}<span>${count}</span></div></div>
      <span class="grow"></span>${typeMenu()}${ctrl}</div>
      <div class="row"><div class="snav">${prev}</div><div class="binder ${anim}">${pg(0)}<div class="rings"><i></i><i></i><i></i></div>${pg(1)}</div><div class="snav">${next}</div></div>
      ${pageDots(spreads)}</div></div>`;
}

async function renderAlbum() {
  const t = ++tick, a = col.albums.find(x => x.db === view.db && x.id === view.id);
  let set; try { set = await getSet(view.db, view.id); } catch { return fail(); }
  if (t !== tick) return;
  // Which pockets show (all / his / missing, picked types) and their order; each card keeps its own number and ★ for secret cards.
  const q = (view.find || '').trim();
  const every = set.cards.map((c, i) => ({ c: { ...c, db: view.db }, i, mine: binderOf(view.db, c.id), away: deckOf(view.db, c.id).length })).filter(x => found(x.c));
  const typed = every.filter(x => typeOk(inf(x))), counts = { all: typed.length, mine: typed.filter(x => x.mine.length).length };
  const buy = x => !x.mine.length && !x.away && !pendingOf(x.c.db, x.c.id).length;
  counts.missing = counts.all - counts.mine; counts.buy = typed.filter(buy).length;
  const all = every.filter(x => show === 'all' || (show === 'buy' ? buy(x) : (show === 'mine') === (x.mine.length > 0)));
  const { list, busy } = arrange(all, albumSort, t);
  seq = list.map(({ c }, slot) => ({ k: `${c.db}:${c.id}`, slot }));
  const slots = list.map(({ c, i, mine, away }) => pocket(c, mine, c.n, { cap: `${i >= set.official ? '★ ' : ''}${c.n} ${c.name}`, away: away && !mine.length, inDecks: mine.length && away,
    dot: !mine.length && pendDots() && pendingOf(c.db, c.id).length > 0 }));
  const have = a ? albumHave(a) : 0;
  const typing = findTyping();
  if (q && !slots.length) slots.push(`<div class="nofind">No card called “${esc(q)}” in this set.</div>`);
  const extra = a ? secretHave(a) : 0, sec = set.cards.length - set.official;
  app.innerHTML = binderHtml({ title: set.name, count: `${counted(`a:${view.db}:${view.id}`, have)} of ${set.official} found${sec ? `<span class="gtx"> · ★${have + extra} of ${set.cards.length} master set</span>` : ''}`,
    have, total: set.official, bar: splitBar(have, set.official, extra, sec), info: a ? setInfo(set, a, have, extra) : '', slots, tabKey: `${view.db}:${view.id}`, logo: set.logo,
    ctrl: findBox() + controls(SORT_NAMES, albumSort, true, busy, counts) + (window.VIEWER ? '' : `<button class="pb ic" data-setlist="${esc(view.db)}:${esc(view.id)}" title="Card list: every card of this set with its price, dearest first">${ICON.euro}</button>`) });
  findFocus(typing);
}
// The "🔍 Find a card…" box of an album and of a set's card list in the search (view.find, so it empties when another
// set opens): part of a name, or a card's number. The box keeps the typing cursor across redraws.
const unzero = s => String(s).toLowerCase().replace(/^0+(?=\d)/, '');
const found = c => { const q = plain((view.find || '').trim()); return !q || plain(c.name).includes(q) || unzero(c.n) === unzero(q); };
const findBox = () => `<input type="search" id="afind" placeholder="🔍 Find a card…" value="${esc(view.find || '')}">`;
const findTyping = () => document.activeElement?.id === 'afind' ? document.activeElement.selectionStart : false;
const findFocus = at => { const f = $('#afind'); if (f && at !== false) { f.focus(); f.setSelectionRange(at, at); } };

// ---------- show / sort inside an album ----------
// show: 'all' pockets, only his ('mine') or only the 'missing' ones. One setting for every album, kept on this Mac.
let show = localStorage.show || (localStorage.onlyMine ? 'mine' : 'all');
let albumSort = localStorage.albumSort || 'num';
const setShow = v => { show = v; localStorage.show = v; view.page = 0; render(); };
const setSort = v => {
  if (view.name === 'mine') { mineSort = v; localStorage.mineSort = v; } else { albumSort = v; localStorage.albumSort = v; }
  view.page = 0; render();
};
const setType = k => { if (!k) typeSel.clear(); else if (!typeSel.delete(k)) typeSel.add(k); view.page = 0; render(); };
// Type, Pokédex number and rarity come from each card's details (cached by main.js, one request per card the first time).
const info = {};
async function loadInfo(db, ids) {
  let got = {}; try { got = await api.cards(db, ids); } catch { /* offline */ }
  ids.forEach(id => { info[`${db}:${id}`] = got[id] || {}; });
}
const NEEDS_INFO = ['type', 'dex', 'rarity'];
// Types picked in the side column (none = all cards). Only for as long as the app is open, so it never starts half empty.
const typeSel = new Set();
const TYPE_ICON = { Grass: ['🌿', '#3f9b4a'], Fire: ['🔥', '#e0562a'], Water: ['💧', '#3a86d0'], Lightning: ['⚡', '#e8b80f'], Psychic: ['🔮', '#9b55bd'],
  Fighting: ['👊', '#b46a35'], Darkness: ['🌙', '#2f3742'], Metal: ['⚙️', '#7f8b97'], Fairy: ['🧚', '#de7fb6'], Dragon: ['🐉', '#a8862a'],
  Colorless: ['⚪', '#b9b4aa'], Trainer: ['🧢', '#5b6270'] };
const typeOk = d => !typeSel.size || (d?.types || []).some(t => typeSel.has(t)) || (d?.cat === 'Trainer' && typeSel.has('Trainer'));
// Filters by the picked types and sorts. Card details not known yet are fetched (once), then the binder is drawn again.
function arrange(all, sort, t) {
  const waiting = typeSel.size || NEEDS_INFO.includes(sort) ? all.filter(x => !inf(x)) : [];
  if (waiting.length) {
    const dbs = [...new Set(waiting.map(x => x.c.db))];
    Promise.all(dbs.map(db => loadInfo(db, waiting.filter(x => x.c.db === db).map(x => x.c.id)))).then(() => { if (t === tick) render(); });
  }
  return { list: all.filter(x => typeOk(inf(x))).sort((x, y) => ALBUM_SORT[sort](x, y) || x.i - y.i), busy: waiting.length > 0 };
}
// Each type's symbol, drawn white on the type's colour (24×24; the cut-out lines use the colour, --t).
const TYPE_SVG = {
  Grass: '<path d="M4 20C4 10 10 4 20 4c0 10-6 16-16 16z"/><path d="M5 19L14 10" stroke="var(--t)" stroke-width="1.6" fill="none"/>',
  Fire: '<path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-6 0 2 1 3 2 3 0-4 1-6 1-9z"/>',
  Water: '<path d="M12 2C9 7 5 11 5 15a7 7 0 0 0 14 0c0-4-4-8-7-13z"/>',
  Lightning: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  Psychic: '<path fill-rule="evenodd" d="M1.5 12S5.5 5 12 5s10.5 7 10.5 7-4 7-10.5 7S1.5 12 1.5 12zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"/>',
  Fighting: '<path d="M5 10a2 2 0 0 1 2-2h10a3 3 0 0 1 3 3v4a5 5 0 0 1-5 5H9a4 4 0 0 1-4-4z"/><path d="M9 8v4M12.5 8v4M16 8v4" stroke="var(--t)" stroke-width="1.6"/><rect x="7" y="4" width="10" height="4" rx="2"/>',
  Darkness: '<path d="M15 3a9 9 0 1 0 6 15A8 8 0 0 1 15 3z"/>',
  Metal: '<path fill-rule="evenodd" d="M12 2l9 5v10l-9 5-9-5V7zM12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"/>',
  Fairy: '<path d="M12 1.5l2.6 7.9 7.9 2.6-7.9 2.6L12 22.5l-2.6-7.9L1.5 12l7.9-2.6z"/>',
  Dragon: '<path d="M3 21C9 16 10 9 8 2c5 3 8 8 8 12 2-1 3-3 3.5-5 2 5 0 11-6 12z"/>',
  Colorless: '<path d="M12 2l3 7h7l-5.6 4.4 2.1 7.6L12 16.6 5.5 21l2.1-7.6L2 9h7z"/>',
  Trainer: '<path d="M3 15a9 9 0 0 1 18 0z"/><rect x="1.5" y="15" width="21" height="3" rx="1.5"/><circle cx="12" cy="10.5" r="2" fill="var(--t)"/>' };
const typeSvg = (k, sz) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="#fff" style="--t:${TYPE_ICON[k][1]}">${TYPE_SVG[k]}</svg>`;
const typeDot = (k, sz) => `<span class="tg" style="--t:${TYPE_ICON[k][1]}">${typeSvg(k, sz)}</span>`;
// The type filter: "Types ▾" in the title bar shows the picked types; it opens a grid of them by name (closes on a click elsewhere).
let typeOpen = false;
function typeMenu() {
  const pop = typeOpen ? `<div class="tpop"><h4>Show only these types</h4><div class="g">${Object.keys(TYPE_ICON).map(k =>
    `<button class="ty ${typeSel.has(k) ? 'on' : ''}" data-type="${k}" style="--t:${TYPE_ICON[k][1]}">${typeDot(k, 16)}${k === 'Lightning' ? 'Electric' : k}</button>`).join('')}</div>
    ${typeSel.size ? '<button class="clr" data-type="">✕ Show all types</button>' : ''}</div>` : '';
  const dots = typeSel.size ? [...typeSel].map(k => typeDot(k, 12)).join('') : `<span class="tdots">${['Fire', 'Water', 'Grass', 'Lightning'].map(k => `<i style="background:${TYPE_ICON[k][1]}"></i>`).join('')}</span>`;
  return `<div class="tmenu"><button class="pb tbtn ${typeSel.size ? 'on' : ''}" data-typepop="1">${dots}Types ${ICON.down}</button>${pop}</div>`;
}
// A drop-down menu in a title bar (the sort orders): the button shows the one in use; one menu open at a time.
let menuOpen = null;
function dropMenu(id, label, items, cur, attr) {
  const now = items.find(([k]) => k === cur) || items[0];
  const pop = menuOpen === id ? `<div class="menu">${items.map(([k, l]) => `<button class="${k === cur ? 'on' : ''}" data-${attr}="${k}">${l}${k === cur ? '<span class="ck">✓</span>' : ''}</button>`).join('')}</div>` : '';
  return `<div class="mwrap"><button class="pb ${menuOpen === id ? 'open' : ''}" data-menu="${id}">${ICON.sort}<span class="k">${label}</span>${esc(now[1])}${ICON.down}</button>${pop}</div>`;
}
// All / ⭐ Mine / 👻 Missing as one switch, with how many cards each would show.
const showSeg = (attr, cur, names, counts) => `<div class="seg3">${Object.entries(names).map(([k, l]) =>
  `<button class="${k === cur ? 'on' : ''}" data-${attr}="${k}">${l}${counts && counts[k] != null ? `<b>${counts[k]}</b>` : ''}</button>`).join('')}</div>`;

// ---------- the side column: My cards and the Pokédex, then his decks and the sets ----------
// Decks and Sets fold on a click of their heading (kept in localStorage.fold; Sets start folded). A folded group still
// shows the deck or set open now. Sets are the albums with binder cards (shelfAlbums).
const fold = JSON.parse(localStorage.fold || '{"sets":true}');
const setFold = k => { fold[k] = !fold[k]; localStorage.fold = JSON.stringify(fold); render(); };
const DEX_GOAL = 400;
function rail(key) {
  const fan = [], seenK = new Set();
  for (const c of [...col.copies].reverse()) { const k = `${c.db}:${c.id}`; if (c.img && !seenK.has(k)) { seenK.add(k); fan.push(c); } if (fan.length === 3) break; }
  const got = Object.keys(dexCards()).filter(n => n <= DEX_GOAL).length, pct = Math.round(got / DEX_GOAL * 100);
  const nav = (on, attrs, icon, name, small, end = '') => `<button class="nav ${on ? 'on' : ''}" ${attrs}>${icon}<b>${esc(name)}</b><small>${small}</small>${end}</button>`;
  const head = (k, label, n, peek) => `<button class="sh" data-fold="${k}"><span class="chev">${fold[k] ? '▸' : '▾'}</span>${label}${fold[k] ? peek : ''}<span class="n">${n}</span></button>`;
  const deckRow = d => {
    const art = deckStar(d), have = deckHave(d), want = wantCount(d);
    return nav(key === `deck:${d.id}`, `data-deck="${esc(d.id)}"`, `<span class="ic av" style="--c:${deckColor(d)}">${art ? `<img src="${onDisk(DEX_ART(art))}" alt="">` : '🎴'}</span>`,
      d.name, want ? `${have} / 60 · ${want} to get` : `${have} / 60`, have === 60 && !want ? '<span class="ok">✓</span>' : '');
  };
  // One bar in two parts (2026-12-12, option B of mockups/sets-bars.html, no numbers): green = the set, gold = its secret cards (master set).
  const setRow = a => {
    const m = setMeta[`${a.db}:${a.id}`] || {}, off = a.official || m.official || 0, sec = m.official ? Math.max(0, (m.total || 0) - off) : 0, have = albumHave(a), extra = secretHave(a);
    return `<button class="set ${key === `${a.db}:${a.id}` ? 'on' : ''}" data-album="${esc(a.db)}:${esc(a.id)}" title="${have} of ${off}${sec ? ` · ★ ${extra} of ${sec} secret` : ''}">${a.logo ? `<img src="${a.logo}.png" alt="">` : '<span class="lg">📘</span>'}
    <b>${esc(a.name)}</b>${splitBar(have, off, extra, sec)}</button>`;
  };
  const decks = fold.decks ? col.decks.filter(d => key === `deck:${d.id}`) : col.decks, sets = shelfAlbums();
  const peek = `<span class="peek">${col.decks.slice(0, 3).map(d => deckStar(d) ? `<img src="${onDisk(DEX_ART(deckStar(d)))}" style="--c:${deckColor(d)}" alt="">` : '').join('')}</span>`;
  return `<nav class="rail">
    ${nav(key === 'mine', 'data-go="mine"', `<span class="ic fan">${fan.map(c => `<img src="${picUrl(c.img)}" alt="">`).join('')}</span>`, 'My cards', `${mineCount()} cards`)}
    ${DEX.length ? nav(key === 'dex', 'data-go="dex"', `<span class="ic ring" style="--p:${pct}%"><img src="${onDisk(DEX_ART(25))}" alt=""></span>`, 'Pokédex', `${got} of ${DEX_GOAL} · ${pct}%`) : ''}
    ${window.VIEWER && DEX.length ? nav(key === 'goal', 'data-go="goal"', '<span class="ic goalic">🎯</span>', 'Goal', `#1–${goalMax()}`) : ''}
    ${col.decks.length || !window.VIEWER ? head('decks', 'Decks', col.decks.length, peek) + decks.map(deckRow).join('')
      + (fold.decks ? '' : '<button class="add" data-newdeck="1">＋ New deck</button>') : ''}
    ${head('sets', 'Sets', sets.length, '') + (fold.sets ? sets.filter(a => key === `${a.db}:${a.id}`) : sets).map(setRow).join('')}
    ${fold.sets ? '' : '<button class="add" data-new="1">＋ New album</button>'}</nav>`;
}
const TYPES = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy', 'Dragon', 'Colorless'];
const typeRank = d => d?.types?.length ? (TYPES.indexOf(d.types[0]) + 1 || 12) : d?.cat === 'Trainer' ? 13 : d?.cat === 'Energy' ? 14 : 15;
// Rarest first: special/secret/hyper > ultra/illustration > double/V > holo > rare > uncommon > common.
const rarityRank = r => !r ? 0 : /special|secret|hyper|rainbow|gold|shiny ultra/i.test(r) ? 7 : /ultra|illustration|amazing|radiant|ace spec/i.test(r) ? 6
  : /double|holo v|vmax|vstar|ex\b|gx/i.test(r) ? 5 : /holo/i.test(r) ? 4 : /uncommon/i.test(r) ? 2 : /common/i.test(r) ? 1 : /rare/i.test(r) ? 3 : 0;
const inf = x => info[`${x.c.db}:${x.c.id}`];
const lastAdded = x => Math.max(0, ...x.mine.map(c => c.at || 0));
const ALBUM_SORT = {
  num: () => 0,
  name: (x, y) => x.c.name.localeCompare(y.c.name),
  type: (x, y) => typeRank(inf(x)) - typeRank(inf(y)),
  dex: (x, y) => (inf(x)?.dex?.[0] ?? 1e4) - (inf(y)?.dex?.[0] ?? 1e4),
  rarity: (x, y) => rarityRank(inf(y)?.rarity) - rarityRank(inf(x)?.rarity),
  added: (x, y) => lastAdded(y) - lastAdded(x),
};
const SORT_NAMES = { num: 'Number', name: 'Name A–Z', type: 'Type', dex: 'Pokédex', rarity: 'Rarest first', added: 'Newest first' };
const MINE_SORTS = { added: 'Newest first', name: 'Name A–Z', type: 'Type', dex: 'Pokédex', rarity: 'Rarest first' };   // "My cards" has no set numbers
// "🛒 To buy" (Mac only, 2026-12-10): missing for real, so none in a deck and none waiting in "📬 To give" either.
const SHOW_NAMES = window.VIEWER ? { all: 'All', mine: '⭐ Mine', missing: '👻 Missing' } : { all: 'All', mine: '⭐ Mine', missing: '👻 Missing', buy: '🛒 To buy' };
// The title bar's controls: show (albums, Pokédex) with counts, and the sort menu.
function controls(sorts, cur, withShow, busy, counts) {
  return `${busy ? '<span class="busy"><i class="spin"></i>Looking up cards…</span>' : ''}${withShow ? showSeg('show', show, SHOW_NAMES, counts) : ''}`
    + (Object.keys(sorts).length ? dropMenu('sort', 'Sort', Object.entries(sorts), cur, 'sort') : '');
}

// All his cards from every set (newest first, or sorted): one pocket per different card, with flags and ×2 for doubles.
let mineSort = localStorage.mineSort || 'added';
function renderMine() {
  const t = ++tick, keys = new Set(), all = [];
  for (const c of [...col.copies].reverse()) {
    const k = `${c.db}:${c.id}`; if (keys.has(k)) continue; keys.add(k);
    all.push({ c, i: all.length, mine: copiesOf(c.db, c.id) });
  }
  const { list, busy } = arrange(all, mineSort, t);
  seq = list.map(({ c }, slot) => ({ k: `${c.db}:${c.id}`, slot }));
  const slots = list.map(({ c, mine }) => pocket(c, mine, c.n, { cap: c.name, inDecks: mine.filter(x => x.deck).length }));
  app.innerHTML = binderHtml({ title: 'My cards', slots, tabKey: 'mine', count: typeSel.size ? `${list.length} of ${keys.size} different cards` : `${keys.size} different cards · ${col.copies.length} in all`, ctrl: controls(MINE_SORTS, mineSort, false, busy) });
}

// ---------- Pokédex: every Pokémon (window.DEX, from scripts/build-pokedex.mjs), in Pokédex order ----------
// A Pokémon he has a card of shows his rarest card of it (×N for all his cards of it); a missing one its faded artwork.
const DEX = window.DEX || [];
const DEX_ART = n => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${n}.png`;
const dexOf = c => c.dex?.length ? c.dex : (info[`${c.db}:${c.id}`] || {}).dex || [];
// His different cards of each Pokémon (by number), rarest first, then newest. A card with two Pokémon is under both.
// Only the binder's copies; inDecks: only the copies in decks instead.
function dexCards(inDecks) {
  const by = {}, keys = new Set();
  for (const c of [...col.copies].reverse()) {
    const k = `${c.db}:${c.id}`; if (keys.has(k) || !c.deck !== !inDecks) continue; keys.add(k);
    const x = { c, mine: inDecks ? deckOf(c.db, c.id) : binderOf(c.db, c.id) };
    dexOf(c).forEach(n => { if (n >= 1 && n <= DEX.length) (by[n] = by[n] || []).push(x); });
  }
  const rank = x => rarityRank(x.c.rarity || inf(x)?.rarity);
  Object.values(by).forEach(l => l.sort((x, y) => rank(y) - rank(x) || lastAdded(y) - lastAdded(x)));
  return by;
}
// His favourites (2026-12-08): a ♡ on a missing Pokédex pocket marks a Pokémon he'd like; col.favs = [{ n, at }], newest first.
// Prices → "❤️ Favourites" lists them with each one's cheapest card. The iPad shows the hearts, read-only.
const HEART = '<svg viewBox="0 0 24 24"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>';
const isFav = n => (col.favs || []).some(f => f.n === n);
const favBtn = n => window.VIEWER ? (isFav(n) ? `<span class="fav on">${HEART}</span>` : '') : `<span class="fav ${isFav(n) ? 'on' : ''}" data-fav="${n}" title="Favourite">${HEART}</span>`;
async function toggleFav(n) {
  const l = col.favs = col.favs || [], i = l.findIndex(f => f.n === n);
  if (i > -1) l.splice(i, 1); else l.unshift({ n, at: Date.now() });
  await save();
  const el = $(`[data-fav="${n}"]`);                 // just the heart changes, so the page doesn't redraw under his finger
  if (el) { el.classList.toggle('on', i < 0); el.closest('.cd').classList.toggle('faved', i < 0); }
}
const dexMiss = (n, name, dot) => `<button class="cd miss dex ${isFav(n) ? 'faved' : ''}" data-dex="${n}"><div class="pic"><img class="art" loading="lazy" src="${onDisk(DEX_ART(n))}" alt="${esc(name)}"><span class="num"><i>#${n}${dot ? '<b class="dt"></b>' : ''}</i></span>${favBtn(n)}</div><div class="cap">#${n} ${esc(name)}</div></button>`;
function renderDex() {
  const t = ++tick, by = dexCards(), away = dexCards(true);
  // Older cards saved without their Pokédex number, and every card when types are picked: details looked up once.
  // Cards bought but not given yet (with the switch on): their Pokémon's empty pocket gets the small dot, so their details are needed too.
  // "🛒 To buy" needs them too, to leave out the Pokémon already on their way.
  const pend = pendDots() || show === 'buy' ? col.pending || [] : [];
  const waiting = [...new Set([...col.copies.filter(c => !info[`${c.db}:${c.id}`] && (!c.dex?.length || typeSel.size)),
    ...pend.filter(p => !info[`${p.db}:${p.id}`])].map(c => `${c.db}:${c.id}`))];
  const pendDex = new Set([].concat(...pend.map(p => info[`${p.db}:${p.id}`]?.dex || [])));
  if (waiting.length) {
    const dbs = [...new Set(waiting.map(k => k.slice(0, 2)))];
    Promise.all(dbs.map(db => loadInfo(db, waiting.filter(k => k.startsWith(db + ':')).map(k => k.slice(3))))).then(() => { if (t === tick) render(); });
  }
  const slots = [], inSeq = new Set(), dots = pendDots();
  seq = [];                                         // the card window's arrows step through each of his cards, Pokémon by Pokémon
  DEX.forEach((name, i) => {
    const n = i + 1, l = (by[n] || []).filter(x => typeOk(inf(x))), a = (away[n] || []).filter(x => typeOk(inf(x)));
    if (typeSel.size && !l.length) return;          // a missing Pokémon has no card yet, so no card type: picked types show only his
    if ((show === 'mine' && !l.length) || (show === 'missing' && l.length) || (show === 'buy' && (l.length || a.length || pendDex.has(n)))) return;
    l.concat(a).forEach(x => { const k = `${x.c.db}:${x.c.id}`; seen[k] = x.c; if (!inSeq.has(k)) { inSeq.add(k); seq.push({ k, slot: slots.length }); } });
    const inDecks = a.reduce((s, x) => s + x.mine.length, 0), attrs = `data-dex="${n}"`, cap = `#${n} ${name}`;
    // His only cards of it are in decks: the pocket stays empty for the binder, showing his deck card faded.
    slots.push(l.length ? () => pocket(l[0].c, [].concat(...l.map(x => x.mine)), '', { attrs, cap, inDecks }) : a.length ? () => pocket(a[0].c, [], '', { attrs, cap, away: true }) : () => dexMiss(n, name, dots && pendDex.has(n)));
  });
  const got = Object.keys(by).length, counts = typeSel.size ? null : { all: DEX.length, mine: got, missing: DEX.length - got,
    buy: DEX.filter((_, i) => !by[i + 1] && !away[i + 1] && !pendDex.has(i + 1)).length };
  app.innerHTML = binderHtml({ title: 'Pokédex', slots, tabKey: 'dex', count: `${got} of ${DEX.length} Pokémon`, have: got, total: DEX.length, ctrl: controls({}, null, true, waiting.length > 0, counts) });
}
// A Pokédex pocket clicked: one card opens the card window, several are listed first; a missing one opens the shop sheet.
function openDex(n) {
  const name = DEX[n - 1], l = dexCards()[n] || dexCards(true)[n] || [];   // his binder cards of it, else the ones in decks
  if (l.length === 1) return openCard(l[0].c.db, l[0].c.id);
  if (!l.length) return openShop(n);
  const setOf = c => (col.albums.find(a => a.db === c.db && a.id === c.set) || {}).name || (info[`${c.db}:${c.id}`] || {}).setName || '';
  modal.innerHTML = `<div class="win list"><button class="close" data-close="1">✕</button><div><h3>#${n} ${esc(name)}</h3><div class="meta">${l.length} different cards${window.VIEWER ? '' : moreBtn(n)}</div>
      <div class="grid">${l.map(x => pocket(x.c, x.mine, x.c.n, { cap: `${x.c.n} · ${setOf(x.c)}` })).join('')}</div></div></div>`;
  modal.classList.add('on');
}

// The shop sheet (2026-12-10, mockups/dex-shop.html): a missing Pokémon's 8 cheapest English cards with set logo, year,
// symbol, number and price, to look for in a shop (Mac and iPad: the iPad's come in data.js, else straight from TCGdex).
// A small yellow dot after the number: already bought, waiting in "📬 To give"; those cards say "📬 bought" instead of a
// price, his own ones "✓ his" (a Pokémon he has opens it from the card window's "🛒 More … cards", Mac only).
// The iPad gets the bought cards' ids with their Pokémon (PEND), nothing else of To give.
// "🔍 All N cards" searches the Pokémon; on the Mac a card opens the card window, to add it.
let shopFor = 0;
// "🛒 More Bulbasaur cards" (Mac, 2026-12-10, mockups/more-shop.html A/B): in the card window and the list of his cards of
// a Pokémon; "N cards · from €X" once its prices are known (looked up in the background, kept a week by main.js).
const shopSeen = {};
const shopHint = n => shopSeen[n] && shopSeen[n].top && shopSeen[n].top.length ? `${shopSeen[n].versions} cards · from ${eur(shopSeen[n].top[0].p)}` : '';
function moreBtn(n) {
  if (!shopSeen[n]) {
    shopSeen[n] = 'wait';
    setTimeout(() => api.dexCheap(n).then(r => { shopSeen[n] = r; const s = modal.querySelector(`[data-shop="${n}"] small`); if (s) s.textContent = shopHint(n); })
      .catch(() => { delete shopSeen[n]; }), 400);
  }
  return `<button class="more" data-shop="${n}">🛒 More ${esc(DEX[n - 1])} cards<small>${shopHint(n)}</small></button>`;
}
const boughtOf = n => window.VIEWER ? Object.keys(window.PEND || {}).filter(k => window.PEND[k].indexOf(n) >= 0)
  : (col.pending || []).filter(p => (info[`${p.db}:${p.id}`]?.dex || []).indexOf(n) >= 0 || p.name.split(/[\s-]/).indexOf(DEX[n - 1]) >= 0).map(p => `${p.db}:${p.id}`);
async function openShop(n) {
  const name = DEX[n - 1], when = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  const bought = boughtOf(n), his = new Set([].concat(dexCards()[n] || [], dexCards(true)[n] || []).map(x => `${x.c.db}:${x.c.id}`));
  shopFor = n;
  const show = (sub, body) => {
    const has = [his.size ? `<b class="yes">✓ He has ${his.size} ${esc(name)} card${his.size > 1 ? 's' : ''}</b>` : '',
      bought.length ? `<b class="pend">📬 ${bought.length} bought, not given yet</b>` : ''].filter(Boolean).concat(sub).join(' · ');
    modal.innerHTML = `<div class="win shop"><button class="close" data-close="1">✕</button><div>
      <div class="hd"><img src="${onDisk(DEX_ART(n))}" alt=""><div><span class="no">#${String(n).padStart(3, '0')}${bought.length ? '<b class="dt"></b>' : ''}</span><h3>${esc(name)}</h3><div class="meta">${has}</div></div></div>${body}</div></div>`;
    modal.classList.add('on');
  };
  show('Looking up the cheapest cards…', `<div class="rows">${'<div class="row skel"></div>'.repeat(8)}</div>`);
  const [r, sets] = await Promise.all([api.dexCheap(n).catch(() => null), api.sets('en').catch(() => [])]);
  if (shopFor !== n || !modal.querySelector('.win.shop')) return;      // closed, or another one opened meanwhile
  const S = {}; sets.forEach(s => { S[s.id] = s; });
  const all = `<div class="ft"><button class="go" data-find="${esc(name)}">🔍 All ${r ? r.versions + ' ' : ''}${esc(name)} cards</button>`;
  if (!r || !(r.top || []).length) return show(r ? 'No prices known for its cards' : 'Couldn’t look up prices (no internet?)', all + '</div>');
  const state = c => his.has(`en:${c.id}`) ? 'his' : bought.indexOf(`en:${c.id}`) >= 0 ? 'bought' : '';
  const first = r.top.find(c => !state(c));                           // the cheapest one still to get stands out
  const row = c => {
    const s = S[c.set] || {}, tag = window.VIEWER ? 'div' : 'button', st = state(c);
    seen[`en:${c.id}`] = { ...c, db: 'en' };                           // so the card window can open it
    return `<${tag} class="row ${c === first ? 'first' : st}" ${window.VIEWER ? '' : `data-card="en:${esc(c.id)}"`}>
      ${c.img ? `<img class="cp" loading="lazy" src="${picUrl(c.img)}" alt="">` : '<span class="cp"></span>'}
      <span class="mid">${s.logo ? `<img class="lg" src="${s.logo}.png" alt="">` : ''}<b>${esc(c.setName || s.name || c.set)}</b>${s.year ? ` <i>· ${s.year}</i>` : ''}
        <small>${s.symbol ? `<img class="sym" src="${s.symbol}.png" alt="">` : ''}No. <b>${esc(c.n)}${s.official && /^\d+$/.test(c.n) ? '/' + s.official : ''}</b>${c.rarity && c.rarity !== 'None' ? ' · ' + esc(c.rarity) : ''}${c.name !== name ? ' · ' + esc(c.name) : ''}</small></span>
      <span class="pr">${st === 'his' ? '<em>✓ his</em>' : st === 'bought' ? '<em>📬 bought</em>' : eur(c.p) + (c.ph ? `<small>✨ ${eur(c.ph)}</small>` : '')}</span></${tag}>`;
  };
  show(`${his.size || bought.length ? 'Cheapest' : 'The cheapest English cards to look for'} · Cardmarket prices of ${when(r.at)}`,
    `<div class="rows">${r.top.map(row).join('')}</div>${all}<span>Shop prices are often higher: the order still tells you which to look for first.</span></div>`);
}

// ---------- decks: his playing decks, on their own screen ("Decks" in the header) ----------
// A deck holds his copies (copy.deck), basic Energy as a count per type, and cards still to get (want, "need 2").
let deckAdd = null;                                 // a deck's id while "＋ Add cards" searches for cards to put in it
const deckById = id => col.decks.find(d => d.id === id);
const wantOf = (d, db, id) => (d.want.find(w => w.db === db && w.id === id) || {}).qty || 0;
const deckCopies = d => col.copies.filter(c => c.deck === d.id);
const energyOf = d => Object.values(d.energy).reduce((s, n) => s + n, 0);
const wantCount = d => d.want.reduce((s, w) => s + w.qty, 0);
const deckHave = d => deckCopies(d).length + energyOf(d);
const ENERGY = ['Grass', 'Fire', 'Water', 'Lightning', 'Psychic', 'Fighting', 'Darkness', 'Metal', 'Fairy'];   // basic Energy types
// Card details not known yet (cat, Pokédex number; stage for a deck's checks) are fetched once, then the screen is drawn again.
const asked = new Set();
function lookUp(cards, stage) {
  const t = tick, keys = [...new Set(cards.map(c => `${c.db}:${c.id}`))].filter(k => {
    const x = info[k]; return !asked.has(k + stage) && (!x || (stage && x.cat === 'Pokemon' && !('stage' in x)));
  });
  if (!keys.length) return false;
  keys.forEach(k => asked.add(k + stage));
  const dbs = [...new Set(keys.map(k => k.slice(0, 2)))];
  Promise.all(dbs.map(async db => {
    const ids = keys.filter(k => k.startsWith(db + ':')).map(k => k.slice(3));
    let got = {}; try { got = await api.cards(db, ids, undefined, stage); } catch { /* offline */ }
    ids.forEach(id => { info[`${db}:${id}`] = got[id] || info[`${db}:${id}`] || {}; });
  })).then(() => { if (t === tick) render(); });
  return true;
}
const catOf = c => (info[`${c.db}:${c.id}`] || {}).cat;
// A copy goes into a deck: one less of that card still to get for it.
function putInDeck(copy, deckId) {
  copy.deck = deckId;
  const d = deckById(deckId), w = d && d.want.find(x => x.db === copy.db && x.id === copy.id);
  if (w) { w.qty--; if (!w.qty) d.want.splice(d.want.indexOf(w), 1); }
}
function addWant(d, card, n = 1) {
  const w = d.want.find(x => x.db === card.db && x.id === card.id);
  if (w) w.qty += n;
  else d.want.push({ db: card.db, id: card.id, n: card.n, name: card.name, img: card.img || null, dex: dexOf(card), rarity: card.rarity || (info[`${card.db}:${card.id}`] || {}).rarity || null, qty: n });
  if (w && w.qty <= 0) d.want.splice(d.want.indexOf(w), 1);
}
const deckChanged = () => { save(); delete view.shop; render(); if (modal.classList.contains('on') && cur) drawCard(); };
function moveCopy(i, to) {
  const c = col.copies[i]; if (!c) return;
  if (to) putInDeck(c, to); else delete c.deck;
  deckChanged();
}
// A deck's face in the side column: its ex Pokémon, else its rarest one (Pokédex number), on its first Energy type's colour.
function deckStar(d) {
  const cards = deckCopies(d).concat(d.want), exs = cards.filter(c => / ex$/i.test(c.name));
  const pool = exs.length ? exs : cards.slice().sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity));
  return pool.map(c => dexOf(c)[0]).find(Boolean);
}
const deckColor = d => (TYPE_ICON[Object.keys(d.energy)[0]] || [0, '#3b7bff'])[1];
// One deck: Pokémon, Trainers, Energy, with the checks for playing (60 cards, at most 4 of a name, a Basic Pokémon).
function renderDeck() {
  const d = deckById(view.id); if (!d) return go({ name: 'mine' });
  ++tick;
  const ro = !!window.VIEWER, mine = deckCopies(d), busy = lookUp(mine.concat(d.want), true), groups = {};
  mine.forEach(c => { const k = `${c.db}:${c.id}`; (groups[k] = groups[k] || { c, mine: [], need: 0 }).mine.push(c); });
  d.want.forEach(w => { const k = `${w.db}:${w.id}`; (groups[k] = groups[k] || { c: w, mine: [], need: 0 }).need = w.qty; });
  const all = Object.values(groups), byName = (a, b) => a.c.name.localeCompare(b.c.name);
  const pk = all.filter(g => !['Trainer', 'Energy'].includes(catOf(g.c))).sort((a, b) => (dexOf(a.c)[0] || 1e4) - (dexOf(b.c)[0] || 1e4) || byName(a, b));
  const tr = all.filter(g => catOf(g.c) === 'Trainer').sort(byName), en = all.filter(g => catOf(g.c) === 'Energy').sort(byName);
  seq = pk.concat(tr, en).map(g => ({ k: `${g.c.db}:${g.c.id}` }));
  const have = deckHave(d), want = wantCount(d), names = {};
  all.forEach(g => { if (!(catOf(g.c) === 'Energy' && /^basic /i.test(g.c.name))) names[g.c.name] = (names[g.c.name] || 0) + g.mine.length + g.need; });
  const over = Object.entries(names).filter(([, n]) => n > 4);
  const basic = all.some(g => (info[`${g.c.db}:${g.c.id}`] || {}).stage === 'Basic');
  const chk = (ok, text) => `<span class="chk ${ok ? '' : 'no'}">${ok ? '✓' : '✗'} ${text}</span>`;
  const checks = chk(have === 60, have === 60 ? '60 cards' : `${have} of 60 cards`)
    + (want ? `<span class="chk info">${want} to get</span>` + (have + want !== 60 ? chk(false, `with them: ${have + want} of 60`) : '') : '')
    + chk(!over.length, over.length ? over.map(([n, k]) => `${k} × ${esc(n)}`).join(', ') + ' (max 4)' : 'max 4 of each')
    + (basic || busy ? (basic ? chk(true, 'has a Basic Pokémon') : '') : chk(false, 'no Basic Pokémon'));
  const count = l => { const h = l.reduce((s, g) => s + g.mine.length, 0), n = l.reduce((s, g) => s + g.need, 0); return n ? `${h} of ${h + n}${h ? '' : ' · all to get'}` : `${h}`; };
  const grid = l => `<div class="grid">${l.map(g => pocket(g.c, g.mine, g.c.n, { cap: g.c.name, need: g.need })).join('')}</div>`;
  const sec = (title, l) => `<div class="sec"><h2>${title}<small>${count(l)}</small></h2>${l.length ? grid(l) : `<p class="hint">None yet.${ro ? '' : ' “＋ Add cards” finds them.'}</p>`}</div>`;
  const tile = ([t, n]) => `<div class="etile"><span class="ic" style="--t:${TYPE_ICON[t][1]}">${typeSvg(t, 22)}</span>${t}${ro ? `<b>${n}</b>`
    : `<button class="pm" data-en="${t}" data-n="-1" title="One less">−</button><b>${n}</b><button class="pm" data-en="${t}" data-n="1" title="One more">＋</button>`}</div>`;
  const addType = ro ? '' : view.pickEnergy
    ? `<div class="etypes">${ENERGY.filter(t => !(t in d.energy)).map(t => `<button data-en="${t}" data-n="1" style="--t:${TYPE_ICON[t][1]}" title="${t} Energy">${typeSvg(t, 22)}</button>`).join('')}</div>`
    : '<button class="etile add" data-entype="1">＋ another type</button>';
  const nOf = l => l.reduce((s, g) => s + g.mine.length + g.need, 0), nEn = energyOf(d) + nOf(en), nPk = nOf(pk), nTr = nOf(tr);
  // Header: the deck's star Pokémon, the mix of Pokémon / Trainers / Energy, a ring filling up to 60, and "Ready to play" when every check passes.
  const ready = have === 60 && !want && !over.length && basic, art = deckStar(d), full = Math.max(60, nPk + nTr + nEn);
  const mix = [[nPk, 'Pokémon', '#f0a04b'], [nTr, 'Trainers', '#3d9be9'], [nEn, 'Energy', deckColor(d)]];
  app.innerHTML = `<div class="wrap">${rail(`deck:${d.id}`)}<div class="deckv"><div class="dhead" style="--c:${deckColor(d)}">
      <span class="face">${art ? `<img src="${onDisk(DEX_ART(art))}" alt="">` : '🎴'}</span>
      <div class="tt"><h1>${esc(d.name)}</h1><div class="mix">${mix.map(([n, , c]) => `<i style="width:${n / full * 100}%;background:${c}"></i>`).join('')}</div>
        <div class="lg3">${mix.map(([n, l, c]) => `<span><i style="background:${c}"></i>${n} ${l}</span>`).join('')}</div></div>
      <span class="grow"></span>${busy ? '<span class="busy"><i class="spin"></i>Looking up cards…</span>' : ''}
      <div class="dring ${have === 60 ? 'ok' : have > 60 ? 'over' : ''}" style="--p:${Math.min(100, have / 60 * 100)}%"><span>${counted(`d:${d.id}`, have)}<small>of 60</small></span></div>
      ${ready ? '<div class="ready"><b>✓ Ready to play</b><small>max 4 of each · has a Basic</small></div>' : `<div class="checks">${checks}</div>`}
      ${ro ? '' : `<button class="pb y" data-deckadd="${esc(d.id)}">${ICON.plus} Add cards</button>${want ? `<button class="pb" data-deckshop="${esc(d.id)}">⭐ Wish list</button>` : ''}<button class="pb ic" data-deckedit="${esc(d.id)}" title="Rename or delete the deck">${ICON.pen}</button>`}</div>
    ${sec('Pokémon', pk)}${sec('Trainers', tr)}
    <div class="sec"><h2>Energy<small>${nEn}</small></h2>${en.length ? grid(en) : ''}<div class="en">${Object.entries(d.energy).map(tile).join('')}${addType}</div></div></div></div>`;
}
function setEnergy(t, n) {
  const d = deckById(view.id); if (!d) return;
  d.energy[t] = (d.energy[t] || 0) + n;
  if (d.energy[t] <= 0) delete d.energy[t];
  view.pickEnergy = false; save(); render();
}
// "🎴＋" under a search result while adding cards to a deck: a spare copy from the binder goes in; his only
// binder copy only if the parent says so (it leaves a gap); a card he doesn't have goes on the deck's list to get.
function addToDeck(db, id) {
  const d = deckById(deckAdd), card = seen[`${db}:${id}`]; if (!d || !card) return;
  const binder = binderOf(db, id), done = text => { modal.classList.remove('on'); deckChanged(); toast(text); };
  if (binder.length > 1) { putInDeck(binder[binder.length - 1], d.id); return done(`🎴 ${card.name}: a spare copy went into ${d.name}`); }
  if (binder.length === 1) {
    deckPick = { db, id, done };
    modal.innerHTML = `<div class="win form"><button class="close" data-close="1">✕</button><div style="flex:1"><h3>${esc(card.name)}</h3>
      <p class="hint">His only one is in the binder: taking it leaves a gap there.</p>
      <button class="go" data-dtake="1">Take it from the binder</button><button class="go alt" data-dwant="1">Put it on the list to get</button></div></div>`;
    return modal.classList.add('on');
  }
  addWant(d, card); done(`🎴 ${card.name} is on ${d.name}’s list to get`);
}
let deckPick = null;
function deckTake(take) {
  const d = deckById(deckAdd), { db, id, done } = deckPick, card = seen[`${db}:${id}`];
  if (take) { putInDeck(binderOf(db, id)[0], d.id); done(`🎴 ${card.name} went from the binder into ${d.name}`); }
  else { addWant(d, card); done(`🎴 ${card.name} is on ${d.name}’s list to get`); }
}
// New deck, or renaming / deleting one (its cards go back to the binder).
function deckForm(d) {
  modal.innerHTML = `<div class="win form"><button class="close" data-close="1">✕</button><div style="flex:1"><h3>${d ? 'Rename the deck' : 'New deck'}</h3>
    <input id="deckName" value="${d ? esc(d.name) : ''}" placeholder="e.g. Venusaur ex deck" autocomplete="off">
    <button class="go" data-decksave="${d ? esc(d.id) : ''}">${d ? 'Save' : 'Create'}</button>
    ${d ? `<p class="hint">Deleting the deck puts its cards back in the binder.</p><button class="go danger" data-deckdel="${esc(d.id)}">Delete this deck</button>` : ''}</div></div>`;
  modal.classList.add('on'); $('#deckName').focus();
}
function deckSave(id) {
  const name = $('#deckName').value.trim(); if (!name) return;
  if (id) deckById(id).name = name;
  else { id = 'd' + Date.now().toString(36); col.decks.push({ id, name, energy: {}, want: [] }); }
  save(); modal.classList.remove('on'); go({ name: 'deck', id });
}
function deckDelete(id) {
  const d = deckById(id);
  if (!d || !confirm(`Delete “${d.name}”? Its ${deckCopies(d).length} cards go back to the binder.`)) return;
  deckCopies(d).forEach(c => { delete c.deck; });
  col.decks.splice(col.decks.indexOf(d), 1);
  save(); modal.classList.remove('on'); go({ name: 'mine' });
}

const fail = () => { app.innerHTML = `<p class="hint">Couldn't reach the card database. Check the internet connection and try again.</p>`; };

// ---------- search ----------
let searchTimer;
$('#q').addEventListener('input', ev => {
  clearTimeout(searchTimer); const q = ev.target.value.trim();
  // Too short to search: back to the binder, but keep what is typed (go() empties the box), so typing over a selection works.
  if (q.length < 2 && deckAdd && view.name === 'search') { view = { name: 'search', q: '', results: [], sets: [] }; render(); return; }   // still adding to the deck
  if (q.length < 2) { closeTa(); if (view.name === 'search' && !deckAdd) { const typed = ev.target.value; go({ name: 'shelf' }); ev.target.value = typed; } return; }
  // Adding cards to a deck: straight to the results (their 🎴＋ buttons); otherwise a panel of suggestions as he types.
  searchTimer = setTimeout(() => deckAdd ? runSearch(q) : suggest(q), deckAdd ? 350 : 200);
});
$('#q').addEventListener('focus', ev => { const q = ev.target.value.trim(); if (q.length >= 2 && !deckAdd && view.name !== 'search') suggest(q); });
$('#q').addEventListener('keydown', ev => {
  const ta = $('#ta'), items = ta ? [...ta.querySelectorAll('[data-ta]')] : [], at = items.findIndex(x => x.classList.contains('sel'));
  if (ev.key === 'Escape') { closeTa(); ev.target.blur(); return; }
  if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
    if (!items.length) return; ev.preventDefault();
    const n = ev.key === 'ArrowDown' ? (at + 1) % items.length : (at <= 0 ? items.length : at) - 1;
    items.forEach((x, i) => x.classList.toggle('sel', i === n)); return;
  }
  if (ev.key === 'Enter') {
    const q = ev.target.value.trim(); if (q.length < 2) return;
    clearTimeout(searchTimer);
    if (at >= 0) items[at].click(); else { closeTa(); runSearch(q); }
  }
});

// ---------- suggestions while typing (2026-12-05): Pokémon (with his cards of each), the first cards, sets ----------
// Enter or "All N cards →" opens the full results; ↑↓ pick a suggestion; Esc or a click elsewhere closes the panel.
let taN = 0;
function closeTa() { taN++; $('#ta')?.remove(); document.body.classList.remove('ta-on'); }
// Keep broad queries bounded, but include every result when comparing Pokémon.
async function searchCards(q) {
  const hits = await api.search(q).catch(() => []);
  const key = plain(q.trim());
  return DEX.some(name => plain(name) === key) ? hits : hits.slice(0, 200);
}
async function suggest(q) {
  const n = ++taN, low = plain(q);
  const mons = DEX.map((name, i) => ({ name, n: i + 1, k: plain(name).startsWith(low) ? 0 : plain(name).includes(low) ? 1 : 2 })).filter(x => x.k < 2).sort((a, b) => a.k - b.k || a.n - b.n).slice(0, 3);
  drawTa(q, mons, null, null);
  const [r, sets] = await Promise.all([searchCards(q), findSets(q).catch(() => [])]);
  if (n !== taN) return;
  const cards = r.slice(0, 6).map(c => ({ ...c, db: 'en' }));
  cards.forEach(c => { seen[`${c.db}:${c.id}`] = c; });
  drawTa(q, mons, cards, sets.slice(0, 3), r.length);
  if (!window.VIEWER && cards.some(c => !prices[`${c.db}:${c.id}`])) {
    try { await loadPrices('en', cards.map(c => c.id)); } catch { return; }
    if (n === taN) drawTa(q, mons, cards, sets.slice(0, 3), r.length);
  }
}
function drawTa(q, mons, cards, sets, total) {
  const by = dexCards(), sel = $('#ta .sel')?.dataset.ta;
  const mon = m => { const mine = (by[m.n] || []).length;
    return `<button class="mon" data-ta="p:${esc(m.name)}"><img src="${onDisk(DEX_ART(m.n))}" alt=""><span><b>${esc(m.name)}</b><small>#${String(m.n).padStart(3, '0')} · ${mine ? `<em>✓ ${mine} yours</em>` : 'missing'}</small></span></button>`; };
  const card = c => { const p = prices[`${c.db}:${c.id}`];
    return `<button class="tc" data-ta="c:${esc(c.db)}:${esc(c.id)}" title="${esc(c.name)} · ${esc(c.setName || '')}">${c.img ? `<img src="${picUrl(c.img)}" alt="">` : `<span class="noimg">${esc(c.name)}</span>`}${p && p.p != null ? `<span class="pr">${eur(p.p)}</span>` : ''}${ownsResult(c) ? '<i class="own">✓</i>' : ''}</button>`; };
  const setRow = s => `<button class="st" data-ta="s:${esc(s.db)}:${esc(s.id)}"><span class="lg">${s.logo ? `<img src="${s.logo}.png" alt="">` : s.db === 'ja' ? FLAG.ja : '📘'}</span>${esc(s.name)}<small>${s.official || s.total} cards</small></button>`;
  const body = (mons.length ? `<h4>Pokémon</h4><div class="mons">${mons.map(mon).join('')}</div>` : '')
    + (cards == null ? `<h4>Cards</h4><div class="cards">${'<span class="tc skel"></span>'.repeat(6)}</div>`
      : cards.length ? `<h4>Cards <button data-ta="q:${esc(q)}">All ${total} cards →</button></h4><div class="cards">${cards.map(card).join('')}</div>` : '')
    + (sets?.length ? `<h4>Sets</h4><div class="sets">${sets.map(setRow).join('')}</div>` : '')
    + (cards && !cards.length && !mons.length && !sets?.length ? `<p class="none">Nothing called “${esc(q)}”. Japanese cards are found by their set.</p>` : '');
  let el = $('#ta'); if (!el) { el = document.createElement('div'); el.id = 'ta'; document.body.append(el); }
  el.innerHTML = body + `<div class="foot"><span><kbd>↑↓</kbd>pick</span><span><kbd>↵</kbd>${window.VIEWER ? 'search' : 'all results'}</span><span><kbd>esc</kbd>close</span></div>`;
  const keep = sel && el.querySelector(`[data-ta="${CSS.escape(sel)}"]`); if (keep) keep.classList.add('sel');
  document.body.classList.add('ta-on');
}
function pickTa(v) {
  const q = $('#q').value.trim(); closeTa();
  const [kind, ...rest] = v.split(':'), arg = rest.join(':');
  if (kind === 'p' || kind === 'q') { if (kind === 'p') $('#q').value = arg; runSearch(kind === 'p' ? arg : q); }
  else if (kind === 'c') { $('#q').blur(); openCard(arg.slice(0, 2), arg.slice(3)); }
  else if (kind === 's') { view = { name: 'search', q }; openSetResults(arg.slice(0, 2), arg.slice(3)); }
}
// Sets whose name or code matches, international first; "mcdonalds" finds "McDonald's".
const plain = s => s.toLowerCase().replace(/['’.&-]/g, '');
async function findSets(q) {
  const all = await Promise.all(['en', 'ja'].map(db => api.sets(db).then(l => l.map(s => ({ ...s, db }))).catch(() => [])));
  return all.flat().filter(s => plain(`${s.name} ${s.id}`).includes(plain(q))).slice(0, 24);
}
async function runSearch(q) {
  searchShow = 'all'; closeTa();
  view = { name: 'search', q, results: null, sets: [] }; window.scrollTo(0, 0); render();
  if ($('#q').value.trim() !== q) $('#q').value = q;   // only when it came from a button: rewriting it while typing ate a typed space
  const [r, sets] = await Promise.all([searchCards(q), findSets(q)]);
  if (view.name === 'search' && view.q === q && !view.set) { view.results = r.map((c, i) => ({ ...c, db: 'en', i })); view.sets = sets; render(); loadResultPrices(); }
}
// A set picked in the search: all its cards, shown like search results (the binder is not opened).
async function openSetResults(db, id) {
  searchShow = 'all';
  view ={ name: 'search', q: view.q, set: { db, id }, results: null, sets: [] }; window.scrollTo(0, 0); render();
  let set; try { set = await getSet(db, id); } catch { return fail(); }
  if (view.set?.id !== id) return;
  view.set.name = set.name; view.results = set.cards.map((c, i) => ({ ...c, db, i, rank: 0, setName: set.name })); render(); loadResultPrices();
}

// Prices on search results: fetched in small batches (one request per card, cached for a day), shown as they arrive.
async function loadResultPrices() {
  if (window.VIEWER) return;                        // the iPad shows no prices
  const v = view, todo = v.results.filter(c => !prices[`${c.db}:${c.id}`]);
  for (let k = 0; k < todo.length && view === v; k += 24) {
    const chunk = todo.slice(k, k + 24);
    try { await loadPrices(chunk[0].db, chunk.map(c => c.id)); } catch { /* offline: leave "…" */ }
    chunk.forEach(c => { const k = `${c.db}:${c.id}`; prices[k] = prices[k] || { p: null, ph: null }; });
    if (view !== v) return;
    const cost = $('#searchCost');
    if (cost) cost.innerHTML = missingCost(v.results);
    document.querySelectorAll('[data-pr]').forEach(el => { const c = v.results.find(x => `${x.db}:${x.id}` === el.dataset.pr); if (c) el.innerHTML = priceChips(c); });
  }
  if (view === v && ['dear', 'cheap'].includes(searchSort)) render();   // re-sort now that all prices are in
}

// Sorting search results. Sets come newest first from the card database, so "rank" is the set's age order.
let searchSort = 'new';
// All / ⭐ Mine / 👻 Missing in the search: back to All with each new search, so a search never opens empty.
let searchShow = 'all';
const ownsResult = c => binderOf(c.db, c.id).length > 0;          // in his binder (deck copies don't count)
const onlyInDeck = c => !ownsResult(c) && deckOf(c.db, c.id).length > 0;
const SHOW_RESULT = { all: () => true, mine: ownsResult, miss: c => !ownsResult(c) };
const priceOfResult = c => { const p = prices[`${c.db}:${c.id}`]; return p ? p.p ?? p.ph ?? null : null; };
const SORT_BY = {
  new: (a, b) => a.rank - b.rank || a.i - b.i, old: (a, b) => b.rank - a.rank || a.i - b.i, num: (a, b) => a.i - b.i,
  dear: (a, b) => (priceOfResult(b) ?? -1) - (priceOfResult(a) ?? -1) || a.i - b.i,
  cheap: (a, b) => (priceOfResult(a) ?? 1e9) - (priceOfResult(b) ?? 1e9) || a.i - b.i,
};

// Use the full search even when Mine or Missing is selected.
function missingCost(cards) {
  let total = 0, missing = 0, unknown = 0;
  for (const c of cards) {
    if (ownsResult(c)) continue;
    missing++;
    const p = prices[`${c.db}:${c.id}`];
    if (!p) return '<strong>…</strong>Loading prices…';
    const price = Math.min(p.p ?? Infinity, p.rev ? p.ph ?? Infinity : Infinity);
    if (Number.isFinite(price)) total += price;
    else unknown++;
  }
  if (!missing) return '<strong>€0.00</strong>Complete';
  if (unknown === missing) return `<strong>–</strong>${missing} unpriced`;
  const label = unknown ? `Missing subtotal · ${unknown} unpriced` : `To complete · ${missing} missing`;
  return `<strong>${eur(total)}</strong>${label}`;
}

function renderSearch() {
  const sets = view.sets || [], inSet = view.set, r = view.results && (inSet ? view.results.filter(found) : view.results);   // a set's list: the 🔍 box
  const bySet = inSet ? { num: 'Number' } : { new: 'Newest sets first', old: 'Oldest sets first' };
  const opts = window.VIEWER ? bySet : { ...bySet, dear: 'Price: high to low', cheap: 'Price: low to high' };   // the iPad has no prices
  const sort = opts[searchSort] ? searchSort : Object.keys(opts)[0];
  const nMine = r ? r.filter(ownsResult).length : 0, counts = r && { all: r.length, mine: nMine, miss: r.length - nMine };
  const showBtns = showSeg('sshow', searchShow, { all: 'All', mine: '⭐ Mine', miss: '👻 Missing' }, counts);
  const sortSel = r?.length ? showBtns + dropMenu('ssort', 'Sort', Object.entries(opts), sort, 'ssort') : '';
  const decked = r ? r.filter(onlyInDeck).length : 0;
  const yours = r?.length ? ` · <b class="yours">✓ ${nMine} yours</b>${decked ? ` · ${decked} in a deck` : ''}` : '';
  const back = (attrs, title) => `<button class="pb ic back2" ${attrs} title="${esc(title)}">${ICON.back}</button>`;
  const shown = r && [...r].filter(SHOW_RESULT[searchShow]).sort(SORT_BY[sort]);
  seq = (shown || []).map(c => ({ k: `${c.db}:${c.id}` }));
  const none = r?.length && !shown.length ? `<p class="hint">${searchShow === 'mine' ? 'None of these are yours yet.' : 'You have all of these!'}</p>` : '';
  const dk = deckAdd && deckById(deckAdd);         // "＋ Add cards" from a deck: a bar says where the 🎴＋ buttons put them
  const addBar = dk ? `<div class="addbar"><span>🎴 Adding cards to <b>${esc(dk.name)}</b>: search by name, then 🎴＋ on a card.</span><span class="grow"></span><button class="back" data-deck="${esc(dk.id)}">✓ Done</button></div>` : '';
  if (dk && !view.q && !inSet) { app.innerHTML = addBar + '<p class="hint">Type a card’s name in the search box at the top.</p>'; return; }
  if (inSet) {
    const key = `${esc(inSet.db)}:${esc(inSet.id)}`, typing = findTyping(), q = (view.find || '').trim();
    const nofind = r && q && !r.length ? `<p class="hint">No card called “${esc(q)}” in this set.</p>` : '';
    app.innerHTML = addBar + `<div class="top">${view.q ? back(`data-find="${esc(view.q)}"`, `Back to “${view.q}”`) : back('data-go="shelf"', 'Back to the albums')}
      <div class="tt"><h1>${esc(inSet.name || '…')}</h1><div class="prog"><span>${r ? r.length + ' cards' + yours : 'Loading…'}</span></div></div><span class="grow"></span>${findBox()}${sortSel}
      ${window.VIEWER ? '' : `<button class="pb" data-pack="${key}">📦 Add by number</button><button class="pb" data-album="${key}">📖 Open binder</button>`}</div>
      <div class="sheet"><div class="grid">${shown ? shown.map(c => resultCard(c, `${c.n} ${c.name}`)).join('') + none + nofind : skeleton(10)}</div></div>`;
    findFocus(typing);
    return;
  }
  const setBtn = s => `<button data-sset="${esc(s.db)}:${esc(s.id)}"><span class="lg">${s.logo ? `<img src="${s.logo}.png">` : s.symbol ? `<img src="${s.symbol}.png">` : s.db === 'ja' ? FLAG.ja : ''}</span><span>${esc(s.name)}<small>${s.db === 'ja' ? FLAG.ja + ' ' + esc(s.id) + ' · ' : ''}${s.year ? s.year + ' · ' : ''}${s.official || s.total} cards</small></span><span class="go3">›</span></button>`;
  const cost = !window.VIEWER && r?.length ? `<div id="searchCost" title="Lowest displayed price per card missing from your binder across all search results">${missingCost(r)}</div>` : '';
  const count = r ? [sets.length && `${sets.length} set${sets.length > 1 ? 's' : ''}`, `${r.length} cards`].filter(Boolean).join(' · ') + yours : 'Searching…';
  app.innerHTML = addBar + `<div class="top">${back('data-go="shelf"', 'Back to the albums')}<div class="tt"><h1>“${esc(view.q)}”</h1><div class="prog"><span>${count}</span></div></div>${cost}<span class="grow"></span>${sortSel}</div>
    ${sets.length ? `<div class="setlist">${sets.map(setBtn).join('')}</div>` : ''}
    ${r && !r.length && sets.length ? '' : `<div class="sheet"><div class="grid">${shown ? (shown.map(c => resultCard(c, `${c.n} · ${c.setName}${c.year ? ' · ' + c.year : ''}`)).join('') + none || '<p class="hint">No cards or sets found. Japanese cards are found by their set.</p>') : skeleton(10)}</div></div>`}`;
}
// One search result: the card, its price (normal · ✨ holo) and the quick-add buttons.
// The iPad: small pictures (an old iPad, up to 200 results) and no price or add buttons.
// The add buttons lie over the card's picture and show when the mouse is on the card; the prices are small tags under it.
const resultCard = (c, cap) => `<div class="res ${ownsResult(c) ? 'owned' : onlyInDeck(c) ? 'decked' : ''}">${pocket(c, copiesOf(c.db, c.id), c.n, { plain: true, own: ownsResult(c), away: onlyInDeck(c), q: window.VIEWER ? 'low' : 'auto', cap })}
  ${window.VIEWER ? '</div>' : `<div class="prow" data-pr="${esc(c.db)}:${esc(c.id)}">${priceChips(c)}</div><div class="qa">
    ${deckAdd ? `<button class="dq" data-dq="${esc(c.db)}:${esc(c.id)}" title="Add to ${esc(deckById(deckAdd)?.name)}">🎴＋ ${esc(deckById(deckAdd)?.name)}</button>` : `<button class="a" data-qa="${esc(c.db)}:${esc(c.id)}" data-qv="normal" title="Add a copy">${ICON.plus} Add</button><button class="h" data-qa="${esc(c.db)}:${esc(c.id)}" data-qv="reverse" title="Add a holo copy">✨ Holo</button>`}</div></div>`}`;
// A search result's prices: normal (yellow from €5) and ✨ holo.
const priceChips = c => {
  const p = prices[`${c.db}:${c.id}`]; if (!p) return '<span class="pchip wait">…</span>';
  const out = [p.p != null && `<span class="pchip ${p.p >= 5 ? 'dear' : ''}">${eur(p.p)}</span>`, p.rev && p.ph != null && `<span class="pchip h">✨ ${eur(p.ph)}</span>`].filter(Boolean);
  return out.join('') || '<span class="pchip wait">no price</span>';
};
const skeleton = n => Array.from({ length: n }, () => '<div class="res skel"><div class="cd"><div class="pic"></div><div class="cap"></div></div></div>').join('');

// ---------- the card window ----------
let cur = null;
const pick = { lang: { en: 'en', ja: 'ja' }, ver: 'normal', dest: '' };   // dest: '' the binder, or a deck's id
// The ‹ › arrows (and arrow keys, and a swipe on the iPad) step through the cards of the screen behind the window:
// the album, My cards, the Pokédex (his cards only) or the search results, in the order shown. slot: the card's
// pocket in the binder, so the binder behind turns to the page of the card shown.
let seq = [];
const seqAt = () => cur ? seq.findIndex(x => x.k === `${cur.db}:${cur.card.id}`) : -1;
function stepCard(d) {
  const i = seqAt(), x = i < 0 ? null : seq[i + d];
  if (!x) return;
  if (x.slot != null) { const p = Math.floor(x.slot / (6 * colsNow())); if (p !== view.page) { view.page = p; render(); } }
  openCard(x.k.slice(0, 2), x.k.slice(3));
}
function cardNav() {
  const i = seqAt(); if (i < 0) return '';
  const nx = seq[i + 1] && seen[seq[i + 1].k];    // start loading the next card's sharp picture
  if (nx?.img) loadSharp({ ...nx, db: seq[i + 1].k.slice(0, 2) }, bigLang(seq[i + 1].k.slice(0, 2), nx.id));
  return `<button class="cnav l" data-step="-1" ${i > 0 ? '' : 'disabled'} title="Previous card">${ICON.l}</button><button class="cnav r" data-step="1" ${i < seq.length - 1 ? '' : 'disabled'} title="Next card">${ICON.r}</button>`;
}
let touchX = null;
modal.addEventListener('touchstart', ev => { touchX = ev.touches[0].clientX; }, { passive: true });
modal.addEventListener('touchend', ev => {
  const dx = ev.changedTouches[0].clientX - touchX;
  if (touchX != null && Math.abs(dx) > 60 && modal.querySelector('.cnav')) stepCard(dx < 0 ? 1 : -1);
  touchX = null;
}, { passive: true });
async function openCard(db, id) {
  const brief = seen[`${db}:${id}`]; if (!brief) return;
  const mine0 = col.copies.filter(c => c.db === db && c.id === id);
  cur = { db, card: { ...brief, db }, detail: null, pver: mine0.length && mine0.every(c => c.ver === 'reverse') ? 'reverse' : 'normal' }; pick.ver = 'normal';
  // A new copy goes to the deck open behind the window, else to a deck that wants it once the binder has one, else the binder.
  const wants = col.decks.find(d => wantOf(d, db, id));
  pick.dest = view.name === 'deck' ? view.id : wants && binderOf(db, id).length ? wants.id : '';
  drawCard();
  // Load daily history in parallel so the card window's price graph upgrades automatically once days accumulate.
  if (valHist === null && api.history) api.history().then(h => { valHist = h || {}; if (cur && cur.card.id === id) drawCard(); }).catch(() => {});
  // Details with the price (and Cardmarket averages), refreshed when older than a day (offline: the last one known).
  try { cur.detail = prices[`${db}:${id}`] = await api.card(db, id, DAY); } catch { /* offline: the window still works for removing copies */ }
  if (cur && cur.card.id === id) drawCard();
}
// The card window shows the small picture at once (already on this Mac) and swaps in the sharp one once it has loaded.
// Hovering a card starts loading its sharp picture, so it is usually there by the click.
const bigLang = (db, id) => col.copies.find(c => c.db === db && c.id === id)?.lang || pick.lang[db];
const sharp = new Set(), loadingSharp = new Set();
function loadSharp(card, lang) {
  const hi = picSrc(card, lang, 'high');
  if (sharp.has(hi) || loadingSharp.has(hi)) return hi;
  loadingSharp.add(hi);
  const im = new Image();
  im.onload = () => { sharp.add(hi); const el = modal.querySelector('.big img'); if (el?.dataset.hi === hi) el.src = hi; };
  im.onerror = () => loadingSharp.delete(hi);   // keep the small one; a later open tries again
  im.src = hi; return hi;
}
function bigPic(card, lang) {
  if (!card.img) return pic(card, lang);
  const hi = loadSharp(card, lang);
  return sharp.has(hi) ? pic(card, lang, 'high') : pic(card, lang).replace('<img ', `<img data-hi="${esc(hi)}" `);
}
// Only a card the mouse rests on (¼ s) starts its sharp picture: sweeping over a page or the Prices table starts none.
let hoverTimer, hoverKey;
document.addEventListener('mouseover', ev => {
  const t = ev.target.closest?.('[data-card]'), k = t?.dataset.card;
  if (k === hoverKey) return;
  hoverKey = k; clearTimeout(hoverTimer);
  const c = k && seen[k]; if (!c?.img) return;
  hoverTimer = setTimeout(() => loadSharp({ ...c, db: k.slice(0, 2) }, bigLang(k.slice(0, 2), c.id)), 250);
});
// The card under the mouse tilts towards it and its glint follows (app.css: --rx, --ry, --gx on .cd:hover .pic).
// At most once per screen frame.
let tiltEv = null;
document.addEventListener('mousemove', ev => {
  if (!tiltEv) requestAnimationFrame(() => {
    const e = tiltEv; tiltEv = null;
    const p = e.target.closest?.('.cd .pic'); if (!p) return;
    const r = p.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    p.style.setProperty('--ry', `${((x - .5) * 14).toFixed(1)}deg`); p.style.setProperty('--rx', `${((.5 - y) * 10).toFixed(1)}deg`); p.style.setProperty('--gx', `${Math.round(x * 100)}%`);
  });
  tiltEv = ev;
});
let cardChartCtx = null;
// Card window inline price + trend graph (option A of mockups/card-price-graph.html).
// Uses real daily snapshots from history.json once >= 5 days exist for this card; before that (and for unowned cards),
// plots Cardmarket's 30d / 7d / 1d / trend averages that TCGdex already returns on every card call.
function cardPriceBox(db, card, p, mine, ago) {
  cardChartCtx = null;
  const hasHolo = !!(p && p.rev), ver = hasHolo && cur.pver === 'reverse' ? 'reverse' : 'normal';
  const nowP = !p ? null : ver === 'reverse' ? p.ph : p.p;
  const lowP = !p ? null : ver === 'reverse' ? p.lowh : p.low;
  const a30 = !p ? null : ver === 'reverse' ? p.a30h : p.a30;
  const a7 = !p ? null : ver === 'reverse' ? p.a7h : p.a7;
  const a1 = !p ? null : ver === 'reverse' ? p.a1h : p.a1;
  const hk = `${db}:${card.id}|${ver}`, hist = valHist || {};
  const dpts = Object.keys(hist).sort().filter(d => hist[d]?.cards && hist[d].cards[hk] != null)
    .map(d => ({ lbl: fmtDay(d), full: fmtDay(d), v: hist[d].cards[hk] }));
  const today = dayKey(Date.now());
  if (dpts.length && nowP != null && nowP > 0 && !(hist[today]?.cards && hist[today].cards[hk] != null)) dpts.push({ lbl: 'Now', full: fmtDay(today), v: nowP });
  const daily = dpts.length >= 5 ? dpts.slice(-30) : null;
  const avgPts = !daily && p ? [
    a30 > 0 ? { lbl: '30d', full: '30-day avg', v: a30 } : null,
    a7 > 0 ? { lbl: '7d', full: '7-day avg', v: a7 } : null,
    a1 > 0 ? { lbl: '1d', full: '1-day avg', v: a1 } : null,
    nowP > 0 ? { lbl: 'Now', full: 'Trend now', v: nowP } : null,
  ].filter(Boolean) : [];
  const pts = daily || avgPts, hasGraph = pts.length >= 2;
  const base = hasGraph ? pts[0].v : null, last = hasGraph ? pts[pts.length - 1].v : null;
  const pct = base && base >= 0.01 && last != null ? ((last - base) / base) * 100 : null;
  const pctHtml = pct == null ? '' : Math.abs(pct) < 0.5 ? '<span class="pchg flat">— 0%</span>'
    : `<span class="pchg ${pct > 0 ? 'up' : 'dn'}">${pct > 0 ? '▲ +' : '▼ '}${Math.abs(pct).toFixed(Math.abs(pct) >= 10 ? 0 : 1)}%</span>`;
  const paid = mine.find(x => x.c.ver === ver && x.c.paid != null)?.c.paid;
  const subParts = [
    lowP > 0 ? `Low ${eur(lowP)}` : null,
    daily ? (paid != null ? `Paid ${eur(paid)}` : `${daily.length}d history`) : (a30 > 0 ? `30d avg ${eur(a30)}` : null),
  ].filter(Boolean);
  const topCtrl = hasHolo
    ? `<span class="pver"><button class="${ver === 'normal' ? 'on' : ''}" data-pver="normal">Normal</button><button class="${ver === 'reverse' ? 'on' : ''}" data-pver="reverse">✨ Holo</button></span>`
    : '<span class="plbl">Normal</span>';
  let graphHtml = '';
  if (!p) {
    graphHtml = '<div class="pempty">Loading trend…</div>';
  } else if (hasGraph) {
    const W = 246, H = 76, pL = 18, pR = 18, pT = 18, pB = 18;
    const vals = pts.map(x => x.v);
    const minV = Math.min(...vals), maxV = Math.max(...vals), span = maxV - minV;
    const pad = span > 0 ? span * 0.28 : Math.max(0.05, maxV * 0.25);
    const lo = Math.max(0, minV - pad), hi = maxV + pad;
    const xOf = i => pL + (i / (pts.length - 1)) * (W - pL - pR);
    const yOf = v => pT + (1 - (v - lo) / (hi - lo)) * (H - pT - pB);
    const stroke = ver === 'reverse' ? '#7afcff' : '#ffcb05';
    const line = pts.map((pt, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)},${yOf(pt.v).toFixed(1)}`).join(' ');
    const area = `${line} L${xOf(pts.length - 1).toFixed(1)},${H - pB} L${xOf(0).toFixed(1)},${H - pB} Z`;
    const shortEur = v => v >= 10 ? `€${Math.round(v)}` : `€${v.toFixed(2)}`;
    const refY = daily && paid != null && paid >= lo && paid <= hi ? yOf(paid) : (!daily ? yOf(pts[0].v) : null);
    const refColor = daily && paid != null ? '#c4b5fd88' : '#ffffff1a';
    const marks = daily
      ? `<circle cx="${xOf(pts.length - 1).toFixed(1)}" cy="${yOf(last).toFixed(1)}" r="4" fill="${stroke}" stroke="#1c1d22" stroke-width="1.8"/>
         <text x="${xOf(0).toFixed(1)}" y="${H - 3}" text-anchor="start" fill="#f3ece266" font-size="9.5" font-weight="700">${esc(pts[0].lbl)}</text>
         <text x="${xOf(Math.floor(pts.length / 2)).toFixed(1)}" y="${H - 3}" text-anchor="middle" fill="#f3ece266" font-size="9.5" font-weight="700">${esc(pts[Math.floor(pts.length / 2)].lbl)}</text>
         <text x="${xOf(pts.length - 1).toFixed(1)}" y="${H - 3}" text-anchor="end" fill="#f3ece266" font-size="9.5" font-weight="700">Now</text>`
      : pts.map((pt, i) => {
          const isLast = i === pts.length - 1;
          return `<circle cx="${xOf(i).toFixed(1)}" cy="${yOf(pt.v).toFixed(1)}" r="${isLast ? 4.2 : 3}" fill="${isLast ? stroke : '#f3ece2'}" stroke="#1c1d22" stroke-width="1.8"/>
            <text x="${xOf(i).toFixed(1)}" y="${(yOf(pt.v) - 7).toFixed(1)}" text-anchor="middle" fill="${isLast ? stroke : '#f3ece2aa'}" font-size="9.5" font-weight="750">${shortEur(pt.v)}</text>
            <text x="${xOf(i).toFixed(1)}" y="${H - 3}" text-anchor="middle" fill="#f3ece266" font-size="9.5" font-weight="700">${esc(pt.lbl)}</text>`;
        }).join('');
    graphHtml = `<svg id="cardChart" viewBox="0 0 ${W} ${H}">
      <defs><linearGradient id="cgFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="${stroke}" stop-opacity=".34"/><stop offset="100%" stop-color="${stroke}" stop-opacity="0"/></linearGradient></defs>
      ${refY != null ? `<line x1="${pL}" y1="${refY.toFixed(1)}" x2="${W - pR}" y2="${refY.toFixed(1)}" stroke="${refColor}" stroke-dasharray="3 3"/>` : ''}
      <path d="${area}" fill="url(#cgFill)"/>
      <path d="${line}" fill="none" stroke="${stroke}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      ${marks}
      <g class="cchov" style="display:none"><line class="ccl" y1="${pT}" y2="${H - pB}" stroke="${stroke}" stroke-opacity=".55" stroke-dasharray="2 3"/><circle class="ccd" r="4.6" fill="${stroke}" stroke="#1c1d22" stroke-width="2"/></g>
    </svg><div class="ptip" id="cardTip"></div>`;
    cardChartCtx = { pts, xOf, yOf, W, pL, pR };
  } else {
    graphHtml = `<div class="pempty">${nowP != null ? 'No 30-day trend yet' : 'No Cardmarket price'}</div>`;
  }
  const srcText = daily ? `Cardmarket daily history · ${daily.length} days${ago ? ' · ' + ago : ''}`
    : hasGraph ? `Cardmarket trend & averages${ago ? ' · ' + ago : ''}`
    : `Cardmarket trend price${ago ? ' · ' + ago : ''}`;
  return `<div class="pbox${ver === 'reverse' ? ' h' : ''}"><div class="pleft"><div class="ptop">${topCtrl}${pctHtml}</div><div class="pval">${p ? eur(nowP) : '…'}</div>${subParts.length ? `<div class="psub">${esc(subParts.join(' · '))}</div>` : ''}</div><div class="pgraph">${graphHtml}</div></div><div class="src">${srcText}</div>`;
}
function wireCardChart() {
  const svg = $('#cardChart'), tip = $('#cardTip'), ctx = cardChartCtx;
  if (!svg || !tip || !ctx) return;
  const hov = svg.querySelector('.cchov'), ln = svg.querySelector('.ccl'), dot = svg.querySelector('.ccd');
  const box = svg.parentElement;
  const show = ev => {
    const r = svg.getBoundingClientRect(), rx = ((ev.clientX - r.left) / r.width) * ctx.W;
    const t = Math.max(0, Math.min(1, (rx - ctx.pL) / (ctx.W - ctx.pL - ctx.pR)));
    const i = Math.round(t * (ctx.pts.length - 1)), pt = ctx.pts[i];
    const cx = ctx.xOf(i), cy = ctx.yOf(pt.v);
    hov.style.display = '';
    ln.setAttribute('x1', cx.toFixed(1)); ln.setAttribute('x2', cx.toFixed(1));
    dot.setAttribute('cx', cx.toFixed(1)); dot.setAttribute('cy', cy.toFixed(1));
    tip.textContent = `${pt.full} · ${eur(pt.v)}`;
    tip.classList.add('on');
    const px = 14 + (cx / ctx.W) * r.width, tw = tip.offsetWidth / 2, bw = box.clientWidth;
    tip.style.left = `${Math.max(tw + 6, Math.min(bw - tw - 6, px)).toFixed(0)}px`;
  };
  svg.addEventListener('mousemove', show);
  svg.addEventListener('mouseleave', () => { hov.style.display = 'none'; tip.classList.remove('on'); });
}
function drawCard() {
  const { db, card, detail } = cur, mine = col.copies.map((c, i) => ({ c, i })).filter(x => x.c.db === db && x.c.id === card.id);
  const vers = [['normal', 'Normal'], ...(!detail || detail.rev ? [['reverse', '✨ Holo']] : [])];
  if (!vers.some(v => v[0] === pick.ver)) pick.ver = 'normal';
  const setName = detail?.setName || card.setName || '';
  const dexN = (detail?.dex || info[`${db}:${card.id}`]?.dex || card.dex || mine[0]?.c.dex || [])[0];   // for "🛒 More … cards"
  // Decks: each copy is in the binder or one deck; decks that still want this card; where a new copy goes.
  const decks = col.decks, wanting = decks.filter(d => wantOf(d, db, card.id));
  const where = (c, i) => `<div class="where"><button class="${c.deck ? '' : 'on'}" data-mv="${i}" data-to="">📖 Binder</button><select class="mv ${c.deck ? 'on' : ''}" data-i="${i}">
    <option value="" disabled ${c.deck ? '' : 'selected'}>🎴 In a deck…</option>${decks.map(d => `<option value="${esc(d.id)}" ${c.deck === d.id ? 'selected' : ''}>🎴 ${esc(d.name)}${wantOf(d, db, card.id) ? ` (needs ${wantOf(d, db, card.id)})` : ''}</option>`).join('')}</select></div>`;
  const here = view.name === 'deck' && deckById(view.id);
  const dests = [null, ...decks.filter(d => d === here || wanting.includes(d))];
  const destDeck = deckById(pick.dest);
  if (window.VIEWER) {                             // iPad: just the big picture
    modal.innerHTML = `${cardNav()}<div class="win only"><button class="close" data-close="1">✕</button><div class="big">${bigPic(card, mine[0]?.c.lang || pick.lang[db])}</div></div>`;
    return modal.classList.add('on');
  }
  // Header: set logo and number, the name, tags (type, stage, rarity), the prices as two tiles; tinted in the card's type colour.
  const al = col.albums.find(a => a.db === db && a.id === (detail?.set || card.set)) || setCache[`${db}:${detail?.set || card.set}`] || {};
  const kind = detail?.types?.[0] || (detail?.cat === 'Trainer' ? 'Trainer' : null), tint = kind && TYPE_ICON[kind] ? TYPE_ICON[kind][1] : '#ffcb05';
  const tags = [kind && TYPE_ICON[kind] && `<span><i class="ti" style="--t:${tint}">${typeSvg(kind, 14)}</i>${kind === 'Lightning' ? 'Electric' : kind}</span>`,
    detail?.stage && `<span>${esc(detail.stage.replace(/(\D)(\d)/, '$1 $2'))}</span>`, detail?.cat === 'Energy' && '<span>Energy</span>',
    detail?.rarity && detail.rarity !== 'None' && `<span><i class="rd" style="background:${rarityColor(detail.rarity)}"></i>${esc(detail.rarity)}</span>`].filter(Boolean).join('');
  const p = prices[`${db}:${card.id}`];
  const ago = p?.at ? (Date.now() - p.at < DAY ? 'updated today' : `updated ${addedOn(p.at).replace(/ \d\d:\d\d$/, '')}`) : '';
  const priceHtml = cardPriceBox(db, card, p, mine, ago);
  // Each copy: flag, language, version, Pull/Sealed/Single source pill, date, where it is (📖 Binder | each deck), and a bin.
  const whereSeg = (c, i) => decks.length > 3 ? where(c, i) : `<div class="seg3">${[null, ...decks].map(d => `<button class="${(d ? d.id : undefined) === c.deck ? 'on' : ''}" data-mv="${i}" data-to="${d ? esc(d.id) : ''}">${d ? '🎴 ' + esc(d.name) : '📖 Binder'}</button>`).join('')}</div>`;
  const copyRow = ({ c, i }) => {
    const s = copySrc(c);
    const srcInfo = s === 'sealed' ? (typeof c.sealed === 'string' ? c.sealed : 'Sealed deck')
      : s === 'bought' ? [c.order && `Order …${c.order}`, c.paid != null && `${eur(c.paid)} paid`].filter(Boolean).join(' · ') : '';
    const srcCls = s === 'sealed' ? 'seal' : s === 'bought' ? 'buy' : 'pull';
    const srcLbl = s === 'sealed' ? '🎴 Sealed' : s === 'bought' ? '🛒 Single' : '✨ Pull';
    const srcBtn = `<button class="stag ${srcCls}" data-csrc="${i}" title="Click to switch Pull → Sealed → Single">${srcLbl}</button>`;
    return `<div class="copy2"><span class="fl">${FLAG[c.lang] || c.lang}</span><div class="g"><b>${LANG_NAME[c.lang] || c.lang} ${srcBtn}</b><small>${c.ver === 'normal' ? 'Normal' : '✨ Holo'}${c.at ? ' · added ' + addedOn(c.at).replace(/ \d\d:\d\d$/, '') : ''}${srcInfo ? ' · ' + esc(srcInfo) : ''}</small></div>
    ${decks.length ? whereSeg(c, i) : ''}<button class="del" data-rm="${i}" title="Remove this copy">${ICON.trash}</button></div>`;
  };
  const vprice = v => !p ? '' : v === 'normal' ? eur(p.p) : eur(p.ph);
  const pend = view.name === 'parent' ? pendingOf(db, card.id) : [];   // bought, not given: only ever shown in Prices, never on his side
  modal.innerHTML = `${cardNav()}<div class="win card" style="--tint:${tint}"><button class="close" data-close="1">${ICON.x}</button>
    <div class="big">${bigPic(card, mine[0]?.c.lang || pick.lang[db])}</div>
    <div class="info">
      <div class="eb">${al.logo ? `<img src="${al.logo}.png" alt="">` : ''}${esc(setName)}${setName ? ' · ' : ''}No. ${esc(card.n)}${al.official ? ` / ${al.official}` : ''}</div>
      <h3>${esc(card.name)}</h3>${tags ? `<div class="tags">${tags}</div>` : ''}
      ${priceHtml}
      ${pend.length ? `<div class="gpend"><span>📬</span><div><b>Bought, not given yet</b><small>Order …${esc(pend[0].order)} · ${eur(pend[0].paid)} paid${pend.length > 1 ? ` · ${pend.length} copies` : ''}</small></div>
        <button data-ggive="one">➜ Give it to him</button></div>` : ''}
      ${mine.length ? `<h5>${decks.length ? 'Where are they?' : 'In the binder'} · ${mine.length}</h5>` + mine.map(copyRow).join('') : ''}
      ${wanting.map(d => `<div class="copy2 want"><span class="fl">🎴</span><div class="g"><b>${esc(d.name)}</b><small>still needs ${wantOf(d, db, card.id)}</small></div><button class="pm" data-wq="${esc(d.id)}" data-n="-1" title="One less">−</button><button class="pm" data-wq="${esc(d.id)}" data-n="1" title="One more">＋</button></div>`).join('')}
      <h5>${mine.length ? 'Got another one?' : 'Which one do you have?'}</h5>
      <div class="langs">${LANGS[db].map(l => `<button class="${l === pick.lang[db] ? 'on' : ''}" data-lang="${l}"><i>${FLAG[l]}</i>${LANG_NAME[l]}</button>`).join('')}</div>
      <div class="vers">${vers.map(([v, l]) => `<button class="${v === pick.ver ? 'on' : ''}" data-ver="${v}">${l}<small>${vprice(v)}</small></button>`).join('')}</div>
      ${dests.length > 1 ? `<div class="seg3 dests">${dests.map(d => `<button class="${(d ? d.id : '') === pick.dest ? 'on' : ''}" data-dest="${d ? esc(d.id) : ''}">${d ? '🎴 ' + esc(d.name) : '📖 Binder'}</button>`).join('')}</div>` : ''}
      ${dexN && !window.VIEWER && DEX[dexN - 1] ? moreBtn(dexN) : ''}
      <button class="go2" data-stick="1">${destDeck ? `🎴 Put it in ${esc(destDeck.name)}` : mine.some(x => !x.c.deck) ? `${ICON.plus} Add another copy` : '⭐ Put it in the binder'}</button>
    </div></div>`;
  wireCardChart();
  modal.classList.add('on');
}
const LANG_NAME = { en: 'English', it: 'Italiano', es: 'Español', pt: 'Português', fr: 'Français', de: 'Deutsch', ja: '日本語' };
const rarityColor = r => ['#9aa7b4', '#9aa7b4', '#3ccf6e', '#3d9be9', '#5fc6e8', '#c766c9', '#ffcb05', '#ff5fa2'][rarityRank(r)];
// Adds one physical card to the collection (and its set to the shelf if it isn't there yet).
async function addCopy(db, id, lang, ver, detail, later, deck, meta) {   // later: the caller saves once at the end; deck: a deck's id; meta: { bought, order, paid }
  const d = detail || await api.card(db, id), set = await getSet(db, d.set);
  const idx = set.cards.findIndex(c => c.id === id);
  if (!col.albums.some(a => a.db === db && a.id === set.id)) col.albums.push({ db, id: set.id, name: set.name, logo: set.logo, official: set.official });
  const copy = { db, id, set: set.id, n: d.n, name: d.name, img: d.img, dex: d.dex, rarity: d.rarity, main: idx > -1 && idx < set.official, lang, ver, at: Date.now() };
  if (meta && meta.bought) { copy.bought = true; if (meta.order) copy.order = meta.order; if (meta.paid != null) copy.paid = meta.paid; }
  col.copies.push(copy);
  if (deck) putInDeck(copy, deck);
  if (!later) await save();
  return d;
}
const noNet = () => alert("Couldn't reach the card database, so the card was not added. Check the internet connection.");
async function stick() {
  const deck = deckById(pick.dest) ? pick.dest : null;
  let d; try { d = await addCopy(cur.db, cur.card.id, pick.lang[cur.db], pick.ver, cur.detail, false, deck); } catch { return noNet(); }
  const copy = col.copies[col.copies.length - 1];
  const pm = takePending(cur.db, cur.card.id);
  if (pm) { copy.bought = true; if (pm.order) copy.order = pm.order; if (pm.paid != null) copy.paid = pm.paid; save(); }   // from an order he's now been given: tag bought & off "To give"
  if (deck) toast(`🎴 ${d.name} went into ${deckById(deck).name}`); else addedNote(d, copy);
  delete view.shop; await render(); drawCard();   // the shopping list is worked out again without that card
}
// The "+ Add" / "✨ Holo" buttons on a search result: an English copy, without opening the card window.
async function quickAdd(db, id, ver, btn) {   // international cards as English, Japanese as Japanese
  btn.disabled = true;
  let d; try { d = await addCopy(db, id, db === 'ja' ? 'ja' : 'en', ver); } catch { btn.disabled = false; return noNet(); }
  const copy = col.copies[col.copies.length - 1];
  const pm = takePending(db, id);
  if (pm) { copy.bought = true; if (pm.order) copy.order = pm.order; if (pm.paid != null) copy.paid = pm.paid; save(); }
  addedNote(d, copy);
  await render();
}

// "📦 Add by number" (on a set picked in the search): type the numbers printed on the cards, add them all at once.
// The typed text is the only state: clicking ✨ Holo or ✕ under a card rewrites it (150 ↔ 150h).
let pack = null;   // { db, set, text, lang, busy, pmode: 'bought'|'prize'|'none', pprice }
async function openPack(db, id) {
  let set; try { set = await getSet(db, id); } catch { return noNet(); }
  pack = { db, set, text: '', lang: pick.lang[db], pmode: 'bought', pprice: localStorage.packPrice || '6.00' };
  drawPack();
}
const packNo = s => /^\d+$/.test(s) ? String(+s) : s.toLowerCase();   // 004 = 4; TG05 = tg05
const packToks = () => pack.text.split(/[\s,;]+/).filter(Boolean);
function packItems() {
  const had = new Set(col.copies.filter(c => c.db === pack.db).map(c => c.id));
  return packToks().map((tok, i) => {
    const m = tok.match(/^(.+?)(h)?$/i), card = pack.set.cards.find(c => packNo(c.n) === packNo(m[1]));
    const it = { i, tok, n: m[1], holo: !!m[2], card, had: card && had.has(card.id) };
    if (card) had.add(card.id);   // the same number twice: the second one is a double
    return it;
  });
}
// Each typed card's price (the version picked: normal or ✨ holo), looked up once in the background; "…" until it comes.
const packPrice = x => { const p = prices[`${pack.db}:${x.card.id}`]; return !p ? undefined : (x.holo ? p.ph : p.p) ?? null; };
function packLoadPrices(items) {
  pack.asked = pack.asked || new Set();
  const ids = [...new Set(items.filter(x => x.card && !prices[`${pack.db}:${x.card.id}`] && !pack.asked.has(x.card.id)).map(x => x.card.id))];
  if (!ids.length) return;
  ids.forEach(id => pack.asked.add(id));
  const p = pack;
  loadPrices(p.db, ids).catch(() => {}).then(() => { if (pack === p && modal.querySelector('.pack')) packRefresh(); });
}
function packRefresh() {
  const p = packParts();
  modal.querySelector('.pack .tiles').innerHTML = p.tiles; modal.querySelector('.pack .foot').innerHTML = p.foot;
}
function packParts() {
  const items = packItems(), ok = items.filter(x => x.card), fresh = ok.filter(x => !x.had).length;
  packLoadPrices(items);
  const priced = ok.map(packPrice), worth = priced.reduce((s, v) => s + (v || 0), 0), waiting = priced.some(v => v === undefined);
  const priceLine = x => { const v = packPrice(x); return `<div class="pp ${v >= 5 ? 'dear' : ''}">${v === undefined ? '…' : v === null ? 'no price' : (x.holo ? '✨ ' : '') + eur(v)}</div>`; };
  const tiles = items.map(x => x.card
    ? `<div class="t ${x.holo ? 'holo' : ''}">${pic({ ...x.card, db: pack.db }, pack.lang)}<span class="tag ${x.had ? 'dup' : 'new'}">${x.had ? 'has it' : 'NEW'}</span>
        <button class="x" data-pkx="${x.i}">✕</button><div class="nm">${esc(x.card.n)} · ${esc(x.card.name)}</div>${priceLine(x)}
        <div class="vs"><button class="${x.holo ? '' : 'on'}" data-pkv="${x.i}">Normal</button><button class="${x.holo ? 'on' : ''}" data-pkv="${x.i}" data-h="1">✨ Holo</button></div></div>`
    : `<div class="t bad"><div class="noimg"><b>?</b>No. ${esc(x.n)}<br>isn't in this set</div><button class="x" data-pkx="${x.i}">✕</button></div>`).join('');
  const foot = ok.length ? `<button class="go" data-pkgo="1">⭐ Put ${ok.length} card${ok.length > 1 ? 's' : ''} in the binder</button><span>${fresh} new · ${ok.length - fresh} already in the binder · worth ${waiting ? '…' : eur(worth)}</span>` : '';
  return { tiles, foot };
}
function drawPack() {
  const { set, db } = pack, { tiles, foot } = packParts();
  modal.innerHTML = `<div class="win pack"><button class="close" data-close="1">✕</button>
    <div class="hd">${set.logo ? `<img src="${set.logo}.png" alt="">` : ''}<div><h3>📦 Add by number</h3><small>${esc(set.name)} · ${set.official} cards</small></div></div>
    <div class="row"><span class="lbl">Language</span><div class="pick">${LANGS[db].map(l => `<button class="${l === pack.lang ? 'on' : ''}" data-pkl="${l}">${FLAG[l]}</button>`).join('')}</div>
      <div class="pklog-inline"><span class="lbl">Pack</span><div class="vseg"><button class="${pack.pmode === 'bought' ? 'on' : ''}" data-pkm="bought">🛒 Bought</button><button class="${pack.pmode === 'prize' ? 'on' : ''}" data-pkm="prize">🏆 Won</button><button class="${pack.pmode === 'none' ? 'on' : ''}" data-pkm="none">Not a pack</button></div>
        ${pack.pmode === 'bought' ? `<label class="pkcost">€<input id="pkp" type="number" step="0.01" min="0" value="${esc(pack.pprice)}"></label>` : ''}</div></div>
    <div class="row"><span class="lbl">Numbers</span><input id="pkq" value="${esc(pack.text)}" placeholder="e.g. 4 25 63 150h" autocomplete="off" spellcheck="false"></div>
    <div class="hint">The number at the bottom of each card, with spaces between. Add <b>h</b> for a holo (150h), or click ✨ Holo under the card.</div>
    <div class="tiles">${tiles}</div><div class="foot">${foot}</div></div>`;
  modal.classList.add('on');
  const inp = $('#pkq'); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.addEventListener('input', () => {
    pack.text = inp.value; packRefresh();
  });
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') addPack(); });
  const pkp = $('#pkp');
  if (pkp) pkp.addEventListener('input', () => { pack.pprice = pkp.value; localStorage.packPrice = pkp.value; });
}
function packEdit(i, tok) {   // tok null: drop that number
  const t = packToks(); if (tok == null) t.splice(i, 1); else t[i] = tok;
  pack.text = t.join(' ') + (t.length ? ' ' : ''); drawPack();
}
async function addPack() {
  const ok = packItems().filter(x => x.card); if (!ok.length || pack.busy) return;
  pack.busy = true;
  const btn = modal.querySelector('[data-pkgo]');
  let done = 0;
  try {
    for (const x of ok) {
      if (btn) btn.textContent = `Adding ${done + 1} of ${ok.length}…`;
      await addCopy(pack.db, x.card.id, pack.lang, x.holo ? 'reverse' : 'normal', null, true); done++;
    }
  } catch { /* offline: keep the ones already added */ }
  pack.busy = false;
  if (done && pack.pmode !== 'none') {
    const packs = col.packs = col.packs || [];
    const paid = pack.pmode === 'prize' ? 0 : +(parseFloat(pack.pprice) || 0).toFixed(2);
    packs.push({ id: 'pk' + Date.now(), at: Date.now(), set: pack.set.id, setName: pack.set.name, n: 1, paid, prize: pack.pmode === 'prize' });
  }
  if (done) await save();
  delete view.shop; await render();
  pack.text = done < ok.length ? ok.slice(done).map(x => x.tok).join(' ') : '';
  drawPack();
  if (done < ok.length) return alert(`Only ${done} of ${ok.length} cards were added: couldn't reach the card database. The others are still in the box; try again when the internet is back.`);
  toast(`⭐ ${done} card${done > 1 ? 's' : ''} added${pack.pmode !== 'none' ? (pack.pmode === 'prize' ? ' · 🏆 won pack logged' : ' · 1 bought pack logged') : ''}`);
}

// A short note at the bottom. o.img: the card's picture with a green ✓; o.sub: a second line; o.undo: an "Undo" button.
let toastTimer, undoFn = null;
function toast(text, o = {}) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
  undoFn = o.undo || null;
  el.innerHTML = `${o.img ? `<img src="${o.img}" alt=""><span class="ok">✓</span>` : ''}<div>${esc(text)}${o.sub ? `<small>${esc(o.sub)}</small>` : ''}</div>${o.undo ? '<button class="undo" data-undo="1">Undo</button>' : ''}`;
  el.className = o.img ? 'rich' : ''; void el.offsetWidth; el.classList.add('on');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.classList.remove('on'); undoFn = null; }, o.undo ? 5000 : 2200);
}
// After adding a card to the binder: its picture, the album's new count and an Undo that takes that copy out again.
function addedNote(d, copy) {
  const a = col.albums.find(x => x.db === copy.db && x.id === copy.set);
  toast(`${d.name} added${copy.ver !== 'normal' ? ' (✨ holo)' : ''}`, { img: d.img ? picSrc(d, copy.lang) : null,
    sub: a ? `${a.name}${copy.main ? ` · now ${albumHave(a)} of ${a.official} found` : ''}` : '',
    undo: async () => { const i = col.copies.indexOf(copy); if (i < 0) return; col.copies.splice(i, 1); await save(); delete view.shop; await render(); if (modal.classList.contains('on') && cur) drawCard(); toast(`${d.name} taken out again`); } });
  fresh.add(`${copy.db}:${copy.id}`); setTimeout(() => fresh.clear(), 1500);
}
const fresh = new Set();                            // cards just added: their pocket drops in with a sparkle (.cd.fresh)
// Numbers that changed since the screen was last drawn (found counts, 60/60, € value) count up to the new value.
const lastNum = {};
function countUp() {
  document.querySelectorAll('[data-count]').forEach(el => {
    const k = el.dataset.count, to = +el.dataset.to, from = lastNum[k]; lastNum[k] = to;
    if (from == null || from === to || isNaN(to)) return;
    const fmt = el.dataset.eur ? eur : v => String(Math.round(v)), t0 = performance.now();
    const step = now => { const f = Math.min(1, (now - t0) / 700); el.textContent = fmt(from + (to - from) * (1 - Math.pow(1 - f, 3))); if (f < 1) requestAnimationFrame(step); };
    el.textContent = fmt(from); requestAnimationFrame(step);
  });
}
const counted = (k, v, text) => `<b class="cnum" data-count="${esc(k)}" data-to="${v}">${text == null ? v : text}</b>`;

// ---------- settings: background picture ----------
// Official artwork in app/img, over a colour that suits it. Remembered on this Mac (not in the collection).
const BGS = { pikachu: ['Pikachu', '#7a6420', '#2a210c'], bulbasaur: ['Bulbasaur', '#2f6b55', '#11251d'], charmander: ['Charmander', '#7a3d20', '#2a140b'], squirtle: ['Squirtle', '#2d5a7a', '#0e1d29'] };
const bgNow = () => BGS[localStorage.bg] ? localStorage.bg : 'pikachu';
function applyBg() {
  const k = bgNow(), s = $('#bg').style;
  s.setProperty('--bg1', BGS[k][1]); s.setProperty('--bg2', BGS[k][2]); s.setProperty('--art', `url(img/${k}.png)`);
}
function openSettings() {
  modal.innerHTML = `<div class="win settings" style="flex-direction:column;gap:0"><button class="close" data-close="1">✕</button><h3>Settings</h3>
    <div class="q">Background</div>
    <div class="bgs">${Object.entries(BGS).map(([k, [name, c1, c2]]) => `<button class="${k === bgNow() ? 'on' : ''}" data-bg="${k}" style="--bg1:${c1};--bg2:${c2}"><img src="img/${k}.png" alt="">${name}</button>`).join('')}</div></div>`;
  modal.classList.add('on');
}
applyBg();

// ---------- new album ----------
let picker = { db: 'en', q: '', sets: null };
async function openPicker() {
  picker.q = ''; drawPicker();
  try { picker.all = { en: await api.sets('en'), ja: await api.sets('ja') }; } catch { picker.all = { en: [], ja: [] }; }
  drawPicker();
}
function drawPicker() {
  const have = new Set(col.albums.map(a => `${a.db}:${a.id}`));
  const list = (picker.all?.[picker.db] || []).filter(s => !have.has(`${picker.db}:${s.id}`) && (s.name + ' ' + s.id).toLowerCase().includes(picker.q.toLowerCase())).slice(0, 80);
  const old = modal.querySelector('.picker input'), pos = old ? old.selectionStart : null;
  modal.innerHTML = `<div class="win picker"><button class="close" data-close="1">✕</button><h3>New album</h3>
    <div class="row"><input id="pq" placeholder="${picker.db === 'ja' ? 'Type the code printed on the card, e.g. SV2a…' : "Type the set's name…"}" value="${esc(picker.q)}">
      <div class="pick v"><button class="${picker.db === 'en' ? 'on' : ''}" data-pdb="en">🇬🇧 🇮🇹 🇪🇸 International</button><button class="${picker.db === 'ja' ? 'on' : ''}" data-pdb="ja">🇯🇵 Japanese</button></div></div>
    <div class="list">${picker.all ? (list.map(s => `<button data-add="${esc(s.id)}">${picker.db === 'en' ? `<span class="lg">${s.logo ? `<img src="${s.logo}.png">` : s.symbol ? `<img src="${s.symbol}.png">` : ''}</span>` : ''}${esc(s.name)}<small>${esc(s.id)} · ${s.official || s.total} cards</small></button>`).join('') || '<p class="hint">No set with that name.</p>') : '<p class="hint">Loading…</p>'}</div></div>`;
  modal.classList.add('on');
  const inp = $('#pq'); inp.focus(); if (pos != null) inp.setSelectionRange(pos, pos);
  inp.addEventListener('input', () => { picker.q = inp.value; drawPicker(); });
}
async function addAlbum(db, id) {
  try { const set = await getSet(db, id); col.albums.push({ db, id: set.id, name: set.name, logo: set.logo, official: set.official }); }
  catch { alert("Couldn't reach the card database."); return; }
  await save(); modal.classList.remove('on');
  go({ name: 'album', db, id, page: 0 });
}

// ---------- parent view ----------
const priceOf = c => { const p = prices[`${c.db}:${c.id}`]; return !p ? null : (c.ver !== 'normal' && p.ph) ? p.ph : p.p; };
async function loadPrices(db, ids) { Object.entries(await api.cards(db, ids, DAY)).forEach(([id, d]) => { if (d) prices[`${db}:${id}`] = d; }); }

async function renderParent() {
  const t = ++tick; view.tab = view.tab || 'coll'; seq = [];   // arrows in the card window only from Collection and To give (drawParent / giveBody fill seq)
  if (valHist === null && api.history) valHist = await api.history().catch(() => ({}));
  if (!view.loaded) {
    drawParent(true);
    for (const db of ['en', 'ja']) { const ids = [...new Set(col.copies.filter(c => c.db === db).map(c => c.id))]; if (ids.length) await loadPrices(db, ids); }
    if (t !== tick) return; view.loaded = true;
    saveValSnap();
  }
  if (view.tab === 'shop' && col.albums.length) {
    view.album = view.album || 'dex';
    if (view.shop?.key !== view.album && view.album === 'dex') {               // the cheapest card of each Pokémon #1–DEX_GOAL not in the binder
      view.shop = { key: 'dex', rows: null, dex: true }; drawParent();
      const pend = await pendingDex(), s = await dexShopRun(view.force); view.force = false;
      if (t !== tick) return;
      Object.assign(view.shop, { rows: s.rows, fail: s.fail, none: s.none, pend });
    } else if (view.shop?.key !== view.album && view.album.startsWith('deck:')) {     // a deck's cards still to get (×N each)
      const d = deckById(view.album.slice(5));
      view.shop = { key: view.album, rows: null, deck: d ? d.name : '?' }; drawParent();
      const want = d ? d.want : [];
      try { for (const db of ['en', 'ja']) { const ids = want.filter(w => w.db === db).map(w => w.id); if (ids.length) await loadPrices(db, ids); } } catch { /* offline: no prices */ }
      if (t !== tick) return;
      const pr = w => prices[`${w.db}:${w.id}`] || {};
      view.shop.rows = want.map(w => ({ ...w, p: pr(w).p != null ? pr(w).p * w.qty : null, ph: pr(w).rev && pr(w).ph != null ? pr(w).ph * w.qty : null, rarity: pr(w).rarity || w.rarity }));
    } else if (view.shop?.key !== view.album) {
      const [db, id] = [view.album.slice(0, 2), view.album.slice(3)];
      view.shop = { key: view.album, rows: null }; drawParent();
      try {
        const set = await getSet(db, id), miss = set.cards.slice(0, set.official).filter(c => !binderOf(db, c.id).length && !pendingOf(db, c.id).length);   // a card only in a deck is missing from the binder; one bought but not given yet isn't
        await loadPrices(db, miss.map(c => c.id));
        if (t !== tick) return;
        view.shop.rows = miss.map(c => ({ ...c, db, p: prices[`${db}:${c.id}`]?.p ?? null, ph: prices[`${db}:${c.id}`]?.rev ? prices[`${db}:${c.id}`].ph : null, rarity: prices[`${db}:${c.id}`]?.rarity })).sort((a, b) => (a.p ?? 1e9) - (b.p ?? 1e9));
        view.shop.official = set.official;
      } catch { view.shop.rows = []; view.shop.err = true; }
    }
  }
  if (view.tab === 'goal') { goal.pend = null; await goalLoad(t); }   // To give looked at afresh each time the tab opens
  if (view.tab === 'fav') {                        // each favourite's cheapest English card (main.js keeps it a week), 3 at a time
    const need = (col.favs || []).map(f => f.n).filter(n => !favCheap[n]);
    if (need.length) {
      drawParent();
      let i = 0;
      await Promise.all(Array.from({ length: 3 }, async () => {
        while (i < need.length) { const n = need[i++]; try { favCheap[n] = await api.dexCheap(n); } catch { /* offline: no price, tried again next time */ } }
      }));
    }
    favPend = await pendingDex();
    if (t !== tick) return;
  }
  if (t === tick) drawParent();
}

// Shopping list "Pokédex #1–DEX_GOAL": main.js finds each missing Pokémon's cheapest English card (3 Pokémon at a time).
// The first time it checks ~11,000 cards (minutes, with a count on screen); then it's kept a week or until "↻ Check prices again".
let dexShop = null;   // the latest check: { done, total, rows, fail, none, end, promise }
function dexShopRun(force) {
  if (dexShop && !dexShop.end) return dexShop.promise;                    // already checking: wait for that one
  const got = dexCards(), nums = [];
  for (let n = 1; n <= DEX_GOAL; n++) if (!got[n]) nums.push(n);
  const s = dexShop = { done: 0, total: nums.length, rows: [], fail: 0, none: 0 };
  let i = 0;
  s.promise = Promise.all(Array.from({ length: 3 }, async () => {
    while (i < nums.length) {
      const n = nums[i++];
      try { const r = await api.dexCheap(n, force ? 0 : undefined); if (r.best) s.rows.push({ ...r.best, dex: n, versions: r.versions, at: r.at }); else s.none++; }
      catch { s.fail++; }
      s.done++; const el = $('#dexprog'); if (el) el.textContent = `${s.done} of ${s.total}`;
    }
  })).then(() => { s.end = true; return s; });
  return s.promise;
}

function collectionRows() {
  const g = {};
  col.copies.forEach(c => {
    const src = copySrc(c);
    const k = [c.db, c.id, c.lang, c.ver, src].join('|');
    const r = g[k] = g[k] || { c, n: 0, at: 0, src, bought: src === 'bought', sealed: c.sealed || null, order: c.order || null, paid: 0, hasPaid: false };
    r.n++; r.at = Math.max(r.at, c.at || 0);
    if (c.order && !r.order) r.order = c.order;
    if (c.sealed && !r.sealed) r.sealed = c.sealed;
    if (c.paid != null) { r.paid += c.paid; r.hasPaid = true; }
  });
  const album = c => col.albums.find(a => a.db === c.db && a.id === c.set)?.name || c.set;
  return Object.values(g).map(({ c, n, at, src, bought, sealed, order, paid, hasPaid }) => ({
    c, n, at: at || null, album: album(c), src, bought, sealed, order, paid: hasPaid ? +paid.toFixed(2) : null, each: priceOf(c), tot: (priceOf(c) || 0) * n
  })).sort((a, b) => b.tot - a.tot);
}
// When a card was added (the newest copy of it), e.g. "5 Dec 14:32"; the year only when it isn't this year.
const addedOn = t => !t ? '' : new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).replace(',', '');
const rarityPill = r => r && r !== 'None' ? `<span class="rpill"><i style="background:${rarityColor(r)}"></i>${esc(r)}</span>` : '<span class="muted">–</span>';

// Prices tables: click a header to sort by it, again to flip (d: 1 low to high / A–Z, -1 the other way).
// One sort per tab, kept in localStorage. Columns: key, header, value, 'r' for number columns (right-aligned, high first).
const PCOLS = {
  coll: [['name', 'Card', r => r.c.name], ['album', 'Album', r => r.album], ['no', 'No.', r => r.c.n], ['rarity', 'Rarity', r => r.c.rarity],
    ['lang', 'Lang', r => r.c.lang], ['ver', 'Version', r => r.c.ver], ['src', 'Source', r => r.src === 'sealed' ? 'Sealed' : r.src === 'bought' ? 'Single' : 'Pull'], ['at', 'Added', r => r.at, 'r'], ['copies', 'Copies', r => r.n, 'r'], ['each', 'Each', r => r.each, 'r'], ['tot', 'Total', r => r.tot, 'r']],
  shop: [['name', 'Card', c => c.name], ['no', 'No.', c => c.n], ['rarity', 'Rarity', c => c.rarity], ['p', 'Price', c => c.p, 'r'], ['ph', '✨ Holo', c => c.ph, 'r']],
  dex: [['dex', '#', c => c.dex], ['name', 'Card', c => c.name], ['set', 'Set · No.', c => c.setName], ['rarity', 'Rarity', c => c.rarity], ['p', 'Cheapest', c => c.p, 'r'], ['versions', 'Versions', c => c.versions, 'r']],
  fav: [['dex', '#', r => r.n], ['name', 'Pokémon', r => r.name], ['at', 'Picked', r => r.at, 'r'], ['card', 'Cheapest card', r => r.best?.setName], ['rarity', 'Rarity', r => r.best?.rarity], ['p', 'Price', r => r.p, 'r']],
};
let psort = { coll: { k: 'tot', d: -1 }, shop: { k: 'p', d: 1 }, dex: { k: 'p', d: 1 }, fav: { k: 'at', d: -1 } };
const ptab = () => view.tab === 'shop' && view.album === 'dex' ? 'dex' : view.tab;   // the Pokédex shopping list has its own columns and sort
try { Object.assign(psort, JSON.parse(localStorage.psort || '{}')); } catch { /* keep the defaults */ }
function sortPriceRows(tab, rows) {
  const { k, d } = psort[tab], get = PCOLS[tab].find(x => x[0] === k)?.[2], blank = v => v == null || v === '';
  if (!get) return rows;
  return [...rows].sort((a, b) => { const x = get(a), y = get(b);   // cards without a value always go last
    if (blank(x) || blank(y)) return blank(x) - blank(y);
    return d * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })); });
}
const priceHead = (tab, extra = '') => `<tr><th></th>${PCOLS[tab].map(([k, l, , r]) => { const on = psort[tab].k === k;
  return `<th class="${r || ''} ${on ? 'on' : ''}" data-psort="${k}">${l}<span class="ar">${on ? (psort[tab].d > 0 ? '▲' : '▼') : '▲▼'}</span></th>`; }).join('')}${extra}</tr>`;
function setPriceSort(k) {
  const tab = ptab(), now = psort[tab], num = PCOLS[tab].find(x => x[0] === k)?.[3];
  psort[tab] = now.k === k ? { k, d: -now.d } : { k, d: num ? -1 : 1 };
  localStorage.psort = JSON.stringify(psort); drawParent(!view.loaded);
}

// A table row that opens the card window, like a search result.
const cardRow = c => { seen[`${c.db}:${c.id}`] = { db: c.db, id: c.id, n: c.n, name: c.name, img: c.img }; return `data-card="${esc(c.db)}:${esc(c.id)}"`; };

// The name filter above the Prices tables (both tabs); kept while the app runs, the box shows it.
let pfind = '', csrc = 'all';
const pmatch = name => !pfind.trim() || plain(name || '').includes(plain(pfind.trim()));
const noMatch = () => `<div class="empty">No card called “${esc(pfind.trim())}” here.</div>`;
function drawParent(loading) {
  const rows = collectionRows(), total = rows.reduce((s, r) => s + r.tot, 0);
  const typing = document.activeElement?.id === 'pfind', at = typing && document.activeElement.selectionStart;   // keep typing in the box across redraws
  let body;
  if (view.tab === 'give') body = giveBody();
  else if (view.tab === 'fav') body = favBody();
  else if (view.tab === 'goal') body = goalBody();
  else if (view.tab === 'year') body = yearBody(loading);
  else if (view.tab === 'val') body = valueBody(loading);
  else if (!col.copies.length) body = `<div class="empty">No cards yet. Add some from the Albums side.</div>`;
  else if (view.tab === 'coll') {
    const bySrc = rows.filter(r => csrc === 'all' || r.src === csrc);
    const shown = sortPriceRows('coll', bySrc.filter(r => pmatch(r.c.name)));
    const pullN = col.copies.filter(c => copySrc(c) === 'pull').length;
    const sealN = col.copies.filter(c => copySrc(c) === 'sealed').length;
    const buyN = col.copies.filter(c => copySrc(c) === 'bought').length;
    const subTot = shown.reduce((s, r) => s + r.tot, 0), subN = shown.reduce((s, r) => s + r.n, 0);
    const bar = `<div class="cbar"><div class="vseg src"><button class="${csrc === 'all' ? 'on' : ''}" data-cflt="all">All <b>${col.copies.length}</b></button><button class="${csrc === 'pull' ? 'on' : ''}" data-cflt="pull">✨ Pulls <b>${pullN}</b></button><button class="${csrc === 'sealed' ? 'on' : ''}" data-cflt="sealed">🎴 Sealed <b>${sealN}</b></button><button class="${csrc === 'bought' ? 'on' : ''}" data-cflt="bought">🛒 Singles <b>${buyN}</b></button></div>
      <span class="muted">${csrc !== 'all' || pfind.trim() ? `Showing ${subN} card${subN === 1 ? '' : 's'} · ${loading ? '…' : eur(subTot)}` : 'Click any card to edit its copies or switch Pull / Sealed / Single.'}</span></div>`;
    // The card window's ‹ › step through the table in the order shown (a card in two rows, e.g. two languages, once).
    const at = cur && modal.classList.contains('on') ? seqAt() : -1, open = cur && `${cur.db}:${cur.card.id}`;
    seq = [...new Set(shown.map(r => `${r.c.db}:${r.c.id}`))].map(k => ({ k }));
    if (at > -1 && seqAt() < 0) seq.splice(at, 0, { k: open });   // its last copy just removed in the card window: the arrows go on from its place
    const srcCell = r => r.src === 'sealed'
      ? `<span class="stag seal" title="${esc(typeof r.sealed === 'string' ? r.sealed : 'Sealed deck')}">🎴 Sealed</span>`
      : r.src === 'bought'
      ? `<span class="stag buy" title="${r.paid != null ? `Paid ${eur(r.paid)}` : 'Bought single'}">🛒 ${r.order ? '…' + esc(r.order) : 'Single'}</span>`
      : '<span class="stag pull">✨ Pull</span>';
    body = !shown.length ? bar + (pfind.trim() ? noMatch() : `<div class="empty">No ${csrc === 'bought' ? 'bought single' : csrc === 'sealed' ? 'sealed deck' : 'pulled'} cards yet.</div>`) : `${bar}<table>${priceHead('coll')}
    ${shown.map(r => `<tr ${cardRow(r.c)}><td>${pic(r.c, r.c.lang)}</td><td><b>${esc(r.c.name)}</b></td><td class="muted">${esc(r.album)}</td><td>${esc(r.c.n)}</td><td>${rarityPill(r.c.rarity)}</td><td>${FLAG[r.c.lang] || r.c.lang}</td><td>${r.c.ver === 'normal' ? '<span class="muted">Normal</span>' : '<span class="vpill">✨ Holo</span>'}</td>
      <td>${srcCell(r)}</td>
      <td class="r muted nw">${addedOn(r.at)}</td><td class="r">${r.n}</td><td class="r">${loading ? '…' : eur(r.each)}</td><td class="r tot"><b>${loading ? '…' : eur(r.tot)}</b></td></tr>`).join('')}</table>`;
  }
  else {
    const s = view.shop;
    if (s?.dex && !s.rows) body = `<div class="empty">Looking for the cheapest card of each Pokémon he's missing: <b id="dexprog">${dexShop ? dexShop.done : 0} of ${dexShop ? dexShop.total : '…'}</b> done…<br>
      <span class="muted">The first time checks every English card's price and takes a few minutes; after that it's kept for a week.</span></div>`;
    else if (s?.dex) {
      const got = dexCards(), rows = s.rows.filter(c => !got[c.dex] && !(s.pend && s.pend.has(c.dex)));   // a Pokémon added (or bought, not given yet) since drops off at once
      const sum = a => a.reduce((x, c) => x + c.p, 0), cheap = rows.filter(c => c.p < .5), mid = rows.filter(c => c.p >= .5 && c.p < 3), dear = rows.filter(c => c.p >= 3);
      const day = new Date(Math.min(...rows.map(c => c.at))).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      let run = 0;
      body = !rows.length ? `<div class="empty">${s.fail ? "Couldn't reach the card database." : `He has every Pokémon from #1 to #${DEX_GOAL}!`}</div>` : `<div class="callout"><b>${rows.length} Pokémon from #1–${DEX_GOAL} not in the binder</b> · ${eur(sum(rows))} for the cheapest card of each.<br>
        ${cheap.length} under €0.50: <b>${eur(sum(cheap))}</b> · ${mid.length} from €0.50 to €3: <b>${eur(sum(mid))}</b> · ${dear.length} over €3: <b>${eur(sum(dear))}</b><br>
        <span class="muted">Each Pokémon's cheapest English card from any set (forms like Alolan or Mega count); Pokémon you've bought but not given yet (📬 To give) are left out. Cardmarket trend prices without postage, checked ${day}.${s.none ? ` ${s.none} with no price are left out.` : ''}${s.fail ? ` ${s.fail} couldn't be checked (offline?).` : ''}</span>
        <button class="pb" data-dexagain="1">↻ Check prices again</button></div>
        ${rows.some(c => pmatch(c.name)) ? '' : noMatch()}<table>${priceHead('dex', '<th class="r">Running total</th>')}
        ${sortPriceRows('dex', rows.filter(c => pmatch(c.name))).map(c => { run += c.p; return `<tr ${cardRow(c)}><td>${pic(c)}</td><td class="muted">#${String(c.dex).padStart(3, '0')}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.setName)} <span class="muted">· ${esc(c.n)}</span></td><td>${rarityPill(c.rarity)}</td><td class="r tot"><b>${eur(c.p)}</b></td><td class="r muted">of ${c.versions}</td><td class="r muted">${eur(run)}</td></tr>`; }).join('')}</table>`;
    }
    else if (!s?.rows) body = `<div class="empty">Getting prices for the missing cards…</div>`;
    else if (s.err) body = `<div class="empty">Couldn't reach the card database.</div>`;
    else {
      const sum = a => a.reduce((x, c) => x + (c.p || 0), 0), cheap = s.rows.filter(c => c.p != null && c.p < .5), mid = s.rows.filter(c => c.p >= .5 && c.p < 3), dear = s.rows.filter(c => c.p >= 3);
      let run = 0;
      const head = s.deck ? `${s.rows.reduce((x, c) => x + c.qty, 0)} cards to get for ${esc(s.deck)}` : `${s.rows.length} of ${s.official} still missing`;
      body = s.deck && !s.rows.length ? `<div class="empty">${esc(s.deck)} has every card it needs.</div>` : `<div class="callout"><b>${head}</b> · ${eur(sum(s.rows))} for all of them.<br>
        ${cheap.length} cards under €0.50 each: <b>${eur(sum(cheap))}</b> · ${mid.length} cards from €0.50 to €3: <b>${eur(sum(mid))}</b> · ${dear.length} cards over €3: <b>${eur(sum(dear))}</b><br>
        <span class="muted">Cardmarket trend prices, without postage; totals and order use the normal version. Sorted by price (cheapest first), the running total shows how far a budget goes.${s.deck ? '' : ' Cards bought but not given yet (📬 To give) are left out.'}</span></div>
        ${s.rows.some(c => pmatch(c.name)) ? '' : noMatch()}<table>${priceHead('shop', '<th class="r">Running total</th>')}
        ${sortPriceRows('shop', s.rows.filter(c => pmatch(c.name))).map(c => { run += c.p || 0; return `<tr ${cardRow(c)}><td>${pic(c)}</td><td><b>${esc(c.name)}</b>${c.qty > 1 ? ` ×${c.qty}` : ''}</td><td>${esc(c.n)}</td><td>${rarityPill(c.rarity)}</td><td class="r tot"><b>${eur(c.p)}</b></td><td class="r">${c.ph == null ? '' : eur(c.ph)}</td><td class="r muted">${eur(run)}</td></tr>`; }).join('')}</table>`;
    }
  }
  // The most valuable card by its price each (the table's default order is by total).
  const best = rows.filter(r => r.each != null).sort((a, b) => b.each - a.each)[0];
  const ndiff = new Set(col.copies.map(c => c.db + c.id)).size;
  // The overview tiles only on Collection (2026-12-13): on the other tabs they pushed the list ~250px down.
  app.innerHTML = `<div class="parentv">${view.tab !== 'coll' ? `<h2 class="slim">Prices <span>Cardmarket trend prices, refreshed daily</span></h2>` : `<h2>Collection overview <span>${loading ? '<i class="spin"></i>Updating prices…' : 'Cardmarket trend prices, refreshed daily'}</span><button data-export="1">Export to spreadsheet</button></h2>
    <div class="tiles"><div class="tile"><span class="ic">🃏</span><div>${counted('p:cards', col.copies.length)}<span>cards in total</span></div></div>
      <div class="tile"><span class="ic">✦</span><div>${counted('p:diff', ndiff)}<span>different cards</span></div></div>
      <div class="tile val"><span class="ic">€</span><div>${loading ? '<b>…</b>' : `<b data-count="p:total" data-to="${total}" data-eur="1">${eur(total)}</b>`}<span>estimated value</span></div></div>
      <div class="tile best" ${best && !loading ? cardRow(best.c) : ''}>${best && !loading ? `${pic(best.c, best.c.lang)}<div><span>Most valuable</span><b class="nm">${esc(best.c.name)}</b><span>${esc(best.album)} · ${FLAG[best.c.lang] || ''} · <em>${eur(best.each)}</em></span></div>` : '<div><b>…</b><span>most valuable</span></div>'}</div></div>`}
    <div class="ptabs"><div class="seg3"><button class="${view.tab === 'coll' ? 'on' : ''}" data-ptab="coll">Collection</button><button class="${view.tab === 'shop' ? 'on' : ''}" data-ptab="shop">Wish list</button>${favRows().length || view.tab === 'fav' ? `<button class="${view.tab === 'fav' ? 'on' : ''}" data-ptab="fav">❤️ His favourites${favRows().length ? ` <b class="cnt">${favRows().length}</b>` : ''}</button>` : ''}${col.pending?.length || view.tab === 'give' ? `<button class="${view.tab === 'give' ? 'on' : ''}" data-ptab="give">📬 To give${col.pending?.length ? ` <b class="cnt">${col.pending.length}</b>` : ''}</button>` : ''}<button class="${view.tab === 'goal' ? 'on' : ''}" data-ptab="goal">🎯 Goal 1–${goalMax()}${goal.pend ? ` <b class="cnt">${goalMiss().length}</b>` : ''}</button><button class="${view.tab === 'year' ? 'on' : ''}" data-ptab="year">🏆 Top by year</button><button class="${view.tab === 'val' ? 'on' : ''}" data-ptab="val">📈 Value</button></div>
      ${view.tab === 'shop' && col.albums.length ? `<select id="shopAlbum"><option value="dex" ${view.album === 'dex' ? 'selected' : ''}>⭐ Pokédex #1–${DEX_GOAL} · cheapest of each</option>${col.albums.map(a => `<option value="${esc(a.db)}:${esc(a.id)}" ${view.album === `${a.db}:${a.id}` ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}
        ${col.decks.length ? `<optgroup label="Decks">${col.decks.map(d => `<option value="deck:${esc(d.id)}" ${view.album === `deck:${d.id}` ? 'selected' : ''}>🎴 ${esc(d.name)}</option>`).join('')}</optgroup>` : ''}</select>` : ''}
      ${view.tab === 'val' ? '' : `<input type="search" id="pfind" placeholder="Filter by name…" value="${esc(pfind)}">`}</div>${body}</div>`;
  if (view.tab === 'val') wireValueChart();
  if (typing) { const f = $('#pfind'); f.focus(); f.setSelectionRange(at, at); }
}

// Prices → "📈 Value" (mockups/value-over-time.html B): collection value and card count over time.
// Past dates before the first daily snapshot are backfilled from each copy's "at" date at the earliest known price;
// from today onwards a daily snapshot (history.json: { val, n, cards }) is recorded whenever Prices loads so Cardmarket
// price moves are tracked separately from newly added cards.
let valHist = null, valCtx = null;
const dayKey = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmtDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };
const cardPriceKey = c => `${c.db}:${c.id}|${c.ver}`;

function saveValSnap() {
  if (!api.saveSnapshot || !col.copies.length) return;
  const cards = {}; let val = 0;
  col.copies.forEach(c => { const p = priceOf(c); if (p != null) { cards[cardPriceKey(c)] = +p.toFixed(2); val += p; } });
  const keys = Object.keys(cards);
  if (!keys.length) return;
  const day = dayKey(Date.now()), snap = { val: +val.toFixed(2), n: col.copies.length, cards };
  if (!valHist) valHist = {};
  const prev = valHist[day];
  if (prev && prev.val === snap.val && prev.n === snap.n && Object.keys(prev.cards || {}).length === keys.length) return;
  valHist[day] = snap;
  api.saveSnapshot(day, snap).catch(() => {});
}

function valueSeries() {
  const hist = valHist || {}, snapDays = Object.keys(hist).sort(), firstSnap = snapDays[0] || null;
  const today = dayKey(Date.now());
  const rows = collectionRows();
  const best = rows.filter(r => r.each != null).sort((a, b) => b.each - a.each)[0];
  const topKey = best ? `${best.c.db}:${best.c.id}` : '';
  const unitPrice = (c, snap) => {
    const k = cardPriceKey(c);
    if (snap && snap.cards && snap.cards[k] != null) return snap.cards[k];
    return priceOf(c) || 0;
  };
  const baseSnap = firstSnap ? hist[firstSnap] : null;
  const byDay = {};
  const copiesOnDay = {};
  col.copies.forEach(c => {
    const k = c.at ? dayKey(c.at) : (firstSnap || today);
    const p = unitPrice(c, k < (firstSnap || '') ? baseSnap : hist[k]);
    const isTop = `${c.db}:${c.id}` === topKey;
    const s = copySrc(c);
    const b = byDay[k] || (byDay[k] = {
      addN: 0, addPullN: 0, addSealN: 0, addBoughtN: 0,
      addVal: 0, addValEx: 0, addPullVal: 0, addPullValEx: 0, addSealVal: 0, addBoughtVal: 0, addPaid: 0,
      cards: []
    });
    b.addN++; b.addVal += p; if (!isTop) b.addValEx += p;
    if (s === 'bought') {
      b.addBoughtN++; b.addBoughtVal += p;
      if (c.paid != null) b.addPaid += c.paid;
    } else if (s === 'sealed') {
      b.addSealN++; b.addSealVal += p;
    } else {
      b.addPullN++; b.addPullVal += p; if (!isTop) b.addPullValEx += p;
    }
    b.cards.push({ c, p, isTop, src: s, sealed: c.sealed || null, order: c.order || null, paid: c.paid ?? null });
    (copiesOnDay[k] = copiesOnDay[k] || []).push(c);
  });
  const packsByDay = {};
  (col.packs || []).forEach(pk => {
    const k = pk.at ? dayKey(pk.at) : today;
    const b = packsByDay[k] || (packsByDay[k] = { n: 0, prize: 0, paid: 0, sN: 0, sFree: 0, sPaid: 0 });
    if (pk.kind === 'sealed') {
      b.sN += pk.n || 1;
      if (pk.prize) b.sFree += pk.n || 1;
      b.sPaid += pk.paid || 0;
    } else {
      b.n += pk.n || 1;
      if (pk.prize) b.prize += pk.n || 1;
      b.paid += pk.paid || 0;
    }
  });
  const allDates = [...Object.keys(byDay), ...Object.keys(packsByDay), ...snapDays, today].sort();
  const firstDay = allDates[0] || today, lastDay = allDates[allDates.length - 1] || today;

  const owned = [];
  const series = [];
  let vAll = 0, vAllEx = 0, vPull = 0, vPullEx = 0, vSeal = 0, vBought = 0, vPaid = 0, vPackPaid = 0, vSealPaid = 0;
  let nAll = 0, nPull = 0, nSeal = 0, nBought = 0, nPacks = 0, nPrize = 0, nSealDecks = 0, nSealFree = 0;
  let lastSnap = null;
  for (let d = new Date(firstDay + 'T12:00:00'); dayKey(d) <= lastDay; d.setDate(d.getDate() + 1)) {
    const k = dayKey(d), b = byDay[k], s = hist[k], pk = packsByDay[k];
    if (copiesOnDay[k]) copiesOnDay[k].forEach(c => owned.push(c));
    if (pk) {
      nPacks += pk.n; nPrize += pk.prize; vPackPaid += pk.paid;
      nSealDecks += pk.sN; nSealFree += pk.sFree; vSealPaid += pk.sPaid;
    }
    if (b) {
      b.cards.sort((a, z) => z.p - a.p);
      vAll += b.addVal; vAllEx += b.addValEx;
      vPull += b.addPullVal; vPullEx += b.addPullValEx;
      vSeal += b.addSealVal;
      vBought += b.addBoughtVal; vPaid += b.addPaid;
      nAll += b.addN; nPull += b.addPullN; nSeal += b.addSealN; nBought += b.addBoughtN;
    }
    let val = vAll, valEx = vAllEx, pull = vPull, pullEx = vPullEx, sealed = vSeal, bought = vBought, n = nAll;
    if (s || k === today || lastSnap) {
      const snap = s || (k === today ? null : lastSnap);
      if (s) lastSnap = s;
      let tAll = 0, tPull = 0, tSeal = 0, tBought = 0, tTop = 0;
      owned.forEach(c => {
        const up = unitPrice(c, snap), cs = copySrc(c);
        tAll += up;
        if (`${c.db}:${c.id}` === topKey) tTop += up;
        if (cs === 'bought') tBought += up; else if (cs === 'sealed') tSeal += up; else tPull += up;
      });
      val = s && !owned.length ? s.val : tAll;
      pull = tPull; sealed = tSeal; bought = tBought;
      valEx = Math.max(0, val - tTop);
      pullEx = Math.max(0, pull - (best && best.src === 'pull' ? tTop : 0));
      n = owned.length || (s ? s.n : 0);
    }
    const pickTop = fn => b ? (b.cards.find(fn) || null) : null;
    series.push({
      day: k, label: fmtDay(k),
      val: +val.toFixed(2), valEx: +valEx.toFixed(2),
      pull: +pull.toFixed(2), pullEx: +pullEx.toFixed(2),
      sealed: +sealed.toFixed(2), bought: +bought.toFixed(2),
      paid: +vPaid.toFixed(2), packPaid: +vPackPaid.toFixed(2), sealPaid: +vSealPaid.toFixed(2),
      n, nPull, nSeal, nBought, nPacks, nPrize, nSealDecks, nSealFree,
      addN: b ? b.addN : 0, addPullN: b ? b.addPullN : 0, addSealN: b ? b.addSealN : 0, addBoughtN: b ? b.addBoughtN : 0,
      addVal: b ? +b.addVal.toFixed(2) : 0, addValEx: b ? +b.addValEx.toFixed(2) : 0,
      addPullVal: b ? +b.addPullVal.toFixed(2) : 0, addPullValEx: b ? +b.addPullValEx.toFixed(2) : 0,
      addSealVal: b ? +b.addSealVal.toFixed(2) : 0,
      addBoughtVal: b ? +b.addBoughtVal.toFixed(2) : 0, addPaid: b ? +b.addPaid.toFixed(2) : 0,
      top: pickTop(() => true), topEx: pickTop(x => !x.isTop),
      topPull: pickTop(x => x.src === 'pull'), topPullEx: pickTop(x => x.src === 'pull' && !x.isTop),
      topSeal: pickTop(x => x.src === 'sealed'),
      topBought: pickTop(x => x.src === 'bought'),
      snap: !!s
    });
  }
  return { series, snapDays, firstSnap, best };
}

function boughtDeals() {
  const g = {};
  const album = c => col.albums.find(a => a.db === c.db && a.id === c.set)?.name || c.set;
  col.copies.filter(c => copySrc(c) === 'bought' && c.paid != null).forEach(c => {
    const p = priceOf(c); if (p == null) return;
    const k = `${c.db}:${c.id}|${c.ver}|${c.order || ''}`;
    const r = g[k] || (g[k] = { c, album: album(c), order: c.order || null, n: 0, val: 0, paid: 0 });
    r.n++; r.val += p; r.paid += c.paid;
  });
  const list = Object.values(g).map(r => ({ ...r, val: +r.val.toFixed(2), paid: +r.paid.toFixed(2), diff: +(r.val - r.paid).toFixed(2) }));
  const best = [...list].filter(r => r.diff > 0).sort((a, b) => b.diff - a.diff).slice(0, 3);
  const worst = [...list].filter(r => r.diff < 0).sort((a, b) => a.diff - b.diff).slice(0, 2);
  const shown = [...best, ...worst];
  return shown.length ? shown : list.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff)).slice(0, 4);
}

function sealedDeals() {
  const byBox = {};
  col.copies.filter(c => copySrc(c) === 'sealed').forEach(c => {
    const name = typeof c.sealed === 'string' ? c.sealed : 'Sealed deck';
    const r = byBox[name] || (byBox[name] = { name, n: 0, val: 0, top: null, topP: -1 });
    const p = priceOf(c) || 0;
    r.n++; r.val += p;
    if (p > r.topP) { r.topP = p; r.top = c; }
  });
  const paidMap = {}, freeMap = {};
  (col.packs || []).filter(pk => pk.kind === 'sealed').forEach(pk => {
    const nm = pk.setName || pk.set;
    paidMap[nm] = (paidMap[nm] || 0) + (pk.paid || 0);
    if (pk.prize) freeMap[nm] = true;
  });
  return Object.values(byBox).map(r => {
    const hasLog = r.name in paidMap, paid = paidMap[r.name] || 0, val = +r.val.toFixed(2);
    return { ...r, val, paid: +paid.toFixed(2), free: !!freeMap[r.name], hasLog, diff: +(val - paid).toFixed(2) };
  }).sort((a, b) => b.val - a.val);
}

function valueMovers(slice, src) {
  const hist = valHist || {}, inRange = slice.filter(s => hist[s.day]?.cards).map(s => s.day);
  if (inRange.length < 2) return { ready: false, count: Object.keys(hist).length, rows: [], net: 0 };
  const startDay = inRange[0], endDay = inRange[inRange.length - 1];
  const s0 = hist[startDay].cards, s1 = hist[endDay].cards;
  const g = {};
  col.copies.filter(c => src === 'all' || copySrc(c) === src).forEach(c => {
    const k = cardPriceKey(c), r = g[k] || (g[k] = { c, n: 0 });
    r.n++;
  });
  const album = c => col.albums.find(a => a.db === c.db && a.id === c.set)?.name || c.set;
  const movers = [];
  let net = 0;
  Object.entries(g).forEach(([k, { c, n }]) => {
    if (s0[k] == null || s1[k] == null) return;
    const diffEach = +(s1[k] - s0[k]).toFixed(2);
    if (Math.abs(diffEach) < 0.01) return;
    const diff = +(diffEach * n).toFixed(2);
    net += diff;
    movers.push({ c, n, album: album(c), was: s0[k], now: s1[k], diffEach, diff });
  });
  movers.sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff));
  return { ready: true, startDay, endDay, count: inRange.length, rows: movers.slice(0, 4), net: +net.toFixed(2) };
}

function valPick(pt, src, exTop) {
  if (src === 'bought') return { val: pt.bought, add: pt.addBoughtVal, n: pt.nBought, addN: pt.addBoughtN, top: pt.topBought };
  if (src === 'sealed') return { val: pt.sealed, add: pt.addSealVal, n: pt.nSeal, addN: pt.addSealN, top: pt.topSeal };
  if (src === 'pull') return { val: exTop ? pt.pullEx : pt.pull, add: exTop ? pt.addPullValEx : pt.addPullVal, n: pt.nPull, addN: pt.addPullN, top: (exTop ? pt.topPullEx : pt.topPull) || pt.topPull };
  return { val: exTop ? pt.valEx : pt.val, add: exTop ? pt.addValEx : pt.addVal, n: pt.n, addN: pt.addN, top: (exTop ? pt.topEx : pt.top) || pt.top };
}

function valueTipHtml(pt, src, exTop) {
  const { val, add, n, addN, top } = valPick(pt, src, exTop);
  const accent = src === 'bought' ? '#a78bfa' : src === 'sealed' ? '#38d9a9' : '#ffcb05';
  let sub = '';
  if (src === 'bought') {
    const diff = +(pt.bought - pt.paid).toFixed(2);
    sub = `Paid so far: <b>${eur(pt.paid)}</b> (<span style="color:${diff >= 0 ? '#5ce684' : '#ff6b7a'}">${diff >= 0 ? '+' : '−'}${eur(Math.abs(diff))}</span>)`;
    if (top) sub += `<br><span class="stag buy">🛒 Single</span> <b>${esc(top.c.name)}</b>${top.paid != null ? ` (paid ${eur(top.paid)})` : ''}`;
  } else if (src === 'sealed') {
    const diff = +(pt.sealed - pt.sealPaid).toFixed(2);
    sub = `Paid so far: <b>${eur(pt.sealPaid)}</b> (<span style="color:${diff >= 0 ? '#5ce684' : '#ff6b7a'}">${diff >= 0 ? '+' : '−'}${eur(Math.abs(diff))}</span>)`;
    if (top) sub += `<br><span class="stag seal">🎴 Sealed</span> <b>${esc(top.c.name)}</b> (${eur(top.p)})`;
  } else if (top) {
    sub = top.src === 'bought'
      ? `<span class="stag buy">🛒 Single</span> <b>${esc(top.c.name)}</b> (${eur(top.p)}${top.paid != null ? ` · paid ${eur(top.paid)}` : ''})`
      : top.src === 'sealed'
      ? `<span class="stag seal">🎴 Sealed</span> <b>${esc(top.c.name)}</b> (${eur(top.p)}${typeof top.sealed === 'string' ? ` · ${esc(top.sealed)}` : ''})`
      : `<span class="stag pull">✨ Pull</span> <b>${esc(top.c.name)}</b> (${eur(top.p)})`;
  } else {
    sub = pt.snap ? 'Daily price snapshot' : 'No cards added this day';
  }
  return `${top ? pic(top.c, top.c.lang) : ''}<div>
    <div class="vd">${esc(pt.label)} · ${n} card${n === 1 ? '' : 's'}${addN ? ` (+${addN})` : ''}</div>
    <div class="vv" style="color:${accent}">${eur(val)}${add > 0 ? ` <small>+${eur(add)}</small>` : ''}</div>
    <div class="vs">${sub}</div>
  </div>`;
}

function valueBody(loading) {
  if (!col.copies.length) return `<div class="empty">No cards yet. Add some from the Albums side.</div>`;
  if (loading) return `<div class="empty"><i class="spin"></i>Loading card prices for the value graph…</div>`;
  saveValSnap();
  const src = localStorage.vsrc || 'all';
  const mode = localStorage.vmode || 'both';
  const exTop = (src === 'all' || src === 'pull') && localStorage.vex === '1';
  const range = localStorage.vrange || 'all';
  const isAll = src === 'all', isPull = src === 'pull', isSeal = src === 'sealed', isBought = src === 'bought';
  const { series, snapDays, firstSnap, best } = valueSeries();
  const days = range === '7' ? 8 : range === '30' ? 31 : range === '90' ? 91 : series.length;
  const slice = series.slice(-days);

  const valOf = s => valPick(s, src, exTop).val;
  const pullOf = s => exTop ? s.pullEx : s.pull;
  const pullSealOf = s => +(pullOf(s) + s.sealed).toFixed(2);
  const addOf = s => valPick(s, src, exTop).add;
  const nOf = s => valPick(s, src, exTop).n;
  const addNOf = s => valPick(s, src, exTop).addN;
  const topOf = s => valPick(s, src, exTop).top;

  const hasPackSpend = (col.packs || []).some(pk => pk.kind !== 'sealed' && pk.paid > 0);
  const hasSealSpend = (col.packs || []).some(pk => pk.kind === 'sealed' && pk.paid > 0);
  const showVal = isBought || isSeal || mode === 'val' || mode === 'both';
  const showCards = !isBought && !isSeal && (mode === 'cards' || mode === 'both');

  const width = 1180, height = 240, padL = 56, padR = showCards ? 52 : 24, padT = 22, padB = 30;
  const w = width - padL - padR, h = height - padT - padB;
  const maxVal = Math.max(5, ...slice.map(s => isBought ? Math.max(s.bought, s.paid) : isSeal ? Math.max(s.sealed, s.sealPaid) : (isPull && hasPackSpend) ? Math.max(valOf(s), s.packPaid) : valOf(s)));
  const vStep = maxVal > 400 ? 100 : maxVal > 180 ? 50 : maxVal > 60 ? 25 : maxVal > 20 ? 5 : 2;
  const yMax = Math.ceil((maxVal * 1.15) / vStep) * vStep;
  const maxN = Math.max(10, ...slice.map(nOf));
  const nStep = maxN > 300 ? 100 : 50;
  const nMax = Math.ceil((maxN * 1.12) / nStep) * nStep;

  const xOf = i => padL + (slice.length <= 1 ? w / 2 : (i / (slice.length - 1)) * w);
  const yV = v => padT + h - (v / yMax) * h;
  const yN = n => padT + h - (n / nMax) * h;

  let pinIdx = slice.length - 1, bestAdd = 0;
  slice.forEach((s, i) => { if (addOf(s) > bestAdd) { bestAdd = addOf(s); pinIdx = i; } });

  const pathLine = fn => slice.map((s, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)},${yV(fn(s)).toFixed(1)}`).join(' ');
  const pathArea = (topFn, botFn) => {
    const top = slice.map((s, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)},${yV(topFn(s)).toFixed(1)}`).join(' ');
    const bot = [...slice].reverse().map((s, ri) => `L${xOf(slice.length - 1 - ri).toFixed(1)},${yV(botFn ? botFn(s) : 0).toFixed(1)}`).join(' ');
    return `${top} ${bot} Z`;
  };
  const nLine = slice.map((s, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)},${yN(nOf(s)).toFixed(1)}`).join(' ');
  const nArea = `${nLine} L${xOf(slice.length - 1).toFixed(1)},${(padT + h).toFixed(1)} L${xOf(0).toFixed(1)},${(padT + h).toFixed(1)} Z`;

  const grid = [];
  if (showVal) {
    for (let v = 0; v <= yMax; v += vStep) {
      const y = yV(v).toFixed(1);
      grid.push(`<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#ffffff14" stroke-dasharray="${v === 0 ? '' : '3 4'}"/>
        <text x="${padL - 10}" y="${(+y + 4).toFixed(1)}" text-anchor="end" fill="#a9a294" font-size="11.5" font-weight="600">€${v}</text>`);
    }
  } else {
    for (let n = 0; n <= nMax; n += nStep) {
      const y = yN(n).toFixed(1);
      grid.push(`<line x1="${padL}" y1="${y}" x2="${width - padR}" y2="${y}" stroke="#ffffff14" stroke-dasharray="${n === 0 ? '' : '3 4'}"/>
        <text x="${padL - 10}" y="${(+y + 4).toFixed(1)}" text-anchor="end" fill="#67d4ffbb" font-size="11.5" font-weight="600">${n}</text>`);
    }
  }
  const rightAxis = showVal && showCards ? [0, Math.round(nMax / 2), nMax].map(n =>
    `<text x="${width - padR + 10}" y="${(yN(n) + 4).toFixed(1)}" text-anchor="start" fill="#67d4ffbb" font-size="11.5" font-weight="600">${n}</text>`
  ).join('') : '';

  const xStep = Math.max(1, Math.round((slice.length - 1) / 6));
  const xIdxs = new Set();
  for (let i = 0; i < slice.length; i += xStep) xIdxs.add(i);
  xIdxs.add(slice.length - 1);
  const xLabels = [...xIdxs].filter((idx, k, arr) => k === arr.length - 1 || arr[arr.length - 1] - idx >= Math.max(2, Math.floor(xStep * 0.55))).map(i =>
    `<text x="${xOf(i).toFixed(1)}" y="${height - 8}" text-anchor="middle" fill="#a9a294" font-size="11.5" font-weight="600">${esc(slice[i].label)}</text>`
  ).join('');

  let paths = '';
  const hasBought = slice.some(s => s.bought > 0), hasSeal = slice.some(s => s.sealed > 0);
  if (!showVal) {
    paths = `<path d="${nArea}" fill="url(#valGradC)"/><path d="${nLine}" fill="none" stroke="#67d4ff" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
  } else if (isBought) {
    paths = `<path d="${pathArea(s => s.bought, null)}" fill="url(#valGradV)"/>
      <path d="${pathLine(s => s.paid)}" fill="none" stroke="#f3ece2bb" stroke-width="2.2" stroke-dasharray="6 4" stroke-linejoin="round"/>
      <path d="${pathLine(s => s.bought)}" fill="none" stroke="#a78bfa" stroke-width="3" stroke-linejoin="round"/>`;
  } else if (isSeal) {
    paths = `<path d="${pathArea(s => s.sealed, null)}" fill="url(#valGradT)"/>
      ${hasSealSpend ? `<path d="${pathLine(s => s.sealPaid)}" fill="none" stroke="#f3ece2bb" stroke-width="2.2" stroke-dasharray="6 4" stroke-linejoin="round"/>` : ''}
      <path d="${pathLine(s => s.sealed)}" fill="none" stroke="#38d9a9" stroke-width="3" stroke-linejoin="round"/>`;
  } else if (isPull) {
    paths = `<path d="${pathArea(valOf, null)}" fill="url(#valGradG)"/>
      ${hasPackSpend ? `<path d="${pathLine(s => s.packPaid)}" fill="none" stroke="#f3ece2bb" stroke-width="2.2" stroke-dasharray="6 4" stroke-linejoin="round"/>` : ''}
      ${showCards ? `<path d="${nLine}" fill="none" stroke="#67d4ff" stroke-width="2" stroke-dasharray="6 4" opacity="0.85" stroke-linejoin="round"/>` : ''}
      <path d="${pathLine(valOf)}" fill="none" stroke="#ffcb05" stroke-width="3" stroke-linejoin="round"/>`;
  } else {
    paths = `<path d="${pathArea(pullOf, null)}" fill="url(#valGradG)"/>
      ${hasSeal ? `<path d="${pathArea(pullSealOf, pullOf)}" fill="url(#valGradT)"/>` : ''}
      ${hasBought ? `<path d="${pathArea(valOf, pullSealOf)}" fill="url(#valGradV)"/>` : ''}
      ${showCards ? `<path d="${nLine}" fill="none" stroke="#67d4ff" stroke-width="2" stroke-dasharray="6 4" opacity="0.82" stroke-linejoin="round"/>` : ''}
      <path d="${pathLine(pullOf)}" fill="none" stroke="#ffcb05" stroke-width="2.1" opacity="0.85" stroke-linejoin="round"/>
      ${hasSeal ? `<path d="${pathLine(pullSealOf)}" fill="none" stroke="#38d9a9" stroke-width="2.1" opacity="0.85" stroke-linejoin="round"/>` : ''}
      <path d="${pathLine(valOf)}" fill="none" stroke="${hasBought ? '#c4b5fd' : hasSeal ? '#38d9a9' : '#ffcb05'}" stroke-width="2.6" stroke-linejoin="round"/>`;
  }

  const colDot = !showVal ? '#67d4ff' : isBought ? '#a78bfa' : isSeal ? '#38d9a9' : '#ffcb05';
  const top3Days = new Set([...slice].filter(s => addOf(s) > 0).sort((a, b) => addOf(b) - addOf(a)).slice(0, 3).map(s => s.day));
  const dots = slice.map((s, i) => {
    if (!top3Days.has(s.day) && i !== slice.length - 1) return '';
    return `<circle cx="${xOf(i).toFixed(1)}" cy="${(showVal ? yV(valOf(s)) : yN(nOf(s))).toFixed(1)}" r="4.2" fill="${colDot}" stroke="#181512" stroke-width="2.2"/>`;
  }).join('');

  const pin = slice[pinIdx], px = xOf(pinIdx), py = showVal ? yV(valOf(pin)) : yN(nOf(pin));
  const tipPct = (px / width) * 100;
  const tipStyle = tipPct > 55 ? `right:${(100 - tipPct + 3).toFixed(1)}%` : `left:${Math.max(6, tipPct + 3).toFixed(1)}%`;

  const svg = `<svg viewBox="0 0 ${width} ${height}" id="valSvg">
    <defs>
      <linearGradient id="valGradG" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#ffcb05" stop-opacity="0.34"/><stop offset="85%" stop-color="#ffcb05" stop-opacity="0.03"/><stop offset="100%" stop-color="#ffcb05" stop-opacity="0"/></linearGradient>
      <linearGradient id="valGradT" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38d9a9" stop-opacity="0.42"/><stop offset="100%" stop-color="#38d9a9" stop-opacity="0.07"/></linearGradient>
      <linearGradient id="valGradV" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#a78bfa" stop-opacity="0.45"/><stop offset="100%" stop-color="#a78bfa" stop-opacity="0.08"/></linearGradient>
      <linearGradient id="valGradC" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#67d4ff" stop-opacity="0.28"/><stop offset="100%" stop-color="#67d4ff" stop-opacity="0"/></linearGradient>
    </defs>
    ${grid.join('')}${rightAxis}${xLabels}
    <line id="valCross" x1="${px.toFixed(1)}" y1="${padT}" x2="${px.toFixed(1)}" y2="${padT + h}" stroke="${colDot}88" stroke-width="1.5" stroke-dasharray="4 4"/>
    ${paths}${dots}
    <circle id="valHalo" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="12" fill="${colDot}33"/>
    <circle id="valActive" cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6" fill="${colDot}" stroke="#181512" stroke-width="2.2"/>
  </svg>`;

  valCtx = { slice, src, exTop, showVal, width, padL, w, xOf, yV, yN, pinIdx };

  const first = slice[0], last = slice[slice.length - 1];
  const chg = +(valOf(last) - valOf(first)).toFixed(2), chgN = nOf(last) - nOf(first);
  const boughtDiff = +(last.bought - last.paid).toFixed(2);
  const sealDiff = +(last.sealed - last.sealPaid).toFixed(2);
  const packBoughtN = last.nPacks - last.nPrize;
  const shownCards = [];

  let kpis = '';
  if (isBought) {
    kpis = `<div class="vkpi vio"><span>Singles worth</span><b>${eur(last.bought)}</b><div class="sub">current Cardmarket trend</div></div>
      <div class="vkpi"><span>Total paid (Cardmarket)</span><b>${eur(last.paid)}</b><div class="sub">excluding postage</div></div>
      <div class="vkpi ${boughtDiff >= 0 ? 'up' : 'dn'}"><span>Net vs paid</span><b>${boughtDiff >= 0 ? '+' : '−'}${eur(Math.abs(boughtDiff))}</b><div class="sub">${last.paid ? `${((boughtDiff / last.paid) * 100).toFixed(1)}% vs purchase price` : 'no paid prices yet'}</div></div>
      <div class="vkpi"><span>Bought singles given</span><b>${last.nBought}</b><div class="sub">${last.nBought && last.paid ? `avg ${eur(last.paid / last.nBought)} paid each` : 'from orders &amp; singles'}</div></div>`;
  } else if (isSeal) {
    kpis = `<div class="vkpi teal"><span>Sealed decks worth</span><b>${eur(last.sealed)}</b><div class="sub">current Cardmarket trend</div></div>
      <div class="vkpi"><span>Total paid (sealed)</span><b>${eur(last.sealPaid)}</b><div class="sub">${last.nSealDecks ? `${last.nSealDecks} deck${last.nSealDecks === 1 ? '' : 's'}${last.nSealFree ? ` · ${last.nSealFree} free` : ''}` : 'log deck cost in 📦 Packs &amp; decks'}</div></div>
      <div class="vkpi ${sealDiff >= 0 ? 'up' : 'dn'}"><span>Net vs paid</span><b>${sealDiff >= 0 ? '+' : '−'}${eur(Math.abs(sealDiff))}</b><div class="sub">${last.sealPaid ? `${((sealDiff / last.sealPaid) * 100).toFixed(1)}% vs purchase price` : 'all free or unpriced'}</div></div>
      <div class="vkpi"><span>Sealed deck cards</span><b>${last.nSeal}</b><div class="sub">precon &amp; battle decks</div></div>`;
  } else if (isPull) {
    const pDiff = +(valOf(last) - last.packPaid).toFixed(2);
    kpis = `<div class="vkpi g"><span>${exTop && best && best.src === 'pull' ? `Pulls (excl. ${esc(best.c.name)})` : 'Pulls value'}</span><b>${eur(valOf(last))}</b><div class="sub">${Math.round((pullOf(last) / Math.max(0.01, last.val)) * 100)}% of collection value</div></div>
      <div class="vkpi ${last.nPacks ? (pDiff >= 0 ? 'up' : 'dn') : ''}"><span>Packs opened</span><b>${last.nPacks || '–'}</b><div class="sub">${last.nPacks ? `${packBoughtN} bought (${eur(last.packPaid)})${last.nPrize ? ` · 🏆 ${last.nPrize} won` : ''}` : 'click 📦 Packs &amp; decks to log'}</div></div>
      <div class="vkpi"><span>Pulled cards</span><b>${last.nPull} ${chgN ? `<small>+${chgN}</small>` : ''}</b><div class="sub">booster packs &amp; promos</div></div>
      <div class="vkpi"><span>${last.nPacks ? 'Average per pack' : 'Average per pull'}</span><b>${eur(valOf(last) / Math.max(1, last.nPacks || last.nPull))}</b><div class="sub">${last.nPacks && last.packPaid ? `net ${pDiff >= 0 ? '+' : '−'}${eur(Math.abs(pDiff))} vs spend` : 'Cardmarket trend'}</div></div>`;
  } else {
    const totalSpent = +(last.paid + last.sealPaid + last.packPaid).toFixed(2);
    const bsVal = +(last.bought + last.sealed).toFixed(2), bsPaid = +(last.paid + last.sealPaid).toFixed(2), bsDiff = +(bsVal - bsPaid).toFixed(2);
    kpis = `<div class="vkpi g"><span>${exTop && best ? `Value (excl. ${esc(best.c.name)})` : 'Current value'}</span><b>${eur(valOf(last))}</b><div class="sub"><em>✨ ${eur(pullOf(last))}</em> · <b class="sl">🎴 ${eur(last.sealed)}</b> · <i>🛒 ${eur(last.bought)}</i></div></div>
      <div class="vkpi ${bsDiff >= 0 ? 'up' : 'dn'}"><span>Sealed + singles vs paid</span><b>${bsDiff >= 0 ? '+' : '−'}${eur(Math.abs(bsDiff))}</b><div class="sub">worth ${eur(bsVal)} · paid ${eur(bsPaid)}</div></div>
      <div class="vkpi"><span>Cards tracked</span><b>${last.n}</b><div class="sub"><em>${last.nPull} pulls</em> · <b class="sl">${last.nSeal} sealed</b> · <i>${last.nBought} singles</i></div></div>
      <div class="vkpi ${chg >= 0 ? 'up' : 'dn'}"><span>${last.nPacks ? 'Total spent (all)' : `Change since ${esc(first.label)}`}</span><b>${last.nPacks ? eur(totalSpent) : `${chg >= 0 ? '+' : '−'}${eur(Math.abs(chg))}`}</b><div class="sub">${last.nPacks ? `packs ${eur(last.packPaid)} · sealed ${eur(last.sealPaid)} · singles ${eur(last.paid)}` : `${chgN >= 0 ? '+' : ''}${chgN} cards in range`}</div></div>`;
  }

  // Left card: Biggest jump days in range
  const bigDays = [...slice].filter(s => addOf(s) > 0).sort((a, b) => addOf(b) - addOf(a)).slice(0, 5);
  const bigRows = bigDays.length ? bigDays.map(d => {
    const top = topOf(d);
    if (top) shownCards.push(`${top.c.db}:${top.c.id}`);
    const tag = !top ? '' : top.src === 'bought' ? '<span class="stag buy">🛒 Single</span>' : top.src === 'sealed' ? '<span class="stag seal">🎴 Sealed</span>' : '<span class="stag pull">✨ Pull</span>';
    const subDetail = top?.src === 'bought' && top.order ? `order …${esc(top.order)}${top.paid != null ? ` · paid ${eur(top.paid)}` : ''}`
      : top?.src === 'sealed' && typeof top.sealed === 'string' ? esc(top.sealed)
      : `total ${eur(valOf(d))}`;
    return `<div class="mrow" ${top ? cardRow(top.c) : ''}>
      ${top ? pic(top.c, top.c.lang) : ''}
      <div class="mi"><b>${esc(d.label)}${top ? ` · ${esc(top.c.name)}` : ''} ${tag}</b><small>+${addNOf(d)} card${addNOf(d) === 1 ? '' : 's'} · ${subDetail}</small></div>
      <div class="mv"><b>+${eur(addOf(d))}</b><small>${top ? `top ${eur(top.p)}` : ''}</small></div>
    </div>`;
  }).join('') : `<div class="vnote">No cards added in this range.</div>`;

  // Right card: Best & worst buys (Singles) | Sealed decks: worth vs paid (Sealed) | Packs opened (Pulls) | Market price movers (All)
  let rightTitle = 'Market price movers', rightSub = 'from daily snapshots', rightBody = '';
  if (isBought) {
    rightTitle = 'Best &amp; worst buys'; rightSub = 'worth now vs paid';
    const deals = boughtDeals();
    rightBody = deals.length
      ? `<div class="vnote">Comparing current Cardmarket trend against what you paid on each order (excluding postage).</div>` +
        deals.map(r => {
          shownCards.push(`${r.c.db}:${r.c.id}`);
          const up = r.diff >= 0;
          return `<div class="mrow" ${cardRow(r.c)}>${pic(r.c, r.c.lang)}
            <div class="mi"><b>${esc(r.c.name)}${r.n > 1 ? ` ×${r.n}` : ''}</b><small>${r.order ? `Order …${esc(r.order)} · ` : ''}paid ${eur(r.paid)} → worth ${eur(r.val)}</small></div>
            <div class="mv"><b style="color:${up ? '#5ce684' : '#ff6b7a'}">${up ? '+' : '−'}${eur(Math.abs(r.diff))}</b><small>vs paid</small></div>
          </div>`;
        }).join('')
      : `<div class="vnote">No bought singles with a recorded price paid yet.</div>`;
  } else if (isSeal) {
    rightTitle = 'Sealed decks: worth vs paid'; rightSub = 'card values vs box cost';
    const decks = sealedDeals();
    rightBody = decks.length
      ? `<div class="vnote">Each sealed deck's total Cardmarket card value compared to what you paid for the box.</div>` +
        decks.map(r => {
          if (r.top) shownCards.push(`${r.top.db}:${r.top.id}`);
          const up = r.diff >= 0;
          return `<div class="mrow" ${r.top ? cardRow(r.top) : ''}>${r.top ? pic(r.top, r.top.lang) : '<div class="pkic">🎴</div>'}
            <div class="mi"><b>${esc(r.name)}</b><small>${r.n} cards · ${r.free ? 'Free from shop' : `paid ${eur(r.paid)}`} → worth ${eur(r.val)}</small></div>
            <div class="mv"><b style="color:${up ? '#5ce684' : '#ff6b7a'}">${up ? '+' : '−'}${eur(Math.abs(r.diff))}</b><small>${r.top ? `top ${eur(r.topP)}` : ''}</small></div>
          </div>`;
        }).join('')
      : `<div class="vnote">No sealed deck cards tagged yet.</div>`;
  } else if (isPull && (col.packs || []).some(pk => pk.kind !== 'sealed')) {
    rightTitle = 'Packs opened'; rightSub = `${packBoughtN} bought${last.nPrize ? ` · 🏆 ${last.nPrize} won` : ''}`;
    const bySet = {};
    (col.packs || []).filter(pk => pk.kind !== 'sealed').forEach(pk => {
      const k = pk.setName || pk.set || 'Other';
      const r = bySet[k] || (bySet[k] = { name: k, n: 0, prize: 0, paid: 0 });
      r.n += pk.n || 1; if (pk.prize) r.prize += pk.n || 1; r.paid += pk.paid || 0;
    });
    const list = Object.values(bySet).sort((a, b) => b.n - a.n);
    rightBody = `<div class="vnote"><b>${packBoughtN} bought</b> (${eur(last.packPaid)}) · <b>🏆 ${last.nPrize} won</b> in tournaments — logged via 📦 Add by number or 📦 Packs &amp; decks.</div>` +
      list.map(r => `<div class="mrow"><div class="pkic">${r.prize === r.n ? '🏆' : '📦'}</div>
        <div class="mi"><b>${esc(r.name)}</b><small>${r.n - r.prize ? `${r.n - r.prize} bought` : ''}${r.n - r.prize && r.prize ? ' · ' : ''}${r.prize ? `🏆 ${r.prize} won` : ''}</small></div>
        <div class="mv"><b style="color:#ffcb05">${r.n} pack${r.n === 1 ? '' : 's'}</b><small>${r.paid ? eur(r.paid) : 'Won'}</small></div>
      </div>`).join('');
  } else {
    const mv = valueMovers(slice, src);
    if (!mv.ready) {
      rightBody = `<div class="vnote"><b>Daily price snapshots started${firstSnap ? ` on ${fmtDay(firstSnap)}` : ' today'}:</b> each day Prices refreshes, a snapshot of your cards' Cardmarket prices is saved so you can see which cards rose or dropped — separate from newly added cards.</div>
        <div class="vempty">${mv.count === 1 ? '1 daily snapshot saved so far — come back tomorrow to see your first price moves.' : 'Open Prices on another day in this range to compare market moves.'} Switch to <b>🎴 Sealed</b> or <b>🛒 Singles</b> above to compare worth vs paid now.</div>`;
    } else if (!mv.rows.length) {
      rightBody = `<div class="vnote">Comparing <b>${fmtDay(mv.startDay)} → ${fmtDay(mv.endDay)}</b> (${mv.count} snapshots): Cardmarket prices stayed flat in this range.</div>`;
    } else {
      rightBody = `<div class="vnote">Market move <b>${fmtDay(mv.startDay)} → ${fmtDay(mv.endDay)}</b> (owned on both days): <b style="color:${mv.net >= 0 ? '#5ce684' : '#ff6b7a'}">${mv.net >= 0 ? '+' : '−'}${eur(Math.abs(mv.net))}</b></div>` +
        mv.rows.map(r => {
          shownCards.push(`${r.c.db}:${r.c.id}`);
          const up = r.diff >= 0;
          return `<div class="mrow" ${cardRow(r.c)}>${pic(r.c, r.c.lang)}
            <div class="mi"><b>${esc(r.c.name)}${r.n > 1 ? ` ×${r.n}` : ''}</b><small>${esc(r.album)} · ${eur(r.was)} → ${eur(r.now)}</small></div>
            <div class="mv"><b style="color:${up ? '#5ce684' : '#ff6b7a'}">${up ? '+' : '−'}${eur(Math.abs(r.diff))}</b><small>${fmtDay(mv.startDay)}–${fmtDay(mv.endDay)}</small></div>
          </div>`;
        }).join('');
    }
  }
  seq = [...new Set(shownCards)].map(k => ({ k }));

  const footNote = snapDays.length >= 2
    ? `Daily price snapshots since ${fmtDay(firstSnap)} · earlier dates backfilled from card add dates.`
    : `Past dates backfilled from card add dates at today's prices · daily price snapshots started ${firstSnap ? fmtDay(firstSnap) : 'today'}.`;
  let leg = '';
  if (!showVal) leg = '<span><i style="background:#67d4ff"></i>Cards</span>';
  else if (isBought) leg = '<span><i style="background:#a78bfa"></i>Current value (€)</span><span><i class="dash-paid"></i>Total paid (€)</span>';
  else if (isSeal) leg = `<span><i style="background:#38d9a9"></i>Sealed decks (€)</span>${hasSealSpend ? '<span><i class="dash-paid"></i>Total paid (€)</span>' : ''}`;
  else if (isPull) leg = `<span><i style="background:#ffcb05"></i>Pulls (€)</span>${hasPackSpend ? '<span><i class="dash-paid"></i>Spent on packs (€)</span>' : ''}${showCards ? '<span><i class="dash"></i>Cards (right axis)</span>' : ''}`;
  else leg = `<span><i style="background:#ffcb05"></i>Pulls (€)</span>${hasSeal ? '<span><i style="background:#38d9a9"></i>Sealed (€)</span>' : ''}${hasBought ? '<span><i style="background:#a78bfa"></i>Singles (€)</span>' : ''}${showCards ? '<span><i class="dash"></i>Cards (right axis)</span>' : ''}`;

  const chartTitle = isBought ? 'Bought singles: value vs paid' : isSeal ? 'Sealed decks: value vs paid' : isPull ? 'Pulled cards over time' : 'Collection value: Pulls + Sealed + Singles';
  const totalLogged = last.nPacks + last.nSealDecks;

  return `<div class="vchart">
      <div class="vkpis">${kpis}</div>
      <div class="vhead">
        <h3>${chartTitle}</h3>
        <div class="vctrls">
          <div class="vseg src"><button class="${isAll ? 'on' : ''}" data-vsrc="all">All</button><button class="${isPull ? 'on' : ''}" data-vsrc="pull">✨ Pulls</button><button class="${isSeal ? 'on' : ''}" data-vsrc="sealed">🎴 Sealed</button><button class="${isBought ? 'on' : ''}" data-vsrc="bought">🛒 Singles</button></div>
          ${isBought || isSeal ? '' : `<div class="vseg"><button class="${mode === 'val' ? 'on' : ''}" data-vmode="val">Value €</button><button class="${mode === 'cards' ? 'on' : ''}" data-vmode="cards">Cards</button><button class="${mode === 'both' ? 'on' : ''}" data-vmode="both">Both</button></div>`}
          ${(isAll || isPull) && best ? `<div class="vseg"><button class="${exTop ? '' : 'on'}" data-vex="0">All cards</button><button class="${exTop ? 'on' : ''}" data-vex="1">Excl. #1</button></div>` : ''}
          <div class="vseg gold"><button class="${range === '7' ? 'on' : ''}" data-vrange="7">7D</button><button class="${range === '30' ? 'on' : ''}" data-vrange="30">30D</button><button class="${range === '90' ? 'on' : ''}" data-vrange="90">90D</button><button class="${range === 'all' ? 'on' : ''}" data-vrange="all">All</button></div>
          <button class="vbtn" data-pklog="1">📦 Packs &amp; decks${totalLogged ? ` (${totalLogged})` : ''}</button>
        </div>
      </div>
      <div class="vwrap">${svg}<div class="vtip" id="valTip" style="${tipStyle}">${valueTipHtml(pin, src, exTop)}</div></div>
      <div class="vfoot"><span>${footNote}</span><span class="vleg">${leg}</span></div>
    </div>
    <div class="vgrid2">
      <div class="vcard"><h4>Biggest jump days <span>by value added</span></h4>${bigRows}</div>
      <div class="vcard"><h4>${rightTitle} <span>${rightSub}</span></h4>${rightBody}</div>
    </div>`;
}

function wireValueChart() {
  const svg = $('#valSvg'), tip = $('#valTip'), cross = $('#valCross'), halo = $('#valHalo'), dot = $('#valActive');
  if (!svg || !valCtx) return;
  const { slice, src, exTop, showVal, width, padL, w, xOf, yV, yN, pinIdx } = valCtx;
  let curIdx = pinIdx;
  const showIdx = idx => {
    if (idx === curIdx) return;
    curIdx = idx;
    const pt = slice[idx], pick = valPick(pt, src, exTop);
    const px = xOf(idx), py = showVal ? yV(pick.val) : yN(pick.n);
    cross.setAttribute('x1', px.toFixed(1)); cross.setAttribute('x2', px.toFixed(1));
    halo.setAttribute('cx', px.toFixed(1)); halo.setAttribute('cy', py.toFixed(1));
    dot.setAttribute('cx', px.toFixed(1)); dot.setAttribute('cy', py.toFixed(1));
    const pct = (px / width) * 100;
    tip.style.left = pct > 55 ? '' : `${Math.max(6, pct + 3).toFixed(1)}%`;
    tip.style.right = pct > 55 ? `${(100 - pct + 3).toFixed(1)}%` : '';
    tip.innerHTML = valueTipHtml(pt, src, exTop);
  };
  svg.addEventListener('mousemove', ev => {
    const r = svg.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * width;
    const frac = Math.max(0, Math.min(1, (x - padL) / w));
    showIdx(Math.round(frac * Math.max(0, slice.length - 1)));
  });
  svg.addEventListener('mouseleave', () => showIdx(pinIdx));
  svg.addEventListener('click', () => {
    const top = valPick(slice[curIdx], src, exTop).top;
    if (top) { seen[`${top.c.db}:${top.c.id}`] = { db: top.c.db, id: top.c.id, n: top.c.n, name: top.c.name, img: top.c.img }; openCard(top.c.db, top.c.id); }
  });
}

// Packs & sealed decks log modal (Prices → Value → "📦 Packs & decks"): record booster packs, tournament prize packs, or sealed decks.
let pklogMode = 'pack';   // 'pack' | 'prize' | 'sealed'
function openPackLog() {
  const packs = [...(col.packs || [])].sort((a, b) => (b.at || 0) - (a.at || 0));
  const albums = shelfAlbums();
  const hasDR = albums.some(a => /delta reign/i.test(a.name));
  const setOpts = pklogMode === 'sealed'
    ? [...col.decks.map(d => ({ id: d.id, name: d.name })), { id: 'sealed', name: 'Other sealed deck' }]
    : [...(hasDR ? [] : [{ id: 'me06', name: 'Delta Reign' }]), ...albums.map(a => ({ id: a.id, name: a.name })), { id: 'prize', name: 'Prize Pack' }];
  if (pklogMode !== 'sealed') setOpts.sort((a, b) => (/delta reign/i.test(b.name) ? 1 : 0) - (/delta reign/i.test(a.name) ? 1 : 0));
  const pOnly = packs.filter(p => p.kind !== 'sealed'), sOnly = packs.filter(p => p.kind === 'sealed');
  const totP = pOnly.reduce((s, p) => s + (p.n || 1), 0), totPrize = pOnly.filter(p => p.prize).reduce((s, p) => s + (p.n || 1), 0);
  const totS = sOnly.reduce((s, p) => s + (p.n || 1), 0), totPaid = packs.reduce((s, p) => s + (p.paid || 0), 0);
  const today = dayKey(Date.now());
  const isFree = pklogMode === 'prize';
  modal.innerHTML = `<div class="win form pklog"><button class="close" data-close="1">${ICON.x}</button>
    <h3>📦 Packs &amp; sealed decks</h3>
    <div class="meta">${packs.length ? `${totP - totPrize} bought pack${totP - totPrize === 1 ? '' : 's'} · 🏆 ${totPrize} won · ${totS} sealed deck${totS === 1 ? '' : 's'} · ${eur(totPaid)} spent` : 'Log bought packs, tournament won packs &amp; sealed decks.'}</div>
    <div class="pkform">
      <div class="pkrow"><label>Type<div class="vseg"><button class="${pklogMode === 'pack' ? 'on' : ''}" data-pklogp="pack">🛒 Bought pack</button><button class="${pklogMode === 'prize' ? 'on' : ''}" data-pklogp="prize">🏆 Won pack</button><button class="${pklogMode === 'sealed' ? 'on' : ''}" data-pklogp="sealed">🎴 Sealed deck</button></div></label></div>
      <div class="pkrow"><label>${pklogMode === 'sealed' ? 'Deck / box' : 'Set'}<select id="plSet">${setOpts.map(s => `<option value="${esc(s.id)}|${esc(s.name)}">${esc(s.name)}</option>`).join('')}</select></label>
        <label>Date<input id="plDate" type="date" value="${today}"></label></div>
      <div class="pkrow"><label>Count<input id="plN" type="number" min="1" max="100" value="1"></label>
        ${isFree ? '' : `<label>${pklogMode === 'sealed' ? 'Price (€, 0 = free)' : 'Price each (€)'}<input id="plPrice" type="number" step="0.01" min="0" value="${esc(pklogMode === 'sealed' ? '15.00' : (localStorage.packPrice || '6.00'))}"></label>`}</div>
      <button class="go" data-pklogadd="1">＋ Add to log</button>
    </div>
    <div class="pklist">${packs.length ? packs.map(p => `<div class="mrow"><div class="pkic">${p.kind === 'sealed' ? '🎴' : p.prize ? '🏆' : '📦'}</div>
      <div class="mi"><b>${esc(p.setName || p.set)}${(p.n || 1) > 1 ? ` ×${p.n}` : ''}</b><small>${fmtDay(dayKey(p.at || Date.now()))}${p.kind === 'sealed' ? ' · Sealed deck' : ''}${p.prize ? (p.kind === 'sealed' ? ' · Free' : ' · 🏆 Won') : ` · ${eur(p.paid)}`}</small></div>
      <button class="del" data-pklogdel="${esc(p.id)}" title="Delete">${ICON.trash}</button></div>`).join('') : '<div class="vempty">No packs or decks logged yet.</div>'}</div>
  </div>`;
  modal.classList.add('on');
}
async function addPackLog() {
  const [set, setName] = ($('#plSet')?.value || 'me06|Delta Reign').split('|');
  const dateStr = $('#plDate')?.value || dayKey(Date.now());
  const n = Math.max(1, parseInt($('#plN')?.value || '1', 10) || 1);
  const each = pklogMode === 'prize' ? 0 : Math.max(0, parseFloat($('#plPrice')?.value || '0') || 0);
  if (pklogMode === 'pack' && $('#plPrice')?.value) localStorage.packPrice = $('#plPrice').value;
  const at = new Date(dateStr + 'T12:00:00').getTime();
  const packs = col.packs = col.packs || [];
  const entry = { id: 'pk' + Date.now() + Math.random().toString(36).slice(2, 5), at, set, setName, n, paid: +(each * n).toFixed(2), prize: pklogMode === 'prize' || (pklogMode === 'sealed' && each === 0) };
  if (pklogMode === 'sealed') entry.kind = 'sealed';
  packs.push(entry);
  await save();
  openPackLog();
  if (view.name === 'parent') drawParent(!view.loaded);
}
async function delPackLog(id) {
  col.packs = (col.packs || []).filter(p => p.id !== id);
  await save();
  openPackLog();
  if (view.name === 'parent') drawParent(!view.loaded);
}

// Prices → "🏆 Top by year" (2026-12-13, mockups/top-year.html): two switches, both kept in localStorage.
// ymode: 'mine' = his cards (binder and decks) grouped by their set's release year, by one copy's price (✨ holo copies at the
// holo price); 'miss' = each year's most expensive English cards he doesn't have (N1 + N2: api.yearTop, loaded newest year first).
// yview: 'shelf' = each year's top 5 as pictures ("＋ N more" opens the rest), 'wall' = each year's top card (👑 = the best of all).
const yearOpen = new Set();                            // years opened with "＋ N more", while the app runs ('m2025' in Not his yet)
function yearGroups() {
  const g = {}, ys = {};
  col.copies.forEach(c => { const k = [c.db, c.id, c.ver].join('|'), r = g[k] = g[k] || { c, n: 0 }; r.n++; });
  Object.values(g).filter(r => pmatch(r.c.name)).forEach(r => {
    const y = (setMeta[`${r.c.db}:${r.c.set}`]?.date || '').slice(0, 4) || '?';
    (ys[y] = ys[y] || []).push({ ...r, each: priceOf(r.c) });
  });
  return Object.entries(ys).map(([y, rs]) => ({ y, rs: rs.sort((a, b) => (b.each ?? -1) - (a.each ?? -1)),
    n: rs.reduce((s, r) => s + r.n, 0), val: rs.reduce((s, r) => s + (r.each || 0) * r.n, 0) }))
    .sort((a, b) => a.y === '?' ? 1 : b.y === '?' ? -1 : b.y.localeCompare(a.y));
}
// "🛒 Not his yet": the first time main.js checks every English card's price (minutes; years show up as they finish),
// then each year is kept a week. It goes on when the tab is left, so the cache fills.
const yearMiss = { got: {}, busy: false, fail: 0, years: [] };
async function yearMissLoad() {
  if (yearMiss.busy) return;
  yearMiss.busy = true;
  yearMiss.years = [...new Set(Object.keys(setMeta).filter(k => k.startsWith('en:')).map(k => setMeta[k].year).filter(Boolean))].sort((a, b) => b - a);
  for (const y of yearMiss.years) {
    if (yearMiss.got[y]) continue;
    yearMiss.next = y; yearMissRedraw();
    try { yearMiss.got[y] = await api.yearTop(y); } catch { yearMiss.fail++; }
  }
  yearMiss.busy = false; yearMiss.next = null; yearMissRedraw();
}
const yearMissRedraw = () => { if (view.name === 'parent' && view.tab === 'year' && localStorage.ymode === 'miss' && !modal.classList.contains('on')) drawParent(!view.loaded); };
function yearMissGroups() {
  const own = new Set(col.copies.map(c => `${c.db}:${c.id}`));
  return yearMiss.years.filter(y => yearMiss.got[y]).map(y => ({ y: String(y), from: yearMiss.got[y].n,
    rs: yearMiss.got[y].top.filter(c => !own.has(`${c.db}:${c.id}`) && pmatch(c.name)).map(c => ({ c, each: c.p, n: 1 })) })).filter(l => l.rs.length);
}
function yearBody(loading) {
  const wall = localStorage.yview === 'wall', miss = localStorage.ymode === 'miss', shown = [];
  if (miss && !yearMiss.started) { yearMiss.started = true; setTimeout(yearMissLoad); }
  const list = miss ? yearMissGroups() : yearGroups(), pend = new Set((col.pending || []).map(p => `${p.db}:${p.id}`));
  const yname = y => y === '?' ? 'Year unknown' : y, cards = n => `${n.toLocaleString('en-GB')} card${n === 1 ? '' : 's'}`;
  const nm = r => `${esc(r.c.name)}${r.c.ver && r.c.ver !== 'normal' ? ' ✨' : ''}`, pr = r => loading && !miss ? '…' : eur(r.each);
  const where = r => miss ? `<span class="st">${esc(r.c.setName)} · ${esc(r.c.n)}</span>` : '';
  const bought = r => miss && pend.has(`${r.c.db}:${r.c.id}`) ? '<span class="bt">📬 bought</span>' : '';
  const card = (r, i) => { shown.push(`${r.c.db}:${r.c.id}`);
    return `<div class="ycd" ${cardRow(r.c)}>${pic(r.c, r.c.lang || 'en', 'auto')}${bought(r)}${i < 3 ? `<span class="md">${['🥇', '🥈', '🥉'][i]}</span>` : ''}<span class="pr ${miss ? 'miss' : ''}">${pr(r)}</span><span class="nm">${nm(r)}</span>${where(r)}</div>`; };
  const left = yearMiss.years.filter(y => !yearMiss.got[y]).length;
  const note = !miss ? "By the year his cards' sets came out · one copy's price"
    : yearMiss.busy ? `<i class="spin"></i>Checking the price of every English card, newest year first: ${yearMiss.next || '…'} now, ${left} year${left === 1 ? '' : 's'} to go. The first time takes several minutes; then it's kept a week.`
    : `English cards he doesn't have (binder or decks), by the year their set came out · Cardmarket trend${yearMiss.fail ? ` · ${yearMiss.fail} year${yearMiss.fail === 1 ? '' : 's'} couldn't be checked (offline?)` : ''}`;
  let body;
  if (!list.length) body = pfind.trim() ? noMatch() : miss ? '' : '<div class="empty">No cards yet. Add some from the Albums side.</div>';
  else if (wall) {
    const best = loading && !miss ? null : list.reduce((b, l) => (l.rs[0].each || 0) > (b?.rs[0].each || 0) ? l : b, null);
    body = `<div class="ywall">${list.map(l => { const r = l.rs[0]; shown.push(`${r.c.db}:${r.c.id}`);
      return `<div class="yt ${l === best ? 'champ' : ''}" ${cardRow(r.c)}><div class="y">${yname(l.y)}</div>${pic(r.c, r.c.lang || 'en', 'auto')}<div class="nm">${nm(r)}</div>${where(r)}<div class="pr">${pr(r)}</div>${miss ? '' : `<div class="ct">${cards(l.n)} · ${loading ? '…' : eur(l.val)}</div>`}</div>`; }).join('')}</div>`;
  } else body = list.map(l => { const key = (miss ? 'm' : '') + l.y, open = yearOpen.has(key), more = l.rs.length - 5;
    return `<div class="yband"><div class="yl"><b>${yname(l.y)}</b><span>${miss ? `the most expensive<br>of ${cards(l.from)}` : `${cards(l.n)}<br>worth ${loading ? '…' : eur(l.val)}`}</span></div>
      <div class="yrow ${open ? 'open' : ''}">${(open ? l.rs : l.rs.slice(0, 5)).map(card).join('')}${more > 0 ? `<button class="ymore" data-yall="${esc(key)}">${open ? '− Top 5 only' : `＋ ${more} more`}</button>` : ''}</div></div>`; }).join('');
  seq = [...new Set(shown)].map(k => ({ k }));          // the card window's ‹ › go through the cards shown, in order
  return `<div class="yhead"><div class="seg3"><button class="${miss ? '' : 'on'}" data-ymode="mine">⭐ His cards</button><button class="${miss ? 'on' : ''}" data-ymode="miss">🛒 Not his yet</button></div>
    <div class="seg3"><button class="${wall ? '' : 'on'}" data-yview="shelf">📚 Top 5 of each year</button><button class="${wall ? 'on' : ''}" data-yview="wall">👑 Best of each year</button></div>
    <span class="muted">${note}</span></div>${body}`;
}

// Prices → "❤️ His favourites": the Pokémon he hearted in the Pokédex that he still hasn't got (in the binder or a deck),
// each with its cheapest English card; a row opens that card, "🔍 All cards" searches the Pokémon to pick a nicer one.
// One bought but not given yet (📬 To give) says so instead of a price. Once he has a card of it, it drops off.
const favCheap = {};                                   // Pokédex number -> api.dexCheap's answer, while the app runs
let favPend = new Set();                               // Pokédex numbers of the cards waiting in 📬 To give
function favRows() {
  const got = dexCards(), away = dexCards(true);
  return (col.favs || []).filter(f => DEX[f.n - 1] && !got[f.n] && !away[f.n]).map(f => {
    const best = favCheap[f.n]?.best, pend = favPend.has(f.n);
    return { n: f.n, name: DEX[f.n - 1], at: f.at, best, pend, p: pend || !best ? null : best.p };
  });
}
function favBody() {
  const all = favRows(), rows = all.filter(r => pmatch(r.name));
  if (!all.length) return `<div class="empty">No favourites yet. In the Pokédex he can tap the ♡ on a Pokémon he hasn't got.</div>`;
  const left = all.filter(r => r.p != null), sum = left.reduce((x, r) => x + r.p, 0), waiting = all.filter(r => !r.pend && !favCheap[r.n]).length;
  const picked = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  let run = 0;
  const bought = all.filter(r => r.pend).length, sorted = sortPriceRows('fav', rows);
  return `<div class="callout"><b>${all.length - bought} still to buy</b> · ${eur(sum)} for the cheapest card of each${bought ? ` <span class="muted">· ${bought} already bought (at the bottom)</span>` : ''}.<br>
    <span class="muted">He picks them with the ♡ in the Pokédex. Each one's cheapest English card from any set, Cardmarket trend price without postage; a row opens that card, 🔍 shows all its cards. Once he has a card of one, it drops off the list.${waiting ? ` ${waiting} still looking up…` : ''}</span></div>
    ${rows.length ? '' : noMatch()}<table>${priceHead('fav', '<th class="r">Running total</th><th></th>')}
    ${sorted.filter(r => !r.pend).concat(sorted.filter(r => r.pend)).map(r => { run += r.p || 0; const b = r.best;
      return `<tr ${b ? cardRow(b) : ''}><td>${b ? pic(b) : `<img class="favart" src="${onDisk(DEX_ART(r.n))}" alt="">`}</td><td class="muted">#${String(r.n).padStart(3, '0')}</td>
        <td><img class="favart sm" src="${onDisk(DEX_ART(r.n))}" alt=""><b>${esc(r.name)}</b></td><td class="r muted">${picked(r.at)}</td>
        <td>${b ? `${esc(b.name)} <span class="muted">· ${esc(b.setName)} · ${esc(b.n)}</span>` : `<span class="muted">${favCheap[r.n] ? 'No price found' : 'Looking up…'}</span>`}</td><td>${b ? rarityPill(b.rarity) : ''}</td>
        <td class="r tot">${r.pend ? '<span class="vpill">📬 Bought</span>' : `<b>${eur(r.p)}</b>`}</td><td class="r muted">${r.p == null ? '' : eur(run)}</td>
        <td class="r"><button class="pb" data-favfind="${r.n}">🔍 All cards</button></td></tr>`; }).join('')}</table>`;
}

// Prices → "🎯 Goal 1–400" (2026-12-10, mockups/goal.html A): every Pokémon up to the goal he still lacks, counting the binder
// and everything bought (📬 To give, arrived or on the way) as his, so it lives on the parent side. Picking a set shows that
// set's card in each pocket it has (its cheapest; "N cards" when more), the rest fade. A pocket opens the shop sheet.
// The goal (400, raised once it's done) is kept in localStorage.goal.
const GOALS = [400, 480, 649, 1025];
const goalMax = () => Math.min(+localStorage.goal || 400, DEX.length);
const goal = { lists: {}, cheap: {}, pend: null, sets: null, set: '' };   // per Pokémon: all its cards (api.dexList), cheapest (api.dexCheap)
function goalMiss() {
  const got = dexCards(), out = [];
  for (let n = 1; n <= goalMax(); n++) if (!got[n] && !goal.pend.has(n)) out.push(n);
  return out;
}
const spans = l => l.reduce((a, p) => { const r = a[a.length - 1]; if (r && r[1] === p - 1) r[1] = p; else a.push([p, p]); return a; }, [])
  .map(([a, b]) => a === b ? a : `${a}–${b}`).join(', ');
// The iPad (2026-12-10, asked for: he's 5 and won't make sense of "bought"): the same screen as its own side-column entry,
// with the bought cards from PEND in data.js and the lists and prices the Mac sent (GOAL_P), else asked live from TCGdex.
const goalDraw = () => view.name === 'goal' ? drawGoal() : drawParent();
const drawGoal = () => { app.innerHTML = `<div class="wrap">${rail('goal')}<div class="goalv">${goalBody()}</div></div>`; };
function renderGoal() {
  const t = ++tick; seq = [];
  goal.pend = null; drawGoal();
  return goalLoad(t).then(() => { if (t === tick) drawGoal(); });
}
async function goalLoad(t) {
  if (!goal.pend && window.VIEWER) goal.pend = new Set([].concat(...Object.keys(window.PEND || {}).map(k => window.PEND[k])));
  // By the card's details, like the Wish list (main.js gives cards without a number one from their name). No longer also by
  // any word of the name: that counted the Trainer "Claw Fossil Anorith" as Anorith (2026-12-13), which it never fills.
  if (!goal.pend) goal.pend = await pendingDex();
  for (const db of ['en', 'ja']) {                 // copies saved without a Pokédex number (Delta Reign): their details have it
    const ids = [...new Set(col.copies.filter(c => c.db === db && !(c.dex && c.dex.length) && !info[`${db}:${c.id}`]).map(c => c.id))];
    if (ids.length) try { await loadInfo(db, ids); } catch { /* offline */ }
  }
  if (!goal.sets) { goal.sets = {}; goal.rank = {}; (await api.sets('en').catch(() => [])).forEach((s, i) => { goal.sets[s.id] = s; goal.rank[s.id] = i; }); }   // the list comes newest first
  if (t !== tick) return;
  goalDraw();
  const todo = goalMiss().filter(n => !goal.lists[n] || !(n in goal.cheap));
  let i = 0, last = Date.now();
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (i < todo.length) {
      const n = todo[i++];
      if (!goal.lists[n]) try { goal.lists[n] = await api.dexList(n); } catch { /* offline: tried again next time */ }
      if (!(n in goal.cheap)) try { const r = await api.dexCheap(n); goal.cheap[n] = r.best || (r.top || [])[0] || null; } catch { /* offline */ }   // the iPad's answer has only "top"
      if (t === tick && Date.now() - last > 500) { last = Date.now(); goalDraw(); }
    }
  }));
  if (goal.set) await goalSetPrices();
}
async function goalPick(id) {
  goal.set = id; goalDraw();
  if (id) { const t = tick; await goalSetPrices(); if (t === tick && goal.set === id) goalDraw(); }
}
const goalCards = (n, set) => (goal.lists[n] || []).filter(c => c.set === set);
async function goalSetPrices() {
  const ids = [].concat(...goalMiss().map(n => goalCards(n, goal.set).map(c => c.id)));
  try { await loadPrices('en', ids); } catch { /* offline: no prices */ }
}
function goalBody() {
  if (!goal.pend) return `<div class="empty">Looking up the cards waiting in 📬 To give…</div>`;
  const max = goalMax(), all = goalMiss(), miss = all.filter(n => pmatch(DEX[n - 1])), away = dexCards(true);
  const full = []; for (let p = 1; (p - 1) * 12 < max; p++) if (!all.some(n => n > (p - 1) * 12 && n <= p * 12)) full.push(p);
  const per = {}; all.forEach(n => (goal.lists[n] || []).forEach(c => { if (goal.sets[c.set]) (per[c.set] = per[c.set] || new Set()).add(n); }));
  const ranked = Object.keys(per).sort((a, b) => goal.rank[a] - goal.rank[b]);   // by release date, newest first (asked for on 2026-12-10)
  const sel = per[goal.set] ? goal.set : '', S = goal.sets, waiting = all.filter(n => !goal.lists[n]).length;
  const setName = id => `${esc(S[id].name)}${S[id].year ? ' · ' + S[id].year : ''}`;
  const logo = (id, cls) => S[id].logo ? `<img class="${cls}" src="${S[id].logo}.png" alt="">` : '';
  const art = n => `<button class="gp" data-shop="${n}"><span class="no">#${n}</span><span class="gpg">p${Math.ceil(n / 12)}</span><img class="art" loading="lazy" src="${onDisk(DEX_ART(n))}" alt="">
    <b>${esc(DEX[n - 1])}</b><small>${away[n] ? '🎴 in a deck · ' : ''}${goal.cheap[n] ? 'from ' + eur(goal.cheap[n].p) : n in goal.cheap ? 'no price' : '…'}</small></button>`;
  // No set picked: each pocket shows the Pokémon's cheapest card, with its set's name (asked for on 2026-12-10).
  const cheapest = n => { const c = goal.cheap[n];
    return `<button class="gp card" ${cardRow({ ...c, db: 'en' })}><img class="cp" loading="lazy" src="${picUrl(c.img)}" alt="">
      <span class="tag two"><span>#${n} · ${esc(c.n)}</span><b>${eur(c.p)}</b><i>${esc(c.setName || (S[c.set] || {}).name || '')}</i></span></button>`; };
  const card = n => {
    const l = goalCards(n, sel), p = c => window.VIEWER ? (window.GOAL_P || {})[c.id] : (prices[`en:${c.id}`] || {}).p, c = [...l].sort((a, b) => (p(a) == null ? 1e9 : p(a)) - (p(b) == null ? 1e9 : p(b)))[0];
    return `<button class="gp card" ${cardRow({ ...c, db: 'en' })}>${c.img ? `<img class="cp" loading="lazy" src="${picUrl(c.img)}" alt="">` : `<img class="art" src="${onDisk(DEX_ART(n))}" alt="">`}
      ${l.length > 1 ? `<span class="more">${l.length} cards</span>` : ''}<span class="tag"><span>#${n} · ${esc(c.n)}</span><b>${p(c) == null ? (window.VIEWER ? '' : '…') : eur(p(c))}</b></span></button>`;
  };
  return `<div class="goalbar"><span class="ring" style="--p:${(max - all.length) / max * 100}%"><i>${max - all.length}</i></span>
      <div><h3>${max - all.length} of ${max} · ${all.length ? `${all.length} still to find` : 'all found! 🎉'}</h3><span class="muted">Counts his binder plus everything bought (📬 To give, arrived or on the way).${full.length ? ` Full pages: ${spans(full)}.` : ''}${waiting ? ` Looking up their cards: ${all.length - waiting} of ${all.length}…` : ''}</span></div>
      <span class="gsel">${sel ? `<button class="pb" data-goalset="">✕ All sets</button>` : ''}<select id="goalSet"><option value="">${ranked.length ? 'Which set has them?' : 'All sets'}</option>${ranked.map(id => `<option value="${esc(id)}" ${id === sel ? 'selected' : ''}>${setName(id)} (${per[id].size})</option>`).join('')}</select>
        <select id="goalMax">${GOALS.filter(g => g <= DEX.length).map(g => `<option value="${g}" ${g === max ? 'selected' : ''}>Goal: ${g}</option>`).join('')}</select></span></div>
    ${ranked.length ? `<div class="gchips"><span class="muted">Newest sets with them:</span>${ranked.slice(0, 10).map(id => `<button class="${id === sel ? 'on' : ''}" data-goalset="${esc(id)}">${logo(id, '')}${setName(id)}<em>${per[id].size}</em></button>`).join('')}</div>` : ''}
    ${!all.length ? `<div class="empty">He has a card of every Pokémon from #1 to #${max}. Pick a bigger goal above.</div>` : !miss.length ? noMatch()
      : `<div class="ggrid">${miss.map(n => !sel ? (goal.cheap[n] && goal.cheap[n].img ? cheapest(n) : art(n)) : per[sel].has(n) ? card(n) : art(n).replace('class="gp"', 'class="gp dim"')).join('')}</div>`}`;
}

// Prices → "📬 To give": cards from Cardmarket orders not given to him yet, one group per order. Tick cards (or "Give all" of
// an order) and they go in his binder as English normal copies with one save. "Needs a look": Cardmarket names only the card
// and the set; where the set has look-alikes (same name, other picture) the price picked one, to check against the real card.
const give = { pick: new Set(), open: new Set(), busy: false };   // picked entries (objects of col.pending), big orders shown in full
const GIVE_PEEK = 28;                                              // a bigger order shows this many until "+ N more"
function giveBody() {
  const all = col.pending || [], rows = all.filter(p => pmatch(p.name)), arrived = col.arrived || [];
  if (!all.length) return `<div class="empty">Nothing waiting. The cards of a new Cardmarket order come here once they're imported.</div>`;
  give.pick.forEach(p => { if (!all.includes(p)) give.pick.delete(p); });
  const sum = a => a.reduce((x, p) => x + (p.paid || 0), 0), at = p => all.indexOf(p);
  // A click on the card opens the card window (with "Give it to him"); the box in its top-left corner picks it for "Give N picked".
  // The card window's ‹ › (and arrow keys) step through the cards as shown here, order by order.
  seq = [];
  const reg = p => { const k = `${p.db}:${p.id}`; seen[k] = { db: p.db, id: p.id, n: p.n, name: p.name, img: p.img, set: p.set, setName: p.setName };
    if (!seq.some(s => s.k === k)) seq.push({ k }); };   // also the cards behind "+ N more"
  const thumb = p => {
    return `<div class="gth ${give.pick.has(p) ? 'on' : ''}"><button class="op" data-card="${esc(p.db)}:${esc(p.id)}">${pic(p)}${binderOf(p.db, p.id).length ? '<span class="has">has it</span>' : ''}
    <b>${esc(p.name)}</b><small>${esc(p.setName || p.set)} · ${esc(p.n)} · <em>${eur(p.paid)}</em></small></button><button class="ck" data-gpick="${at(p)}" title="Pick it to give">${give.pick.has(p) ? '✓' : ''}</button></div>`; };
  const unsure = rows.filter(p => p.sure === false && p.alt), lookAll = give.open.has('look') || unsure.length <= 8;
  const look = !unsure.length ? '' : `<div class="gord"><h3>⚠️ Needs a look <small>${unsure.length} cards: their set has look-alikes, so Cardmarket's name doesn't say which picture. Click the one that matches the real card.</small></h3>
    <div class="glook">${(lookAll ? unsure : unsure.slice(0, 6)).map(p => `<div class="q"><div><b>${esc(p.name)}</b><small>${esc(p.setName || p.set)} · order …${esc(p.order)}</small></div>
      ${p.alt.map(a => `<button class="gth ${a.id === p.id ? 'on' : ''}" data-galt="${at(p)}|${esc(a.id)}">${pic({ db: p.db, name: p.name, n: a.n, img: a.img })}<span class="ck">${a.id === p.id ? '✓' : ''}</span><small>No. ${esc(a.n)} · ${esc(a.rarity)}</small></button>`).join('')}</div>`).join('')}${lookAll ? '' : `<button class="gth more look" data-gopen="look">+ ${unsure.length - 6} more</button>`}</div></div>`;
  const bySetNum = (a, b) => (a.setName || a.set).localeCompare(b.setName || b.set) || String(a.n).localeCompare(String(b.n), undefined, { numeric: true });
  const groups = [...new Set(all.map(p => p.order))].map(o => {
    const l = rows.filter(p => p.order === o).sort(bySetNum), here = arrived.includes(o), full = give.open.has(o) || l.length <= GIVE_PEEK + 2;
    if (!l.length) return '';
    l.forEach(reg);
    return `<div class="gord"><h3>Order …${esc(o)} <small>${l.length} cards · ${eur(sum(l))}</small><button class="st ${here ? 'here' : ''}" data-garr="${esc(o)}" title="Click to change">${here ? '📦 Arrived' : '🚚 On the way'}</button>
      <span class="act"><button data-gall="${esc(o)}">${l.every(p => give.pick.has(p)) ? 'Unpick all' : 'Pick all'}</button><button class="g" data-ggive="${esc(o)}">➜ Give all ${l.length}</button></span></h3>
      <div class="gthumbs">${(full ? l : l.slice(0, GIVE_PEEK)).map(thumb).join('')}${full ? '' : `<button class="gth more" data-gopen="${esc(o)}">+ ${l.length - GIVE_PEEK} more</button>`}</div></div>`;
  }).join('');
  const n = give.pick.size;
  return `<div class="gbar"><span class="gi">📬</span><div><b>${all.length} cards from Cardmarket not given yet</b><small>${new Set(all.map(p => p.order)).size} orders · ${eur(sum(all))} paid</small></div>
    <button class="gsw ${pendDots() ? 'on' : ''}" data-gdots="1"><i></i>Mark them in his albums (a small dot after the number)</button>
    <span class="ghint">${n ? `${n} picked · go in as English, normal` : '☐ corner = pick it<br>click the card = open it'}</span>
    <button class="ggo" data-ggive="picked" ${n && !give.busy ? '' : 'disabled'}>➜ Give ${n || ''} picked</button></div>${look}${groups || noMatch()}`;
}
async function giveCards(list) {
  if (!list.length || give.busy) return;
  if (list.length > 20 && !confirm(`Put all ${list.length} cards in his binder?`)) return;
  give.busy = true; drawParent(); toast(`Putting ${list.length} cards in his binder…`);
  const done = []; let i = 0, fail = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (i < list.length) { const p = list[i++]; try { await addCopy(p.db, p.id, 'en', 'normal', null, true, null, { bought: true, order: p.order, paid: p.paid }); done.push(p); } catch { fail++; } }
  }));
  col.pending = col.pending.filter(p => !done.includes(p)); done.forEach(p => give.pick.delete(p));
  await save(); give.busy = false; delete view.shop;
  toast(`${done.length} card${done.length === 1 ? ' is' : 's are'} in his binder`, { sub: fail ? `${fail} couldn't be added (offline?) and stay on the list` : '' });
  const open = cur && modal.classList.contains('on'), at = open ? seqAt() : -1;
  await render();
  if (open) {   // given from the card window: it now shows the copy, and ‹ › still go on from its place in the list
    if (at > -1 && seqAt() < 0) seq.splice(at, 0, { k: `${cur.db}:${cur.card.id}` });
    drawCard();
  }
}

async function exportCsv() {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Card', 'Album', 'No.', 'Rarity', 'Language', 'Version', 'Added', 'Copies', 'Price each (EUR)', 'Total (EUR)'].map(q).join(',')];
  collectionRows().forEach(r => lines.push([r.c.name, r.album, r.c.n, r.c.rarity, r.c.lang, r.c.ver, addedOn(r.at), r.n, r.each ?? '', r.tot.toFixed(2)].map(q).join(',')));
  await api.exportCsv(lines.join('\n'));
}

// ---------- wiring ----------
function render() {
  const n = view.name;
  $('#bKid').classList.toggle('on', n !== 'parent'); $('#bPar').classList.toggle('on', n === 'parent');
  document.body.className = n === 'parent' ? 'parent' : 'kid';
  const nc = mineCount(), nd = col.decks.length;
  $('#brandSub').textContent = nc ? `${nc} card${nc > 1 ? 's' : ''}${nd ? ` · ${nd} deck${nd > 1 ? 's' : ''}` : ''}` : '';
  const r = n === 'album' ? renderAlbum() : n === 'dex' ? renderDex() : n === 'mine' ? renderMine() : n === 'search' ? renderSearch() : n === 'parent' ? renderParent()
    : n === 'deck' ? renderDeck() : n === 'goal' ? renderGoal() : renderMine();
  Promise.resolve(r).then(countUp);
  return r;
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-go],[data-album],[data-new],[data-card],[data-find],[data-pg],[data-close],[data-lang],[data-ver],[data-pver],[data-stick],[data-rm],[data-csrc],[data-cflt],[data-pdb],[data-add],[data-ptab],[data-gpick],[data-galt],[data-garr],[data-gall],[data-ggive],[data-gopen],[data-gdots],[data-export],[data-settings],[data-bg],[data-qa],[data-sset],[data-show],[data-sort],[data-type],[data-sshow],[data-psort],[data-dexagain],[data-pack],[data-pkl],[data-pkm],[data-pkv],[data-pkx],[data-pkgo],[data-pklog],[data-pklogp],[data-pklogadd],[data-pklogdel],[data-setlist],[data-dex],[data-shop],[data-step],[data-deck],[data-newdeck],[data-deckedit],[data-decksave],[data-deckdel],[data-deckadd],[data-deckshop],[data-dq],[data-dtake],[data-dwant],[data-mv],[data-wq],[data-dest],[data-en],[data-entype],[data-typepop],[data-fold],[data-pgto],[data-track],[data-menu],[data-ssort],[data-ta],[data-undo],[data-fav],[data-favfind],[data-goalset],[data-yview],[data-ymode],[data-yall],[data-vsrc],[data-vmode],[data-vex],[data-vrange]');
  if (typeOpen && !ev.target.closest('.tmenu')) { typeOpen = false; $('.tpop')?.remove(); }   // a click elsewhere closes the type menu
  if ($('#ta') && !ev.target.closest('#ta, header .search')) closeTa();
  if (menuOpen && !ev.target.closest('.mwrap')) { menuOpen = null; $('.mwrap .menu')?.remove(); $('.mwrap .open')?.classList.remove('open'); }
  if (!t) { if (ev.target === modal) modal.classList.remove('on'); return; }
  const d = t.dataset;
  if (d.ta) pickTa(d.ta);
  else if (d.fav) toggleFav(+d.fav);
  else if (d.favfind) runSearch(DEX[d.favfind - 1]);
  else if (d.goalset != null) goalPick(d.goalset);
  else if (d.undo) { const f = undoFn; undoFn = null; $('#toast')?.classList.remove('on'); if (f) f(); }
  else if (d.go) go({ name: d.go });
  else if (d.album) go({ name: 'album', db: d.album.slice(0, 2), id: d.album.slice(3), page: 0 });
  else if (d.new) openPicker();
  else if (d.card) openCard(d.card.slice(0, 2), d.card.slice(3));
  else if (d.dex) openDex(+d.dex);
  else if (d.shop) openShop(+d.shop);
  else if (d.step) stepCard(+d.step);
  else if (d.find) { modal.classList.remove('on'); runSearch(d.find); }
  else if (d.pg) { view.page += +d.pg; turn = +d.pg; render(); }
  else if (d.pgto) { turn = +d.pgto - view.page; view.page = +d.pgto; render(); }
  else if (d.track) { const r = t.getBoundingClientRect(), p = Math.floor((ev.clientX - r.left) / r.width * +d.track); turn = p - view.page; view.page = p; render(); }
  else if (d.menu) { menuOpen = menuOpen === d.menu ? null : d.menu; typeOpen = false; render(); }
  else if (d.ssort) { searchSort = d.ssort; menuOpen = null; render(); }
  else if (d.close) modal.classList.remove('on');
  else if (d.lang) { pick.lang[cur.db] = d.lang; drawCard(); }
  else if (d.ver) { pick.ver = d.ver; drawCard(); }
  else if (d.pver) { if (cur) { cur.pver = d.pver; drawCard(); } }
  else if (d.stick) stick();
  else if (d.rm) {                                  // the bin: one tap removes it, so the note offers Undo (puts it back in its place)
    const i = +d.rm, [copy] = col.copies.splice(i, 1); save(); delete view.shop; render(); drawCard();
    toast(`${copy.name || 'Card'} removed`, { undo: async () => { col.copies.splice(Math.min(i, col.copies.length), 0, copy); await save(); await render(); if (modal.classList.contains('on') && cur) drawCard(); toast(`${copy.name || 'Card'} is back`); } });
  }
  else if (d.pdb) { picker.db = d.pdb; drawPicker(); }
  else if (d.add) addAlbum(picker.db, d.add);
  else if (d.ptab) { view.tab = d.ptab; render(); }
  else if (d.yview) { localStorage.yview = d.yview; drawParent(!view.loaded); }
  else if (d.ymode) { localStorage.ymode = d.ymode; drawParent(!view.loaded); }
  else if (d.yall) { if (!yearOpen.delete(d.yall)) yearOpen.add(d.yall); drawParent(!view.loaded); }
  else if (d.vmode) { localStorage.vmode = d.vmode; drawParent(!view.loaded); }
  else if (d.vsrc) { localStorage.vsrc = d.vsrc; drawParent(!view.loaded); }
  else if (d.vex != null) { localStorage.vex = d.vex; drawParent(!view.loaded); }
  else if (d.vrange) { localStorage.vrange = d.vrange; drawParent(!view.loaded); }
  else if (d.cflt) { csrc = d.cflt; drawParent(!view.loaded); }
  else if ('csrc' in d) {
    const c = col.copies[+d.csrc];
    if (c) {
      const s = copySrc(c);
      if (s === 'pull') { c.sealed = deckById(c.deck)?.name || 'Sealed deck'; }
      else if (s === 'sealed') { delete c.sealed; c.bought = true; }
      else { delete c.bought; delete c.order; delete c.paid; }
      save(); drawCard(); if (view.name === 'parent') drawParent(!view.loaded);
    }
  }
  else if (d.pkm) { pack.pmode = d.pkm; drawPack(); }
  else if (d.pklog) openPackLog();
  else if (d.pklogp) { pklogMode = d.pklogp; openPackLog(); }
  else if (d.pklogadd) addPackLog();
  else if (d.pklogdel) delPackLog(d.pklogdel);
  else if (d.gpick) { const p = col.pending[+d.gpick]; if (!give.pick.delete(p)) give.pick.add(p); drawParent(); }
  else if (d.galt) { const [i, id] = d.galt.split('|'), p = col.pending[+i], a = p.alt.find(x => x.id === id); Object.assign(p, { id: a.id, n: a.n, img: a.img }); delete p.sure; save(); drawParent(); }
  else if (d.garr) { const a = col.arrived = col.arrived || []; if (a.includes(d.garr)) a.splice(a.indexOf(d.garr), 1); else a.push(d.garr); save(); drawParent(); }
  else if (d.gall) { const l = col.pending.filter(p => p.order === d.gall && pmatch(p.name)), all = l.every(p => give.pick.has(p)); l.forEach(p => all ? give.pick.delete(p) : give.pick.add(p)); drawParent(); }
  else if (d.ggive) giveCards(d.ggive === 'one' ? pendingOf(cur.db, cur.card.id).slice(0, 1) : d.ggive === 'picked' ? [...give.pick] : col.pending.filter(p => p.order === d.ggive && pmatch(p.name)));
  else if (d.gopen) { give.open.add(d.gopen); drawParent(); }
  else if (d.gdots) { localStorage.pendDots = pendDots() ? '0' : '1'; drawParent(); }
  else if (d.export) exportCsv();
  else if (d.sset) openSetResults(d.sset.slice(0, 2), d.sset.slice(3));
  else if (d.setlist) { searchSort = 'dear'; openSetResults(d.setlist.slice(0, 2), d.setlist.slice(3)); }   // album's "€ Card list": dearest first
  else if (d.show) setShow(d.show);
  else if (d.sshow) { searchShow = d.sshow; render(); }
  else if (d.psort) setPriceSort(d.psort);
  else if (d.dexagain) { view.force = true; delete view.shop; render(); }
  else if (d.sort) { menuOpen = null; setSort(d.sort); }
  else if ('type' in d) setType(d.type);
  else if (d.typepop) { typeOpen = !typeOpen; menuOpen = null; render(); }
  else if (d.fold) setFold(d.fold);
  else if (d.settings) openSettings();
  else if (d.bg) { localStorage.bg = d.bg; applyBg(); openSettings(); }
  else if (d.qa) quickAdd(d.qa.slice(0, 2), d.qa.slice(3), d.qv, t);
  else if (d.pack) openPack(d.pack.slice(0, 2), d.pack.slice(3));
  else if (d.pkl) { pack.lang = d.pkl; drawPack(); }
  else if (d.pkv) { const x = packItems()[+d.pkv]; packEdit(x.i, x.n + (d.h ? 'h' : '')); }
  else if (d.pkx) packEdit(+d.pkx, null);
  else if (d.pkgo) addPack();
  else if (d.deck) go({ name: 'deck', id: d.deck });
  else if (d.newdeck) deckForm(null);
  else if (d.deckedit) deckForm(deckById(d.deckedit));
  else if ('decksave' in d) deckSave(d.decksave);
  else if (d.deckdel) deckDelete(d.deckdel);
  else if (d.deckadd) { deckAdd = d.deckadd; view = { name: 'search', q: '', results: [], sets: [] }; $('#q').value = ''; render(); $('#q').focus(); }
  else if (d.deckshop) go({ name: 'parent', tab: 'shop', album: `deck:${d.deckshop}` });
  else if (d.dq) addToDeck(d.dq.slice(0, 2), d.dq.slice(3));
  else if (d.dtake || d.dwant) deckTake(!!d.dtake);
  else if ('mv' in d) moveCopy(+d.mv, d.to || null);
  else if (d.wq) { addWant(deckById(d.wq), cur.card, +d.n); deckChanged(); }
  else if ('dest' in d) { pick.dest = d.dest; drawCard(); }
  else if (d.en) setEnergy(d.en, +d.n);
  else if (d.entype) { view.pickEnergy = true; render(); }
});
document.addEventListener('change', ev => {
  if (ev.target.id === 'shopAlbum') { view.album = ev.target.value; render(); }
  if (ev.target.id === 'goalSet') goalPick(ev.target.value);
  if (ev.target.id === 'goalMax') { localStorage.goal = ev.target.value; render(); }
  if (ev.target.classList.contains('mv')) moveCopy(+ev.target.dataset.i, ev.target.value); });
document.addEventListener('input', ev => {
  if (ev.target.id === 'pfind') { pfind = ev.target.value; drawParent(!view.loaded); }
  if (ev.target.id === 'afind') { view.find = ev.target.value; view.page = 0; render(); }
});
document.addEventListener('keydown', ev => {
  if (ev.metaKey && ev.key === 'k') { ev.preventDefault(); modal.classList.remove('on'); $('#q').focus(); $('#q').select(); return; }   // ⌘K: search from anywhere
  if (ev.key === 'Escape') modal.classList.remove('on');
  if (ev.key === 'Enter' && ev.target.id === 'deckName') return deckSave(modal.querySelector('[data-decksave]').dataset.decksave);
  if (modal.classList.contains('on') && modal.querySelector('.cnav') && ev.target.tagName !== 'INPUT' && ['ArrowRight', 'ArrowLeft'].includes(ev.key)) return stepCard(ev.key === 'ArrowRight' ? 1 : -1);
  if (modal.classList.contains('on') || ev.target.tagName === 'INPUT' || !['album', 'mine', 'dex'].includes(view.name)) return;
  if (ev.key === 'ArrowRight') { view.page++; turn = 1; render(); } else if (ev.key === 'ArrowLeft') { view.page--; turn = -1; render(); }
});

// Fetches the pictures of every pocket in his albums in the background, so the binders open without waiting.
async function warmPictures() {
  const urls = [];
  for (const a of shelfAlbums()) {
    try { (await getSet(a.db, a.id)).cards.forEach(c => c.img && urls.push(picSrc({ ...c, db: a.db }, copiesOf(a.db, c.id)[0]?.lang))); } catch { /* offline */ }
  }
  col.copies.forEach(c => c.img && urls.push(picSrc(c, c.lang)));
  api.warm([...new Set(urls)]);
}

// Copies saved without their Pokédex number: their details are looked up at start (from the Mac's cache), so the side
// column's "N of 400" is the same on every screen, not only once the Pokédex was opened.
async function loadDexInfo() {
  const todo = col.copies.filter(c => !c.dex?.length && !info[`${c.db}:${c.id}`]);
  if (!todo.length) return;
  await Promise.all([...new Set(todo.map(c => c.db))].map(db => loadInfo(db, [...new Set(todo.filter(c => c.db === db).map(c => c.id))])));
  render();
}
api.load().then(c => { if (c) col = c; col.decks = col.decks || []; render(); loadSetMeta(); loadDexInfo(); setTimeout(warmPictures, 3000); });
