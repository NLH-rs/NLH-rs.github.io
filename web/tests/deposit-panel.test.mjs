import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

import { Node } from './dom-fixture.mjs';

// The panel and its building blocks run on the real sources. Only the network and the stores are replaced.
const club = new URL('../', import.meta.url);
const usdc = { id: 'usdc', symbol: 'USDC', kind: 'erc20', chain_id: 8453, decimals: 2, unit: '10000', chain: 'Base' };
const usdt = { id: 'usdt', symbol: 'USDT', kind: 'erc20', chain_id: 8453, decimals: 2, unit: '10000', chain: 'Base' };
const stubs = `data:text/javascript,${encodeURIComponent(`
  const changed = { handlers: new Set(), on(handler) { this.handlers.add(handler); return () => this.handlers.delete(handler); }, emit(value) { for (const handler of this.handlers) handler(value); } };
  const assets = globalThis.testAssets;
  export const account = { changed, balances: {}, value: { deposits: [] }, balance(id) { return this.balances[id] ?? 0; } };
  export const assetById = (id) => assets[id] ?? null, allAssets = () => Object.values(assets);
  export const answers = { address: null };
  export const get = async () => answers.address;
`)}`;
globalThis.testAssets = { usdc, usdt };
const mock = new Set(['api', 'store']);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(club.href) && specifier.startsWith('.')) {
      const url = new URL(specifier, context.parentURL);
      if (url.href.startsWith(`${club.href}js/`) && mock.has(url.pathname.split('/').at(-1).slice(0, -3))) return { url: stubs, shortCircuit: true };
    }
    return next(specifier, context);
  },
});

globalThis.Node = Node;
globalThis.window = new EventTarget();
globalThis.location = new URL('https://room.test/');
globalThis.localStorage = { getItem: () => null, setItem() {} };
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { written: [], async writeText(text) { this.written.push(text); } } }, configurable: true });
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  documentElement: new Node('html'),
  createElement: (tag) => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
});
const { depositChains, depositPanel } = await import('../js/ui/deposit-panel.js');
const { account, answers } = await import(stubs);
hooks.deregister();

const address = `0x${'ab'.repeat(20)}`;
const answer = (extra = {}) => ({ address, chains: [{ chain_id: 8453, name: 'Base', assets: ['usdc', 'usdt'] }], ...extra });
const tick = () => new Promise(setImmediate);
const text = (node) => node.textContent.replace(/\s+/g, ' ');

test('only the chains that accept the wanted token, at a usable address, are offered', () => {
  assert.deepEqual(depositChains(answer(), 'usdc').map((chain) => chain.name), ['Base']);
  assert.deepEqual(depositChains(answer({ chains: [{ chain_id: 8453, name: 'Base', assets: ['usdt'] }] }), 'usdc'), []);
  assert.deepEqual(depositChains(answer({ chains: [{ chain_id: 1, name: 'Ethereum', assets: ['usdc'] }] }), 'usdc'), []);
  assert.deepEqual(depositChains(answer({ address: `0x${'0'.repeat(40)}` }), 'usdc'), []);
  assert.deepEqual(depositChains(answer({ address: 'broken' }), 'usdc'), []);
  assert.equal(depositChains(answer()).length, 1);
});

test('the panel shows token, network, minimum and the address with its middle cut', async (ctx) => {
  answers.address = answer();
  account.balances.usdc = 0;
  const panel = depositPanel({ asset: usdc, required: 500 });
  ctx.after(() => panel.destroy());
  assert.ok(panel.el.querySelector('.dp-qr'), 'a skeleton of the same grid while the address loads');
  assert.ok(panel.el.querySelector('.sk-square'));
  await tick();
  assert.equal(panel.el.querySelector('.sk-square'), undefined);
  assert.ok(panel.el.querySelector('.qr'));
  const what = text(panel.el.querySelector('.dp-what'));
  assert.match(what, /USDC/);
  assert.match(what, /Base/);
  assert.match(what, /Min\. 50,000 USDC/);
  const code = panel.el.querySelector('.address');
  assert.equal(code.querySelector('.dp-address-head').textContent + code.querySelector('.dp-address-tail').textContent, address);
  assert.equal(code.querySelector('.dp-address-tail').textContent, address.slice(-6));
  const line = panel.el.querySelector('.dp-line');
  assert.ok(line.querySelector('.wallet-pay'), 'the wallet button shares the address line');
  assert.ok(line.querySelector('.copy'));
  assert.ok(line.querySelector('.address'));
});

test('copying puts the whole address on the clipboard', async (ctx) => {
  answers.address = answer();
  const panel = depositPanel({ asset: usdc, required: 500 });
  ctx.after(() => panel.destroy());
  await tick();
  panel.el.querySelector('.copy').click();
  await tick();
  assert.deepEqual(navigator.clipboard.written, [address]);
});

test('the minimum follows the live balance', async (ctx) => {
  answers.address = answer();
  account.balances.usdc = 0;
  const panel = depositPanel({ asset: usdc, required: 500 });
  ctx.after(() => panel.destroy());
  await tick();
  const minimum = panel.el.querySelector('.dp-min');
  assert.equal(minimum.hidden, false);
  assert.match(text(minimum), /50,000 USDC/);
  account.balances.usdc = 300;
  account.changed.emit(account.value);
  assert.match(text(minimum), /20,000 USDC/);
  account.balances.usdc = 500;
  account.changed.emit(account.value);
  assert.equal(minimum.hidden, true);
});

test('a token the room does not accept shows the unavailable message, not another chain', async (ctx) => {
  answers.address = answer({ chains: [{ chain_id: 8453, name: 'Base', assets: ['usdt'] }] });
  const panel = depositPanel({ asset: usdc, required: 500 });
  ctx.after(() => panel.destroy());
  await tick();
  assert.equal(panel.el.querySelector('.qr'), undefined);
  assert.match(text(panel.el.querySelector('.empty')), /unavailable/i);
});

test('a destroyed panel stops following the balance', async () => {
  answers.address = answer();
  const panel = depositPanel({ asset: usdc, required: 500 });
  await tick();
  panel.destroy();
  const minimum = panel.el.querySelector('.dp-min');
  const before = text(minimum);
  account.balances.usdc = 100;
  account.changed.emit(account.value);
  assert.equal(text(minimum), before);
});
