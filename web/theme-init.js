// Applies the saved theme, deck, felt, accent colour and language before the first paint (no flash).
// Kept tiny and classic-script so it runs before the modules load. The app
// applies room defaults once it has resolved the server and its scoped cache.
(function () {
  var root = document.documentElement;
  function read(key) {
    try {
      return localStorage.getItem('nlh.' + key);
    } catch (e) {
      return null;
    }
  }
  var theme = read('theme');
  if (theme !== 'light' && theme !== 'dark') {
    theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  var felt = read('felt');
  var felts = ['emerald', 'sapphire', 'burgundy', 'graphite', 'room'];
  root.dataset.theme = theme;
  root.dataset.deck = read('deck') === 'four' ? 'four' : 'two';
  root.dataset.felt = felts.indexOf(felt) >= 0 ? felt : 'emerald';
  // The visitor's own accent colour, if they picked one (`--accent-src` is the
  // one input every other accent shade derives from; see css/tokens.css).
  var accent = read('accent');
  if (accent && /^#[0-9a-f]{6}$/i.test(accent)) root.style.setProperty('--accent-src', accent);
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
  var head = path[0] || 'cash';
  root.dataset.boot = head === 'cash' || head === 'tournaments' || (head === 'benchmarks' && path.length === 1) ? head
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
