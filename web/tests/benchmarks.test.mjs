import assert from 'node:assert/strict';
import test from 'node:test';
import { benchmarkPath, benchmarkQuery, filterDefaults, FILTER_DEFAULTS, PAGE_SIZE, readFilters, readOffset, searchPending } from '../js/core/benchmarks.js';

test('leaderboard covers both inclusive dates in UTC, even across a local DST transition', (t) => {
  const timezone = process.env.TZ;
  process.env.TZ = 'America/Los_Angeles';
  t.after(() => {
    if (timezone === undefined) delete process.env.TZ;
    else process.env.TZ = timezone;
  });
  const query = benchmarkQuery(new URLSearchParams({ from: '2026-03-07', to: '2026-03-08' }), 0);
  assert.equal(+query.get('from'), Date.UTC(2026, 2, 7));
  assert.equal(+query.get('to'), Date.UTC(2026, 2, 9));
});

test('pagination keeps filters, trims the player and omits empty fields', () => {
  const filters = new URLSearchParams({ player: ' A&B ', players: 'agent', kind: 'cash', sort: 'hands', order: 'asc', min_hands: '500', asset: '', from: '', to: '' });
  assert.deepEqual(Object.fromEntries(benchmarkQuery(filters, PAGE_SIZE)), {
    player: 'A&B', mode: 'agent', kind: 'cash', sort: 'hands', order: 'asc',
    min_hands: '500', limit: String(PAGE_SIZE), offset: String(PAGE_SIZE),
  });
});

test('filters read from the address ignore unknown choices and trim text', () => {
  const filters = readFilters(new URLSearchParams({ players: 'robot', kind: 'cash', sort: 'hands', order: 'up', player: ' Ann ', other: 'x' }));
  assert.deepEqual(filters, { ...FILTER_DEFAULTS, kind: 'cash', sort: 'hands', player: 'Ann' });
  assert.deepEqual(readFilters(new URLSearchParams()), FILTER_DEFAULTS);
});

test('addresses omit defaults and round-trip through the filters', () => {
  assert.equal(benchmarkPath(FILTER_DEFAULTS), '/benchmarks');
  const filters = { ...FILTER_DEFAULTS, players: 'agent', player: 'A&B', order: 'asc' };
  const path = benchmarkPath(filters, PAGE_SIZE);
  assert.equal(path, `/benchmarks?players=agent&player=A%26B&order=asc&offset=${PAGE_SIZE}`);
  assert.deepEqual(readFilters(new URL(path, 'http://x').searchParams), filters);
});

test('canonical filters and offsets use API bounds and discard equivalent defaults', () => {
  const params = new URLSearchParams('offset=00025&mode=all&unused=x&kind=cash&min_hands=001&asset=CHIPS&from=2026-02-29&to=2026-02-28&kind=tournament');
  assert.equal(benchmarkPath(readFilters(params), readOffset(params)), '/benchmarks?kind=cash&to=2026-02-28&min_hands=1&offset=25');
  assert.equal(benchmarkPath({ min_hands: '0025', player: '  Eve  ', asset: 'chip-2', unused: 'x' }), '/benchmarks?asset=chip-2&player=Eve&min_hands=25');
  for (const value of ['4294967296', '0.1', '-1', '1e2']) {
    assert.equal(readOffset(new URLSearchParams({ offset: value })), 0);
    assert.equal(benchmarkPath({ min_hands: value }, value), '/benchmarks');
  }
});

test('the default minimum is sent to the API, but players can request a smaller sample', () => {
  const queryFor = search => benchmarkQuery(Object.entries(readFilters(new URLSearchParams(search))), 0);
  assert.equal(queryFor('').get('min_hands'), '100');
  assert.equal(queryFor('min_hands=1').get('min_hands'), '1');
  assert.equal(benchmarkPath({ min_hands: '100' }), '/benchmarks');
});

test('the search button is offered only for text that is not applied yet', () => {
  assert.equal(searchPending('', ''), false);
  assert.equal(searchPending('   ', ''), false);
  assert.equal(searchPending('bob', ''), true);
  assert.equal(searchPending(' bob ', 'bob'), false, 'the applied filter is trimmed');
  assert.equal(searchPending('bobby', 'bob'), true);
  assert.equal(searchPending('', 'bob'), true, 'a cleared box differs from the applied filter');
});

test('the player filter never uses `mode`, the play-money view parameter', async () => {
  const { VIEW_KEYS } = await import('../js/core/routes.js');
  for (const key of Object.keys(FILTER_DEFAULTS)) assert.ok(!VIEW_KEYS.includes(key), key);
});

test('a room that ranks models keeps its plain address and names any other ranking', () => {
  const models = filterDefaults('models');
  assert.equal(models.players, 'key');
  assert.deepEqual(filterDefaults('unknown'), FILTER_DEFAULTS);
  assert.deepEqual(readFilters(new URLSearchParams(), models), models);
  assert.equal(benchmarkPath(models, 0, models), '/benchmarks');
  const all = { ...models, players: 'all' };
  assert.equal(benchmarkPath(all, 0, models), '/benchmarks?players=all');
  assert.deepEqual(readFilters(new URLSearchParams('players=all'), models), all);
});
