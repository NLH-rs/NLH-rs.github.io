import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

class Element extends Node {
  get ownerDocument() { return document; }
  get parentElement() { return this.parentNode; }
  get nextSibling() {
    return this.parentNode?.children[this.parentNode.children.indexOf(this) + 1];
  }
  insertBefore(node, cursor) {
    node.remove();
    node.parentNode = this;
    this.children.splice(cursor ? this.children.indexOf(cursor) : this.children.length, 0, node);
  }
}

globalThis.Node = globalThis.Element = Element;
globalThis.location = new URL('https://room.example/');
globalThis.history = { replaceState: (_, __, url) => { location.href = new URL(url, location); } };
globalThis.window = new EventTarget();
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Element('body'), documentElement: new Element('html'),
  createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
  getElementById: () => null,
});

const { mountLobby } = await import('../js/screens/lobby.js');
const { spectatorBrowser } = await import('../js/screens/spectators.js');
const { setToken } = await import('../js/core/api.js');
const { parse } = await import('../js/core/router.js');
const { setPlayMoney } = await import('../js/core/mode.js');
const { lobbyFeed, loadAssets } = await import('../js/core/store.js');
const { VirtualList } = await import('../js/ui/components.js');

test('Cash hero totals follow the visible mode, format, and live seat counts', async (t) => {
  const assets = [{ id: 'coin', symbol: 'COIN', kind: 'native', chain: 'Base', decimals: 0, unit: '1' },
    { id: 'play', symbol: 'PLAY', kind: 'play' }];
  const game = (id, asset, seats, tables, players, free_seats) => ({
    id, asset, seats, tables, players, free_seats, small_blind: 1, big_blind: 2, min_buy_in: 80, max_buy_in: 200,
  });
  const real = game('real', 'coin', 2, 2, 3, 1);
  const short = game('short', 'play', 6, 1, 4, 2);
  const full = game('full', 'play', 2, 1, 2, 0);
  const empty = { ...game('empty', 'play', 2, 2, 0, 4), preset: 'Quiet Corner' };
  const games = [real, short, full, empty];
  let polls = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url).pathname;
    if (path === '/v1/assets') return Response.json(assets);
    if (path === '/v1/games') { polls += 1; return Response.json(games); }
    assert.equal(path, '/v1/tournaments');
    return Response.json([]);
  });
  await loadAssets();
  const root = new Element('div');
  const screen = mountLobby(root, parse());
  t.after(() => screen.destroy());
  await new Promise(setImmediate);
  assert.equal(root.querySelector('.poster').querySelector('.watch-switch'), undefined);
  const watch = root.querySelector('.catalog-tools').querySelector('.watch-switch');
  assert.equal(watch.getAttribute('aria-label'), 'Watch cash tables');
  assert.equal(watch.querySelector('.btn-label'), undefined);
  const totals = () => root.querySelector('.totals').querySelectorAll('b').map(node => Number(node.textContent));
  assert.deepEqual(totals(), [1, 3, 1]);

  setPlayMoney(true);
  assert.deepEqual(totals(), [3, 6, 6], 'the hero counts cards, not their underlying tables');
  assert.ok(root.querySelector('[data-tip="Tables: 2 · Open seats: 4"]'));
  assert.ok(root.querySelectorAll('.asset-copy').some(node => node.querySelector('strong').textContent === 'Quiet Corner'),
    'one currency cannot tell games apart, so tickets carry the game’s own name');
  root.querySelectorAll('[name="catalog-format"]')[1].dispatchEvent(new Event('change'));
  assert.deepEqual(totals(), [2, 2, 4], 'only the two heads-up tickets contribute');
  lobbyFeed().offer({ games: [real, short, full, { ...empty, players: 1, free_seats: 3 }], tournaments: [] });
  assert.deepEqual(totals(), [2, 3, 3]);
  setPlayMoney(false);
  assert.deepEqual(totals(), [1, 3, 1]);
  assert.equal(polls, 1, 'mode changes use the current feed instead of polling stale counts');
});

test('a virtual row is marked last only at the end of the underlying list', () => {
  const list = new VirtualList({ rowHeight: 56, renderRow: name => {
    const row = new Element('div');
    row.append(name);
    return row;
  } });
  list.el.clientHeight = 112;
  list.el.scrollTop = 0;
  list.setItems(Array.from({ length: 30 }, (_, i) => String(i)));
  assert.ok(list.window.children.length < 30);
  assert.equal(list.window.querySelector('[data-last-row]'), undefined);
  list.el.scrollTop = 28 * 56;
  list.el.dispatchEvent(new Event('scroll'));
  assert.equal(list.window.querySelector('[data-last-row]').textContent, '29');
  list.setItems(['Only']);
  assert.equal(list.window.querySelector('[data-last-row]').textContent, 'Only');
});

test('tournament lobby starts on Registering and keeps an explicitly selected filter', async (t) => {
  const item = (id, phase) => ({ id, phase, asset: 'play', name: phase, entrants: 2, alive: 2, max_entrants: 10,
    min_entrants: 2, entry_fee: 100, prize_pool: 200 });
  const tournaments = ['registering', 'running', 'finished'].map((phase, i) =>
    item(`00000000-0000-4000-8000-00000000000${i}`, phase));
  t.mock.method(globalThis, 'fetch', async url => Response.json(new URL(url).pathname === '/v1/tournaments' ? tournaments : []));
  location.pathname = '/tournaments';
  setPlayMoney(true);
  const root = new Element('div');
  const mount = () => mountLobby(root, parse());
  let mounted = mount();
  t.after(() => {
    mounted.destroy();
    setPlayMoney(false);
    location.pathname = '/';
  });
  lobbyFeed().offer({ games: [], tournaments });
  const tickets = () => root.querySelectorAll('.ticket').map(node => node.getAttribute('href'));
  assert.deepEqual(tickets(), [`/tournament/${tournaments[0].id}`]);
  assert.ok(root.querySelectorAll('[name="catalog-format"]')[1].checked);
  assert.equal(root.querySelector('.poster').querySelector('.watch-switch'), undefined);
  assert.equal(root.querySelector('.catalog-tools').querySelector('.watch-switch').getAttribute('aria-label'), 'Watch tournament tables');
  root.querySelectorAll('[name="catalog-format"]')[2].dispatchEvent(new Event('change'));
  assert.deepEqual(tickets(), [`/tournament/${tournaments[1].id}`]);
  mounted.destroy();
  mounted = mount();
  await new Promise(setImmediate);
  assert.ok(root.querySelectorAll('[name="catalog-format"]')[2].checked);
  assert.deepEqual(tickets(), [`/tournament/${tournaments[1].id}`]);
});

test('spectator discovery sends anonymous scoped queries and follows the server cursor', async (t) => {
  const table = (id, name) => ({ id, name, asset: 'play', occupied: 2, seats: 6, small_blind: 1, big_blind: 2,
    hand_live: true });
  const first = '00000000-0000-4000-8000-000000000001';
  const second = '00000000-0000-4000-8000-000000000002';
  const requests = [];
  setToken('player-key');
  t.after(() => setToken(null));
  t.mock.method(globalThis, 'fetch', async (url, { headers }) => {
    requests.push([new URL(url), headers]);
    if (new URL(url).searchParams.has('after')) return Response.json({ items: [table(second, 'Second')], next: null });
    return Response.json({ items: [table(first, 'First')], next: first });
  });
  const browser = spectatorBrowser('cash', { scope: 'play-1-2' });
  t.after(() => browser.destroy());
  const list = browser.el.querySelector('.spectator-results');
  const status = browser.el.querySelector('.spectator-status');
  const loading = browser.el.querySelector('.spectator-loading');
  const skeletons = () => loading.querySelectorAll('li');
  assert.equal(list.getAttribute('aria-busy'), 'true');
  assert.equal(loading.getAttribute('aria-hidden'), 'true');
  assert.equal(skeletons().length, 3);
  assert.ok(skeletons().every(node => node.querySelector('.sk-circle')));
  assert.ok(status.classList.contains('sr-only'), 'announce loading without showing a text placeholder');
  await new Promise(setImmediate);
  const links = () => browser.el.querySelectorAll('.spectator-row').map(link => link.getAttribute('href'));
  assert.deepEqual(links(), [`/table/${first}`]);
  assert.equal(skeletons().length, 0);
  const more = browser.el.querySelectorAll('button').at(-1);
  assert.equal(more.hidden, false);
  more.click();
  assert.equal(skeletons().length, 1);
  assert.equal(list.querySelectorAll('a').length, 1, 'pagination keeps the existing result visible');
  await new Promise(setImmediate);
  assert.deepEqual(links(), [`/table/${first}`, `/table/${second}`]);
  assert.equal(skeletons().length, 0);
  assert.equal(more.hidden, true);
  assert.equal(requests.length, 2);
  for (const [url, headers] of requests) {
    assert.equal(url.pathname, '/v1/tables/discover');
    assert.equal(url.searchParams.get('scope'), 'play-1-2');
    assert.equal(url.searchParams.get('money'), null);
    assert.equal(headers.authorization, undefined);
  }
  assert.equal(requests[1][0].searchParams.get('after'), first);
});

test('tournament discovery replaces stale results when a search changes', { timeout: 2000 }, async (t) => {
  const tournament = '00000000-0000-4000-8000-000000000003';
  let initial, initialSignal, searched;
  const started = new Promise(resolve => { searched = resolve; });
  const page = (id, name) => Response.json({
    items: [{ tournament, id, name, asset: 'play', players: 4, hand_number: 8, hand_live: true }], next: null,
  });
  t.mock.method(globalThis, 'fetch', (url, { signal }) => {
    const { pathname, searchParams } = new URL(url);
    assert.equal(pathname, '/v1/tournaments/discover');
    assert.equal(searchParams.get('money'), 'play');
    if (!searchParams.has('q')) {
      initialSignal = signal;
      return new Promise(resolve => { initial = resolve; });
    }
    assert.equal(searchParams.get('q'), 'friday cup');
    assert.equal(searchParams.has('after'), false);
    searched();
    return Promise.resolve(page(3, 'Friday Cup'));
  });
  const browser = spectatorBrowser('tournaments', { money: 'play' });
  t.after(() => browser.destroy());
  const search = browser.el.querySelector('input');
  search.value = 'Friday Cup';
  search.dispatchEvent(new Event('input'));
  assert.equal(initialSignal.aborted, true);
  await started;
  initial(page(1, 'Stale'));
  await new Promise(setImmediate);
  const [link, ...rest] = browser.el.querySelectorAll('.spectator-row');
  assert.equal(rest.length, 0);
  assert.equal(link.getAttribute('href'), `/tournament/${tournament}/table/3`);
  assert.match(link.textContent, /Friday Cup · Table 4/);
});

test('an older server shows an explicit discovery error instead of an empty list', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'invalid_path' }, { status: 400 }));
  const browser = spectatorBrowser('cash');
  t.after(() => browser.destroy());
  await new Promise(setImmediate);
  const status = browser.el.querySelector('[role="status"]');
  assert.equal(status.textContent, 'This server does not support table discovery.');
  assert.ok(!status.classList.contains('sr-only'));
  assert.equal(browser.el.querySelector('.spectator-loading').children.length, 0);
  assert.equal(browser.el.querySelector('.empty'), undefined);
});
