import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

globalThis.location = new URL('https://room.example/?lang=en');
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: {},
  createElement: (tag) => Object.assign(new Node(tag), { async play() {} }),
});
globalThis.AudioContext = class {
  async close() {}
  createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
  createAnalyser() { return { getFloatTimeDomainData() {} }; }
};
const { VoiceRoom } = await import('../js/rtc/voice.js');
const tick = () => new Promise(setImmediate);
const page = (type) => window.dispatchEvent(Object.assign(new Event(type), { persisted: true }));

class Peer {
  senders = {};
  remote = [];
  sent = [];
  closed = false;

  addTransceiver(kind) {
    const sender = {
      async replaceTrack(track) { this.track = track; },
      getParameters: () => ({ encodings: [] }),
    };
    this.senders[kind] = sender;
    return { sender };
  }
  createDataChannel() {
    this.channel = { readyState: 'connecting', send: (data) => this.sent.push(JSON.parse(data)) };
    return this.channel;
  }
  async createOffer() { return { type: 'offer', sdp: 'initial' }; }
  async createAnswer() { return { type: 'answer', sdp: `reply:${this.remote.at(-1).sdp}` }; }
  async setLocalDescription(description) { this.localDescription = description; }
  async setRemoteDescription(description) { this.remote.push(description); }
  open() {
    this.channel.readyState = 'open';
    this.channel.onopen();
  }
  receive(message) { this.channel.onmessage({ data: JSON.stringify(message) }); }
  close() {
    this.closed = true;
    this.channel?.onclose();
  }
}

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const peers = [];
  globalThis.RTCPeerConnection = class extends Peer {
    constructor() { super(); peers.push(this); }
  };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ sdp: 'server' }));
  const getUserMedia = t.mock.fn(async ({ audio }) => {
    const track = { stop: t.mock.fn() };
    return { getTracks: () => [track], getAudioTracks: () => audio ? [track] : [], getVideoTracks: () => audio ? [] : [track] };
  });
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  const room = new VoiceRoom({ path: '/v1/tables/one/voice', me: 'local' });
  t.after(() => room.destroy());
  const join = async () => {
    await room.join();
    const pc = peers.at(-1);
    pc.open();
    return pc;
  };
  return { room, peers, join, fetch, getUserMedia };
}

test('a stalled offer does not block a new peer, and its rejection cannot drop that peer', async (t) => {
  const { room, peers, join } = setup(t);
  const old = await join();
  const stalled = Promise.withResolvers();
  const remote = t.mock.method(old, 'setRemoteDescription', () => stalled.promise);
  old.receive({ type: 'offer', sdp: 'stalled' });
  old.receive({ type: 'offer', sdp: 'queued' });
  await tick();
  assert.equal(remote.mock.callCount(), 1, 'offers on one peer are serialized');

  room.leave();
  const current = await join();
  current.receive({ type: 'offer', sdp: 'fresh' });
  await tick();
  assert.deepEqual(current.sent.at(-1), { type: 'answer', sdp: 'reply:fresh' });
  stalled.reject(new Error('peer closed'));
  await tick();
  t.mock.timers.tick(1000);
  assert.equal(room.state, 'connected');
  assert.equal(current.closed, false);
  assert.equal(peers.length, 2);
  assert.equal(remote.mock.callCount(), 1);
  assert.deepEqual(current.remote.map(({ sdp }) => sdp), ['server', 'fresh']);
});

test('a late answer and the offer queued behind it stay with the closed peer', async (t) => {
  const { room, join } = setup(t);
  const old = await join();
  const answer = Promise.withResolvers();
  const create = t.mock.method(old, 'createAnswer', () => answer.promise);
  old.receive({ type: 'offer', sdp: 'first' });
  old.receive({ type: 'offer', sdp: 'second' });
  await tick();
  assert.equal(create.mock.callCount(), 1);
  room.leave();
  const current = await join();
  answer.resolve({ type: 'answer', sdp: 'late' });
  await tick();
  assert.equal(old.localDescription.sdp, 'initial');
  assert.deepEqual(old.remote.map(({ sdp }) => sdp), ['server', 'first']);
  assert.deepEqual(current.remote.map(({ sdp }) => sdp), ['server']);
  assert.deepEqual(current.sent, [{ type: 'state', mic: false, cam: false }]);
});

test('leaving during createOffer prevents the old description and signalling POST', async (t) => {
  const { room, peers, join, fetch } = setup(t);
  const starting = room.join();
  room.leave();
  await join();
  await starting;
  assert.equal(peers[0].localDescription, undefined);
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(room.state, 'connected');
});

test('a rejected initial POST cannot fail a later join or activate its devices', async (t) => {
  const { room, join, fetch, getUserMedia } = setup(t);
  const reply = Promise.withResolvers();
  fetch.mock.mockImplementationOnce(() => reply.promise);
  const starting = room.setMic(true);
  await tick();
  assert.equal(fetch.mock.callCount(), 1);
  room.leave();
  const current = await join();
  reply.resolve(Response.json({ message: 'not seated' }, { status: 403 }));
  await starting;
  assert.equal(room.state, 'connected');
  assert.equal(current.closed, false);
  assert.equal(getUserMedia.mock.callCount(), 0);
  assert.equal(room.mic, false);
});

test('late channel and track events cannot change the new connection or its roster', async (t) => {
  const { room, peers, join } = setup(t);
  const old = await join();
  room.leave();
  await room.join();
  const current = peers.at(-1);
  old.open();
  assert.equal(room.state, 'connecting');
  current.open();
  current.receive({ type: 'peers', peers: [{ player: 'other', cam: true, tracks: [{ mid: '1', kind: 'video' }] }] });
  old.ontrack({ transceiver: { mid: '1' }, streams: [{}] });
  assert.equal(room.videoFor('other'), null);
  old.receive({ type: 'peers', peers: [] });
  old.receive({ type: 'offer', sdp: 'stale' });
  old.receive({ type: 'bye' });
  old.channel.onclose();
  old.connectionState = 'failed';
  old.onconnectionstatechange();
  await tick();
  assert.equal(room.state, 'connected');
  assert.deepEqual([...room.peers.keys()], ['other']);
  assert.deepEqual(current.remote.map(({ sdp }) => sdp), ['server']);
});

test('a cached page restores a pending join once, without requesting devices', async (t) => {
  const { room, peers, getUserMedia } = setup(t);
  await room.join();
  page('pagehide');
  assert.equal(peers[0].closed, true);
  t.mock.timers.tick(15_000);
  page('pageshow');
  await tick();
  assert.equal(peers.length, 2);
  peers[1].open();
  assert.equal(room.state, 'connected');
  assert.equal(getUserMedia.mock.callCount(), 0);
  room.leave();
  page('pagehide');
  page('pageshow');
  assert.equal(peers.length, 2, 'an explicit leave is not undone');
});

test('pagehide cancels a retry and restore reuses only the enabled camera', async (t) => {
  const { room, peers, join, getUserMedia } = setup(t);
  const old = await join();
  await room.setCam(true);
  const camera = old.senders.video.track;
  old.createAnswer = async () => { throw new Error('bad offer'); };
  old.receive({ type: 'offer', sdp: 'bad' });
  await tick();
  assert.equal(room.reconnecting, true);
  page('pagehide');
  window.dispatchEvent(new Event('online'));
  assert.equal(peers.length, 1);
  page('pageshow');
  await tick();
  const restored = peers.at(-1);
  restored.open();
  t.mock.timers.tick(1000);
  assert.equal(peers.length, 2);
  assert.equal(getUserMedia.mock.callCount(), 1);
  assert.equal(camera.stop.mock.callCount(), 0);
  assert.equal(restored.senders.video.track, camera);
  assert.deepEqual(restored.sent[0], { type: 'state', mic: false, cam: true });
  room.leave();
  assert.equal(camera.stop.mock.callCount(), 1);
});

test('a peer retired during track restoration never starts its offer', async (t) => {
  const { room, peers, join, fetch, getUserMedia } = setup(t);
  const old = await join();
  await room.setMic(true);
  page('pagehide');
  page('pageshow');
  page('pagehide');
  page('pageshow');
  await tick();
  assert.equal(peers[1].closed, true);
  assert.equal(peers[1].channel, undefined);
  assert.equal(fetch.mock.callCount(), 2);
  assert.equal(getUserMedia.mock.callCount(), 1);
  assert.equal(peers[2].senders.audio.track, old.senders.audio.track);
  peers[2].open();
  assert.deepEqual(peers[2].sent[0], { type: 'state', mic: true, cam: false });
});

test('a microphone still being installed is released rather than enabled on restore', async (t) => {
  const { room, peers, join } = setup(t);
  const old = await join();
  const pending = Promise.withResolvers();
  const replace = t.mock.method(old.senders.audio, 'replaceTrack', () => pending.promise);
  const enabling = room.setMic(true);
  await tick();
  const [track] = replace.mock.calls[0].arguments;
  page('pagehide');
  assert.equal(track.stop.mock.callCount(), 1);
  page('pageshow');
  await tick();
  peers[1].open();
  pending.resolve();
  await enabling;
  assert.equal(room.mic, false);
  assert.deepEqual(peers[1].sent, [{ type: 'state', mic: false, cam: false }]);
});
