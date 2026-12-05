// Renderer: the binder (My cards or one album, with side tabs), the card window, search, and the parent view.
/* global api */                                 // provided by preload.js
const FLAG = { en: '🇬🇧', it: '🇮🇹', es: '🇪🇸', pt: '🇵🇹', fr: '🇫🇷', de: '🇩🇪', ja: '🇯🇵' };
const LANGS = { en: ['en', 'it', 'es', 'pt', 'fr', 'de'], ja: ['ja'] };
const COLORS = ['#c0392b', '#7d3c98', '#1f7a6d', '#2f6fdd', '#b9770e', '#34495e', '#a93276', '#2e8b57'];
const DAY = 864e5;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const eur = x => x == null ? '–' : '€' + x.toFixed(2);
const app = $('#app'), modal = $('#modal');

// The collection: albums on the shelf, and one entry per physical card ("copy").
let col = { v: 1, albums: [], copies: [] };
let view = { name: 'mine' };
let tick = 0;                                    // drops renders that were overtaken by a newer one
const setCache = {}, seen = {}, prices = {};
const getSet = async (db, id) => setCache[`${db}:${id}`] || (setCache[`${db}:${id}`] = await api.set(db, id));   // written out in full: the old iPad's Safari can't read the short form
const save = () => api.save(col);
const copiesOf = (db, id) => col.copies.filter(c => c.db === db && c.id === id);
const colorOf = a => COLORS[[...(a.db + a.id)].reduce((s, ch) => s + ch.charCodeAt(0), 0) % COLORS.length];
const albumHave = a => new Set(col.copies.filter(c => c.db === a.db && c.set === a.id && c.main).map(c => c.id)).size;
// Albums in the side tabs: only those with at least one of his cards, plus the one open now
// (so a new album can be filled). Empty albums stay in the collection file, just hidden.
const shelfAlbums = () => col.albums.filter(a => col.copies.some(c => c.db === a.db && c.set === a.id) || (view.name === 'album' && view.db === a.db && view.id === a.id));
const mineCount = () => new Set(col.copies.map(c => `${c.db}:${c.id}`)).size;

// There is no shelf screen: "Albums" (header, logo, "← Albums" in search) goes back to the binder he was last in,
// on the same page; at the start, "My cards".
let lastAlbums = view;
function go(v) {
  if (['albums', 'shelf'].includes(v.name)) v = lastAlbums;
  if (['mine', 'album', 'dex'].includes(v.name)) lastAlbums = v;
  view = v; if (v.name !== 'search') $('#q').value = ''; window.scrollTo(0, 0); render(); }

// ---------- pictures ----------
// TCGdex pictures end in "/low.webp" or "/high.webp"; where TCGdex has none, pokemontcg.io's in ".png" / "_hires.png"
// and Pokellector's in ".thumb.png" / ".png". All go through "pic:", which keeps a copy on this Mac (main.js).
// The iPad site (ipad/ipad.js) sets window.PIC_URL instead: its pictures come straight from the web.
const onDisk = window.PIC_URL || (u => 'pic://c/x?u=' + encodeURIComponent(u));
const picUrl = (img, q = 'low') => onDisk(img.includes('pokemontcg.io') ? `${img}${q === 'high' ? '_hires' : ''}.png`
  : img.includes('pokellector.com') ? `${img}${q === 'high' ? '' : '.thumb'}.png` : `${img}/${q}.webp`);
const picSrc = (card, lang, q = 'low') => card.db === 'en' && lang && lang !== 'en' ? picUrl(card.img.replace('/en/', `/${lang}/`), q) : picUrl(card.img, q);
function pic(card, lang, q = 'low') {
  if (!card.img) return `<div class="noimg"><b>${esc(card.name)}</b><span>${esc(card.n || '')}</span></div>`;
  const en = picUrl(card.img, q), src = picSrc(card, lang, q);
  return `<img loading="lazy" src="${src}" ${src !== en ? `data-fb="${en}"` : ''} alt="${esc(card.name)}">`;
}
// A picture that fails to load falls back to the English one, then to a plain placeholder.
document.addEventListener('error', ev => {
  const t = ev.target; if (t.tagName === 'IMG' && t.closest('.setlist')) return t.remove();   // a missing set logo
  if (t.tagName !== 'IMG' || !t.closest('.cd, .big, td')) return;
  if (t.dataset.fb) { t.src = t.dataset.fb; delete t.dataset.fb; }
  else t.outerHTML = `<div class="noimg"><b>${esc(t.alt)}</b></div>`;
}, true);

function pocket(card, copies, label, opts = {}) {
  seen[`${card.db}:${card.id}`] = card;
  const have = copies.length > 0, langs = [...new Set(copies.map(c => c.lang))];
  const bd = have ? `<div class="bd">${langs.map(l => `<span>${FLAG[l] || l}</span>`).join('')}${copies.some(c => c.ver !== 'normal') ? '<span>✨</span>' : ''}${copies.length > 1 ? `<span class="x">×${copies.length}</span>` : ''}</div>` : '';
  const attrs = opts.attrs || `data-card="${esc(card.db)}:${esc(card.id)}"`;
  const ghost = !have && !opts.plain;              // search results are shown in colour even when not owned
  return `<button class="cd ${ghost ? 'miss' : 'have'}" ${attrs}><div class="pic">${pic(card, have ? copies[0].lang : null, opts.q)}${ghost ? `<span class="num">${esc(label)}</span>` : ''}${bd}${opts.own && have ? '<span class="own">✓</span>' : ''}</div>
    <div class="cap">${esc(opts.cap ?? `${label} ${card.name}`)}</div></button>`;
}

// ---------- binder (the only screen on the kid side: "My cards" or one album) ----------
// count: "4 of 196" or "38 cards"; ctrl: the show / sort buttons in the title bar; logo: the set's logo, before its name.
// The type filter sits above the side tabs.
// 4 pockets a row (12-pocket pages) when the window is wide enough for the cards to stay nearly as big as with 3
// (the numbers match --chrome and --aside in app.css).
function colsNow() {
  const ch = c => Math.min((innerHeight - 318) / 3, (innerWidth - 540 - c * 24) / (2 * c) * 1.37);
  return ch(4) >= ch(3) * 0.9 ? 4 : 3;
}
let resizeTimer;
addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => ['album', 'mine', 'dex'].includes(view.name) && render(), 150); });
function binderHtml({ title, slots, tabKey, count, ctrl = '', logo }) {
  const cols = colsNow(), per = cols * 3, spreads = Math.max(1, Math.ceil(slots.length / (2 * per)));
  view.page = Math.max(0, Math.min(spreads - 1, view.page || 0));
  const pg = k => `<div class="pg">${slots.slice((view.page * 2 + k) * per, (view.page * 2 + k + 1) * per).join('')}</div>`;
  const tab = (key, attrs, color, name, small) => `<button class="${key === tabKey ? 'on' : ''}" ${attrs} style="--c:${color}">${esc(name)}<small>${small}</small></button>`;
  const prev = `<button data-pg="-1" ${view.page === 0 ? 'disabled' : ''}>‹</button>`, next = `<button data-pg="1" ${view.page >= spreads - 1 ? 'disabled' : ''}>›</button>`;
  const pages = `Pages ${view.page * 2 + 1}–${view.page * 2 + 2} of ${spreads * 2}`;
  return `<div class="wrap" style="--cols:${cols}">
    <div class="tabs">${typeGrid()}${tab('mine', 'data-go="mine"', '#e58a1f', 'My cards', `${mineCount()} cards`)}
      ${DEX.length ? tab('dex', 'data-go="dex"', '#d8352a', 'Pokédex', `${Object.keys(dexCards()).length} of ${DEX.length}`) : ''}
      ${shelfAlbums().map(a => tab(`${a.db}:${a.id}`, `data-album="${esc(a.db)}:${esc(a.id)}"`, colorOf(a), a.name, `${albumHave(a)} of ${a.official}`)).join('')}
      <button class="new" data-new="1">＋ New album</button></div>
    <div class="col"><div class="top">${logo ? `<img class="logo" src="${logo}.png" alt="">` : ''}<h1>${esc(title)}</h1>
      <span class="cnt">${count}</span><span class="grow"></span>${ctrl}<span class="pages">${pages}</span></div>
      <div class="row"><div class="snav">${prev}</div><div class="binder">${pg(0)}<div class="rings"><i></i><i></i><i></i></div>${pg(1)}</div><div class="snav">${next}</div></div></div></div>`;
}

async function renderAlbum() {
  const t = ++tick, a = col.albums.find(x => x.db === view.db && x.id === view.id);
  let set; try { set = await getSet(view.db, view.id); } catch { return fail(); }
  if (t !== tick) return;
  // Which pockets show (all / his / missing, picked types) and their order; each card keeps its own number and ★ for secret cards.
  const all = set.cards.map((c, i) => ({ c: { ...c, db: view.db }, i, mine: copiesOf(view.db, c.id) }))
    .filter(x => show === 'all' || (show === 'mine') === (x.mine.length > 0));
  const { list, busy } = arrange(all, albumSort, t);
  seq = list.map(({ c }, slot) => ({ k: `${c.db}:${c.id}`, slot }));
  const slots = list.map(({ c, i, mine }) => pocket(c, mine, c.n, { cap: `${i >= set.official ? '★ ' : ''}${c.n} ${c.name}` }));
  app.innerHTML = binderHtml({ title: set.name, count: `${a ? albumHave(a) : 0} of ${set.official}`, slots, tabKey: `${view.db}:${view.id}`, logo: set.logo,
    ctrl: controls(SORT_NAMES, albumSort, true, busy) + (window.VIEWER ? '' : `<div class="chips"><button class="chip" data-setlist="${esc(view.db)}:${esc(view.id)}" title="Every card of this set with its price, dearest first">€ Card list</button></div>`) });
}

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
function typeGrid() {
  return `<div class="types">${Object.entries(TYPE_ICON).map(([k, [icon, c]]) => `<button class="${typeSel.has(k) ? 'on' : ''}" data-type="${k}" title="${k}" style="--t:${c}">${icon}</button>`).join('')}
    ${typeSel.size ? '<button class="clr" data-type="">✕ all types</button>' : ''}</div>`;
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
const SORT_NAMES = { num: 'No.', name: 'A–Z', type: 'Type', dex: 'Pokédex', rarity: 'Rarest', added: 'Newest' };
const MINE_SORTS = { added: 'Newest', name: 'A–Z', type: 'Type', dex: 'Pokédex', rarity: 'Rarest' };   // "My cards" has no set numbers
const SHOW_NAMES = { all: 'All', mine: '⭐ Mine', missing: '👻 Missing' };
// The buttons in the title bar: show (albums only) and sort.
function controls(sorts, cur, withShow, busy) {
  const chips = (attr, names, on) => Object.entries(names).map(([k, l]) => `<button class="chip ${k === on ? 'on' : ''}" data-${attr}="${k}">${l}</button>`).join('');
  return `${busy ? '<span class="busy">Looking up cards…</span>' : ''}<div class="chips">${withShow ? chips('show', SHOW_NAMES, show) + (Object.keys(sorts).length ? '<span class="sep"></span>' : '') : ''}${chips('sort', sorts, cur)}</div>`;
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
  const slots = list.map(({ c, mine }) => pocket(c, mine, c.n, { cap: c.name }));
  app.innerHTML = binderHtml({ title: 'My cards', slots, tabKey: 'mine', count: typeSel.size ? `${list.length} of ${keys.size} cards` : `${keys.size} cards`, ctrl: controls(MINE_SORTS, mineSort, false, busy) });
}

// ---------- Pokédex: every Pokémon (window.DEX, from scripts/build-pokedex.mjs), in Pokédex order ----------
// A Pokémon he has a card of shows his rarest card of it (×N for all his cards of it); a missing one its faded artwork.
const DEX = window.DEX || [];
const DEX_ART = n => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${n}.png`;
const dexOf = c => c.dex || (info[`${c.db}:${c.id}`] || {}).dex || [];
// His different cards of each Pokémon (by number), rarest first, then newest. A card with two Pokémon is under both.
function dexCards() {
  const by = {}, keys = new Set();
  for (const c of [...col.copies].reverse()) {
    const k = `${c.db}:${c.id}`; if (keys.has(k)) continue; keys.add(k);
    const x = { c, mine: copiesOf(c.db, c.id) };
    dexOf(c).forEach(n => { if (n >= 1 && n <= DEX.length) (by[n] = by[n] || []).push(x); });
  }
  const rank = x => rarityRank(x.c.rarity || inf(x)?.rarity);
  Object.values(by).forEach(l => l.sort((x, y) => rank(y) - rank(x) || lastAdded(y) - lastAdded(x)));
  return by;
}
const dexMiss = (n, name) => `<button class="cd miss dex" data-dex="${n}"><div class="pic"><img class="art" loading="lazy" src="${onDisk(DEX_ART(n))}" alt="${esc(name)}"><span class="num">#${n}</span></div><div class="cap">#${n} ${esc(name)}</div></button>`;
function renderDex() {
  const t = ++tick, by = dexCards();
  // Older cards saved without their Pokédex number, and every card when types are picked: details looked up once.
  const waiting = [...new Set(col.copies.filter(c => !info[`${c.db}:${c.id}`] && (!c.dex || typeSel.size)).map(c => `${c.db}:${c.id}`))];
  if (waiting.length) {
    const dbs = [...new Set(waiting.map(k => k.slice(0, 2)))];
    Promise.all(dbs.map(db => loadInfo(db, waiting.filter(k => k.startsWith(db + ':')).map(k => k.slice(3))))).then(() => { if (t === tick) render(); });
  }
  const slots = [];
  seq = [];                                         // the card window's arrows step through each of his cards, Pokémon by Pokémon
  DEX.forEach((name, i) => {
    const n = i + 1, l = (by[n] || []).filter(x => typeOk(inf(x)));
    if (typeSel.size && !l.length) return;          // a missing Pokémon has no card yet, so no card type: picked types show only his
    if ((show === 'mine' && !l.length) || (show === 'missing' && l.length)) return;
    l.forEach(x => { const k = `${x.c.db}:${x.c.id}`; seen[k] = x.c; if (!seq.some(s => s.k === k)) seq.push({ k, slot: slots.length }); });
    slots.push(l.length ? pocket(l[0].c, [].concat(...l.map(x => x.mine)), '', { attrs: `data-dex="${n}"`, cap: `#${n} ${name}` }) : dexMiss(n, name));
  });
  app.innerHTML = binderHtml({ title: 'Pokédex', slots, tabKey: 'dex', count: `${Object.keys(by).length} of ${DEX.length}`, ctrl: controls({}, null, true, waiting.length > 0) });
}
// A Pokédex pocket clicked: one card opens the card window, several are listed first; a missing one searches
// for that Pokémon so a card can be added (the iPad, without search, shows its big artwork).
function openDex(n) {
  const l = dexCards()[n] || [], name = DEX[n - 1];
  if (l.length === 1) return openCard(l[0].c.db, l[0].c.id);
  if (!l.length && !window.VIEWER) return runSearch(name);
  const setOf = c => (col.albums.find(a => a.db === c.db && a.id === c.set) || {}).name || (info[`${c.db}:${c.id}`] || {}).setName || '';
  modal.innerHTML = !l.length
    ? `<div class="win only"><button class="close" data-close="1">✕</button><div class="big"><img class="art" src="${onDisk(DEX_ART(n))}" alt="${esc(name)}"></div></div>`
    : `<div class="win list"><button class="close" data-close="1">✕</button><div><h3>#${n} ${esc(name)}</h3><div class="meta">${l.length} different cards</div>
      <div class="grid">${l.map(x => pocket(x.c, x.mine, x.c.n, { cap: `${x.c.n} · ${setOf(x.c)}` })).join('')}</div></div></div>`;
  modal.classList.add('on');
}

const fail = () => { app.innerHTML = `<p class="hint">Couldn't reach the card database. Check the internet connection and try again.</p>`; };

// ---------- search ----------
let searchTimer;
$('#q').addEventListener('input', ev => {
  clearTimeout(searchTimer); const q = ev.target.value.trim();
  // Too short to search: back to the binder, but keep what is typed (go() empties the box), so typing over a selection works.
  if (q.length < 2) { if (view.name === 'search') { const typed = ev.target.value; go({ name: 'shelf' }); ev.target.value = typed; } return; }
  searchTimer = setTimeout(() => runSearch(q), 350);
});
// Sets whose name or code matches, international first; "mcdonalds" finds "McDonald's".
const plain = s => s.toLowerCase().replace(/['’.&-]/g, '');
async function findSets(q) {
  const all = await Promise.all(['en', 'ja'].map(db => api.sets(db).then(l => l.map(s => ({ ...s, db }))).catch(() => [])));
  return all.flat().filter(s => plain(`${s.name} ${s.id}`).includes(plain(q))).slice(0, 24);
}
async function runSearch(q) {
  searchShow = 'all';
  view = { name: 'search', q, results: null, sets: [] }; window.scrollTo(0, 0); render();
  if ($('#q').value.trim() !== q) $('#q').value = q;   // only when it came from a button: rewriting it while typing ate a typed space
  const [r, sets] = await Promise.all([api.search(q).catch(() => []), findSets(q)]);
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
const priceTag = c => {
  const p = prices[`${c.db}:${c.id}`]; if (!p) return '…';
  return [p.p != null && eur(p.p), p.rev && p.ph != null && `✨ ${eur(p.ph)}`].filter(Boolean).join(' · ') || 'no price';
};
async function loadResultPrices() {
  if (window.VIEWER) return;                        // the iPad shows no prices
  const v = view, todo = v.results.filter(c => !prices[`${c.db}:${c.id}`]);
  for (let k = 0; k < todo.length && view === v; k += 24) {
    const chunk = todo.slice(k, k + 24);
    try { await loadPrices(chunk[0].db, chunk.map(c => c.id)); } catch { /* offline: leave "…" */ }
    chunk.forEach(c => { const k = `${c.db}:${c.id}`; prices[k] = prices[k] || { p: null, ph: null }; });
    if (view !== v) return;
    document.querySelectorAll('[data-pr]').forEach(el => { const c = v.results.find(x => `${x.db}:${x.id}` === el.dataset.pr); if (c) el.textContent = priceTag(c); });
  }
  if (view === v && ['dear', 'cheap'].includes(searchSort)) render();   // re-sort now that all prices are in
}

// Sorting search results. Sets come newest first from the card database, so "rank" is the set's age order.
let searchSort = 'new';
// All / ⭐ Mine / 👻 Missing in the search: back to All with each new search, so a search never opens empty.
let searchShow = 'all';
const ownsResult = c => copiesOf(c.db, c.id).length > 0;
const SHOW_RESULT = { all: () => true, mine: ownsResult, miss: c => !ownsResult(c) };
const priceOfResult = c => { const p = prices[`${c.db}:${c.id}`]; return p ? p.p ?? p.ph ?? null : null; };
const SORT_BY = {
  new: (a, b) => a.rank - b.rank || a.i - b.i, old: (a, b) => b.rank - a.rank || a.i - b.i, num: (a, b) => a.i - b.i,
  dear: (a, b) => (priceOfResult(b) ?? -1) - (priceOfResult(a) ?? -1) || a.i - b.i,
  cheap: (a, b) => (priceOfResult(a) ?? 1e9) - (priceOfResult(b) ?? 1e9) || a.i - b.i,
};

function renderSearch() {
  const r = view.results, sets = view.sets || [], inSet = view.set;
  const bySet = inSet ? { num: 'Card number' } : { new: 'Newest sets first', old: 'Oldest sets first' };
  const opts = window.VIEWER ? bySet : { ...bySet, dear: 'Price: high to low', cheap: 'Price: low to high' };   // the iPad has no prices
  const sort = opts[searchSort] ? searchSort : Object.keys(opts)[0];
  const showBtns = `<div class="chips">${[['all', 'All'], ['mine', '⭐ Mine'], ['miss', '👻 Missing']].map(([k, l]) => `<button class="chip ${searchShow === k ? 'on' : ''}" data-sshow="${k}">${l}</button>`).join('')}<span class="sep"></span></div>`;
  const sortSel = r?.length ? `${showBtns}<select id="sortBy">${Object.entries(opts).map(([k, l]) => `<option value="${k}" ${k === sort ? 'selected' : ''}>${l}</option>`).join('')}</select>` : '';
  const yours = r?.length ? ` · ${r.filter(ownsResult).length} yours` : '';
  const shown = r && [...r].filter(SHOW_RESULT[searchShow]).sort(SORT_BY[sort]);
  seq = (shown || []).map(c => ({ k: `${c.db}:${c.id}` }));
  const none = r?.length && !shown.length ? `<p class="hint">${searchShow === 'mine' ? 'None of these are yours yet.' : 'You have all of these!'}</p>` : '';
  if (inSet) {
    const key = `${esc(inSet.db)}:${esc(inSet.id)}`;
    app.innerHTML = `<div class="top">${view.q ? `<button class="back" data-find="${esc(view.q)}">← “${esc(view.q)}”</button>` : '<button class="back" data-go="shelf">← Albums</button>'}
      <h1>${esc(inSet.name || '…')}</h1><span class="cnt">${r ? r.length + ' cards' + yours : 'Loading…'}</span><span class="grow"></span>${sortSel}
      ${window.VIEWER ? '' : `<button class="back" data-pack="${key}">📦 Add by number</button><button class="back" data-album="${key}">Open binder</button>`}</div>
      <div class="sheet"><div class="grid">${shown ? shown.map(c => resultCard(c, `${c.n} ${c.name}`)).join('') + none : ''}</div></div>`;
    return;
  }
  const setBtn = s => `<button data-sset="${esc(s.db)}:${esc(s.id)}"><span class="lg">${s.logo ? `<img src="${s.logo}.png">` : s.symbol ? `<img src="${s.symbol}.png">` : s.db === 'ja' ? FLAG.ja : ''}</span><span>${esc(s.name)}<small>${s.db === 'ja' ? FLAG.ja + ' ' + esc(s.id) + ' · ' : ''}${s.official || s.total} cards</small></span></button>`;
  const count = r ? [sets.length && `${sets.length} set${sets.length > 1 ? 's' : ''}`, `${r.length} cards`].filter(Boolean).join(' · ') + yours : 'Searching…';
  app.innerHTML = `<div class="top"><button class="back" data-go="shelf">← Albums</button><h1>“${esc(view.q)}”</h1><span class="cnt">${count}</span><span class="grow"></span>${sortSel}</div>
    ${sets.length ? `<div class="setlist">${sets.map(setBtn).join('')}</div>` : ''}
    ${r && !r.length && sets.length ? '' : `<div class="sheet"><div class="grid">${shown ? (shown.map(c => resultCard(c, `${c.n} · ${c.setName}`)).join('') + none || '<p class="hint">No cards or sets found. Japanese cards are found by their set.</p>') : ''}</div></div>`}`;
}
// One search result: the card, its price (normal · ✨ holo) and the quick-add buttons.
// The iPad: small pictures (an old iPad, up to 200 results) and no price or add buttons.
const resultCard = (c, cap) => `<div class="res ${ownsResult(c) ? 'owned' : ''}">${pocket(c, copiesOf(c.db, c.id), c.n, { plain: true, own: true, q: window.VIEWER ? 'low' : 'high', cap })}
  ${window.VIEWER ? '</div>' : `<div class="qa"><span class="pr" data-pr="${esc(c.db)}:${esc(c.id)}">${priceTag(c)}</span>
    <button data-qa="${esc(c.db)}:${esc(c.id)}" data-qv="normal" title="Add a copy">＋</button><button data-qa="${esc(c.db)}:${esc(c.id)}" data-qv="reverse" title="Add a holo copy">✨</button></div></div>`}`;

// ---------- the card window ----------
let cur = null;
const pick = { lang: { en: 'en', ja: 'ja' }, ver: 'normal' };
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
  return `<button class="cnav l" data-step="-1" ${i > 0 ? '' : 'disabled'}>‹</button><button class="cnav r" data-step="1" ${i < seq.length - 1 ? '' : 'disabled'}>›</button>`;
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
  cur = { db, card: { ...brief, db }, detail: null }; pick.ver = 'normal'; drawCard();
  // Details with the price, which is fetched again when older than a day (offline: the last one known).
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
document.addEventListener('mouseover', ev => {
  const t = ev.target.closest?.('[data-card]'), c = t && seen[t.dataset.card];
  if (c?.img) loadSharp({ ...c, db: t.dataset.card.slice(0, 2) }, bigLang(t.dataset.card.slice(0, 2), c.id));
});
function drawCard() {
  const { db, card, detail } = cur, mine = col.copies.map((c, i) => ({ c, i })).filter(x => x.c.db === db && x.c.id === card.id);
  const vers = [['normal', 'Normal'], ...(!detail || detail.rev ? [['reverse', '✨ Shiny (reverse holo)']] : [])];
  if (!vers.some(v => v[0] === pick.ver)) pick.ver = 'normal';
  const setName = detail?.setName || card.setName || '';
  if (window.VIEWER) {                             // iPad: just the big picture
    modal.innerHTML = `${cardNav()}<div class="win only"><button class="close" data-close="1">✕</button><div class="big">${bigPic(card, mine[0]?.c.lang || pick.lang[db])}</div></div>`;
    return modal.classList.add('on');
  }
  modal.innerHTML = `${cardNav()}<div class="win"><button class="close" data-close="1">✕</button>
    <div class="big">${bigPic(card, mine[0]?.c.lang || pick.lang[db])}</div>
    <div style="flex:1"><h3>${esc(card.name)}</h3>
      <div class="meta">${esc(setName)}${setName ? ' · ' : ''}No. ${esc(card.n)}${detail?.rarity ? ' · ' + esc(detail.rarity) : ''}</div>
      <div class="price">${priceTag({ db, id: card.id })}</div>
      ${mine.length ? `<div class="q">In the binder (${mine.length})</div>` + mine.map(({ c, i }) => `<div class="copy">${FLAG[c.lang] || c.lang} ${c.ver === 'normal' ? 'Normal' : '✨ Shiny'}<span class="sp"></span><button data-rm="${i}">remove</button></div>`).join('') : ''}
      <div class="q">${mine.length ? 'Got another one?' : 'Which one do you have?'}</div>
      <div class="pick">${LANGS[db].map(l => `<button class="${l === pick.lang[db] ? 'on' : ''}" data-lang="${l}">${FLAG[l]}</button>`).join('')}</div>
      <div class="pick v" style="margin-top:6px">${vers.map(([v, l]) => `<button class="${v === pick.ver ? 'on' : ''}" data-ver="${v}">${l}</button>`).join('')}</div>
      <button class="go" data-stick="1">${mine.length ? '＋ Add another copy' : '⭐ Put it in the binder'}</button>
    </div></div>`;
  modal.classList.add('on');
}
// Adds one physical card to the collection (and its set to the shelf if it isn't there yet).
async function addCopy(db, id, lang, ver, detail, later) {   // later: the caller saves once at the end
  const d = detail || await api.card(db, id), set = await getSet(db, d.set);
  const idx = set.cards.findIndex(c => c.id === id);
  if (!col.albums.some(a => a.db === db && a.id === set.id)) col.albums.push({ db, id: set.id, name: set.name, logo: set.logo, official: set.official });
  col.copies.push({ db, id, set: set.id, n: d.n, name: d.name, img: d.img, dex: d.dex, rarity: d.rarity, main: idx > -1 && idx < set.official, lang, ver, at: Date.now() });
  if (!later) await save();
  return d;
}
const noNet = () => alert("Couldn't reach the card database, so the card was not added. Check the internet connection.");
async function stick() {
  try { await addCopy(cur.db, cur.card.id, pick.lang[cur.db], pick.ver, cur.detail); } catch { return noNet(); }
  delete view.shop; await render(); drawCard();   // the shopping list is worked out again without that card
}
// The "+ Add" / "+ ✨ Holo" buttons under a search result: an English copy, without opening the card window.
async function quickAdd(db, id, ver, btn) {   // international cards as English, Japanese as Japanese
  btn.disabled = true;
  let d; try { d = await addCopy(db, id, db === 'ja' ? 'ja' : 'en', ver); } catch { btn.disabled = false; return noNet(); }
  await render();
  toast(`${ver === 'normal' ? 'Added' : '✨ Added holo'}: ${d.name}`);
}

// "📦 Add by number" (on a set picked in the search): type the numbers printed on the cards, add them all at once.
// The typed text is the only state: clicking ✨ Holo or ✕ under a card rewrites it (150 ↔ 150h).
let pack = null;   // { db, set, text, lang, busy }
async function openPack(db, id) {
  let set; try { set = await getSet(db, id); } catch { return noNet(); }
  pack = { db, set, text: '', lang: pick.lang[db] };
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
function packParts() {
  const items = packItems(), ok = items.filter(x => x.card), fresh = ok.filter(x => !x.had).length;
  const tiles = items.map(x => x.card
    ? `<div class="t ${x.holo ? 'holo' : ''}">${pic({ ...x.card, db: pack.db }, pack.lang)}<span class="tag ${x.had ? 'dup' : 'new'}">${x.had ? 'has it' : 'NEW'}</span>
        <button class="x" data-pkx="${x.i}">✕</button><div class="nm">${esc(x.card.n)} · ${esc(x.card.name)}</div>
        <div class="vs"><button class="${x.holo ? '' : 'on'}" data-pkv="${x.i}">Normal</button><button class="${x.holo ? 'on' : ''}" data-pkv="${x.i}" data-h="1">✨ Holo</button></div></div>`
    : `<div class="t bad"><div class="noimg"><b>?</b>No. ${esc(x.n)}<br>isn't in this set</div><button class="x" data-pkx="${x.i}">✕</button></div>`).join('');
  const foot = ok.length ? `<button class="go" data-pkgo="1">⭐ Put ${ok.length} card${ok.length > 1 ? 's' : ''} in the binder</button><span>${fresh} new · ${ok.length - fresh} already in the binder</span>` : '';
  return { tiles, foot };
}
function drawPack() {
  const { set, db } = pack, { tiles, foot } = packParts();
  modal.innerHTML = `<div class="win pack"><button class="close" data-close="1">✕</button>
    <div class="hd">${set.logo ? `<img src="${set.logo}.png" alt="">` : ''}<div><h3>📦 Add by number</h3><small>${esc(set.name)} · ${set.official} cards</small></div></div>
    <div class="row"><span class="lbl">Language</span><div class="pick">${LANGS[db].map(l => `<button class="${l === pack.lang ? 'on' : ''}" data-pkl="${l}">${FLAG[l]}</button>`).join('')}</div></div>
    <div class="row"><span class="lbl">Numbers</span><input id="pkq" value="${esc(pack.text)}" placeholder="e.g. 4 25 63 150h" autocomplete="off" spellcheck="false"></div>
    <div class="hint">The number at the bottom of each card, with spaces between. Add <b>h</b> for a holo (150h), or click ✨ Holo under the card.</div>
    <div class="tiles">${tiles}</div><div class="foot">${foot}</div></div>`;
  modal.classList.add('on');
  const inp = $('#pkq'); inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length);
  inp.addEventListener('input', () => {
    pack.text = inp.value; const p = packParts();
    modal.querySelector('.pack .tiles').innerHTML = p.tiles; modal.querySelector('.pack .foot').innerHTML = p.foot;
  });
  inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') addPack(); });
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
  if (done) await save();
  delete view.shop; await render();
  pack.text = done < ok.length ? ok.slice(done).map(x => x.tok).join(' ') : '';
  drawPack();
  if (done < ok.length) return alert(`Only ${done} of ${ok.length} cards were added: couldn't reach the card database. The others are still in the box; try again when the internet is back.`);
  toast(`⭐ ${done} card${done > 1 ? 's' : ''} added`);
}

let toastTimer;
function toast(text) {
  let el = $('#toast'); if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.append(el); }
  el.textContent = text; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 1800);
}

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
  const t = ++tick; view.tab = view.tab || 'coll'; seq = [];   // no arrows in the card window from Prices
  if (!view.loaded) {
    drawParent(true);
    for (const db of ['en', 'ja']) { const ids = [...new Set(col.copies.filter(c => c.db === db).map(c => c.id))]; if (ids.length) await loadPrices(db, ids); }
    if (t !== tick) return; view.loaded = true;
  }
  if (view.tab === 'shop' && col.albums.length) {
    view.album = view.album || `${col.albums[0].db}:${col.albums[0].id}`;
    if (view.shop?.key !== view.album) {
      const [db, id] = [view.album.slice(0, 2), view.album.slice(3)];
      view.shop = { key: view.album, rows: null }; drawParent();
      try {
        const set = await getSet(db, id), miss = set.cards.slice(0, set.official).filter(c => !copiesOf(db, c.id).length);
        await loadPrices(db, miss.map(c => c.id));
        if (t !== tick) return;
        view.shop.rows = miss.map(c => ({ ...c, db, p: prices[`${db}:${c.id}`]?.p ?? null, ph: prices[`${db}:${c.id}`]?.rev ? prices[`${db}:${c.id}`].ph : null, rarity: prices[`${db}:${c.id}`]?.rarity })).sort((a, b) => (a.p ?? 1e9) - (b.p ?? 1e9));
        view.shop.official = set.official;
      } catch { view.shop.rows = []; view.shop.err = true; }
    }
  }
  if (t === tick) drawParent();
}

function collectionRows() {
  const g = {};
  col.copies.forEach(c => { const k = [c.db, c.id, c.lang, c.ver].join('|'), r = g[k] = g[k] || { c, n: 0, at: 0 }; r.n++; r.at = Math.max(r.at, c.at || 0); });
  const album = c => col.albums.find(a => a.db === c.db && a.id === c.set)?.name || c.set;
  return Object.values(g).map(({ c, n, at }) => ({ c, n, at: at || null, album: album(c), each: priceOf(c), tot: (priceOf(c) || 0) * n })).sort((a, b) => b.tot - a.tot);
}
// When a card was added (the newest copy of it), e.g. "5 Dec 14:32"; the year only when it isn't this year.
const addedOn = t => !t ? '' : new Date(t).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  ...(new Date(t).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).replace(',', '');
const verName = v => v === 'normal' ? 'Normal' : '✨ Reverse holo';

// Prices tables: click a header to sort by it, again to flip (d: 1 low to high / A–Z, -1 the other way).
// One sort per tab, kept in localStorage. Columns: key, header, value, 'r' for number columns (right-aligned, high first).
const PCOLS = {
  coll: [['name', 'Card', r => r.c.name], ['album', 'Album', r => r.album], ['no', 'No.', r => r.c.n], ['rarity', 'Rarity', r => r.c.rarity],
    ['lang', 'Lang', r => r.c.lang], ['ver', 'Version', r => r.c.ver], ['at', 'Added', r => r.at, 'r'], ['copies', 'Copies', r => r.n, 'r'], ['each', 'Each', r => r.each, 'r'], ['tot', 'Total', r => r.tot, 'r']],
  shop: [['name', 'Card', c => c.name], ['no', 'No.', c => c.n], ['rarity', 'Rarity', c => c.rarity], ['p', 'Price', c => c.p, 'r'], ['ph', '✨ Holo', c => c.ph, 'r']],
};
let psort = { coll: { k: 'tot', d: -1 }, shop: { k: 'p', d: 1 } };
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
  const tab = view.tab, now = psort[tab], num = PCOLS[tab].find(x => x[0] === k)?.[3];
  psort[tab] = now.k === k ? { k, d: -now.d } : { k, d: num ? -1 : 1 };
  localStorage.psort = JSON.stringify(psort); drawParent(!view.loaded);
}

// A table row that opens the card window, like a search result.
const cardRow = c => { seen[`${c.db}:${c.id}`] = { db: c.db, id: c.id, n: c.n, name: c.name, img: c.img }; return `data-card="${esc(c.db)}:${esc(c.id)}"`; };

// The name filter above the Prices tables (both tabs); kept while the app runs, the box shows it.
let pfind = '';
const pmatch = name => !pfind.trim() || plain(name || '').includes(plain(pfind.trim()));
const noMatch = () => `<div class="empty">No card called “${esc(pfind.trim())}” here.</div>`;
function drawParent(loading) {
  const rows = collectionRows(), total = rows.reduce((s, r) => s + r.tot, 0), top = rows[0];
  const typing = document.activeElement?.id === 'pfind', at = typing && document.activeElement.selectionStart;   // keep typing in the box across redraws
  let body;
  if (!col.copies.length) body = `<div class="empty">No cards yet. Add some from the Albums side.</div>`;
  else if (view.tab === 'coll' && !rows.some(r => pmatch(r.c.name))) body = noMatch();
  else if (view.tab === 'coll') body = `<table>${priceHead('coll')}
    ${sortPriceRows('coll', rows.filter(r => pmatch(r.c.name))).map(r => `<tr ${cardRow(r.c)}><td>${pic(r.c, r.c.lang)}</td><td><b>${esc(r.c.name)}</b></td><td>${esc(r.album)}</td><td>${esc(r.c.n)}</td><td>${esc(r.c.rarity || '')}</td><td>${FLAG[r.c.lang] || r.c.lang}</td><td>${verName(r.c.ver)}</td>
      <td class="r muted">${addedOn(r.at)}</td><td class="r">${r.n}</td><td class="r">${loading ? '…' : eur(r.each)}</td><td class="r"><b>${loading ? '…' : eur(r.tot)}</b></td></tr>`).join('')}</table>`;
  else {
    const s = view.shop;
    if (!s?.rows) body = `<div class="empty">Getting prices for the missing cards…</div>`;
    else if (s.err) body = `<div class="empty">Couldn't reach the card database.</div>`;
    else {
      const sum = a => a.reduce((x, c) => x + (c.p || 0), 0), cheap = s.rows.filter(c => c.p != null && c.p < .5), mid = s.rows.filter(c => c.p >= .5 && c.p < 3), dear = s.rows.filter(c => c.p >= 3);
      let run = 0;
      body = `<div class="callout"><b>${s.rows.length} of ${s.official} still missing</b> · ${eur(sum(s.rows))} for all of them.<br>
        ${cheap.length} cards under €0.50 each: <b>${eur(sum(cheap))}</b> · ${mid.length} cards from €0.50 to €3: <b>${eur(sum(mid))}</b> · ${dear.length} cards over €3: <b>${eur(sum(dear))}</b><br>
        <span class="muted">Cardmarket trend prices, without postage; totals and order use the normal version. Sorted by price (cheapest first), the running total shows how far a budget goes.</span></div>
        ${s.rows.some(c => pmatch(c.name)) ? '' : noMatch()}<table>${priceHead('shop', '<th class="r">Running total</th>')}
        ${sortPriceRows('shop', s.rows.filter(c => pmatch(c.name))).map(c => { run += c.p || 0; return `<tr ${cardRow(c)}><td>${pic(c)}</td><td><b>${esc(c.name)}</b></td><td>${esc(c.n)}</td><td>${esc(c.rarity || '')}</td><td class="r">${eur(c.p)}</td><td class="r">${c.ph == null ? '' : eur(c.ph)}</td><td class="r muted">${eur(run)}</td></tr>`; }).join('')}</table>`;
    }
  }
  app.innerHTML = `<div class="parentv"><h2>Collection overview <span>${loading ? 'Updating prices…' : 'Cardmarket trend prices, refreshed daily'}</span><button data-export="1">Export to spreadsheet</button></h2>
    <div class="tiles"><div class="tile"><b>${col.copies.length}</b><span>cards in total</span></div><div class="tile"><b>${new Set(col.copies.map(c => c.db + c.id)).size}</b><span>different cards</span></div>
      <div class="tile"><b>${loading ? '…' : eur(total)}</b><span>estimated value</span></div><div class="tile"><b>${loading || !top ? '…' : eur(top.each)}</b><span>most valuable${top && !loading ? ': ' + esc(top.c.name) + ' ' + (FLAG[top.c.lang] || '') : ''}</span></div></div>
    <div class="ptabs"><button class="${view.tab === 'coll' ? 'on' : ''}" data-ptab="coll">Collection</button><button class="${view.tab === 'shop' ? 'on' : ''}" data-ptab="shop">Shopping list</button>
      ${view.tab === 'shop' && col.albums.length ? `<select id="shopAlbum">${col.albums.map(a => `<option value="${esc(a.db)}:${esc(a.id)}" ${view.album === `${a.db}:${a.id}` ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>` : ''}
      <input type="search" id="pfind" placeholder="Filter by name…" value="${esc(pfind)}"></div>${body}</div>`;
  if (typing) { const f = $('#pfind'); f.focus(); f.setSelectionRange(at, at); }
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
  return n === 'album' ? renderAlbum() : n === 'dex' ? renderDex() : n === 'mine' ? renderMine() : n === 'search' ? renderSearch() : n === 'parent' ? renderParent() : renderMine();
}
document.addEventListener('click', ev => {
  const t = ev.target.closest('[data-go],[data-album],[data-new],[data-card],[data-find],[data-pg],[data-close],[data-lang],[data-ver],[data-stick],[data-rm],[data-pdb],[data-add],[data-ptab],[data-export],[data-settings],[data-bg],[data-qa],[data-sset],[data-show],[data-sort],[data-type],[data-sshow],[data-psort],[data-pack],[data-pkl],[data-pkv],[data-pkx],[data-pkgo],[data-setlist],[data-dex],[data-step]');
  if (!t) { if (ev.target === modal) modal.classList.remove('on'); return; }
  const d = t.dataset;
  if (d.go) go({ name: d.go });
  else if (d.album) go({ name: 'album', db: d.album.slice(0, 2), id: d.album.slice(3), page: 0 });
  else if (d.new) openPicker();
  else if (d.card) openCard(d.card.slice(0, 2), d.card.slice(3));
  else if (d.dex) openDex(+d.dex);
  else if (d.step) stepCard(+d.step);
  else if (d.find) runSearch(d.find);
  else if (d.pg) { view.page += +d.pg; render(); }
  else if (d.close) modal.classList.remove('on');
  else if (d.lang) { pick.lang[cur.db] = d.lang; drawCard(); }
  else if (d.ver) { pick.ver = d.ver; drawCard(); }
  else if (d.stick) stick();
  else if (d.rm) { col.copies.splice(+d.rm, 1); save(); delete view.shop; render(); drawCard(); }
  else if (d.pdb) { picker.db = d.pdb; drawPicker(); }
  else if (d.add) addAlbum(picker.db, d.add);
  else if (d.ptab) { view.tab = d.ptab; render(); }
  else if (d.export) exportCsv();
  else if (d.sset) openSetResults(d.sset.slice(0, 2), d.sset.slice(3));
  else if (d.setlist) { searchSort = 'dear'; openSetResults(d.setlist.slice(0, 2), d.setlist.slice(3)); }   // album's "€ Card list": dearest first
  else if (d.show) setShow(d.show);
  else if (d.sshow) { searchShow = d.sshow; render(); }
  else if (d.psort) setPriceSort(d.psort);
  else if (d.sort) setSort(d.sort);
  else if ('type' in d) setType(d.type);
  else if (d.settings) openSettings();
  else if (d.bg) { localStorage.bg = d.bg; applyBg(); openSettings(); }
  else if (d.qa) quickAdd(d.qa.slice(0, 2), d.qa.slice(3), d.qv, t);
  else if (d.pack) openPack(d.pack.slice(0, 2), d.pack.slice(3));
  else if (d.pkl) { pack.lang = d.pkl; drawPack(); }
  else if (d.pkv) { const x = packItems()[+d.pkv]; packEdit(x.i, x.n + (d.h ? 'h' : '')); }
  else if (d.pkx) packEdit(+d.pkx, null);
  else if (d.pkgo) addPack();
});
document.addEventListener('change', ev => {
  if (ev.target.id === 'shopAlbum') { view.album = ev.target.value; render(); }
  if (ev.target.id === 'sortBy') { searchSort = ev.target.value; render(); }});
document.addEventListener('input', ev => { if (ev.target.id === 'pfind') { pfind = ev.target.value; drawParent(!view.loaded); } });
document.addEventListener('keydown', ev => {
  if (ev.key === 'Escape') modal.classList.remove('on');
  if (modal.classList.contains('on') && modal.querySelector('.cnav') && ev.target.tagName !== 'INPUT' && ['ArrowRight', 'ArrowLeft'].includes(ev.key)) return stepCard(ev.key === 'ArrowRight' ? 1 : -1);
  if (modal.classList.contains('on') || ev.target.tagName === 'INPUT' || !['album', 'mine', 'dex'].includes(view.name)) return;
  if (ev.key === 'ArrowRight') { view.page++; render(); } else if (ev.key === 'ArrowLeft') { view.page--; render(); }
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

api.load().then(c => { if (c) col = c; render(); setTimeout(warmPictures, 3000); });
