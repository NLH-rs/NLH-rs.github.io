import assert from 'node:assert/strict';
import test from 'node:test';

import { Node } from './dom-fixture.mjs';

globalThis.Node = Node;
globalThis.window = new EventTarget();
globalThis.location = new URL('https://room.test/');
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  documentElement: new Node('html'),
  createElement: (tag) => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
});
const { walletPayButton } = await import('../js/ui/deposit-wallet.js');
const { t } = await import('../js/core/i18n.js');

const from = `0x${'b'.repeat(40)}`;
const address = `0x${'a'.repeat(40)}`;
const asset = { id: 'eth', symbol: 'ETH', kind: 'native', chain_id: 10, decimals: 2, unit: '10' };
const tick = () => new Promise(setImmediate);

function wallet(ctx) {
  const calls = [];
  window.ethereum = { async request(request) {
    calls.push(request);
    return ({ eth_requestAccounts: [from], eth_chainId: '0xa', eth_sendTransaction: `0x${'c'.repeat(64)}` })[request.method];
  } };
  ctx.after(() => { delete window.ethereum; });
  return calls;
}

test('the button is hidden without a wallet and appears when one exists', (ctx) => {
  const none = walletPayButton({ asset, amount: 3, address });
  ctx.after(() => none.destroy());
  assert.equal(none.element.hidden, true);
  wallet(ctx);
  const some = walletPayButton({ asset, amount: 3, address });
  ctx.after(() => some.destroy());
  assert.equal(some.element.hidden, false);
});

test('a press opens the wallet at once with the known amount', async (ctx) => {
  const calls = wallet(ctx);
  const pay = walletPayButton({ asset, amount: 7, address });
  ctx.after(() => pay.destroy());
  assert.equal(calls.length, 0);
  assert.equal(pay.element.querySelector('input'), undefined);
  pay.element.querySelector('.wallet-pay-button').click();
  await tick();
  assert.deepEqual(calls.find(({ method }) => method === 'eth_sendTransaction').params, [{ from, to: address, chainId: '0xa', value: '0x46' }]);
  assert.equal(pay.element.querySelector('.wallet-pay-status').textContent, t('cashier.walletSubmitted'));
});

test('without a known amount the smallest payment is requested', async (ctx) => {
  const calls = wallet(ctx);
  const pay = walletPayButton({ asset, address });
  ctx.after(() => pay.destroy());
  pay.element.querySelector('.wallet-pay-button').click();
  await tick();
  assert.equal(calls.find(({ method }) => method === 'eth_sendTransaction').params[0].value, '0xa');
});

test('the compact variant is one icon button with an accessible name and no label', async (ctx) => {
  const calls = wallet(ctx);
  const pay = walletPayButton({ asset, amount: 2, address, compact: true });
  ctx.after(() => pay.destroy());
  const button = pay.element.querySelector('.btn-icon');
  assert.ok(pay.element.classList.contains('is-compact'));
  assert.equal(button.getAttribute('aria-label'), t('cashier.walletOpen'));
  assert.equal(button.querySelector('.btn-label'), undefined);
  assert.equal(pay.element.querySelector('.wallet-pay-status').getAttribute('role'), 'status');
  button.click();
  await tick();
  assert.equal(calls.find(({ method }) => method === 'eth_sendTransaction').params[0].value, '0x14');
});

test('the button stays disabled until the deposit address is known', (ctx) => {
  wallet(ctx);
  const pay = walletPayButton({ asset, amount: 2 });
  ctx.after(() => pay.destroy());
  const button = pay.element.querySelector('.wallet-pay-button');
  assert.equal(button.disabled, true);
  pay.setTarget({ address });
  assert.equal(button.disabled, false);
});
