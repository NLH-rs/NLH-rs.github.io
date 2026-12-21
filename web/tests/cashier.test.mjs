import assert from 'node:assert/strict';
import test from 'node:test';

import { Node } from './dom-fixture.mjs';

const storage = new Map([['nlh.room@https%3A%2F%2Froom.test.session', JSON.stringify({ token: 'test-member', id: 'member' })]]);
const toasts = new Node('div');
globalThis.Node = Node;
globalThis.window = Object.assign(new EventTarget(), {
  matchMedia: () => new EventTarget(), setTimeout, clearTimeout, setInterval, clearInterval,
});
globalThis.history = { replaceState() {} };
globalThis.location = new URL('https://room.test/cashier/balances');
globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  documentElement: new Node('html'),
  createElement: (tag) => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
  getElementById: () => toasts,
});
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
const { mountCashier, openDeposit, waitingText, withdrawLimits } = await import('../js/screens/cashier.js');
const { playMoney, setPlayMoney, togglePlayMoney } = await import('../js/core/mode.js');
const { parse, routeChanged } = await import('../js/core/router.js');
const { session } = await import('../js/core/session.js');
const { account, loadAssets } = await import('../js/core/store.js');
const { t } = await import('../js/core/i18n.js');
const { depositArrived } = await import('../js/core/deposit-watch.js');

const real = { id: 'usdc', symbol: 'USDC', kind: 'token', chain_id: 1, chain: 'Ethereum', unit: 1, decimals: 0 };
const other = { ...real, id: 'eth', symbol: 'ETH', chain_id: 10, chain: 'Optimism' };
const play = { id: 'play', symbol: 'PLAY', kind: 'play' };
const destination = `0x${'a'.repeat(40)}`;
const route = (tab, params) => ({ name: 'cashier', tab, params: new URLSearchParams(params), view: new URLSearchParams() });
const tick = () => new Promise(setImmediate);

test('tab navigation respects current selection, RTL, focus, and browser shortcuts', async ctx => {
  const { segmented } = await import('../js/ui/components.js');
  const change = ctx.mock.fn();
  const nav = segmented({ items: ['a', 'b', 'c'].map(key => ({ key, label: key })), value: 'a', onChange: change });
  const [a, b, c] = nav.children;
  a.focus();
  a.click();
  assert.equal(change.mock.callCount(), 0);
  const press = (key, altKey = false) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key, altKey });
    nav.dispatchEvent(event);
    return event.defaultPrevented;
  };
  ctx.after(() => { document.documentElement.dir = 'ltr'; document.activeElement = null; });
  assert.equal(press('ArrowRight'), true);
  assert.equal(document.activeElement, b);
  assert.equal(press('End'), true);
  assert.equal(document.activeElement, c);
  document.documentElement.dir = 'rtl';
  assert.equal(press('ArrowRight'), true);
  assert.equal(document.activeElement, b);
  assert.equal(press('ArrowLeft', true), false);
  assert.equal(press('ArrowDown'), false);
  assert.equal(press('Home'), true);
  assert.equal(document.activeElement, a);
  assert.deepEqual(change.mock.calls.map(call => call.arguments[0]), ['b', 'c', 'b']);
});

test('Balances switches the lobby mode, summary and rows in place', async (ctx) => {
  let assets = [real, other, play];
  ctx.mock.method(globalThis, 'fetch', async () => Response.json(assets));
  setPlayMoney(false);
  await loadAssets();
  account.value = { me: { balances: { usdc: 100 }, games: { tables: [{ asset: 'play' }] } } };
  const root = new Node('div');
  const screen = mountCashier(root, route('balances'));
  ctx.after(() => { screen.destroy(); setPlayMoney(false); });
  assert.equal(root.querySelector('.practice'), undefined, 'the switch lives in the masthead');
  const row = () => root.querySelector('.bal-name')?.querySelector('strong').textContent;
  const inPlay = () => root.querySelectorAll('.stat')[1].querySelector('strong').textContent;
  assert.equal(playMoney(), false);
  assert.equal(row(), 'USDC');
  assert.equal(inPlay(), '0');
  const [depositLink, withdrawLink] = root.querySelector('.bal-actions').children;
  assert.equal(depositLink.getAttribute('href'), '/cashier/deposit?asset=usdc');
  assert.equal(depositLink.getAttribute('aria-haspopup'), null);
  assert.equal(withdrawLink.getAttribute('href'), '/cashier/withdraw?asset=usdc');

  root.querySelectorAll('.chip')[1].click();
  assert.equal(root.querySelector('[aria-checked="true"]').textContent, 'Ethereum');
  assert.equal(root.querySelectorAll('.bal-row').length, 1);
  const search = root.querySelector('input');
  search.value = 'usdc';
  search.dispatchEvent(new Event('input'));
  togglePlayMoney();
  assert.equal(search.value, '');
  assert.equal(playMoney(), true);
  assert.equal(storage.get('nlh.room@https%3A%2F%2Froom.test.playMoney.member'), 'true');
  assert.equal(row(), 'PLAY');
  assert.equal(inPlay(), '1');
  assert.equal(root.querySelector('.bal-actions'), undefined, 'play rows have no action slot');
  assert.deepEqual(root.querySelectorAll('[role="tab"]').map((tab) => tab.id), ['cashier-tab-balances']);

  togglePlayMoney();
  assert.equal(root.querySelectorAll('.bal-row').length, 2);
  assert.equal(root.querySelectorAll('[role="tab"]').length, 4);
  togglePlayMoney();
  screen.update(route('balances'));
  assert.equal(playMoney(), true);
  assets = [real];
  await loadAssets();
  assert.equal(row(), 'USDC');
});

test('withdrawal payout actions keep their slots through loading, saving and forgetting', async (ctx) => {
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const requests = [];
  ctx.mock.method(globalThis, 'fetch', async (url, { method, body }) => {
    const { pathname } = new URL(url);
    if (pathname === '/v1/assets') return Response.json([real, play]);
    requests.push([pathname, method, JSON.parse(body)]);
    return Response.json({});
  });
  await loadAssets();
  setPlayMoney(false);
  account.value = null;
  const root = new Node('div');
  const screen = mountCashier(root, route('withdraw', { asset: 'play' }));
  ctx.after(() => screen.destroy());
  assert.equal(root.querySelector('.payout-actions').children.length, 2);
  assert.equal(root.querySelectorAll('.wd-feedback').length, 2);
  assert.equal(root.querySelector('.wd-fields').children.length, 2);
  account.value = { me: { balances: { usdc: 100 }, payout_address: destination, auto_withdraw: false } };
  account.changed.emit(account.value);
  assert.match(root.querySelector('.cb-current').textContent, /USDC/);
  const actions = root.querySelector('.payout-actions');
  const [save, clear] = actions.children;
  const [remember, auto] = root.querySelector('.payout-checks').querySelectorAll('input');
  assert.equal(save.hidden, false);
  assert.equal(save.disabled, true);
  assert.equal(clear.disabled, false);
  assert.equal(save.getAttribute('type'), 'button');
  assert.equal(clear.getAttribute('type'), 'button');
  auto.checked = true;
  auto.dispatchEvent(new Event('change'));
  assert.equal(save, actions.firstChild);
  assert.equal(save.hidden, false);
  assert.equal(save.disabled, false);
  save.click();
  await tick();
  assert.deepEqual(requests, [['/v1/me/payout', 'PUT', { address: destination, auto_withdraw: true }]]);
  assert.equal(save.disabled, true);
  assert.equal(save.hidden, false);

  const address = root.querySelector('.wd-address').querySelector('input');
  address.value = 'invalid';
  address.dispatchEvent(new Event('input'));
  assert.equal(clear.disabled, true);
  assert.equal(auto.checked, false);
  remember.checked = true;
  remember.dispatchEvent(new Event('change'));
  save.click();
  assert.equal(address.getAttribute('aria-invalid'), 'true');
  assert.equal(document.activeElement, address);
  assert.equal(requests.length, 1);
  address.value = destination;
  address.dispatchEvent(new Event('input'));
  assert.equal(address.getAttribute('aria-invalid'), 'false');

  clear.click();
  assert.equal(clear.querySelector('.btn-label').textContent, t('payout.confirmForget'));
  assert.equal(requests.length, 1);
  clear.click();
  await tick();
  assert.deepEqual(requests[1], ['/v1/me/payout', 'PUT', { address: null, auto_withdraw: false }]);
  assert.equal(root.querySelector('.payout-actions'), actions);
  assert.deepEqual(actions.children, [save, clear]);
  assert.equal(clear.disabled, true);
  assert.equal(clear.hidden, false);
  assert.equal(auto.disabled, true);
  assert.equal(auto.checked, false);
});

test('withdrawal limits follow the locked part of the balance', () => {
  const me = { balances: { usdc: 100, eth: 5 }, withdrawable: { usdc: 40 }, locked: { usdc: 60 } };
  assert.deepEqual(withdrawLimits(me, 'usdc'), { balance: 100, withdrawable: 40, locked: 60 });
  // A server without the fields, or an asset it does not report, allows the whole balance.
  assert.deepEqual(withdrawLimits(me, 'eth'), { balance: 5, withdrawable: 5, locked: 0 });
  assert.deepEqual(withdrawLimits({ balances: { usdc: 7 } }, 'usdc'), { balance: 7, withdrawable: 7, locked: 0 });
  assert.deepEqual(withdrawLimits(null, 'usdc'), { balance: 0, withdrawable: 0, locked: 0 });
  // Neither number can exceed what the account holds (chips left at a table, for example).
  assert.deepEqual(withdrawLimits({ balances: { usdc: 30 }, withdrawable: { usdc: 50 }, locked: { usdc: 90 } }, 'usdc'), { balance: 30, withdrawable: 30, locked: 30 });
});

test('a pending withdrawal says when it will be sent until that time has passed', () => {
  const now = Date.now();
  const pending = { status: 'pending', available_at: now + 600_000 };
  assert.match(waitingText(pending, now).textContent, new RegExp(t('cashier.sendsAt', { when: '' }).trim()));
  assert.equal(waitingText({ ...pending, available_at: now - 1 }, now), null);
  assert.equal(waitingText({ ...pending, status: 'broadcast' }, now), null);
  assert.equal(waitingText({ status: 'pending' }, now), null, 'older records have no time');
});

test('the withdraw form caps the amount at what is unlocked and explains the rest', async (ctx) => {
  ctx.mock.method(globalThis, 'fetch', async () => Response.json([real, play]));
  await loadAssets();
  setPlayMoney(false);
  account.value = { me: { balances: { usdc: 100 }, withdrawable: { usdc: 40 }, locked: { usdc: 60 } } };
  const root = new Node('div');
  const screen = mountCashier(root, route('withdraw', { asset: 'usdc' }));
  ctx.after(() => screen.destroy());
  assert.match(root.querySelector('.wd-note').textContent, new RegExp(t('cashier.lockedNote', { amount: '60 USDC' })));

  const input = root.querySelector('.token-field');
  const submit = root.querySelector('[type="submit"]');
  const type = (value) => { input.value = value; input.dispatchEvent(new Event('input')); };
  type('50');
  assert.equal(submit.disabled, true);
  assert.match(root.textContent, new RegExp(t('cashier.lockedMax', { amount: '40 USDC' })));
  type('40');
  assert.doesNotMatch(root.textContent, new RegExp(t('cashier.lockedMax', { amount: '40 USDC' })));
  type('');
  root.querySelector('.wd-field').children[1].click();
  assert.equal(input.value, '40', 'Max stops at the withdrawable amount');

  // Playing unlocks more: the note and the limit follow the account.
  account.value = { me: { balances: { usdc: 100 }, withdrawable: { usdc: 100 }, locked: { usdc: 0 } } };
  account.changed.emit(account.value);
  assert.equal(root.querySelector('.wd-note'), undefined);
  type('100');
  assert.doesNotMatch(root.textContent, new RegExp(t('cashier.lockedMax', { amount: '' }).trim()));
});

test('real-money cashier tabs keep a labelled panel and handle guest routes', async (ctx) => {
  ctx.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).pathname, '/v1/assets');
    return Response.json([real]);
  });
  await loadAssets();
  account.value = { me: { balances: {} } };
  session.signOut();
  ctx.after(() => session.adopt({ token: 'test-member', id: 'member' }));
  const root = new Node('div');
  const screen = mountCashier(root, parse(new URL('/cashier', location)));
  ctx.after(() => screen.destroy());
  const panel = root.querySelector('[role="tabpanel"]');
  assert.equal(panel.getAttribute('aria-labelledby'), 'cashier-tab-balances');
  root.querySelector('[aria-selected="true"]').focus();
  for (const tab of ['deposit', 'withdraw', 'history']) {
    screen.update(route(tab));
    const selected = root.querySelector('[aria-selected="true"]');
    assert.equal(selected.id, `cashier-tab-${tab}`);
    assert.equal(selected.getAttribute('aria-controls'), panel.id);
    assert.equal(panel.getAttribute('aria-labelledby'), selected.id);
    assert.equal(document.activeElement, selected);
    assert.ok(panel.querySelector('.join'));
  }

  const dialogOpen = () => document.body.querySelector('dialog');
  openDeposit();
  assert.ok(dialogOpen().querySelector('.join'));
  dialogOpen().close();
  assert.equal(dialogOpen(), undefined);

  session.adopt({ token: 'test-member', id: 'member' });
  assert.equal(panel.querySelector('h2').textContent, t('cashier.tab.history'));
  assert.equal(panel.querySelector('.empty').textContent, t('cashier.noTransactions'));
});

test('Play money keeps only Balances, including transfer URLs and loading states', async (ctx) => {
  ctx.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).pathname, '/v1/assets');
    return Response.json([real, play]);
  });
  await loadAssets();
  setPlayMoney(false);
  account.value = null;
  const root = new Node('div');
  const screen = mountCashier(root, route('withdraw'));
  ctx.after(() => { screen.destroy(); setPlayMoney(false); });
  const panel = root.querySelector('[role="tabpanel"]');
  assert.ok(panel.querySelector('.wd-fields'));
  root.querySelector('[aria-selected="true"]').focus();
  setPlayMoney(true);
  const balances = root.querySelector('[aria-selected="true"]');
  assert.equal(balances.id, 'cashier-tab-balances');
  assert.equal(document.activeElement, balances);
  assert.equal(panel.getAttribute('aria-labelledby'), balances.id);
  for (const tab of ['deposit', 'withdraw', 'history']) {
    screen.update(route(tab));
    assert.deepEqual(root.querySelectorAll('[role="tab"]'), [balances]);
    assert.equal(panel.dataset.tab, 'balances');
    assert.ok(panel.querySelector('.balances-loading'));
    assert.equal(panel.querySelector('.bal-actions'), undefined);
  }
  const { bootSkeleton } = await import('../js/ui/boot.js');
  const boot = bootSkeleton(route('deposit'));
  assert.equal(boot.querySelector('.sk-tabs').children.length, 1);
  assert.ok(boot.querySelector('.balances-loading'));
  assert.equal(boot.querySelector('.bal-actions'), undefined);
  account.value = { me: { balances: { play: 10 } } };
  account.changed.emit(account.value);
  assert.ok(panel.querySelector('.bal-row'));
  assert.equal(panel.querySelector('.bal-actions'), undefined);
});

test('deposit retries in the same sheet and keeps targeted routes and dialogs on the requested network', async (ctx) => {
  const info = { address: destination, chains: [
    { chain_id: 1, name: 'Ethereum', assets: [real.id] },
    { chain_id: 10, name: 'Optimism', assets: [other.id] },
  ] };
  let attempts = 0;
  let resolveLast;
  ctx.mock.method(globalThis, 'fetch', async (url) => {
    const { pathname } = new URL(url);
    if (pathname === '/v1/assets') return Response.json([real, other, play]);
    assert.equal(pathname, '/v1/deposit-address');
    if (++attempts === 1) return Response.json({ message: 'Please retry' }, { status: 503 });
    if (attempts === 5) return new Promise((resolve) => { resolveLast = resolve; });
    return Response.json(info);
  });
  await loadAssets();
  account.value = null;
  const root = new Node('div');
  const screen = mountCashier(root, route('deposit', { asset: other.id, chips: '20' }));
  ctx.after(() => screen.destroy());
  assert.equal(root.querySelector('.network-strip'), undefined, 'a targeted deposit has no network choice');
  assert.ok(root.querySelector('.dp-main'));
  assert.equal(attempts, 0);
  account.value = { me: { balances: {} } };
  account.changed.emit(account.value);
  const heading = root.querySelector('h2');
  assert.equal(root.querySelector('.deposit-content').getAttribute('aria-busy'), 'true');
  await tick();
  assert.equal(root.querySelector('.empty').querySelector('p').textContent, 'Please retry');
  root.querySelector('.empty').querySelector('button').click();
  assert.equal(root.querySelector('.deposit-content').getAttribute('aria-busy'), 'true');
  await tick();
  assert.equal(root.querySelector('h2'), heading);
  assert.equal(root.querySelector('.address').textContent, destination);
  assert.equal(root.querySelector('.dp-symbol').textContent, 'ETH');
  assert.equal(root.querySelector('.dp-chain').textContent, 'Optimism');
  assert.equal(root.querySelector('.dp-min').textContent, t('cashier.depositMin', { amount: '20 ETH' }));
  assert.equal(root.querySelector('.chips'), undefined);
  assert.equal(root.querySelector('.wallet-pay'), undefined, 'the page has no browser-wallet button');
  assert.equal(root.querySelector('.deposit-status').hidden, true, 'no waiting block');
  assert.match(root.querySelector('.deposit-pulse').dataset.tip, /ETH/);

  screen.update(route('deposit', { asset: 'not-listed' }));
  await tick();
  assert.equal(root.querySelector('.empty').textContent, t('cashier.depositUnavailable'));
  assert.equal(root.querySelector('.address'), undefined);

  openDeposit(real.id, 7);
  const dialog = document.body.querySelector('dialog');
  assert.equal(dialog.querySelectorAll('h2').length, 1);
  assert.equal(dialog.querySelector('.deposit-content').getAttribute('aria-busy'), 'true');
  await tick();
  assert.equal(dialog.querySelector('.dp-symbol').textContent, 'USDC');
  assert.equal(dialog.querySelector('.dp-chain').textContent, 'Ethereum');
  assert.equal(dialog.querySelector('.dp-min').textContent, t('cashier.depositMin', { amount: '7 USDC' }));
  assert.equal(dialog.querySelector('.deposit-pulse').dataset.tip.includes(t('cashier.sendAsset', { asset: 'USDC', chain: 'Ethereum' })), true);
  assert.equal(dialog.querySelector('.chips'), undefined);
  dialog.querySelector(`[aria-label="${t('common.close')}"]`).click();
  assert.equal(document.body.querySelector('dialog'), undefined);

  openDeposit(other.id);
  const loading = document.body.querySelector('dialog');
  routeChanged.emit(route('history'));
  resolveLast(Response.json(info));
  await tick();
  assert.equal(document.body.querySelector('dialog'), undefined);
  assert.equal(loading.querySelector('.address'), undefined);
});

test('transfer pages share a searchable picker but keep network guidance, actions and balances distinct', async (ctx) => {
  const optimismUsdc = { ...other, id: 'usdc-op', symbol: 'USDC' };
  const info = { address: destination, chains: [
    { chain_id: 1, name: 'Ethereum', assets: [real.id, other.id] },
    { chain_id: 10, name: 'Optimism', assets: [optimismUsdc.id] },
  ] };
  ctx.mock.method(globalThis, 'fetch', async (url) => Response.json(new URL(url).pathname === '/v1/assets' ? [real, other, optimismUsdc, play] : info));
  await loadAssets();
  account.value = { me: { balances: { usdc: 20 } } };
  const root = new Node('div');
  const screen = mountCashier(root, route('deposit'));
  ctx.after(() => screen.destroy());
  assert.ok(root.querySelector('.transfer-sheet').querySelector('.cb-field'));
  await tick();
  const input = root.querySelector('[role="combobox"]');
  const field = root.querySelector('.cb-field');
  field.getBoundingClientRect = () => ({ top: 100, bottom: 152 });
  root.querySelector('.cb-list').scrollTop = 0;
  document.querySelector = () => null;
  ctx.after(() => { delete document.querySelector; });
  input.click();
  assert.equal(root.querySelectorAll('.cb-option').length, 2, 'only assets accepted on the stated network');
  input.value = 'Optimism';
  input.dispatchEvent(new Event('input'));
  assert.equal(root.querySelectorAll('.cb-option').length, 1);
  input.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
  assert.equal(input.getAttribute('aria-expanded'), 'false');
  assert.equal(root.querySelector('.dp-chain').textContent, 'Optimism');
  assert.equal(root.querySelector('.transfer-summary').querySelector('strong').textContent, t('cashier.sendAsset', { asset: 'USDC', chain: 'Optimism' }));
  assert.equal(root.querySelector('.address').textContent, destination);
  assert.equal(root.querySelector('.address').getAttribute('dir'), 'ltr');
  assert.equal(root.querySelector('.btn-primary').textContent, t('cashier.copyAddress'));
  assert.equal(root.querySelector('.payout-options'), undefined);
  const writes = [];
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => writes.push(value) } });
  ctx.after(() => previous ? Object.defineProperty(navigator, 'clipboard', previous) : delete navigator.clipboard);
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  root.querySelector('.copy').click();
  await tick();
  assert.deepEqual(writes, [destination]);
  assert.equal(root.querySelector('.copy').classList.contains('done'), true);
  assert.equal(root.querySelector('.copy').textContent, t('cashier.copyAddress'), 'the label and width stay');
  assert.equal(document.body.querySelector('.announcer').textContent, t('common.copied'));
  ctx.mock.timers.tick(2000);
  assert.equal(root.querySelector('.copy').classList.contains('done'), false);
  assert.equal(root.querySelector('.copy').textContent, t('cashier.copyAddress'));
  account.value.me.balances[optimismUsdc.id] = 31;
  account.changed.emit(account.value);
  assert.equal(root.querySelector('.cb-current').querySelector('.cb-balance').textContent, '31');
  screen.update(route('withdraw', { asset: optimismUsdc.id }));
  assert.ok(root.querySelector('.transfer-sheet').querySelector('[role="combobox"]'));
  assert.equal(root.querySelector('.wd-address').querySelector('input').getAttribute('dir'), 'ltr');
  assert.equal(root.querySelector('.copy'), undefined);
  assert.equal(root.querySelector('.btn-primary').textContent, t('cashier.tab.withdraw'));
  account.value.me.balances[optimismUsdc.id] = 42;
  account.changed.emit(account.value);
  assert.equal(root.querySelector('.wd-balance').textContent, t('tournament.balance', { amount: '42 USDC' }));
});

test('generic deposit dialog uses one badged asset strip and copies the full address with local feedback', async (ctx) => {
  const dai = { ...real, id: 'dai', symbol: 'DAI' };
  const optimismUsdc = { ...other, id: 'usdc-op', symbol: 'USDC' };
  const info = { address: destination, chains: [
    { chain_id: 1, name: 'Ethereum', assets: [real.id, dai.id, other.id] },
    { chain_id: 2, name: 'Unsupported', assets: [play.id] },
    { chain_id: 10, name: 'Optimism', assets: [optimismUsdc.id] },
  ] };
  ctx.mock.method(globalThis, 'fetch', async (url) => Response.json(new URL(url).pathname === '/v1/assets' ? [real, dai, other, optimismUsdc, play] : info));
  await loadAssets();
  openDeposit();
  const root = document.body.querySelector('dialog');
  ctx.after(() => root.close());
  assert.equal(root.querySelectorAll('.network-strip').length, 1, 'the placeholder also has one strip');
  await tick();
  assert.equal(root.querySelectorAll('.network-strip').length, 1);
  const picker = root.querySelector('.deposit-assets').querySelector('.chips');
  assert.ok(picker.classList.contains('chips-icons'));
  assert.equal(picker.getAttribute('aria-label'), t('combo.label'));
  assert.deepEqual(picker.querySelectorAll('.chip-label').map((node) => node.textContent), ['USDC (Ethereum)', 'DAI (Ethereum)', 'USDC (Optimism)']);
  assert.ok(picker.children.every((chip) => chip.querySelector('.token-mark').querySelector('.tm-chain')));
  assert.equal(picker.children[0], picker.querySelector('[aria-checked="true"]'));
  picker.children[1].click();
  assert.equal(root.querySelector('.dp-symbol').textContent, 'DAI');
  assert.deepEqual(picker.querySelectorAll('[aria-checked="true"]'), [picker.children[1]]);
  picker.children[2].focus();
  picker.children[2].click();
  assert.equal(document.activeElement, picker.children[2]);
  assert.deepEqual(picker.querySelectorAll('[aria-checked="true"]'), [picker.children[2]]);
  assert.equal(root.querySelector('.dp-symbol').textContent, 'USDC');
  assert.equal(root.querySelector('.dp-chain').textContent, 'Optimism');
  assert.equal(root.querySelector('.dp-min'), undefined);
  assert.equal(root.querySelector('.qr').getAttribute('aria-label'), t('cashier.qr', { chain: 'Optimism' }));
  assert.equal(root.querySelector('.deposit-pulse').dataset.tip.includes(t('cashier.sendAsset', { asset: 'USDC', chain: 'Optimism' })), true);
  const row = root.querySelector('.deposit-address-row');
  assert.equal(row.querySelector('.address').getAttribute('dir'), 'ltr');
  assert.equal(row.querySelector('.address').textContent, destination);

  const writes = [];
  const previous = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    async writeText(value) {
      writes.push(value);
      if (writes.length === 1) throw new Error('denied');
    },
  } });
  ctx.after(() => {
    if (previous) Object.defineProperty(navigator, 'clipboard', previous);
    else delete navigator.clipboard;
  });
  ctx.mock.timers.enable({ apis: ['setTimeout'] });
  const copy = row.querySelector('.copy');
  assert.equal(copy.getAttribute('aria-label'), t('cashier.copyAddress'));
  copy.click();
  await tick();
  assert.equal(document.body.querySelector('.tip').textContent, t('common.copyBlocked'), 'the bubble takes no room');
  assert.equal(document.body.querySelector('.announcer').textContent, t('common.copyBlocked'));
  copy.click();
  await tick();
  assert.deepEqual(writes, [destination, destination]);
  assert.equal(copy.classList.contains('done'), true);
  assert.equal(document.body.querySelector('.tip').open, false);
  assert.equal(document.body.querySelector('.announcer').textContent, t('common.copied'));
  assert.equal(copy.getAttribute('aria-label'), t('cashier.copyAddress'));
  ctx.mock.timers.tick(2000);
  assert.equal(copy.classList.contains('done'), false);
  assert.equal(copy.getAttribute('aria-label'), t('cashier.copyAddress'));
});

test('an arriving deposit is confirmed in the open dialog, and "deposit more" returns to waiting', async (ctx) => {
  const info = { address: destination, chains: [{ chain_id: 1, name: 'Ethereum', assets: [real.id] }] };
  ctx.mock.method(globalThis, 'fetch', async (url) => Response.json(new URL(url).pathname === '/v1/assets' ? [real, other, play] : info));
  await loadAssets();
  openDeposit();
  const dialog = document.body.querySelector('dialog');
  ctx.after(() => dialog.close());
  await tick();
  const status = dialog.querySelector('.deposit-status');
  const pulse = dialog.querySelector('.deposit-pulse');
  assert.equal(status.dataset.state, 'waiting');
  assert.equal(status.hidden, true, 'waiting takes no space: the pulse says it');
  assert.equal(status.textContent, '');
  assert.equal(pulse.getAttribute('aria-label').startsWith(t('cashier.depositListening')), true);
  assert.equal(pulse.hidden, false);
  depositArrived.emit([{ transfer: 'tx-1', asset: real.id, amount: '10000000', chips: 10, status: 'credited' }]);
  assert.equal(status.dataset.state, 'done');
  assert.equal(status.hidden, false);
  assert.equal(pulse.hidden, true);
  assert.match(status.textContent, new RegExp(t('cashier.depositReceived')));
  assert.match(status.textContent, /USDC/);
  const more = status.querySelectorAll('button').find((node) => node.textContent === t('cashier.depositMore'));
  more.click();
  assert.equal(status.dataset.state, 'waiting');
  assert.equal(status.hidden, true);
  assert.equal(pulse.hidden, false);
});

test('a targeted deposit opens the browser wallet with the exact shortfall', async (ctx) => {
  const asset = { ...other, kind: 'native', decimals: 2, unit: '10', usd_price: 2 };
  const from = `0x${'b'.repeat(40)}`;
  const calls = [];
  window.ethereum = { async request(request) {
    calls.push(request);
    return ({ eth_requestAccounts: [from], eth_chainId: '0xa', eth_sendTransaction: `0x${'c'.repeat(64)}` })[request.method];
  } };
  ctx.after(() => { delete window.ethereum; });
  ctx.mock.method(globalThis, 'fetch', async (url) => Response.json(new URL(url).pathname === '/v1/assets' ? [asset] : {
    address: destination, chains: [{ chain_id: 10, name: 'Optimism', assets: [asset.id] }],
  }));
  await loadAssets();
  openDeposit(asset.id, 7);
  const dialog = document.body.querySelector('dialog');
  ctx.after(() => dialog.close());
  await tick();
  // Nothing opens until the button is pressed, and then there is no amount step.
  assert.equal(calls.length, 0);
  // The compact button beside the address, as on cash and tournament pages.
  const panel = dialog.querySelector('.dp-line').querySelector('.wallet-pay');
  assert.equal(panel.hidden, false);
  assert.ok(panel.classList.contains('is-compact'));
  assert.equal(panel.querySelector('input'), undefined);
  assert.equal(panel.querySelector('details'), undefined);
  const pay = panel.querySelector('.btn-icon');
  assert.equal(pay.getAttribute('aria-label'), t('cashier.walletOpen'));
  pay.click();
  await tick();
  assert.deepEqual(calls.find(({ method }) => method === 'eth_sendTransaction'), {
    method: 'eth_sendTransaction', params: [{ from, to: destination, chainId: '0xa', value: '0x46' }],
  });
  assert.equal(panel.querySelector('.wallet-pay-status').textContent, t('cashier.walletSubmitted'));
});

test('standalone deposit dialogs use fresh USD quotes and stay manual without one', async (ctx) => {
  const contract = `0x${'d'.repeat(40)}`;
  const usd = { ...other, id: 'usdc-op', symbol: 'USDC', kind: 'erc20', contract, decimals: 6, unit: '10000', usd_price: 1 };
  const eth = { ...other, kind: 'native', decimals: 18, unit: '1000000000000', usd_price: 1250 };
  const unknown = { ...usd, id: 'unknown', symbol: 'XYZ', contract: `0x${'e'.repeat(40)}`, usd_price: 99 };
  const from = `0x${'b'.repeat(40)}`;
  const calls = [];
  window.ethereum = { async request(request) {
    calls.push(request);
    return ({ eth_requestAccounts: [from], eth_chainId: '0xa', eth_sendTransaction: `0x${'c'.repeat(64)}`, eth_getTransactionReceipt: { status: '0x1' } })[request.method];
  } };
  ctx.after(() => { document.body.querySelector('dialog')?.close(); delete window.ethereum; });
  let catalogReads = 0;
  let resolvePrices;
  ctx.mock.method(globalThis, 'fetch', async (url, options) => {
    if (new URL(url).pathname === '/v1/deposit-address') return Response.json({
      address: destination, chains: [{ chain_id: 10, name: 'Optimism', assets: [eth.id, usd.id, unknown.id] }],
    });
    assert.equal(new URL(url).pathname, '/v1/assets');
    if (++catalogReads === 1) return Response.json([usd, eth, unknown]);
    assert.equal(options.headers.authorization, undefined, 'quotes use public asset metadata');
    return new Promise((resolve) => { resolvePrices = resolve; });
  });
  await loadAssets();
  const open = async (asset) => {
    openDeposit(asset.id);
    const dialog = document.body.querySelector('dialog');
    await tick();
    assert.equal(dialog.querySelector('.address').textContent, destination, 'manual deposit is ready before quotes');
    assert.ok(dialog.querySelector('.qr'));
    assert.ok(dialog.querySelector('.copy'));
    assert.equal(dialog.querySelector('.wallet-pay'), undefined);
    assert.equal(calls.length, 0, 'no wallet request before an explicit press');
    return dialog;
  };
  const quotes = [{ ...usd, usd_price: 0.8 }, { ...eth, usd_price: 2500 }, { ...unknown, usd_price: undefined }];
  for (const asset of [usd, eth, unknown]) {
    const dialog = await open(asset);
    resolvePrices(Response.json(quotes));
    await tick();
    assert.equal(dialog.querySelector('.dp-min'), undefined, 'a suggestion is not a required amount');
    assert.equal(dialog.querySelector('input'), undefined, 'the form has no amount step');
    if (asset === unknown) {
      assert.equal(dialog.querySelector('.wallet-pay'), undefined, 'no dust or unpriced default');
      assert.equal(dialog.querySelector('.address').textContent, destination);
    } else {
      const pay = dialog.querySelector('.wallet-pay').querySelector('.btn-icon');
      assert.equal(pay.disabled, false);
      pay.click();
      await tick();
      const [transaction] = calls.find(({ method }) => method === 'eth_sendTransaction').params;
      const params = { from, chainId: '0xa' };
      if (asset === usd) assert.deepEqual(transaction, { ...params, to: contract, data: `0xa9059cbb${destination.slice(2).padStart(64, '0')}${(25_000_000).toString(16).padStart(64, '0')}` });
      else assert.deepEqual(transaction, { ...params, to: destination, value: `0x${(8_000_000_000_000_000).toString(16)}` });
      calls.length = 0;
    }
    dialog.close();
  }
  const dialog = await open(eth);
  resolvePrices(Response.json({}, { status: 503 }));
  await tick();
  assert.equal(dialog.querySelector('.wallet-pay'), undefined, 'a quote error leaves manual payment available');
  assert.ok(dialog.querySelector('.copy'));
});

test('the wallet block is absent without a wallet and recovers after a rejected request', async (ctx) => {
  const asset = { ...other, kind: 'native', decimals: 2, unit: '10' };
  ctx.mock.method(globalThis, 'fetch', async (url) => Response.json(new URL(url).pathname === '/v1/assets' ? [asset] : {
    address: destination, chains: [{ chain_id: 10, name: 'Optimism', assets: [asset.id] }],
  }));
  await loadAssets();
  delete window.ethereum;
  openDeposit(asset.id, 7);
  let dialog = document.body.querySelector('dialog');
  await tick();
  assert.equal(dialog.querySelector('.wallet-pay').hidden, true);
  dialog.close();
  let reject = true;
  const provider = { async request({ method }) {
    if (method === 'eth_requestAccounts' && reject) throw Object.assign(new Error('no'), { code: 4001 });
    return ({ eth_requestAccounts: [`0x${'b'.repeat(40)}`], eth_chainId: '0xa', eth_sendTransaction: `0x${'c'.repeat(64)}` })[method];
  } };
  window.addEventListener('eip6963:requestProvider', () => window.dispatchEvent(new CustomEvent('eip6963:announceProvider', {
    detail: { provider, info: { uuid: 'w', name: 'Fox', icon: 'https://evil.example/x.png', rdns: 'io.fox' } },
  })), { once: true });
  openDeposit(asset.id, 7);
  dialog = document.body.querySelector('dialog');
  ctx.after(() => dialog.close());
  await tick();
  const panel = dialog.querySelector('.wallet-pay');
  assert.equal(panel.hidden, false);
  assert.equal(panel.querySelector('img'), undefined);
  assert.ok(panel.querySelector('.wallet-glyph'));
  const pay = panel.querySelector('.btn-icon');
  pay.click();
  await tick();
  assert.equal(panel.querySelector('.wallet-pay-status').textContent, t('cashier.walletRejected'));
  assert.equal(pay.disabled, false);
  reject = false;
  pay.click();
  await tick();
  assert.equal(panel.querySelector('.wallet-pay-status').textContent, t('cashier.walletSubmitted'));
});

test('deposit never offers a QR or copy action for an invalid destination or a mismatched network', async (ctx) => {
  const info = { address: destination, chains: [{ chain_id: 10, name: 'Optimism', assets: [real.id] }] };
  ctx.mock.method(globalThis, 'fetch', async (url) => Response.json(new URL(url).pathname === '/v1/assets' ? [real] : info));
  await loadAssets();
  for (const address of [destination, '0x123', `0x${'0'.repeat(40)}`]) {
    info.address = address;
    openDeposit(real.id);
    const dialog = document.body.querySelector('dialog');
    await tick();
    assert.equal(dialog.querySelector('.empty').textContent, t('cashier.depositUnavailable'));
    assert.equal(dialog.querySelector('.qr'), undefined);
    assert.equal(dialog.querySelector('.copy'), undefined);
    dialog.close();
    info.chains[0].chain_id = 1;
  }
});

test('history renders transaction rows on direct load and on a same-screen route change', async (ctx) => {
  ctx.mock.method(globalThis, 'fetch', async () => Response.json([real, other]));
  await loadAssets();
  const historyRoute = parse(new URL('/cashier/history', location));
  const root = new Node('div');
  account.value = null;
  const screen = mountCashier(root, historyRoute);
  ctx.after(() => screen.destroy());
  assert.equal(root.querySelector('.cashier-ledger').getAttribute('aria-busy'), 'true');

  const at = Date.now();
  const withdrawal = { id: 'withdrawal-1', asset: other.id, amount: '10', address: destination, status: 'pending', chain_id: 10, tx_hash: null, created_at: at };
  account.value = { me: { balances: {} }, withdrawals: [withdrawal],
    deposits: [{ transfer: 'transfer-1', asset: real.id, amount: '20', chips: 20, status: 'credited', created_at: at - 1000 }] };
  account.changed.emit(account.value);
  const rows = () => root.querySelector('.history').querySelectorAll('li');
  const assertRows = () => {
    assert.deepEqual(rows().map((row) => row.querySelector('strong').textContent), ['10 ETH', '20 USDC']);
    assert.equal(rows()[1].querySelector('.pill').textContent, '+20');
  };
  assertRows();
  assert.equal(rows()[0].querySelector('.pill').textContent, t('cashier.status.pending'));
  assert.ok(rows()[0].querySelector('button')); // Cancellation is still available.
  assert.equal(root.querySelector('.seg-badge').textContent, '1');

  screen.update(route('balances'));
  assert.equal(root.querySelector('.history'), undefined);
  screen.update(historyRoute);
  assertRows();
  account.value.withdrawals = [{ ...withdrawal, status: 'confirmed' }];
  account.changed.emit(account.value);
  assertRows();
  assert.equal(rows()[0].querySelector('.pill').textContent, t('cashier.status.confirmed'));
  assert.equal(rows()[0].querySelector('button'), undefined);
  assert.equal(root.querySelector('.seg-badge'), undefined);
});

test('ticket amounts of a priced token are in dollars; play money and unpriced tokens are not', async () => {
  const { usdAmount } = await import('../js/core/format.js');
  const usdc = { id: 'usdc', symbol: 'USDC', unit: '10000', decimals: 6, chain: 'Base', usd_price: 1 };
  assert.equal(usdAmount(250, usdc), '$2.50');
  assert.equal(usdAmount(250, { ...usdc, usd_price: 0 }), null);
  assert.equal(usdAmount(250, { ...usdc, usd_price: undefined }), null);
  assert.equal(usdAmount(250, { id: 'play', symbol: 'PLAY', kind: 'play' }), null);
  assert.match(usdAmount(1, { ...usdc, unit: '1' }), /^\$0\.000001$/);
});

test('dollar blinds keep their ratio after rounding', async () => {
  const { usdAmounts } = await import('../js/core/format.js');
  const usdc = { id: 'usdc', symbol: 'USDC', unit: '1000', decimals: 6, chain: 'Base', usd_price: 1 };
  assert.deepEqual(usdAmounts([147, 294], usdc), ['$0.15', '$0.30']);
  assert.deepEqual(usdAmounts([100, 250], usdc), ['$0.10', '$0.25']);
  assert.deepEqual(usdAmounts([1, 2], { ...usdc, unit: '1' }), ['$0.000001', '$0.000002']);
  assert.deepEqual(usdAmounts([0, 5000], usdc), ['$0.00', '$5.00']);
  assert.equal(usdAmounts([1, 2], { ...usdc, usd_price: 0 }), null);
});
