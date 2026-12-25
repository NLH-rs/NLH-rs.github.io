import assert from 'node:assert/strict';
import test from 'node:test';

test('single-mode rooms show their games regardless of a saved money-mode preference', async (t) => {
  globalThis.location = new URL('https://room.example/');
  globalThis.history = { replaceState: (_, __, url) => { location.href = new URL(url, location); } };
  globalThis.window = new EventTarget();
  globalThis.document = Object.assign(new EventTarget(), { documentElement: {} });
  const key = 'nlh.room@https%3A%2F%2Froom.example.playMoney.guest';
  const storage = new Map([[key, 'false']]);
  globalThis.localStorage = {
    getItem: name => storage.get(name) ?? null,
    setItem: (name, value) => storage.set(name, value),
  };
  const play = { id: 'play', kind: 'play' };
  const real = { id: 'coin', kind: 'native' };
  let catalogue = [play];
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, 'https://room.example/v1/assets');
    return Response.json(catalogue);
  });

  const { canSwitchMoneyMode, inMode, modeChanged, playMoney, setPlayMoney } = await import('../js/core/mode.js');
  const { loadAssets } = await import('../js/core/store.js');
  const transitions = [];
  const stop = modeChanged.on(value => transitions.push(value));
  t.after(stop);

  await loadAssets();
  assert.equal(canSwitchMoneyMode(), false);
  assert.equal(inMode('play'), true, 'saved real-money mode does not hide play-only tables');
  setPlayMoney(false);
  assert.equal(playMoney(), true);

  catalogue = [play, real];
  await loadAssets();
  assert.equal(canSwitchMoneyMode(), true);
  assert.equal(inMode('coin'), true, 'the original preference is restored in a mixed room');
  setPlayMoney(true);
  assert.equal(inMode('play'), true);

  catalogue = [real];
  await loadAssets();
  assert.equal(canSwitchMoneyMode(), false);
  assert.equal(inMode('coin'), true, 'saved play-money mode does not hide real-only tables');
  assert.equal(storage.get(key), 'true');
  assert.deepEqual(transitions, [true, false, true, false]);
});
