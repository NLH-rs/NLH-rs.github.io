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

  let assets = [{ id: 'practice-chips', kind: 'play', symbol: 'PLAY' }, { id: 'training', kind: 'play', symbol: 'TRAIN' },
    { id: 'coin', kind: 'native', symbol: 'COIN' }];
  let legacy = false;
  const queries = [];
  const players = [{ id: 'alice', name: 'Alice', bb_per_100: 1, hands: 10, net_bb: 5, last_played: 0 }];
  const model = { ...players[0], id: 'bd0eefa4-16f7-4d0b-b46e-bc58c08d684e', name: 'Model One' };
  let owner = null;
  t.mock.method(globalThis, 'fetch', async (url) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, preset);
    if (parsed.pathname === '/v1/assets') return Response.json(assets);
    assert.equal(parsed.pathname, '/v1/benchmarks');
    queries.push(parsed.searchParams);
    if (legacy && parsed.searchParams.has('money')) {
      return Response.json({ error: 'invalid_query', message: 'unknown field `money`' }, { status: 400 });
    }
    if (parsed.searchParams.get('mode') === 'key') {
      if (owner && !parsed.searchParams.has('player')) {
        return Response.json({ total: 40, players: [
          { ...model, player_id: owner },
          { ...model, id: 'other-model', name: 'Model Two', bb_per_100: -0.5 },
        ] });
      }
      const match = !parsed.searchParams.has('player') || [model.name, model.id].includes(parsed.searchParams.get('player'));
      return Response.json({ total: +match, players: match ? [model] : [] });
    }
    return Response.json({ total: 100, players: Number(parsed.searchParams.get('offset')) < 100 ? players : [] });
  });

  const { mountBenchmarks } = await import('../js/screens/benchmarks.js');
  const { go, linkHref, parse, routeChanged, shareRoute } = await import('../js/core/router.js');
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
  assert.equal(form.querySelector('.practice'), undefined, 'the switch lives in the masthead');
  const search = form.elements.player;
  const last = key => queries.at(-1).get(key);
  assert.equal(location.search, '?kind=cash&offset=25');
  assert.equal(urls.length, 1, 'normalization replaces rather than pushes');
  assert.equal(last('offset'), '25');
  assert.equal(last('asset'), null);
  assert.equal(last('money'), 'real');
  assert.equal(playMoney(), false);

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

  setPlayMoney(true);
  assert.equal(playMoney(), true);
  assert.equal(inMode('practice-chips'), true, 'lobby and cashier see the same preference');
  assert.equal(location.search, '?kind=cash&player=Alice&mode=play', 'the mode is part of the address');
  assert.equal(last('asset'), null, 'All assets includes both configured play assets');
  assert.equal(last('money'), 'play');
  assert.equal(urls.length, 2, 'a mode-only change is not navigation');
  assert.equal(storage.get('nlh.room@https%3A%2F%2Froom.example.playMoney.guest'), 'true', 'a toggle is saved');
  assert.equal(new URL(publicRoute('/benchmarks')).search, '', 'the share helper in server.js knows no view state');
  assert.equal(new URL(shareRoute('/benchmarks?kind=cash')).search, '?kind=cash&mode=play', 'shared links carry the play mode');
  assert.equal(new URL(shareRoute('/player/alice')).search, '', 'the mode is only for pages it matters on');
  setPlayMoney(false); // A shared preference change, not a Benchmarks URL change.
  assert.equal(location.search, '?kind=cash&player=Alice&mode=real');
  assert.equal(last('asset'), null);

  go('/benchmarks?asset=practice-chips&offset=125');
  assert.equal(location.search, '?mode=real', 'an asset outside the mode is discarded along with its offset');
  assert.equal(last('asset'), null);
  assert.equal(last('money'), 'real');

  const beforeLink = queries.length;
  go('/benchmarks?asset=training&players=agent&offset=25&mode=play');
  assert.equal(queries.length, beforeLink + 1, 'a mode-changing link never loads the previous filters');
  assert.equal(location.search, '?players=agent&asset=training&offset=25&mode=play');
  assert.equal(last('asset'), 'training');
  assert.equal(last('offset'), '25');
  assert.equal(last('mode'), 'agent', 'agent-only is independent of the money filter');
  assert.equal(last('money'), 'play');
  await tick();
  assert.ok(host.querySelector('.avatar-agent'), 'agent-only hands use the agent portrait');
  traverse(-1);
  assert.equal(last('money'), 'real');
  traverse(1);
  assert.equal(last('asset'), 'training');
  assert.equal(last('offset'), '25');

  go('/benchmarks?asset=training&offset=125');
  await tick();
  assert.equal(location.search, '?asset=training&mode=play', 'an empty page replaces its offset and keeps the chosen mode');
  assert.equal(last('asset'), 'training');
  assert.equal(last('offset'), '0');
  setPlayMoney(false);
  assert.equal(last('asset'), null, 'the toggle drops an asset from the previous mode');
  go('/benchmarks?asset=coin');
  search.value = 'draft';
  form.querySelector('[aria-label="Reset filters"]').click();
  assert.equal(location.search, '?mode=real', 'resetting filters keeps the view state');
  assert.equal(search.value, '');
  search.value = 'another draft';
  form.querySelector('[aria-label="Reset filters"]').click();
  assert.equal(search.value, '');

  // The search box offers its own button only for text that is typed and not applied.
  const apply = form.querySelector('.search-go');
  const type = value => { search.value = value; search.dispatchEvent(new Event('input')); };
  assert.equal(apply.hidden, true, 'nothing typed');
  assert.equal(apply.getAttribute('aria-label'), 'Search');
  type('bob');
  assert.equal(apply.hidden, false, 'typed text is pending');
  assert.equal(location.search, '?mode=real', 'unsubmitted text stays out of the address');
  type('  ');
  assert.equal(apply.hidden, true, 'blank text is not a filter');
  type('bob');
  form.submit();
  assert.equal(location.search, '?player=bob&mode=real');
  assert.equal(apply.hidden, true, 'applied text is not pending');
  type('bobby');
  assert.equal(apply.hidden, false);
  type('bob');
  assert.equal(apply.hidden, true, 'back to the applied text');
  type('');
  assert.equal(location.search, '?mode=real', 'clearing applies the empty filter');
  assert.equal(apply.hidden, true);

  await tick();
  const row = () => host.querySelector('.rank-row');
  assert.equal(new URL(row().getAttribute('href')).pathname, '/player/alice');
  assert.ok(row().querySelector('.avatar-human'), 'all hands do not identify the player as an agent');
  const models = form.querySelector('[aria-label="Models"]');
  assert.equal(models.value, 'key');
  models.dispatchEvent(new Event('change'));
  assert.equal(location.search, '?players=key&mode=real');
  assert.equal(last('mode'), 'key', 'models are grouped by key by the API');
  assert.equal(last('money'), 'real', 'model grouping is independent of the money filter');
  assert.equal(search.getAttribute('aria-label'), 'Model alias or public ID');
  assert.equal(search.getAttribute('placeholder'), 'Model alias or public ID');
  assert.ok(form.querySelector('[data-tip="Model alias"]'), 'name sorting is labeled for models');
  await tick();
  assert.equal(row().tag, 'div', 'the public UUID does not identify a human profile');
  assert.ok(row().querySelector('.avatar-agent'), 'model rows use the agent portrait');
  assert.equal(row().getAttribute('href'), null);
  assert.equal(row().querySelector('.rank-player').querySelector('bdi').textContent, model.name);
  assert.equal(host.querySelector('.totals').querySelector('small').textContent, 'Models');
  for (const query of [model.name, model.id]) {
    type(query);
    form.submit();
    assert.equal(last('player'), query);
    await tick();
    assert.equal(row().tag, 'div');
  }
  type('Alice');
  form.submit();
  await tick();
  assert.equal(host.querySelector('.empty').querySelector('strong').textContent, 'No models match these filters.');

  form.querySelector('[aria-label="Agent only"]').dispatchEvent(new Event('change'));
  assert.equal(last('mode'), 'agent');
  assert.equal(search.getAttribute('aria-label'), 'Player name or ID');
  await tick();
  assert.equal(new URL(row().getAttribute('href')).pathname, '/player/alice');
  traverse(-1);
  assert.equal(models.checked, true, 'history restores the selected grouping');
  assert.equal(last('mode'), 'key');
  assert.equal(search.getAttribute('placeholder'), 'Model alias or public ID');

  assets = assets.filter(a => a.kind === 'play');
  await loadAssets();
  assert.equal(last('asset'), null);
  assert.equal(last('money'), 'play');

  assert.equal(new URL(linkHref('/profile?42')).search, '?42');
  assert.equal(new URL(publicRoute('/profile?42')).search, '?42', 'shared links do not name a locked room');
  storage.set('nlh.server', alternate);
  assert.equal(new URL(linkHref('/profile?42')).search, '?42', 'a saved room cannot override a preset');

  legacy = true;
  go('/benchmarks?asset=training&mode=play');
  await tick();
  assert.equal(last('asset'), 'training', 'older servers can still filter by a single exact asset');
  assert.equal(last('money'), null);
  go('/benchmarks?mode=play');
  await tick();
  assert.equal(last('money'), 'play', 'never retries with mixed results on a legacy server');

  legacy = false;
  owner = '7c877136-29f5-43ab-9c5c-0b12c4f38ed9';
  const filters = 'players=key&kind=cash&asset=training&from=2026-03-07&to=2026-03-08&min_hands=200&sort=net_bb&order=asc&offset=25';
  go(`/benchmarks?${filters}`);
  await tick();
  const rows = host.querySelectorAll('.rank-row');
  assert.equal(new URL(rows[0].getAttribute('href')).pathname, `/player/${owner}`);
  assert.equal(new URL(rows[0].getAttribute('href')).searchParams.get('benchmark_key'), model.id);
  assert.equal(rows[0].querySelector('bdi').getAttribute('title'), model.id, 'the searchable model ID is unchanged');
  assert.equal(rows[1].tag, 'div', 'never use a model ID as a profile ID');

  assert.equal(host.querySelector('.rank-spotlight'), undefined);

  search.value = 'not applied';
  const shareButton = host.querySelector('.poster-leaderboard').querySelector('.rank-share');
  assert.equal(form.querySelector('.rank-share'), undefined);
  assert.equal(shareButton.classList.contains('btn-icon'), true);
  assert.equal(shareButton.getAttribute('aria-label'), 'Share leaderboard');
  assert.equal(shareButton.getAttribute('aria-haspopup'), 'dialog');
  shareButton.click();
  const dialog = document.body.querySelector('dialog');
  const url = new URL(dialog.querySelector('input').value);
  assert.equal(url.origin, 'https://client.example');
  assert.equal(url.search, `?${filters}&mode=play`, 'only applied filters enter the share link');
  const pictures = dialog.querySelectorAll('a');
  assert.deepEqual(pictures.map(a => new URL(a.getAttribute('href')).pathname), ['/benchmarks.png', '/benchmarks.svg']);
  for (const picture of pictures) {
    const image = new URL(picture.getAttribute('href'));
    assert.equal(image.origin, preset, 'public exports come from the selected room');
    assert.equal(image.searchParams.get('lang'), 'en');
    image.searchParams.delete('lang');
    assert.deepEqual(Object.fromEntries(image.searchParams), Object.fromEntries(queries.at(-1)));
  }
  const copied = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => copied.push(text) } });
  t.after(() => { delete navigator.clipboard; });
  const picture = dialog.querySelector('img');
  assert.equal(picture.getAttribute('src'), pictures[0].getAttribute('href'), 'the preview is the PNG export');
  assert.equal(dialog.querySelector('.share-frame').getAttribute('aria-busy'), 'true');
  picture.dispatchEvent(new Event('load'));
  assert.equal(dialog.querySelector('.share-frame').getAttribute('aria-busy'), 'false');
  assert.equal(dialog.querySelector('.share-bone'), undefined);
  const copy = dialog.querySelector('.copy');
  copy.click();
  await tick();
  assert.deepEqual(copied, [url.href]);
  assert.equal(copy.classList.contains('done'), true);
  assert.equal(copy.textContent, 'Copy', 'only the icon changes');
  go('/benchmarks?mode=play');
  assert.equal(document.body.querySelector('dialog'), undefined, 'navigation closes stale shares');
});
