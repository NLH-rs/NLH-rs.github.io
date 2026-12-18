import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

test('the masthead carries the one play-money switch, only while both kinds of money exist', async (t) => {
  globalThis.location = new URL('https://room.example/');
  globalThis.history = { replaceState: (_, __, url) => { location.href = new URL(url, location); } };
  globalThis.Node = globalThis.Element = Node;
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const storage = new Map();
  globalThis.localStorage = { getItem: name => storage.get(name) ?? null, setItem: (name, value) => storage.set(name, value) };
  globalThis.document = Object.assign(new EventTarget(), {
    body: new Node('body'), documentElement: new Node('html'),
    querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
    createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag),
  });
  const dock = new Node('nav');
  document.body.append(dock);
  let catalogue = [{ id: 'play', kind: 'play' }];
  const room = { name: 'NLH', play_money_default: true };
  t.mock.method(globalThis, 'fetch', async (url) => Response.json(url.endsWith('/v1/room') ? room : catalogue));

  const { paintDock } = await import('../js/ui/dock.js');
  const { loadRoom } = await import('../js/core/room.js');
  const { loadAssets } = await import('../js/core/store.js');
  const { playMoney } = await import('../js/core/mode.js');
  const route = { name: 'lobby', section: 'cash', params: new URLSearchParams(), view: new URLSearchParams() };
  const control = () => dock.querySelectorAll('.play-control')[0];

  await loadAssets();
  paintDock(dock, route);
  assert.equal(control(), undefined, 'a room with one kind of money has no switch');

  catalogue = [{ id: 'play', kind: 'play' }, { id: 'coin', kind: 'native' }];
  await loadAssets();
  assert.ok(control(), 'both kinds: the switch appears without repainting the dock');
  assert.equal(dock.querySelectorAll('.play-control').length, 1);
  assert.equal(control().getAttribute('aria-pressed'), String(playMoney()));
  const before = playMoney();

  control().focus();
  control().click();
  assert.equal(playMoney(), !before);
  assert.equal(control().getAttribute('aria-pressed'), String(!before), 'the pressed state follows the mode');
  assert.equal(document.activeElement, control(), 'the same element keeps focus');

  paintDock(dock, { ...route, section: 'tournaments' });
  assert.equal(dock.querySelectorAll('.play-control').length, 1, 'every page has the same single switch');

  room.money_mode = playMoney() ? 'play' : 'real';
  await loadRoom();
  assert.equal(playMoney(), !before, 'a late room answer can leave the effective mode unchanged');
  assert.equal(control(), undefined, 'the room declaration hides the switch even when the mode did not change');
  room.money_mode = 'both';
  await loadRoom();
  assert.ok(control(), 'a mixed declaration restores the switch without changing the preference');

  delete room.money_mode;
  await loadRoom();
  catalogue = [{ id: 'coin', kind: 'native' }];
  await loadAssets();
  assert.equal(control(), undefined, 'the switch leaves when a kind of money does');
});
