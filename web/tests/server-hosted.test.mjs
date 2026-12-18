import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

const site = 'https://play.example';
const former = 'https://api.example';
globalThis.location = new URL(`${site}/benchmarks?server=other.example`);
const config = new URL('../config.js', import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const resolved = next(specifier, context);
    if (resolved.url !== config) return resolved;
    const source = `export const WEB_MODE = 'hosted', SERVER_PRESET = null,
      ROOM_STORAGE_ORIGIN = '${former}', PUBLIC_CLIENT_URL = '${site}/';`;
    return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
  },
});
const server = await import('../js/core/server.js');
globalThis.location = new URL('https://preview.example/');
const preview = await import('../js/core/server.js?preview');
hooks.deregister();

test('hosted cutover preserves the old room namespace without using its API origin', () => {
  assert.equal(server.configurable, false);
  assert.equal(server.API_ORIGIN, site);
  assert.equal(server.roomKey('session'), `nlh.room@${encodeURIComponent(former)}.session`);
});

test('a copy of the hosted build on a different origin does not reuse the old namespace', () => {
  assert.equal(preview.roomKey('session'), `nlh.room@${encodeURIComponent('https://preview.example')}.session`);
});
