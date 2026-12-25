import assert from 'node:assert/strict';
import test, { mock } from 'node:test';

// The connection watches itself with timers; each test moves them by hand.
mock.timers.enable({ apis: ['setTimeout'] });

globalThis.document = Object.assign(new EventTarget(), { documentElement: {} });
globalThis.location = new URL('https://room.example/');
globalThis.localStorage = { getItem: () => null };
globalThis.window = new EventTarget();
globalThis.history = { replaceState() {} };
const { live } = await import('../js/core/live.js');
const { Feed, tableFeed } = await import('../js/core/store.js');

class Socket extends EventTarget {
  static OPEN = 1;
  static latest;
  readyState = Socket.OPEN;
  sent = [];
  constructor() {
    super();
    Socket.latest = this;
  }
  send(raw) { this.sent.push(JSON.parse(raw)); }
  close() {}
  frame(frame) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frame) })); }
}
globalThis.WebSocket = Socket;

function connect() {
  live.restart();
  Socket.latest.dispatchEvent(new Event('open'));
  return Socket.latest;
}

test('push supersedes an older HTTP reply, including a late 404', async t => {
  const socket = connect();
  const feed = new Feed('account', ({ signal }) => {
    request.signal = signal;
    return request.promise;
  }, { gated: false });
  let request;
  const events = [];
  t.after(feed.use(value => events.push(value)));
  for (const type of ['snapshot', 'update']) {
    request = Promise.withResolvers();
    const reading = feed.refresh();
    socket.frame({ type, topic: 'account', data: { type } });
    assert.ok(request.signal.aborted);
    if (type === 'snapshot') request.resolve({ type: 'stale' });
    else request.reject({ status: 404 });
    await reading;
    assert.deepEqual(feed.value, { type });
    assert.equal(feed.gone, false);
  }
  assert.deepEqual(events, [{ type: 'snapshot' }, { type: 'update' }]);
});

test('an unsupported subscription polls only that topic until push resumes', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const socket = connect();
  const lobby = t.mock.fn(async () => []);
  const table = t.mock.fn(async () => ({}));
  const deliver = t.mock.fn();
  t.after(live.follow('lobby', { poll: lobby, deliver }));
  t.after(live.follow('table:one', { poll: table, deliver }));
  socket.frame({ type: 'error', topic: 'table:one', code: 'too_many_subscriptions' });
  await new Promise(setImmediate);
  assert.equal(table.mock.callCount(), 1);
  t.mock.timers.tick(3100);
  assert.equal(table.mock.callCount(), 2);
  socket.frame({ type: 'snapshot', topic: 'table:one', data: { revision: 2 } });
  t.mock.timers.tick(6000);
  assert.equal(table.mock.callCount(), 2);
  assert.equal(lobby.mock.callCount(), 0);
});

test('only the last reader releases a table, closed games cannot replay cached cards', t => {
  const socket = connect();
  const feed = tableFeed('a');
  const values = [];
  const first = feed.use(value => values.push(value));
  const second = feed.use(() => {});
  t.after(first);
  t.after(second);
  assert.deepEqual(socket.sent, [{ op: 'subscribe', topic: 'table:a' }]);
  assert.ok(feed.offer({ revision: 2 }));
  assert.ok(!feed.offer({ revision: 1 }));
  assert.ok(!feed.offer({}));
  assert.ok(feed.offer({ revision: 2, buy_in: 100 }));
  socket.frame({ type: 'error', topic: 'table:a', code: 'not_found' });
  assert.equal(feed.value, null);
  assert.equal(feed.gone, true);
  assert.deepEqual(values, [{ revision: 2 }, { revision: 2, buy_in: 100 }, null]);
  first();
  assert.equal(tableFeed('a'), feed);
  second();
  assert.notEqual(tableFeed('a'), feed);
  assert.equal(socket.sent[1].op, 'unsubscribe');
  feed.reset();
  assert.equal(feed.gone, false);
});

test('restart discards a previous viewer’s socket and in-progress poll', async t => {
  const old = connect();
  const reply = Promise.withResolvers();
  const deliver = t.mock.fn();
  t.after(live.follow('lobby', { poll: () => reply.promise, deliver }));
  const reading = live.refresh('lobby');
  const current = connect();
  old.frame({ type: 'update', topic: 'lobby', data: 'old socket' });
  reply.resolve('old poll');
  await reading;
  current.frame({ type: 'snapshot', topic: 'lobby', data: 'current' });
  assert.deepEqual(deliver.mock.calls.map(c => c.arguments[0]), ['current']);
});

test('a socket that went silent is replaced, a quiet one that answers is kept', t => {
  const socket = connect();
  t.after(live.follow('lobby', { poll: async () => [], deliver() {} }));
  mock.timers.tick(19_000);
  socket.frame({ type: 'update', topic: 'lobby', data: [] });
  mock.timers.tick(19_000);
  assert.ok(!socket.sent.some(({ op }) => op === 'ping'), 'traffic is proof enough');
  mock.timers.tick(1_000);
  assert.equal(socket.sent.at(-1).op, 'ping');
  socket.frame({ type: 'pong' });
  mock.timers.tick(19_000);
  assert.equal(Socket.latest, socket);
  mock.timers.tick(1_000);
  mock.timers.tick(8_000);
  assert.notEqual(Socket.latest, socket);
  Socket.latest.dispatchEvent(new Event('open'));
  assert.deepEqual(Socket.latest.sent, [{ op: 'subscribe', topic: 'lobby' }]);
});

test('waking up or getting the network back asks at once', () => {
  for (const wake of [
    () => { document.visibilityState = 'visible'; document.dispatchEvent(new Event('visibilitychange')); },
    () => window.dispatchEvent(new Event('online')),
  ]) {
    const socket = connect();
    wake();
    assert.deepEqual(socket.sent, [{ op: 'ping' }]);
    mock.timers.tick(8_000);
    assert.notEqual(Socket.latest, socket);
    const waiting = Socket.latest;
    wake();
    assert.notEqual(Socket.latest, waiting, 'a connection still being made starts over');
  }
});
