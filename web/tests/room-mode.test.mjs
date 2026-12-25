import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

test('the declared room mode takes precedence over the catalogue and visitor preferences', async (t) => {
  globalThis.location = new URL('https://room.example/');
  const write = (_, __, url) => { location.href = new URL(url, location); };
  globalThis.history = { pushState: write, replaceState: write };
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: new Node('html'), querySelector: () => null, getElementById: () => null,
  });
  const prefix = 'nlh.room@https%3A%2F%2Froom.example.';
  const key = `${prefix}playMoney.guest`;
  const info = { name: 'Room', money_mode: 'play', play_money_default: false };
  const storage = new Map([[key, 'false'], [`${prefix}branding`, JSON.stringify(info)]]);
  globalThis.localStorage = {
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
  };
  const play = { id: 'chips', kind: 'play' };
  const real = { id: 'coin', kind: 'native' };
  let catalogue = [play, real];
  t.mock.method(globalThis, 'fetch', async (url) => {
    switch (new URL(url).pathname) {
      case '/v1/room': return Response.json(info);
      case '/v1/assets': return Response.json(catalogue);
      default: assert.fail(`Unexpected request: ${url}`);
    }
  });

  const { canSwitchMoneyMode, inMode, modeChanged, playMoney, togglePlayMoney } = await import('../js/core/mode.js');
  const { loadRoom } = await import('../js/core/room.js');
  const { loadAssets } = await import('../js/core/store.js');
  const { go } = await import('../js/core/router.js');
  const transitions = [];
  t.after(modeChanged.on(value => transitions.push(value)));

  assert.equal(playMoney(), true, 'cached play-only mode clamps the saved choice and default before assets load');
  await loadAssets();
  assert.equal(canSwitchMoneyMode(), false, 'the room declaration wins over a mixed catalogue');
  go('/?mode=real');
  assert.equal(inMode('chips'), true, 'the room declaration also wins over a link');
  assert.deepEqual(transitions, [], 'asset loading did not change the effective mode');

  go('/?mode=play');
  Object.assign(info, { money_mode: 'real', play_money_default: true });
  await loadRoom();
  assert.equal(canSwitchMoneyMode(), false);
  assert.equal(inMode('coin'), true);
  togglePlayMoney();
  assert.equal(playMoney(), false);
  assert.equal(storage.get(key), 'false', 'a single-mode room cannot change the saved choice');

  catalogue = [real];
  await loadAssets();
  info.money_mode = 'both';
  await loadRoom();
  assert.equal(canSwitchMoneyMode(), true, 'both modes are available even with a stale catalogue');
  assert.equal(playMoney(), true, 'a mixed room honors the explicit preference again');
  togglePlayMoney();
  assert.equal(playMoney(), false);

  info.money_mode = 'unknown';
  await loadRoom();
  assert.equal(canSwitchMoneyMode(), false, 'unknown values fall back to the catalogue');
  catalogue = [play];
  await loadAssets();
  assert.equal(playMoney(), true);

  info.money_mode = 'real';
  await loadRoom();
  assert.equal(playMoney(), false);
  delete info.money_mode;
  await loadRoom();
  assert.equal(playMoney(), true, 'an older server response clears the cached declaration');
  assert.deepEqual(transitions, [false, true, false, true, false, true]);
});
