// Push updates over the WebSocket API with automatic reconnection.
//
// A socket belongs to one identity: views are rendered per viewer (hole
// cards, `you`, buy-in limits), so after sign-in or sign-out the socket is
// replaced and every topic resubscribed. While the socket is down, subscribed
// topics are polled over HTTP with the same fetchers, so the screen never
// waits for a reload.

import { API_ORIGIN } from './server.js';
import * as api from './api.js';
import { Emitter } from './emitter.js';

const WS_ORIGIN = API_ORIGIN?.replace(/^http/, 'ws');
const BACKOFF_MS = [500, 1000, 2000, 5000, 10000, 20000, 30000];
const POLL_MS = 2500;
const REQUEST_TIMEOUT_MS = 12_000;
// A phone that slept or changed networks keeps an open socket nothing arrives
// on. After this long without a frame the server is asked for a sign of life,
// and a socket that stays silent is replaced.
const QUIET_MS = 20_000;
const REPLY_MS = 8_000;

class Live {
  /** 'connecting' | 'live' | 'polling' */
  status = 'connecting';
  statusChanged = new Emitter();

  #topics = new Map();
  #socket = null;
  #generation = 0;
  #attempt = 0;
  #retryTimer = null;
  #pollTimer = null;
  #quietTimer = null;

  /**
   * Follows `topic`. `deliver(data, revision)` receives every snapshot,
   * update and poll result. `gone()` is called when the game no longer
   * exists. One subscriber per topic (feeds multiplex).
   */
  follow(topic, { poll, deliver, gone }) {
    const entry = { poll, deliver, gone, pending: null, fallback: false };
    this.#topics.set(topic, entry);
    if (this.status === 'live') this.#send({ op: 'subscribe', topic });
    else {
      this.#syncPolling();
      this.#poll(topic);
    }
    return () => {
      if (this.#topics.get(topic) !== entry) return;
      entry.pending?.abort();
      this.#topics.delete(topic);
      this.#syncPolling();
      if (this.status === 'live') this.#send({ op: 'unsubscribe', topic });
    };
  }

  /** Fetches `topic` over HTTP now (after a command, or on demand). */
  refresh(topic) {
    return this.#poll(topic);
  }

  /** Replaces the socket, e.g. after the account changed. */
  restart() {
    if (!WS_ORIGIN) return;
    this.#generation += 1;
    for (const entry of this.#topics.values()) entry.pending?.abort();
    clearTimeout(this.#retryTimer);
    this.#attempt = 0;
    this.#drop();
    this.#connect();
  }

  /** Makes sure updates still arrive, e.g. after the device woke up or its network came back. */
  check() {
    if (this.status === 'live') this.#probe();
    else this.restart();
  }

  #probe() {
    clearTimeout(this.#quietTimer);
    this.#quietTimer = setTimeout(() => this.restart(), REPLY_MS);
    this.#send({ op: 'ping' });
  }

  /** Any frame proves the socket works: starts the quiet period anew. */
  #heard() {
    clearTimeout(this.#quietTimer);
    this.#quietTimer = setTimeout(() => this.#probe(), QUIET_MS);
  }

  #drop() {
    clearTimeout(this.#quietTimer);
    const socket = this.#socket;
    this.#socket = null;
    if (!socket) return;
    // Wait for a connecting socket to open before closing it normally.
    if (socket.readyState === WebSocket.CONNECTING) socket.addEventListener('open', () => socket.close(1000), { once: true });
    else socket.close(1000);
  }

  #set(status) {
    const changed = this.status !== status;
    this.status = status;
    this.#syncPolling();
    if (changed) this.statusChanged.emit(status);
  }

  async #connect() {
    const generation = this.#generation;
    this.#set(this.#attempt === 0 ? 'connecting' : 'polling');
    let url = `${WS_ORIGIN}/v1/ws`;
    if (api.hasToken()) {
      try {
        const { ticket } = await api.post('/v1/ws/ticket', undefined, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        url += `?ticket=${encodeURIComponent(ticket)}`;
      } catch {
        if (generation === this.#generation) this.#retry();
        return;
      }
    }
    if (generation !== this.#generation) return;
    let socket;
    try {
      socket = new WebSocket(url);
    } catch {
      this.#retry();
      return;
    }
    this.#socket = socket;
    socket.addEventListener('open', () => {
      if (this.#socket !== socket) return;
      this.#attempt = 0;
      this.#set('live');
      this.#heard();
      for (const topic of this.#topics.keys()) this.#send({ op: 'subscribe', topic });
    });
    socket.addEventListener('message', (event) => {
      if (this.#socket !== socket) return;
      this.#heard();
      this.#receive(event.data);
    });
    socket.addEventListener('close', (event) => {
      if (this.#socket !== socket) return;
      this.#socket = null;
      clearTimeout(this.#quietTimer);
      this.#retry(event.code === 1008 ? 60_000 : 0);
    });
  }

  #retry(minDelay = 0) {
    this.#set('polling');
    const base = BACKOFF_MS[Math.min(this.#attempt, BACKOFF_MS.length - 1)];
    this.#attempt += 1;
    clearTimeout(this.#retryTimer);
    this.#retryTimer = setTimeout(() => this.#connect(), Math.max(minDelay, base * (0.75 + Math.random() * 0.5)));
  }

  #send(message) {
    if (this.#socket?.readyState === WebSocket.OPEN) this.#socket.send(JSON.stringify(message));
  }

  #receive(raw) {
    let frame;
    try {
      frame = JSON.parse(raw);
    } catch {
      return;
    }
    if (!frame || typeof frame !== 'object') return;
    const entry = this.#topics.get(frame.topic);
    if (!entry) {
      if (frame.type === 'error') console.warn('push error', frame.code, frame.topic);
      return;
    }
    const data = frame.type === 'snapshot' || frame.type === 'update';
    const gone = frame.type === 'error' && ['not_found', 'unknown_table'].includes(frame.code);
    if (data || gone) {
      // A response started before this push cannot supersede it. Lobby and
      // account snapshots have no comparable HTTP revision.
      entry.pending?.abort();
      if (entry.fallback) {
        entry.fallback = false;
        this.#syncPolling();
      }
      if (gone) entry.gone?.();
      else entry.deliver(frame.data, frame.revision);
    } else if (frame.type === 'error') {
      // A room may allow fewer subscriptions than the player's open games.
      // Only the rejected topic falls back to HTTP.
      entry.fallback = true;
      this.#syncPolling();
      if (!entry.pending) this.#poll(frame.topic);
    }
  }

  #syncPolling() {
    if (!this.#topics.size || (this.status === 'live' && ![...this.#topics.values()].some(e => e.fallback))) {
      clearInterval(this.#pollTimer);
      this.#pollTimer = null;
      return;
    }
    if (this.#pollTimer) return;
    this.#pollTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      for (const [topic, entry] of this.#topics) {
        if (!entry.pending && (this.status !== 'live' || entry.fallback)) this.#poll(topic);
      }
    }, POLL_MS * (1 + Math.random() * 0.2));
  }

  async #poll(topic) {
    const entry = this.#topics.get(topic);
    if (!entry) return;
    entry.pending?.abort();
    const request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]);
    entry.pending = request;
    try {
      const data = await entry.poll({ signal });
      if (!signal.aborted) entry.deliver(data, null);
    } catch (error) {
      // A path the server rejects (no such game, or an id it cannot parse) never
      // starts to exist: say so. Anything else (offline, 5xx) is retried by polling.
      if (!signal.aborted && (error.status === 404 || error.status === 400)) entry.gone?.();
    } finally {
      if (entry.pending === request) entry.pending = null;
    }
  }
}

export const live = new Live();

// Coming back to the tab: catch up at once instead of waiting for the next
// push or poll (mobile browsers suspend sockets in the background).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') live.check();
});
window.addEventListener('online', () => live.check());
