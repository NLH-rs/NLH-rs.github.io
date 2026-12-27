import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

const tick = () => new Promise(setImmediate);
const fromWeb = (path) => new URL(`../${path}`, import.meta.url).href;

test('room recovery retries a stalled deep link and settings survive readiness and late branding', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const roomServer = 'https://selected.example';
  const initialHash = '#/table/00000000-0000-0000-0000-000000000001';
  globalThis.location = new URL(`https://client.example/project/?server=${roomServer}${initialHash}`);
  location.replace = (url) => { location.href = url; };
  const storage = new Map([['nlh.server', 'https://saved.example']]);
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, removeItem: (key) => storage.delete(key) };
  globalThis.history = { pushState: (_, __, url) => { location.href = new URL(url, location); }, replaceState: (_, __, url) => { location.href = new URL(url, location); } };
  globalThis.Node = globalThis.Element = Node;
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const body = new Node('body');
  const head = new Node('head');
  const root = new Node('html');
  root.append(head, body);
  const app = new Node('div');
  const screen = new Node('main');
  const dock = new Node('nav');
  const netbar = new Node('div');
  netbar.hidden = true;
  body.append(app, netbar);
  app.append(dock, screen);
  root.dataset.boot = 'full';
  globalThis.document = Object.assign(new EventTarget(), {
    body, head, documentElement: root,
    createElement: (tag) => new Node(tag),
    createElementNS: (_, tag) => new Node(tag),
    getElementById: (id) => ({ app, screen, dock, netbar })[id],
    querySelector: (selector) => root.querySelector(selector) ?? null,
    querySelectorAll: (selector) => root.querySelectorAll(selector),
  });

  let requests = 0;
  let stalled;
  const assets = Promise.withResolvers();
  const branding = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async (url, { signal }) => {
    if (url === `${roomServer}/v1/assets`) {
      if (++requests === 2) return assets.promise;
      stalled = signal;
      return new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
    }
    assert.equal(url, `${roomServer}/v1/room`);
    return requests === 0 ? Response.json({ name: 'Starting room' }) : branding.promise;
  });

  // Keep the real app shell, room selection, fetch, dock and settings; replace
  // the live transport and screen internals that are unrelated to startup.
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      const url = new URL(resolved.url);
      let source;
      if (url.href === fromWeb('config.js')) {
        source = `export const WEB_MODE = 'standalone', SERVER_PRESET = null, PUBLIC_CLIENT_URL = 'https://client.example/';`;
      } else if (url.href === fromWeb('js/core/live.js')) {
        source = `export const live = { status: 'live', statusChanged: { on() {} }, restart() {}, follow() { return () => {}; } };`;
      } else if (url.href.startsWith(fromWeb('js/screens/'))) {
        const file = url.pathname.split('/').at(-1).slice(0, -3);
        const screenName = file === 'notfound' ? 'NotFound' : file[0].toUpperCase() + file.slice(1);
        source = `export function mount${screenName}(root) { root.append('${file} mounted'); }`;
      } else if (url.href === fromWeb('js/ui/boot.js')) {
        source = `export const bootSkeleton = route => route.name + ' loading';`;
      } else return resolved;
      return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
    },
  });
  t.after(() => hooks.deregister());
  await import('../app.js');
  const { go } = await import('../js/core/router.js');
  const { serverFor } = await import('../js/core/server.js');
  const { account } = await import('../js/core/store.js');
  assert.equal(screen.textContent, 'table loading');
  assert.ok(app.classList.contains('immersive'));
  assert.equal(root.dataset.boot, undefined);

  t.mock.timers.tick(12_000);
  await tick();
  assert.ok(stalled.aborted);
  assert.ok(app.classList.contains('focused'));
  assert.ok(!app.classList.contains('immersive'), 'the recovery card can scroll instead of using the felt layout');
  const error = screen.querySelector('.server-card');
  assert.match(error.textContent, /Could not load the room/);
  assert.equal(error.querySelector('input').value, roomServer, 'another address can be entered right here');
  assert.equal(location.hash, initialHash);
  error.querySelector('button').click();
  assert.equal(requests, 2);
  assert.equal(screen.textContent, 'table loading');
  assert.equal(location.hash, initialHash);

  go('/profile');
  assert.equal(screen.textContent, 'profile loading');
  const gear = dock.querySelector('.settings-control');
  assert.deepEqual(dock.querySelector('.utilities').querySelectorAll('.utility-control'), [gear], 'one way to every setting; no play money in this room');
  assert.equal(gear.getAttribute('aria-label'), 'Settings');
  assert.equal(gear.getAttribute('aria-current'), null);
  gear.focus();

  assets.resolve(Response.json([{ id: 'chips', kind: 'play', symbol: 'PLAY' }]));
  t.mock.timers.tick(800);
  await tick();
  assert.match(screen.textContent, /profile mounted/);
  assert.equal(dock.querySelector('.settings-control'), gear);

  branding.resolve(Response.json({ name: 'Ready room' }));
  await tick();
  account.value = { me: { games: { tables: [{}] } } };
  account.changed.emit(account.value);
  assert.match(dock.textContent, /Ready room/);
  assert.equal(dock.querySelector('.settings-control'), gear);
  assert.equal(document.activeElement, gear, 'late branding and account news keep the focus');

  go('/settings');
  assert.equal(gear.getAttribute('aria-current'), 'page');
  assert.match(screen.textContent, /settings mounted/);
  const { serverSettings } = await import('../js/ui/server-settings.js');
  const settings = serverSettings();
  assert.equal(settings.querySelector('input').value, roomServer);
  settings.querySelector('.server-reset').querySelector('button').click();
  assert.ok(!storage.has('nlh.server'));
  assert.ok(!location.searchParams.has('server'));
  assert.equal(location.hash, '#/');
  assert.equal(serverFor(location).origin, null, 'with no preset, clearing the choice leaves no room');
});
