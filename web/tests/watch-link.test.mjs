import assert from 'node:assert/strict';
import test from 'node:test';

const origin = 'https://room.example';
const id = '01234567-89ab-cdef-0123-456789abcdef';
const table = `/table/${id}`;
const key = `nlh_agent_${'A'.repeat(43)}`;
const href = `${origin}${table}?lang=en#agent_key=${key}`;
const storage = new Map();
globalThis.document = { documentElement: {} };
globalThis.location = new URL(origin);
globalThis.localStorage = {
  getItem: name => storage.get(name) ?? null,
  setItem: (name, value) => storage.set(name, value),
  removeItem: name => storage.delete(name),
};

const { takeWatchKey } = await import('../js/core/watch-link.js');
const { session } = await import('../js/core/session.js');
const { roomKey } = await import('../js/core/server.js');
const api = await import('../js/core/api.js');

function loadLink(t, url = href) {
  const page = new URL(url);
  const history = { state: { kept: true } };
  history.replaceState = t.mock.fn((_, __, next) => { page.href = new URL(next, page).href; });
  const credential = takeWatchKey(page, history);
  return { credential, page, history };
}

test('cash and tournament links remove the fragment and keep path, language and state', t => {
  for (const path of [table, `/tournament/${id}`, `/tournament/${id}/table/2`]) {
    const { credential, page, history } = loadLink(t, `${origin}${path}/?lang=en#agent_key=${key}`);
    assert.equal(credential, key);
    assert.equal(page.href, `${origin}${path}/?lang=en`);
    assert.deepEqual(history.replaceState.mock.calls[0].arguments, [history.state, '', `${path}/?lang=en`]);
  }
});

test('an owner key, duplicate, wrong origin, plaintext or non-game link never supplies a key', t => {
  for (const invalid of [
    `${origin}${table}#agent_key=nlh_${'A'.repeat(43)}`,
    `${href}&agent_key=${key}`,
    `${href}%0a`,
    href.replace('room.example', 'wrong.example'),
    href.replace('https:', 'http:'),
    href.replace(table, '/profile'),
  ]) {
    const { credential, page } = loadLink(t, invalid);
    assert.equal(credential, null);
    assert.equal(page.hash, '');
  }
  assert.equal(loadLink(t, `${origin}${table}?agent_key=${key}`).credential, undefined);
  assert.equal(loadLink(t, `${origin}${table}#screen`).page.hash, '#screen');
});

test('a watch link authenticates by header and keeps the session out of storage', async t => {
  const { credential, page } = loadLink(t);
  const fetch = t.mock.method(globalThis, 'fetch', async () => {
    assert.equal(page.hash, '');
    return Response.json({ id, name: 'Agent' });
  });
  t.after(() => { session.signOut(); storage.clear(); });

  assert.equal(await session.signInFromWatchLink(credential), true);
  assert.equal(session.id, id);
  assert.equal(session.token, key);
  assert.equal(storage.has(roomKey('session')), false);
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url, `${origin}/v1/me`);
  assert.equal(options.headers.authorization, `Bearer ${key}`);
  assert.equal(options.redirect, 'error');
  await api.fetchTable(id);
  assert.equal(fetch.mock.calls[1].arguments[1].headers.authorization, `Bearer ${key}`);

  // Signing out of this tab doesn't erase a login made in another tab.
  storage.set(roomKey('session'), 'another tab');
  session.signOut();
  assert.equal(storage.get(roomKey('session')), 'another tab');
});

test('a watch link cannot replace an active account and invalid keys leave the viewer signed out', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async (_, { headers }) => headers.authorization === 'Bearer existing'
    ? Response.json({ id, name: 'Existing' })
    : Response.json({}, { status: 401 }));
  t.after(() => { session.signOut(); storage.clear(); });
  await session.signIn('existing');
  assert.equal(await session.signInFromWatchLink(key), false);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(JSON.parse(storage.get(roomKey('session'))).token, 'existing');

  session.signOut();
  await assert.rejects(session.signInFromWatchLink(key), { status: 401 });
  assert.equal(session.signedIn, false);
  assert.equal(storage.has(roomKey('session')), false);
});
