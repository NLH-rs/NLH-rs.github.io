// Applies the room's saved look and the visitor's theme, deck and language
// before the first paint (no flash). Kept tiny and classic-script so it runs
// before the modules load.
(function () {
  var root = document.documentElement;
  function read(key) {
    try {
      return localStorage.getItem('nlh.' + key);
    } catch (e) {
      return null;
    }
  }
  // The room's look as js/core/look.js saved it, by how this address selects the room: the
  // `server` parameter or the saved choice, or nothing for a client with a single room.
  // Without one the page waits unbranded instead of showing the stock club first.
  var single = '%MODE%' === 'hosted' || '%LOCKED%' === 'true';
  var asked = single || typeof location === 'undefined' ? null : /[?&]server=([^&#]*)/.exec(location.search || '');
  var selected = single ? '' : asked ? asked[1] : read('server');
  var look = null;
  // Before a room is chosen the setup page keeps its look under the empty selection.
  root.dataset.lookKey = 'nlh.look@' + (selected || '');
  try {
    look = JSON.parse(read('look@' + (selected || '')));
  } catch (e) { /* Unreadable: as if it had never been saved. */ }
  // Saved in a ready-made look the visitor has changed since (js/core/look-choice.js).
  if (look && look.look && look.look !== (read('look') || '%LOOK%')) look = null;
  if (selected !== null) {
    if (!look) root.dataset.look = 'pending';
    document.title = look ? look.name : '…';
    document.querySelectorAll('link[rel="icon"]').forEach(function (icon) {
      if (!look) icon.setAttribute('href', 'data:,');
      else if (look.icon) icon.setAttribute('href', look.icon);
    });
  }
  var theme = read('theme');
  if (!theme && look) theme = look.theme;
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  root.dataset.theme = theme;
  if (look) {
    root.style.cssText = look[theme];
    for (var name in look.attrs) root.setAttribute(name, look.attrs[name]);
  }
  root.dataset.deck = read('deck') === 'four' ? 'four' : 'two';
  // The saved language: <html lang dir> are right at once (no left-to-right flash in Persian
  // or Urdu) and its messages start downloading while the app's modules load. js/core/i18n.js
  // does the rest, and negotiates a language for a visitor who never chose one. The codes
  // are those of LOCALES in i18n.js (1: written right to left); tools/i18n.mjs check compares.
  var languages = { de: 0, fr: 0, it: 0, ja: 0, ko: 0, nl: 0, tr: 0, en: 0, vi: 0, 'pt-BR': 0, id: 0, 'zh-CN': 0, fa: 1, hi: 0, ur: 1, uk: 0, ru: 0, es: 0, tl: 0, bn: 0 };
  // Which static placeholder in index.html matches this route (css/loading.css shows it
  // before any module has loaded): 'cash' and 'tournaments' are catalogs, 'benchmarks' is the
  // leaderboard, 'full' routes own the whole viewport, and Profile has its own welcome placeholder.
  var pathname = typeof location === 'undefined' ? '/' : '%MODE%' === 'standalone'
    ? (location.hash || '').replace(/^#(?=\/)/, '').split('?')[0] : location.pathname;
  var path = pathname.split('/').filter(Boolean);
  var head = path[0] || (look && look.home) || 'cash';
  root.dataset.boot = head === 'cash' || head === 'tournaments' || (head === 'benchmarks' && path.length < 2) ? head
    : head === 'profile' && path.length === 1 ? 'profile'
    : head === 'table' || head === 'hand' || head === 'authorize' || (head === 'tournament' && path[2] === 'table') ? 'full' : 'page';
  // `?lang=` in the route's query (after the `#` on hash routes) outranks the saved choice for
  // this view; js/core/i18n.js reads it the same way, with the same aliases (locales.js).
  var aliases = { zh: 'zh-CN', pt: 'pt-BR', fil: 'tl', 'in': 'id' };
  function match(tag) {
    var lower = String(tag || '').toLowerCase();
    var base = lower.split('-')[0];
    for (var code in languages) {
      if (Object.prototype.hasOwnProperty.call(languages, code) && (code.toLowerCase() === lower || code.toLowerCase() === base)) return code;
    }
    return Object.prototype.hasOwnProperty.call(aliases, base) ? aliases[base] : null;
  }
  var query = typeof location === 'undefined' ? '' : '%MODE%' === 'standalone'
    ? (location.hash || '').split('?').slice(1).join('?') : (location.search || '').slice(1);
  var fromAddress = null;
  query.split('&').forEach(function (part) {
    var pair = part.split('=');
    if (pair[0] !== 'lang' || pair.length < 2) return;
    try {
      fromAddress = match(decodeURIComponent(pair[1]));
    } catch (e) {
      fromAddress = null;
    }
  });
  var lang = fromAddress || match(read('lang'));
  if (lang) {
    root.lang = lang;
    root.dir = languages[lang] ? 'rtl' : 'ltr';
    if (lang !== 'en') {
      var preload = document.createElement('link');
      preload.rel = 'modulepreload';
      preload.href = '%ASSETS%/locales/' + lang + '.js';
      document.head.appendChild(preload);
    }
  }
})();
