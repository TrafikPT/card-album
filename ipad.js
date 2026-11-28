// iPad viewer: the same screens as the Mac app (app.js), read-only, from a copy of the collection that
// scripts/build-ipad.mjs writes into data.js (window.ALBUM_DATA). Loaded before app.js, in place of preload.js.
// Keep it old-Safari safe, like app.js: no logical assignment (a = a || b written out), no .at() (the iPad's iOS is old).
window.VIEWER = true;
document.documentElement.classList.add('viewer');

// TCGdex pictures as .jpg: older iPads can't show .webp. Other sources are .png already.
window.PIC_URL = function (u) { return u.replace(/\/(low|high)\.webp$/, '/$1.jpg'); };

(function () {
  var D = window.ALBUM_DATA || { collection: null, sets: {}, cards: {} };
  var none = function () { return Promise.reject(new Error('not on the iPad')); };
  window.api = {
    load: function () { return Promise.resolve(D.collection); },
    save: function () { return Promise.resolve(); },               // a viewer: nothing is ever changed here
    set: function (db, id) { var s = D.sets[db + ':' + id]; return s ? Promise.resolve(s) : none(); },
    card: function (db, id) { var c = D.cards[db + ':' + id]; return c ? Promise.resolve(c) : none(); },
    cards: function (db, ids) {
      var out = {}; ids.forEach(function (id) { out[id] = D.cards[db + ':' + id] || null; });
      return Promise.resolve(out);
    },
    sets: function () { return Promise.resolve([]); },
    search: function () { return Promise.resolve([]); },
    warm: function () {},
    exportCsv: function () { return Promise.resolve(null); },
  };
})();
