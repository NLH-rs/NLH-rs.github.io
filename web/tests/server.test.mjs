import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { selectServer, serverOrigin } from '../js/core/server-url.js';

const A = 'https://room-a.example';
const B = 'https://room-b.example';
const page = new URL(`https://play.example/project/?server=${encodeURIComponent(B)}#/profile?42`);
const key = (server, kind) => `nlh.room@${encodeURIComponent(server)}.${kind}`;
const oldSession = JSON.stringify({ token: 'old-unscoped-key', id: 'old' });
const storage = new Map([
  ['nlh.server', A],
  ['nlh.session', oldSession],
  [key(A, 'session'), JSON.stringify({ token: 'a-key', id: 'a' })],
  [key(A, 'branding'), JSON.stringify({ name: 'Room A' })],
  [key(B, 'branding'), JSON.stringify({ name: 'Room B' })],
]);
const invitations = new Map([[key(A, 'invitation'), '11']]);
const asStorage = (map) => ({
  getItem: (k) => map.get(k) ?? null,
  setItem: (k, value) => map.set(k, value),
  removeItem: (k) => map.delete(k),
});
globalThis.location = page;
globalThis.document = { documentElement: {} };
globalThis.localStorage = asStorage(storage);
globalThis.sessionStorage = asStorage(invitations);
const config = new URL('../config.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (resolved.url !== config) return resolved;
    const source = `export const WEB_MODE = 'standalone', SERVER_PRESET = '${B}', PUBLIC_CLIENT_URL = 'https://play.example/project/';`;
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
const server = await import('../js/core/server.js');
const router = await import('../js/core/router.js');
const api = await import('../js/core/api.js');
const { session } = await import('../js/core/session.js');
const invite = await import('../js/core/invitations.js');
const { room } = await import('../js/core/room.js');
hooks.deregister();

test('server URL validates origins and allows only loopback over HTTP', () => {
  assert.equal(serverOrigin(' https://EXAMPLE.test:443/ '), 'https://example.test');
  assert.equal(serverOrigin('http://localhost:8888'), 'http://localhost:8888');
  assert.equal(serverOrigin('http://[::1]:8888'), 'http://[::1]:8888');
  assert.equal(serverOrigin('room.test'), 'https://room.test');
  assert.equal(serverOrigin('room.test:8443'), 'https://room.test:8443');
  for (const value of ['', 'room.test/deck', 'user@room.test', '//room.test', 'https://room.test//', 'https://room.test/deck', 'https://room.test?',
    'https://room.test#', 'https://room.test@other.test', 'https://@room.test', 'https:\\\\room.test',
    'https://a;b.test', 'http://192.168.1.1', 'http://localhost.evil.test', 'file:///etc/hosts']) {
    assert.equal(serverOrigin(value), null, value);
  }
});

test('standalone precedence: URL, saved origin, build preset, unconfigured', () => {
  const choice = (query, saved, preset, mode = 'standalone') => selectServer({
    mode, saved, preset, page: new URL(`https://play.example/${query}`),
  });
  assert.deepEqual(choice('?server=https://room-b.example', A, A), { origin: B, invalid: false });
  assert.deepEqual(choice('?server=room-b.example', A, A), { origin: B, invalid: false });
  assert.deepEqual(choice('', A, B), { origin: A, invalid: false });
  assert.deepEqual(choice('', 'bad', B), { origin: B, invalid: false });
  assert.deepEqual(choice('#/profile?server=https://room-b.example'), { origin: null, invalid: false });
  for (const query of ['?server=', '?server=http://room-b.example', `?server=${A}&server=${B}`]) {
    assert.deepEqual(choice(query, A, B), { origin: null, invalid: true });
  }
  assert.deepEqual(choice(`?server=${A}`, A, B, 'hosted'), { origin: 'https://play.example', invalid: false });
});

test('hash and slash links preserve server selection without leaking it into route params', () => {
  const target = router.linkHref('/authorize?request=secret');
  const url = new URL(target);
  assert.equal(url.pathname, '/project/');
  assert.equal(url.searchParams.get('server'), B);
  assert.equal(url.hash, '#/authorize?request=secret');
  assert.deepEqual([...router.parse(url).params], [['request', 'secret']]);
  assert.equal(router.linkHref('/skill.md?42'), '/skill.md?42');
  assert.equal(router.linkHref('https://external.example/'), 'https://external.example/');
  const slash = server.clientURL(page, '/profile?42', B, false);
  assert.equal(slash.pathname, '/profile');
  assert.equal(slash.search, `?42&server=${encodeURIComponent(B)}`);
  assert.equal(router.invitationSearch(slash, false, true), '?42');
  const authorize = new URL(`/authorize?server=${encodeURIComponent(B)}&request=1`, page);
  assert.deepEqual([...router.parse(authorize, false, true).params], [['request', '1']]);
  assert.equal(router.invitationSearch(new URL('/?42#/profile', page)), '?42');
});

test('standalone links drop only redundant preset selection; share links still pin it', () => {
  storage.delete('nlh.server');
  try {
    const internal = router.linkHref('/benchmarks?kind=cash');
    assert.equal(internal, 'https://play.example/project/#/benchmarks?kind=cash');
    assert.equal(server.serverFor(new URL(internal)).origin, B);
    assert.equal(server.publicRoute('/benchmarks?kind=cash'), `https://play.example/project/?server=${encodeURIComponent(B)}#/benchmarks?kind=cash`);
    assert.equal(page.searchParams.get('server'), B, 'rendering links does not rewrite the incoming explicit room');
  } finally {
    storage.set('nlh.server', A);
  }
});

test('canonicalizing a route removes only a redundant preset room parameter', () => {
  globalThis.history = { replaceState: (_, __, path) => { page.href = new URL(path, page).href; } };
  const old = page.href;
  try {
    router.replaceRoute('/benchmarks?order=asc');
    assert.equal(page.searchParams.get('server'), B, 'a saved different room requires the override');
    storage.delete('nlh.server');
    router.replaceRoute('/benchmarks?order=asc');
    assert.equal(page.search, '', 'the preset restores the room without address parameters');
    assert.equal(page.hash, '#/benchmarks?order=asc');
  } finally {
    storage.set('nlh.server', A);
    page.href = old;
    delete globalThis.history;
  }
});

test('URL-selected room has only its own session, branding and invitation storage', async (t) => {
  assert.equal(server.API_ORIGIN, B);
  assert.equal(room.name, 'Room B');
  assert.equal(session.signedIn, false);
  assert.equal(invite.invitedBy, 42);
  assert.equal(invite.invitationLink('/profile?old=secret#bad', 42),
    `https://play.example/project/?server=${encodeURIComponent(B)}#/profile?42`);
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({}));
  await api.get('/v1/me');
  assert.equal(fetch.mock.calls[0].arguments[0], `${B}/v1/me`);
  assert.equal(fetch.mock.calls[0].arguments[1].headers.authorization, undefined);
  // Mutating storage or the address does not change a running document's API.
  storage.set('nlh.server', A);
  page.search = `?server=${A}`;
  session.adopt({ token: 'b-key', id: 'b', name: 'B' });
  await api.get('/v1/me');
  assert.equal(fetch.mock.calls[1].arguments[0], `${B}/v1/me`);
  assert.equal(fetch.mock.calls[1].arguments[1].headers.authorization, 'Bearer b-key');
  assert.equal(JSON.parse(storage.get(key(A, 'session'))).token, 'a-key');
  assert.equal(JSON.parse(storage.get(key(B, 'session'))).token, 'b-key');
  assert.equal(storage.get('nlh.session'), oldSession);
  assert.equal(invitations.get(key(A, 'invitation')), '11');
  assert.equal(invitations.has(key(B, 'invitation')), false);
});
