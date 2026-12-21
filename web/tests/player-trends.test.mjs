import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = new URL('https://room.example/');
globalThis.localStorage = { getItem: () => null };
globalThis.window = new EventTarget();
globalThis.document = { documentElement: {} };

const { weeklyPlayerResults } = await import('../js/core/player-trends.js');
const player = '7c877136-29f5-43ab-9c5c-0b12c4f38ed9';
const now = Date.parse('2026-03-07T23:59:59Z');

test('weekly results use disjoint UTC windows, the exact account, and the selected money mode', async t => {
  const queries = [];
  const samples = [
    [], [{ id: player, hands: 17, bb_per_100: -8.25 }], [],
    [{ id: 'other-player', hands: 25, bb_per_100: 99 }],
    [{ id: player, hands: 12, bb_per_100: 0 }], [{ id: player, hands: 5, bb_per_100: 14 }],
  ];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const request = new URL(url);
    assert.equal(request.pathname, '/v1/benchmarks');
    assert.equal(options.headers.authorization, undefined);
    queries.push(request.searchParams);
    return Response.json({ players: samples[queries.length - 1] });
  });
  const weeks = await weeklyPlayerResults(player, 'play', now);
  assert.equal(queries.length, 6);
  for (const [i, q] of queries.entries()) {
    assert.equal(q.get('player'), player);
    assert.equal(q.get('money'), 'play');
    assert.equal(q.get('limit'), '1');
    assert.equal(q.get('min_hands'), '1');
    assert.equal(Number(q.get('to')) - Number(q.get('from')), 7 * 86_400_000);
    if (i) assert.equal(q.get('from'), queries[i - 1].get('to'));
  }
  assert.equal(new Date(Number(queries[0].get('from'))).toISOString(), '2026-01-25T00:00:00.000Z');
  assert.equal(new Date(Number(queries.at(-1).get('to'))).toISOString(), '2026-03-08T00:00:00.000Z');
  assert.equal(weeks.at(-1).through, Date.parse('2026-03-07T00:00:00Z'));
  assert.deepEqual(weeks.map(({ hands, rate }) => [hands, rate]), [[0, null], [17, -8.25], [0, null], [0, null], [12, 0], [5, 14]]);
});

test('a failed query is not rendered as a week with no hands', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: 'invalid_query' }, { status: 400 }));
  await assert.rejects(weeklyPlayerResults(player, 'real', now), { code: 'invalid_query' });
});
