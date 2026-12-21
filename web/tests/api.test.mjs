import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.document = { documentElement: {} };
globalThis.location = new URL('https://room.example/?server=https://other.example');
globalThis.localStorage = { getItem: (key) => key === 'nlh.server' ? 'https://other.example' : null };
const api = await import('../js/core/api.js');
const { API_ORIGIN } = await import('../js/core/server.js');

test('public leaderboard never sends the session token', async (t) => {
  api.setToken('session');
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ total: 0, players: [] }));
  await api.fetchBenchmarks(new URLSearchParams({ mode: 'agent' }));
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${API_ORIGIN}/v1/benchmarks?mode=agent`);
  assert.equal(options.headers.authorization, undefined);
});

test('a benchmark-scoped profile is still a public request', async (t) => {
  api.setToken('session');
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await api.fetchPlayer('Alice & Bob', 'bd0eefa4-16f7-4d0b-b46e-bc58c08d684e');
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${API_ORIGIN}/v1/players/Alice%20%26%20Bob?benchmark_key=bd0eefa4-16f7-4d0b-b46e-bc58c08d684e`);
  assert.equal(options.headers.authorization, undefined);
});

test('editing a key sends its owner token and preserves an explicit opt-out', async (t) => {
  api.setToken('owner');
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  const body = { name: 'Laptop', benchmark_label: null };
  await api.patch('/v1/me/agent-keys/key', body);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${API_ORIGIN}/v1/me/agent-keys/key`);
  assert.equal(options.method, 'PATCH');
  assert.equal(options.headers.authorization, 'Bearer owner');
  assert.deepEqual(JSON.parse(options.body), body);
});

test('hosted mode ignores room overrides and never follows redirects with credentials', async (t) => {
  api.setToken('session');
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await api.get('/v1/me');
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, 'https://room.example/v1/me');
  assert.equal(options.headers.authorization, 'Bearer session');
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
});

test('only a rejection of the current session signs the player out', async (t) => {
  const expired = t.mock.fn();
  t.after(api.unauthorized.on(expired));
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'expired' }, { status: 401 }));
  api.setToken('old');
  const late = api.get('/v1/me');
  api.setToken('new');
  await assert.rejects(late, { status: 401 });
  await assert.rejects(api.get('/v1/me', { bearer: 'candidate' }), { status: 401 });
  assert.equal(expired.mock.callCount(), 0);
  await assert.rejects(api.get('/v1/me'), { status: 401 });
  assert.equal(expired.mock.callCount(), 1);
});

test('a successful command from an old viewer never exposes private data to the next one', async t => {
  const response = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', () => response.promise);
  api.setToken('old');
  const command = api.post('/v1/tables/example/actions', { revision: 1 });
  api.setToken('new');
  response.resolve(Response.json({ revision: 2, private: 'previous viewer' }));
  await assert.rejects(command, { name: 'AbortError' });
});
