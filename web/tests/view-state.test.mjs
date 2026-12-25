import assert from 'node:assert/strict';
import test from 'node:test';

// Hosted routing (the default config.js): the page origin is the room.
const uuid = '00000000-0000-4000-8000-000000000001';
const storage = new Map();
globalThis.location = new URL('https://room.example/benchmarks?lang=pt-BR&mode=play&kind=cash');
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: (key) => storage.delete(key) };
const urls = [];
const write = (url) => { location.href = new URL(url, location).href; urls.push(location.href); };
globalThis.history = { pushState: (_, __, url) => write(url), replaceState: (_, __, url) => write(url) };

// Just enough of a document for <head> tags and <html lang dir>.
const matches = (el, selector) => [...selector.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)].every(([, name, value]) => (value === undefined ? name in el.attrs : el.attrs[name] === value))
  && (!/^\w+/.test(selector) || el.tag === selector.match(/^\w+/)[0]);
class Tag {
  attrs = {};
  constructor(tag) { this.tag = tag; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  removeAttribute(name) { delete this.attrs[name]; }
  remove() { head.children.splice(head.children.indexOf(this), 1); }
  set rel(value) { this.attrs.rel = value; }
  set hreflang(value) { this.attrs.hreflang = value; }
  set name(value) { this.attrs.name = value; }
  set href(value) { this.attrs.href = value; }
}
const head = {
  children: [],
  append(...tags) { this.children.push(...tags); },
  querySelectorAll(selector) { return this.children.filter((el) => matches(el, selector)); },
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
};
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: { dir: '' }, head, title: '',
  createElement: (tag) => new Tag(tag),
  querySelector: (selector) => head.querySelector(selector) ?? { content: '' },
  querySelectorAll: () => [],
});

const router = await import('../js/core/router.js');
const i18n = await import('../js/core/i18n.js');
const { room } = await import('../js/core/room.js');
const mode = await import('../js/core/mode.js');
const { loadAssets } = await import('../js/core/store.js');
const { setMeta } = await import('../js/core/meta.js');

test('the address selects the language for this view without saving it', async () => {
  assert.equal(i18n.locale(), 'pt-BR');
  assert.equal(document.documentElement.lang, 'pt-BR');
  assert.equal(storage.has('nlh.lang'), false);
  const route = router.parse();
  assert.deepEqual([...route.params], [['kind', 'cash']], 'view state is not route data');
  assert.deepEqual([...route.view], [['lang', 'pt-BR'], ['mode', 'play']]);
  assert.equal(router.routePath(), '/benchmarks?kind=cash');
  assert.equal(i18n.match('pt-PT'), 'pt-BR');
});

test('an explicit mode in the address wins for the view and is not saved', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json([{ id: 'play', kind: 'play' }, { id: 'coin', kind: 'native' }]));
  await loadAssets();
  assert.equal(mode.canSwitchMoneyMode(), true);
  assert.equal(mode.playMoney(), true);
  assert.equal([...storage.keys()].some((key) => key.includes('playMoney')), false);
});

test('toggling the mode or the language rewrites the address and is announced', async () => {
  const seen = [];
  const stop = mode.modeChanged.on((play) => seen.push(play));
  const view = () => Object.fromEntries(new URL(location.href).searchParams);
  mode.setPlayMoney(false);
  assert.deepEqual(view(), { lang: 'pt-BR', mode: 'real', kind: 'cash' });
  assert.equal(mode.playMoney(), false);
  mode.togglePlayMoney();
  assert.equal(view().mode, 'play');
  assert.deepEqual(seen, [false, true]);
  stop();
  assert.equal([...storage.values()].includes('true'), true, 'a toggle is the visitor\'s saved choice');

  assert.equal(await i18n.setLocale('de'), 'de');
  assert.equal(view().lang, 'de');
  assert.equal(storage.get('nlh.lang'), 'de');
  assert.equal(await i18n.setLocale('fr', { persist: false }), 'fr');
  assert.equal(view().lang, 'fr');
  assert.equal(storage.get('nlh.lang'), 'de', 'a view-only language is not saved');
});

test('links given to others carry the language and the mode where it matters', () => {
  const search = (path) => Object.fromEntries(new URL(router.shareRoute(path)).searchParams);
  assert.deepEqual(search('/benchmarks?kind=cash'), { kind: 'cash', lang: 'fr', mode: 'play' });
  assert.deepEqual(search('/tournaments'), { lang: 'fr', mode: 'play' });
  assert.deepEqual(search(`/hand/${uuid}`), { lang: 'fr' });
  assert.deepEqual(search('/tournaments?mode=real&lang=de'), { mode: 'real', lang: 'de' }, 'a path that says it is not overruled');
  assert.equal(router.shareRoute('/nowhere/at/all'), 'https://room.example/nowhere/at/all');
});

test('links followed inside the app keep the view, and a link can change it', async () => {
  router.go('/tournaments');
  assert.deepEqual(Object.fromEntries(new URL(location.href).searchParams), { lang: 'fr', mode: 'play' });
  router.go('/tournaments?mode=real');
  assert.equal(mode.playMoney(), false, 'a link to another mode is followed');
  router.go('/cashier/withdraw');
  assert.deepEqual(Object.fromEntries(new URL(location.href).searchParams), { lang: 'fr', mode: 'real' }, 'cashier tabs keep their mode on reload');
  router.go(`/hand/${uuid}`);
  assert.deepEqual(Object.fromEntries(new URL(location.href).searchParams), { lang: 'fr' }, 'the mode is for the catalogues only');
  router.go('/tournaments?lang=es');
  await new Promise(setImmediate);
  assert.equal(i18n.locale(), 'es');
  assert.equal(storage.get('nlh.lang'), 'de');
});

test('every public route names its language alternates; the mode is not part of them', async () => {
  await i18n.setLocale('ja', { persist: false });
  setMeta({ title: 'Tournaments', path: '/tournaments' });
  const links = head.querySelectorAll('link[rel="alternate"][hreflang]');
  assert.equal(links.length, 21);
  const byLang = Object.fromEntries(links.map((link) => [link.attrs.hreflang, link.attrs.href]));
  assert.equal(byLang.en, 'https://room.example/tournaments');
  assert.equal(byLang['x-default'], 'https://room.example/tournaments');
  assert.equal(byLang['pt-BR'], 'https://room.example/tournaments?lang=pt-BR');
  assert.equal(head.querySelector('link[rel="canonical"]').attrs.href, 'https://room.example/tournaments?lang=ja');
  setMeta({ title: 'Profile', path: null, noindex: true });
  assert.equal(head.querySelectorAll('link[rel="alternate"][hreflang]').length, 0);
  assert.equal(room.name, 'NLH');
});

test('rapid history changes supersede a pending language and restore bare-address preferences', async () => {
  await i18n.setLocale('fr');
  const visit = path => {
    location.href = new URL(path, location).href;
    router.routeChanged.emit(router.parse(), { navigation: true });
  };
  visit('/tournaments?lang=de');
  visit('/cash?lang=fr');
  await new Promise(setImmediate);
  assert.equal(i18n.locale(), 'fr');
  assert.equal(location.search, '?lang=fr');
  visit('/cash?lang=de');
  await new Promise(setImmediate);
  assert.equal(i18n.locale(), 'de');
  visit('/cash');
  await new Promise(setImmediate);
  assert.equal(i18n.locale(), 'fr');
  assert.equal(location.search, '');
});
