import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

import { Node } from './dom-fixture.mjs';

// The seat pane runs on the real sources. Only the network, the stores, routing and the sign-in form are replaced.
const club = new URL('../', import.meta.url);
const usdc = { id: 'usdc', symbol: 'USDC', kind: 'erc20', chain_id: 8453, decimals: 2, unit: '10000', chain: 'Base' };
const stubs = `data:text/javascript,${encodeURIComponent(`
  class Hub {
    handlers = new Set();
    on(handler) { this.handlers.add(handler); return () => this.handlers.delete(handler); }
    emit(value) { for (const handler of this.handlers) handler(value); }
  }
  export const account = { changed: new Hub(), value: null, balances: {}, balance(id) { return this.balances[id] ?? 0; }, hasFunds() { return Object.values(this.balances).some(chips => chips > 0); } };
  export const session = { signedIn: true }, sessionChanged = new Hub(), routeChanged = new Hub();
  export const assetById = (id) => globalThis.testAssets[id] ?? null, allAssets = () => Object.values(globalThis.testAssets);
  export const assetsChanged = new Hub(), refreshAccount = () => {}, tableFeed = () => ({ offer() {} });
  export const get = async () => globalThis.testDeposit, post = async () => ({});
  export const go = () => {}, href = (...parts) => '/' + parts.join('/'), linkHref = (path) => path;
  export const registerViewParam = () => {}, syncView = () => {}, viewParam = () => null, setHome = () => {};
  export const inviteButton = () => null, joinPanel = () => null, joinSkeleton = () => null;
`)}`;
globalThis.testAssets = { usdc };
const mock = new Set(['api', 'store', 'session', 'router', 'invite', 'join']);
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
globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false, addEventListener() {} }) });
globalThis.location = new URL('https://room.test/');
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  documentElement: new Node('html'),
  createElement: (tag) => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
});
const { detailVariant, gameDetail, gameDetailSkeleton } = await import('../js/screens/seat-flow.js');
const { amountControl } = await import('../js/ui/components.js');
const { account, session } = await import(stubs);
hooks.deregister();

const game = { id: 'g1', asset: 'usdc', seats: 6, tables: 1, players: 2, free_seats: 4, small_blind: 1, big_blind: 2, min_buy_in: 100, max_buy_in: 400, watch_table: 't1' };
const tick = () => new Promise(setImmediate);

function mount(context, balance, row = game) {
  globalThis.testDeposit = { address: `0x${'ab'.repeat(20)}`, chains: [{ chain_id: 8453, name: 'Base', assets: ['usdc'] }] };
  account.balances.usdc = balance;
  account.value = { me: { games: { tables: [], tournaments: [] }, balances: account.balances } };
  const detail = gameDetail(row);
  context.after(() => detail.destroy());
  return detail;
}

test('a single legal buy-in has no dead slider; changing bounds enables sizing without replacing the control', (context) => {
  const detail = mount(context, 300, { ...game, max_buy_in: 100 });
  const control = detail.el.querySelector('.amount-control');
  const range = control.querySelector('.ac-range');
  const field = control.querySelector('.ac-field');
  assert.equal(control.querySelector('.ac-row').hidden, true);
  assert.equal(control.querySelector('.ac-presets').hidden, true);
  assert.equal(field.readOnly, true);
  assert.equal(field.value, '100');

  detail.update({ ...game, min_buy_in: 120, max_buy_in: 190 });
  assert.equal(detail.el.querySelector('.amount-control'), control);
  assert.equal(control.querySelector('.ac-row').hidden, false);
  assert.equal(field.readOnly, false);
  assert.deepEqual(control.querySelectorAll('.ac-preset').map(preset => Number(preset.dataset.value)), [120, 190]);
  range.value = '165';
  range.dispatchEvent(new Event('input'));
  assert.equal(field.value, '165');

  account.balances.usdc = 140;
  account.changed.emit(account.value);
  assert.equal(field.value, '140', 'a lower balance clamps the amount');
  assert.equal(range.max, '140');
  assert.equal(control.querySelectorAll('.ac-preset').at(-1).getAttribute('aria-pressed'), 'true');
});

test('the slider, exact value, and callback agree when a step starts at a nonzero minimum', () => {
  const values = [];
  const control = amountControl({ min: 3, max: 13, step: 5, onChange: value => values.push(value) });
  const range = control.el.querySelector('.ac-range');
  range.value = '8';
  range.dispatchEvent(new Event('input'));
  assert.equal(range.value, '8');
  assert.equal(control.el.querySelector('.ac-field').value, '8');
  assert.deepEqual(values, [8]);
});

test('a short balance shows the deposit panel on the page, not a button that opens a dialog', async (context) => {
  const detail = mount(context, 0);
  await tick();
  assert.ok(detail.el.querySelector('.dp'));
  assert.ok(detail.el.querySelector('.qr'));
  assert.match(detail.el.querySelector('.dp-min').textContent, /Min\./);
  assert.match(detail.el.querySelector('.detail-short-notice').textContent, /Not enough balance/);
  assert.equal(detail.el.querySelector('.detail-body').querySelector('[aria-haspopup]'), undefined);
  assert.ok(detail.el.querySelector('.detail-watch'), 'the tables can be watched from the same window');
  assert.equal(detail.el.querySelector('.detail-main').disabled, true);
});

test('the panel stays through a partial deposit and the buy-in appears when the deposit arrives', async (context) => {
  const detail = mount(context, 0);
  await tick();
  const panel = detail.el.querySelector('.dp');
  account.balances.usdc = 40;
  account.changed.emit(account.value);
  assert.equal(detail.el.querySelector('.dp'), panel);
  assert.match(detail.el.querySelector('.detail-short-notice').textContent, /You have 4,000 USDC/);
  account.balances.usdc = 250;
  account.changed.emit(account.value);
  assert.equal(detail.el.querySelector('.dp'), undefined);
  assert.ok(detail.el.querySelector('.amount-control'));
  assert.equal(detail.el.querySelector('.detail-main').disabled, false);
});

test('the loading pane has the facts, body and action row of the loaded one', async (context) => {
  const detail = mount(context, 250);
  const loading = gameDetailSkeleton();
  const loaded = detail.el;
  const parts = (pane) => pane.children.filter((child) => child instanceof Node).map((child) => child.getAttribute('class'));
  assert.deepEqual(parts(loading), parts(loaded));
  assert.equal(loading.querySelectorAll('.fact').length, loaded.querySelectorAll('.fact').length);
  assert.equal(loading.querySelectorAll('.section-row').length, loaded.querySelectorAll('.section-row').length);
  assert.equal(loading.querySelectorAll('.ac-presets').length, loaded.querySelectorAll('.ac-presets').length);
  assert.equal(loading.querySelectorAll('.ac-row').length, loaded.querySelectorAll('.ac-row').length);
  assert.equal(loading.querySelectorAll('.ac-readout').length, loaded.querySelectorAll('.ac-readout').length);
});

test('the loading pane keeps the room of what the visitor will most likely see', async (context) => {
  context.after(() => { session.signedIn = true; });
  const body = (pane) => pane.querySelector('.detail-body');
  session.signedIn = false;
  assert.equal(detailVariant(), 'join', 'no account: the sign-up form');
  account.value = null;
  session.signedIn = true;
  assert.equal(detailVariant(), 'buy', 'balance not known yet: the buy-in');
  account.balances = {};
  account.value = { me: { games: { tables: [], tournaments: [] }, balances: account.balances } };
  assert.equal(detailVariant(), 'short', 'an empty account: the deposit panel');
  const short = gameDetailSkeleton();
  assert.ok(body(short).querySelector('.detail-short-notice') && body(short).querySelector('.dp'), 'the notice and the panel of the short pane');
  assert.equal(body(short).querySelector('.amount-control'), undefined);
  const loaded = mount(context, 0);
  await tick();
  assert.deepEqual(short.children.map((child) => child.getAttribute('class')), loaded.el.children.map((child) => child.getAttribute('class')));
  account.balances = { usdc: 1 };
  account.value = { me: { games: { tables: [], tournaments: [] }, balances: account.balances } };
  assert.equal(detailVariant(), 'buy', 'any balance: the buy-in');
  assert.ok(body(gameDetailSkeleton()).querySelector('.amount-control'));
});
