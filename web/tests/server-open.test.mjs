import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// A build without a preset: the visitor chooses the room.
const room = 'https://room.example';
globalThis.location = new URL(`https://play.example/?server=${encodeURIComponent(room)}#/benchmarks?lang=de`);
globalThis.document = { documentElement: {} };
globalThis.localStorage = { getItem: () => null };
const config = new URL('../config.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (resolved.url !== config) return resolved;
    const source = "export const WEB_MODE = 'standalone', SERVER_PRESET = null, PUBLIC_CLIENT_URL = 'https://play.example/';";
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
const server = await import('../js/core/server.js');
const router = await import('../js/core/router.js');
hooks.deregister();

test('without a preset the room is configurable and the address selects it', () => {
  assert.equal(server.configurable, true);
  assert.equal(server.locked, false);
  assert.equal(server.API_ORIGIN, room);
  assert.equal(new URL(location.href).searchParams.get('server'), room, 'the address keeps its room');
});

test('links name the chosen room, outside the route query', () => {
  const link = new URL(router.linkHref('/benchmarks?kind=cash'));
  assert.equal(link.searchParams.get('server'), room);
  assert.equal(link.hash, '#/benchmarks?kind=cash');
  assert.equal(new URL(server.publicRoute('/tournament/1?1')).searchParams.get('server'), room);
  assert.deepEqual([...router.parse().view], [['lang', 'de']]);
});
