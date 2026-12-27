import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

const CLIENT = { id: 'client', name: 'Claude Code', verified: false };
const saved = new Map();
globalThis.Node = Node;
globalThis.window = new EventTarget();
globalThis.location = Object.assign(new URL('https://room.example/authorize?request=r1'), { assign: (url) => visited.push(url) });
globalThis.localStorage = { getItem: (key) => saved.get(key) ?? null, setItem: (key, value) => saved.set(key, value), removeItem: (key) => saved.delete(key) };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  head: new Node('head'),
  documentElement: new Node('html'),
  createElement: tag => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
  querySelector: () => new Node('meta'),
  querySelectorAll: () => [],
});
const visited = [];
const { session } = await import('../js/core/session.js');
const { mountAuthorize } = await import('../js/screens/authorize.js');
const tick = async () => { for (let i = 0; i < 4; i += 1) await new Promise(setImmediate); };
const key = (id, more = {}) => ({ id, name: id, default: false, apps: [], ...more });

/** Opens the page for a signed-in player with these keys; returns its root and what was approved. */
async function open(t, keys, max = 5, answer = () => Response.json({ redirect_to: 'https://client.example/cb' })) {
  t.mock.getter(session, 'signedIn', () => true);
  t.mock.getter(session, 'id', () => 'alice');
  t.mock.getter(session, 'name', () => 'Alice');
  const approved = [];
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const { pathname } = new URL(url);
    if (pathname === '/v1/me/agent-keys') return Response.json({ keys, max });
    if (pathname === '/v1/oauth/requests/r1') return Response.json({ client: CLIENT, redirect_host: 'client.example' });
    assert.equal(pathname, '/v1/oauth/requests/r1/approve');
    approved.push(JSON.parse(init.body));
    return answer();
  });
  const root = new Node('main');
  const page = mountAuthorize(root, { params: new URLSearchParams('request=r1') });
  t.after(() => page.destroy());
  await tick();
  return { root, approved, allow: () => (root.querySelector('.auth-allow').click(), tick()) };
}

test('a new app gets an agent of its own, named after it', async (t) => {
  const { root, approved, allow } = await open(t, [key('main', { default: true }), key('laptop')]);
  const select = root.querySelector('select');
  assert.equal(select.querySelectorAll('option').length, 3);
  assert.equal(root.querySelector('.auth-agent').querySelector('input').value, 'Claude Code');
  await allow();
  assert.deepEqual(approved, [{ new_agent: 'Claude Code' }]);
});

test('an app that connects again keeps its agent, and another one can be picked', async (t) => {
  const { root, approved, allow } = await open(t, [key('main', { default: true }), key('laptop', { apps: [{ id: 'a', client_id: 'client' }] })],
    5, () => Response.json({ error: 'internal', message: 'no' }, { status: 500 }));
  await allow();
  const select = root.querySelector('select');
  select.value = 'main';
  select.dispatchEvent(new Event('change'));
  await allow();
  assert.deepEqual(approved, [{ agent_key: 'laptop' }, { agent_key: 'main' }]);
});

test('at the limit the default agent is offered instead of a new one', async (t) => {
  const { root, approved, allow } = await open(t, [key('main', { default: true }), key('laptop')], 1);
  const last = root.querySelectorAll('option').at(-1);
  assert.ok(last.disabled || last.hasAttribute?.('disabled'));
  await allow();
  assert.deepEqual(approved, [{ agent_key: 'main' }]);
});
