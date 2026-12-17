import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

const tick = () => new Promise(setImmediate);
const preset = 'https://room.example';
const alternate = 'https://other-room.example';

class Form extends Node {
  get elements() {
    return Object.fromEntries(this.querySelectorAll('input').map(input => [input.getAttribute('name'), input]));
  }
  reportValidity() {
    return !this.elements.to.validationMessage;
  }
  submit() { this.dispatchEvent(new Event('submit', { cancelable: true })); }
}

test('benchmarks shares the room preference and restores applied controls from browser history', async (t) => {
  const entry = `https://client.example/benchmarks?server=room.example&kind=cash&sort=bb_per_100&offset=025&extra=x`;
  globalThis.location = new URL(entry);
  globalThis.window = new EventTarget();
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.Node = globalThis.Element = Node;
  globalThis.FormData = class {
    constructor(form) { this.form = form; }
    get(name) { return this.form.elements[name]?.value; }
  };
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: {}, body: new Node('body'),
    createElement(tag) {
      if (tag === 'form') return new Form(tag);
      return Object.assign(new Node(tag), { setCustomValidity(message) { this.validationMessage = message; } });
    },
    createElementNS: (_, tag) => new Node(tag),
  });
  const urls = [entry];
  let index = 0;
  const write = url => { location.href = new URL(url, location); return location.href; };
  globalThis.history = {
    pushState: (_, __, url) => urls.splice(++index, Infinity, write(url)),
    replaceState: (_, __, url) => { urls[index] = write(url); },
  };
  const traverse = (delta) => {
    location.href = urls[index += delta];
    window.dispatchEvent(new Event('popstate'));
  };
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) };
  const config = new URL('../config.js', import.meta.url).href;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const result = next(specifier, context);
      if (result.url !== config) return result;
      const source = `export const WEB_MODE = 'path', SERVER_PRESET = '${preset}', PUBLIC_CLIENT_URL = 'https://client.example/';`;
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());

  let assets = [{ id: 'practice-chips', kind: 'play', symbol: 'PLAY' }, { id: 'coin', kind: 'native', symbol: 'COIN' }];
  const queries = [];
  const players = [{ id: 'alice', name: 'Alice', bb_per_100: 1, hands: 10, net_bb: 5, last_played: 0 }];
  t.mock.method(globalThis, 'fetch', async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, preset);
    if (parsed.pathname === '/v1/assets') return Response.json(assets);
    assert.equal(parsed.pathname, '/v1/benchmarks');
    queries.push(parsed.searchParams);
    return Response.json({ total: 100, players: Number(parsed.searchParams.get('offset')) < 100 ? players : [] });
  });

  const { mountBenchmarks } = await import('../js/screens/benchmarks.js');
  const { go, linkHref, parse, routeChanged } = await import('../js/core/router.js');
  const { inMode, playMoney, setPlayMoney } = await import('../js/core/mode.js');
  const { loadAssets } = await import('../js/core/store.js');
  const { publicRoute } = await import('../js/core/server.js');
  await loadAssets();
  const host = new Node('div');
  const screen = mountBenchmarks(host, parse());
  const nav = [];
  const stop = routeChanged.on((route, info) => { nav.push(info); screen.update(route); });
  t.after(() => { stop(); screen.destroy(); });

  const form = host.querySelector('form');
  const practice = form.querySelector('.practice');
  const search = form.elements.player;
  const last = key => queries.at(-1).get(key);
  assert.equal(location.search, '?kind=cash&offset=25&server=room.example');
  assert.equal(urls.length, 1, 'normalization replaces rather than pushes');
  assert.equal(last('offset'), '25');
  assert.equal(last('asset'), null);
  assert.equal(practice.getAttribute('aria-pressed'), 'false');

  search.value = ' Alice ';
  form.submit();
  assert.equal(location.search, '?kind=cash&player=Alice');
  assert.equal(last('offset'), '0');
  assert.equal(last('player'), 'Alice');
  assert.equal(search.value, 'Alice');
  assert.equal(nav.at(-1).scroll, false);
  traverse(-1);
  assert.equal(search.value, '');
  assert.equal(last('offset'), '25');
  traverse(1);
  assert.equal(search.value, 'Alice');
  assert.equal(last('offset'), '0');
  await tick();
  assert.equal(new URL(host.querySelector('.rank-pages').querySelectorAll('a').at(-1).getAttribute('href')).search,
    '?kind=cash&player=Alice&offset=1');

  practice.click();
  assert.equal(playMoney(), true);
  assert.equal(inMode('practice-chips'), true, 'lobby and cashier see the same preference');
  assert.equal(practice.getAttribute('aria-pressed'), 'true');
  assert.equal(location.search, '?kind=cash&player=Alice');
  assert.equal(last('asset'), 'practice-chips');
  assert.equal(urls.length, 2, 'a mode-only change is not navigation');
  setPlayMoney(false); // A shared preference change, not a Benchmarks URL change.
  assert.equal(last('asset'), null);
  assert.equal(practice.getAttribute('aria-pressed'), 'false');

  go('/benchmarks?asset=practice-chips&offset=125');
  await tick();
  assert.equal(location.search, '?asset=practice-chips', 'an empty page replaces its offset');
  assert.equal(last('asset'), 'practice-chips', 'an explicit asset wins over the room preference');
  assert.equal(last('offset'), '0');
  search.value = 'draft';
  form.querySelector('[aria-label="Reset filters"]').click();
  assert.equal(location.search, '');
  assert.equal(search.value, '');
  search.value = 'another draft';
  form.querySelector('[aria-label="Reset filters"]').click();
  assert.equal(search.value, '');

  assets = assets.filter(a => a.kind === 'play');
  await loadAssets();
  assert.equal(practice.hidden, true);
  assert.equal(last('asset'), 'practice-chips');

  assert.equal(new URL(linkHref('/profile?42')).search, '?42');
  assert.equal(new URL(publicRoute('/profile?42')).search, `?42&server=${encodeURIComponent(preset)}`);
  storage.set('nlh.server', alternate);
  assert.equal(new URL(linkHref('/profile?42')).search, `?42&server=${encodeURIComponent(preset)}`);
});
