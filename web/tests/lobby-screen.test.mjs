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
  const empty = game('empty', 'play', 2, 2, 0, 4);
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
  const totals = () => root.querySelector('.totals').querySelectorAll('b').map(node => Number(node.textContent));
  assert.deepEqual(totals(), [1, 3, 1]);

  setPlayMoney(true);
  assert.deepEqual(totals(), [3, 6, 6], 'the hero counts cards, not their underlying tables');
  assert.ok(root.querySelector('[data-tip="Tables: 2 · Open seats: 4"]'));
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
