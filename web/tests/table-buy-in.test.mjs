import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

class Element extends Node {
  matches(selector) {
    return selector.split(',').some(part => this.classList.contains(part.trim().slice(1)));
  }
  querySelectorAll(selector) {
    if (selector.startsWith(':scope > .')) {
      return this.children.filter(child => child instanceof Node && child.classList.contains(selector.slice(10)));
    }
    return super.querySelectorAll(selector);
  }
}

globalThis.Node = Element;
globalThis.location = new URL('https://room.test/table/test');
globalThis.localStorage = { getItem: () => null };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.window = new EventTarget();
let wide = true;
window.matchMedia = (query) => Object.assign(new EventTarget(), {
  matches: query.includes('min-width: 1000px') && wide,
});
const toasts = new Element('div');
globalThis.document = Object.assign(new EventTarget(), {
  body: new Element('body'), documentElement: new Element('html'),
  createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
  getElementById: () => toasts,
});

const stubs = `data:text/javascript,${encodeURIComponent(`
  class Hub {
    handlers = new Set();
    on(fn) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
    emit(value) { for (const fn of this.handlers) fn(value); }
  }
  export const account = { value: null, changed: new Hub(), balance() { return this.value.me.balances.play; } };
  export const session = { id: 'player', signedIn: true }, sessionChanged = new Hub();
  export const assetById = () => ({ id: 'play', symbol: 'PLAY', kind: 'play' });
  export const allAssets = () => [assetById()], assetsChanged = new Hub();
  export const refreshAccount = () => { globalThis.refreshes++; };
  export const tableFeed = () => ({ use(fn) { globalThis.offerTable = fn; return () => {}; }, offer(view) { globalThis.offerTable(view); } });
  export const tournamentFeed = () => {}, tournamentTableFeed = () => {};
  export const post = (...args) => globalThis.tablePost(...args);
  export const get = async () => ({ notes: [] });
  export const serverNow = () => Date.now();
  export const setMeta = () => {}, openDeposit = () => {};
  export const createStage = () => ({ el: document.createElement('div'), paint() {}, destroy() {} });
  export const betChips = () => {}, chipStack = () => {}, dealerButton = () => {};
`)}`;
const mocks = new Set(['store', 'session', 'api', 'meta', 'cashier', 'stage']);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('.') && mocks.has(specifier.split('/').at(-1).slice(0, -3))) {
      return { url: stubs, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { mountTable } = await import('../js/screens/table.js');
const { account } = await import(stubs);
hooks.deregister();

let revision = 0;
function view({ seated = false, min = 100, max = 400 } = {}) {
  return {
    id: 'test', name: 'Play table', asset: 'play', game: 'game', names: { player: 'Player' },
    revision: ++revision,
    buy_in: seated ? null : { min, max },
    table: {
      config: { seats: 2, small_blind: 1, big_blind: 2, min_buy_in: 100, max_buy_in: 400 },
      seats: [seated ? { player: 'player', stack: 400 } : null, null], you: seated ? 0 : null,
    },
  };
}

function setBalance(balance, seated) {
  account.value = { me: { balances: { play: balance }, games: { tables: seated ? [{ id: 'test', game: 'game' }] : [] } } };
  account.changed.emit(account.value);
}

test('Sit down → Leave waits for cash-out, then a fixed rejoin shows the amount on Sit down', async (t) => {
  globalThis.refreshes = 0;
  const joins = [];
  globalThis.tablePost = async (path, body) => {
    if (path.endsWith('/leave')) return view({ min: 400 });
    joins.push(body.buy_in);
    return view({ seated: true });
  };
  const root = new Element('div');
  setBalance(400, false);
  const screen = mountTable(root, { name: 'table', id: 'test' });
  t.after(() => screen.destroy());
  offerTable(view());
  const range = root.querySelector('.ac-range');
  range.value = '400';
  range.dispatchEvent(new Event('input'));
  root.querySelector('.act-main').click();
  await new Promise(setImmediate);
  setBalance(0, true);
  assert.deepEqual(joins, [400]);
  const leave = root.querySelector('.act-leave');
  leave.click();
  leave.click();
  await new Promise(setImmediate);
  assert.ok(root.querySelector('[aria-label="Loading your balance..."]'));
  assert.equal(root.querySelector('.act-main'), undefined);
  assert.equal(refreshes, 2, 'refresh on join and actual cash-out');

  setBalance(400, false);
  assert.match(root.querySelector('.act-status').textContent, /what you left with/);
  assert.match(root.querySelector('.act-main').textContent, /400/);
  assert.equal(root.querySelector('.amount-control'), undefined);
  assert.equal(root.querySelector('.act-caret'), undefined);
  root.querySelector('.act-main').click();
  await new Promise(setImmediate);
  assert.deepEqual(joins, [400, 400], 'the button submits the server’s only legal amount');
});

test('a variable range after cash-out brings the sizing tray back on narrow screens', (t) => {
  wide = false;
  t.after(() => { wide = true; });
  const root = new Element('div');
  setBalance(25, true);
  const screen = mountTable(root, { name: 'table', id: 'test' });
  t.after(() => screen.destroy());
  offerTable(view({ seated: true }));
  offerTable(view({ min: 200 }));
  assert.equal(root.querySelector('.act-caret'), undefined);
  setBalance(350, false);
  root.querySelector('.act-caret').click();
  assert.equal(root.querySelector('.ac-range').getAttribute('min'), '200');
  assert.equal(root.querySelector('.ac-range').getAttribute('max'), '350');
});
