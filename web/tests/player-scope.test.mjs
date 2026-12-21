import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

globalThis.location = new URL('https://room.example/');
globalThis.Node = globalThis.Element = Node;
globalThis.window = new EventTarget();
globalThis.history = { replaceState: (_, __, path) => { location.href = new URL(path, location); } };
globalThis.localStorage = { getItem: () => null };
globalThis.document = Object.assign(new EventTarget(), {
  head: new Node('head'), body: new Node('body'), documentElement: new Node('html'),
  querySelector: selector => document.head.querySelector(selector), querySelectorAll: () => [],
  createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag),
});
const description = new Node('meta');
description.setAttribute('name', 'description');
document.head.append(description);

const { mountPlayer } = await import('../js/screens/player.js');
const { loadPlayer } = await import('../js/core/players.js');
const { loadAssets } = await import('../js/core/store.js');
const { parse } = await import('../js/core/router.js');
const { setPlayMoney } = await import('../js/core/mode.js');
const tick = () => new Promise(setImmediate);
const owner = '7c877136-29f5-43ab-9c5c-0b12c4f38ed9';
const key = 'bd0eefa4-16f7-4d0b-b46e-bc58c08d684e';
const otherKey = '8b530505-f5a5-44a7-b1ae-6bfdd81ffb31';
const ownerPath = `/player/${owner}`;
const profileAPI = `/v1/players/${owner}`;
const routeForKey = (value = key) => parse(new URL(`${ownerPath}?benchmark_key=${value}`, location));
const whole = { id: owner, name: 'Alice', created_at: 0, hands_played: 999, segments: [] };
const stats = Object.fromEntries(['vpip', 'pfr', 'three_bet', 'ats', 'fold_to_three_bet', 'aggression', 'flop_cbet', 'wtsd', 'wsd', 'bb_per_100']
  .map(metric => [metric, { sample_size: 3, rate: 0, ...(metric === 'bb_per_100' ? {} : { count: 0 }) }]));

test('the model scope uses the returned profile and follows hands pagination, chart dates and money mode', async t => {
  const assets = [{ id: 'practice', kind: 'play' }, { id: 'coin', kind: 'native' }];
  const scoped = { ...whole, benchmark_key: { id: key, name: 'Model One' }, hands_played: 3, stats,
    segments: [{ asset: 'coin', table_id: 'table-a', dealt: 2, small_blind: 1, big_blind: 2, stats }] };
  const hand = { id: 'hand-a', hand_number: 1, ended_at: 0, asset: 'coin', small_blind: 1, big_blind: 2, pot: 8, players: [] };
  const queries = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { pathname, searchParams } = new URL(url);
    queries.push([pathname, searchParams]);
    if (pathname === profileAPI) {
      assert.equal(options.headers.authorization, undefined);
      return Response.json(searchParams.has('benchmark_key') ? scoped : whole);
    }
    if (pathname === '/v1/assets') return Response.json(assets);
    if (pathname === '/v1/benchmarks') return Response.json({ players: [
      { id: owner, hands: 999, bb_per_100: 100 }, { id: key, hands: 3, bb_per_100: -12.5 },
    ] });
    assert.equal(pathname, '/v1/hands');
    if (searchParams.get('money') === 'play') return Response.json({ hands: [] });
    return Response.json(searchParams.has('before') ? { hands: [{ ...hand, id: 'hand-b', hand_number: 2 }] } : { hands: [hand], next: 'next@cursor' });
  });
  await loadAssets();
  const root = new Node('div');
  const screen = mountPlayer(root, routeForKey());
  t.after(() => { screen.destroy(); setPlayMoney(false); });
  await tick();

  const find = path => queries.filter(([pathname]) => pathname === path).map(([, params]) => Object.fromEntries(params));
  assert.deepEqual(find(profileAPI), [{ benchmark_key: key }]);
  assert.match(root.querySelector('.identity').textContent, /Model only: Model One/);
  assert.match(root.querySelector('.sample-size').textContent, /3 hands played/i);
  assert.ok(root.querySelector('.player-scorecard'));
  assert.ok(root.querySelector('.note-popup'), 'the note still belongs to the owner');
  assert.ok(root.querySelectorAll('a').some(link => link.getAttribute('href') === ownerPath));
  assert.equal(find('/v1/benchmarks').length, 6);
  for (const query of find('/v1/benchmarks')) {
    assert.equal(query.mode, 'key');
    assert.equal(query.player, key);
    assert.equal(query.money, 'real');
    assert.equal(Number(query.to) - Number(query.from), 7 * 86_400_000);
  }
  assert.match(root.querySelector('.player-trend').textContent, /3 hands/);
  assert.doesNotMatch(root.querySelector('.player-trend').textContent, /999/, 'ignore weekly rows belonging to a different ID');
  const request = { limit: '20', player: owner, benchmark_key: key, money: 'real' };
  assert.deepEqual(find('/v1/hands'), [request]);
  root.querySelector('.hand-more').querySelector('button').click();
  await tick();
  assert.deepEqual(find('/v1/hands'), [request, { ...request, before: 'next@cursor' }]);
  assert.equal(root.querySelectorAll('a[role="listitem"]').length, 2);

  setPlayMoney(true);
  await tick();
  assert.deepEqual(find('/v1/hands').at(-1), { ...request, money: 'play' });
  assert.match(root.querySelector('.player-recent').textContent, /No hands for this model/);
  assert.deepEqual(await loadPlayer(owner), whole, 'the model has not populated the full profile cache');
  assert.deepEqual(find(profileAPI), [{ benchmark_key: key }, {}]);
});

test('a denied, mismatched or silently ignored scope never uses the full profile or fetches its sections', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    calls.push([pathname, searchParams.get('benchmark_key')]);
    assert.equal(pathname, profileAPI);
    switch (searchParams.get('benchmark_key')) {
      case key: return Response.json({ message: 'Not found' }, { status: 404 });
      case otherKey: return Response.json({ ...whole, benchmark_key: { id: key, name: 'Wrong model' } });
      default: return Response.json(whole);
    }
  });
  assert.deepEqual(await loadPlayer(owner), whole, 'the full profile is already cached');
  const before = calls.length;
  for (const value of [key, otherKey, '']) {
    const root = new Node('div');
    const screen = mountPlayer(root, routeForKey(value));
    await tick();
    assert.equal(root.querySelector('.identity'), undefined);
    assert.equal(root.querySelector('.player-recent'), undefined);
    assert.match(root.textContent, /Model profile unavailable/);
    assert.equal(root.querySelector('a').getAttribute('href'), ownerPath);
    screen.destroy();
  }
  assert.deepEqual(calls.slice(before), [[profileAPI, key], [profileAPI, otherKey], [profileAPI, '']]);
});

test('a transient profile error offers a scoped retry and a separate link to the full profile', async t => {
  const calls = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const { pathname, searchParams } = new URL(url);
    calls.push([pathname, searchParams.get('benchmark_key')]);
    return Response.json({ message: 'Temporarily unavailable' }, { status: 503 });
  });
  const root = new Node('div');
  const screen = mountPlayer(root, routeForKey());
  t.after(() => screen.destroy());
  await tick();
  assert.match(root.textContent, /Temporarily unavailable/);
  assert.equal(root.querySelector('a').getAttribute('href'), ownerPath);
  root.querySelector('.empty').querySelector('button').click();
  await tick();
  assert.deepEqual(calls, [[profileAPI, key], [profileAPI, key]]);
});
