// iPad viewer: the same screens as the Mac app (app.js), read-only, from a copy of the collection that
// scripts/build-ipad.mjs writes into data.js (window.ALBUM_DATA). Loaded before app.js, in place of preload.js.
// Keep it old-Safari safe, like app.js: no logical assignment (a = a || b written out), no .at() (the iPad's iOS is old).
window.VIEWER = true;
document.documentElement.classList.add('viewer');

// TCGdex pictures as .jpg: older iPads can't show .webp. Other sources are .png already.
window.PIC_URL = function (u) { return u.replace(/\/(low|high)\.webp$/, '/$1.jpg'); };

// Search (2026-12-02) asks TCGdex straight from the iPad, like main.js does on the Mac (sets(), set(), search()),
// without prices; set lists are kept until the page is reloaded.
(function () {
  var D = window.ALBUM_DATA || { collection: null, sets: {}, cards: {} };
  window.PEND = D.pend || {};
  window.GOAL_P = (D.goal || {}).p || {};            // "🎯 Goal": prices of the missing Pokémon's cards, from the Mac's cache                        // cards already bought (To give): "en:id" -> its Pokémon, for the shop sheet
  var API = 'https://api.tcgdex.net/v2', EXTRA = window.EXTRA_PICS || {};   // pictures.js: app/pictures.json
  var LOGOS = window.EXTRA_LOGOS || {};                                       // pictures.js: app/logos.json
  var logoOf = function (db, s) { return (db === 'en' && LOGOS[s.id]) || s.logo || null; };   // logos.json wins: TCGdex's is sometimes dead
  var none = function () { return Promise.reject(new Error('not on the iPad')); };
  var get = function (url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status + ' ' + url); return r.json(); }); };
  var withImg = function (db, c) { var x = EXTRA[db + ':' + c.id]; return x ? Object.assign({}, c, { img: x }) : c; };
  var setLists = {};
  function setYears() {                              // like main.js: the sets list has no dates, GraphQL has them all
    return fetch(API + '/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: '{ sets { id releaseDate } }' }) })
      .then(function (r) { return r.json(); })
      .then(function (j) { var y = {}; j.data.sets.forEach(function (s) { if (s.releaseDate) y[s.id] = s.releaseDate.slice(0, 10); }); return y; })
      .catch(function () { return {}; });
  }
  function sets(db) {                                // newest first, without TCG Pocket (the mobile game)
    if (!setLists[db]) {
      setLists[db] = Promise.all([get(API + '/' + db + '/sets'), db === 'en' ? get(API + '/en/series/tcgp').then(function (s) { return s.sets.map(function (x) { return x.id; }); }) : [], db === 'en' ? setYears() : {}])
        .then(function (r) {
          return r[0].filter(function (s) { return r[1].indexOf(s.id) < 0; })
            .map(function (s) { return { id: s.id, name: s.name, logo: logoOf(db, s), symbol: s.symbol || null, total: s.cardCount.total, official: s.cardCount.official, year: r[2][s.id] ? +r[2][s.id].slice(0, 4) : null, date: r[2][s.id] || null }; }).reverse();
        })
        .catch(function (e) { delete setLists[db]; throw e; });
    }
    return setLists[db];
  }
  window.api = {
    load: function () { return Promise.resolve(D.collection); },
    save: function () { return Promise.resolve(); },               // a viewer: nothing is ever changed here
    set: function (db, id) {
      var s = D.sets[db + ':' + id]; if (s) return Promise.resolve(s);
      return get(API + '/' + db + '/sets/' + encodeURIComponent(id)).then(function (d) {
        var cards = d.cards.map(function (c) { return withImg(db, { id: c.id, n: c.localId, name: c.name, img: c.image || null }); });
        return { id: d.id, name: d.name, logo: logoOf(db, d), official: Math.min(d.cardCount.official || cards.length, cards.length), cards: cards };
      });
    },
    card: function (db, id) { var c = D.cards[db + ':' + id]; return c ? Promise.resolve(c) : none(); },
    cards: function (db, ids) {
      var out = {}; ids.forEach(function (id) { out[id] = D.cards[db + ':' + id] || null; });
      return Promise.resolve(out);
    },
    sets: sets,
    search: function (q) {                           // international cards by name, newest sets first (Japanese ones by their set)
      return Promise.all([get(API + '/en/cards?name=' + encodeURIComponent(q)), sets('en')]).then(function (r) {
        var names = {}, order = {}, years = {};
        r[1].forEach(function (s, i) { names[s.id] = s.name; order[s.id] = i; years[s.id] = s.year; });
        return r[0].map(function (c) {
          var set = c.id.slice(0, c.id.lastIndexOf('-'));
          return withImg('en', { id: c.id, n: c.localId, name: c.name, img: c.image || null, set: set, setName: names[set], year: years[set], rank: order[set] });
        }).filter(function (c) { return c.setName; }).sort(function (a, b) { return a.rank - b.rank; }).slice(0, 200);
      });
    },
    // The Pokédex's shop sheet: a Pokémon's 8 cheapest English cards. Worked out on the Mac and sent in data.js (D.shop);
    // any other Pokémon is asked from TCGdex like main.js's dexCheap does (one request per card, a few seconds).
    dexCheap: function (n) {
      var s = (D.shop || {})[n]; if (s) return Promise.resolve(s);
      var name = (window.DEX[n - 1] || '').replace(/’/g, "'");
      return Promise.all([get(API + '/en/cards?dexId=eq:' + n), name ? get(API + '/en/cards?name=eq:' + encodeURIComponent(name)).catch(function () { return []; }) : [], sets('en')]).then(function (r) {
        var known = {}, seen = {}, out = [], i = 0;
        r[2].forEach(function (x) { known[x.id] = 1; });              // leaves out TCG Pocket cards
        var ids = r[0].concat(r[1]).map(function (x) { return x.id; }).filter(function (id) {
          var ok = !seen[id] && known[id.slice(0, id.lastIndexOf('-'))]; seen[id] = 1; return ok;
        });
        function next() {
          if (i >= ids.length) return Promise.resolve();
          return get(API + '/en/cards/' + encodeURIComponent(ids[i++])).then(function (d) {
            var cm = (d.pricing && d.pricing.cardmarket) || {};
            if (cm.trend == null) return;
            out.push(withImg('en', { id: d.id, n: d.localId, name: d.name, img: d.image || null, set: d.set.id, setName: d.set.name, rarity: d.rarity || null,
              p: cm.low != null ? Math.max(cm.trend, cm.low) : cm.trend, ph: cm['trend-holo'] != null ? cm['trend-holo'] : null }));
          }, function () {}).then(next);
        }
        return Promise.all([next(), next(), next(), next(), next(), next()]).then(function () {
          out.sort(function (a, b) { return a.p - b.p; });
          return { at: Date.now(), versions: ids.length, top: out.slice(0, 8) };
        });
      });
    },
    // "🎯 Goal": every English card of a Pokémon (no prices). Sent by the Mac in data.js (D.goal.lists), else from TCGdex.
    dexList: function (n) {
      var l = ((D.goal || {}).lists || {})[n]; if (l) return Promise.resolve(l);
      var name = (window.DEX[n - 1] || '').replace(/’/g, "'");
      return Promise.all([get(API + '/en/cards?dexId=eq:' + n), name ? get(API + '/en/cards?name=eq:' + encodeURIComponent(name)).catch(function () { return []; }) : [], sets('en')]).then(function (r) {
        var known = {}, seen = {};
        r[2].forEach(function (x) { known[x.id] = 1; });
        return r[0].concat(r[1]).filter(function (x) {
          var s = x.id.slice(0, x.id.lastIndexOf('-')), ok = !seen[x.id] && known[s]; seen[x.id] = 1; return ok;
        }).map(function (x) { return withImg('en', { id: x.id, n: x.localId, name: x.name, img: x.image || null, set: x.id.slice(0, x.id.lastIndexOf('-')) }); });
      });
    },
    warm: function () {},
    exportCsv: function () { return Promise.resolve(null); },
  };
})();
