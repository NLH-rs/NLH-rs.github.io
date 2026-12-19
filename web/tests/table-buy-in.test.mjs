import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

class Element extends Node {
  style = new Map();
  constructor(tag) {
    super(tag);
    this.style.setProperty = this.style.set.bind(this.style);
    this.style.removeProperty = this.style.delete.bind(this.style);
  }
  closest(selector) {
    return this.matches(selector) ? this : this.parentNode?.closest(selector);
  }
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
let frame;
globalThis.requestAnimationFrame = (callback) => { frame = callback; return 1; };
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
  export const serverNow = () => globalThis.tableNow ?? Date.now();
  export const setMeta = () => {}, openDeposit = () => {};
  export const createStage = ({ scene }) => {
    const el = document.createElement('div');
    globalThis.fixtureStage = { el, scene };
    return { el, paint() {}, destroy() {} };
  };
  export const betChips = () => {}, chipStack = () => {}, dealerButton = () => {}, payoutChips = () => {};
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
function view({ seated = false, min = 100, max = 400, actor = null, leaving = false, handNumber = 1 } = {}) {
  const live = actor !== null;
  const start = 1_000;
  return {
    id: 'test', name: 'Play table', asset: 'play', game: 'game', names: { player: 'Player' },
    revision: ++revision,
    buy_in: seated ? null : { min, max },
    turn_deadline: live ? start + 20_000 : null,
    table: {
      config: { seats: 2, small_blind: 1, big_blind: 2, min_buy_in: 100, max_buy_in: 400 },
      seats: [seated ? { player: 'player', stack: 400, in_hand: live, leaving } : null, live ? { player: 'other', stack: 400, in_hand: true } : null],
      you: seated ? 0 : null,
      hand_live: live, hand_number: handNumber, turn_started_at: live ? start : null,
      hand: live ? {
        actor, street: 'preflop', pot: 4, current_bet: 2, actions: [], board: [],
        players: [{ occupied: true, stack: 400, street_bet: 2, hole_cards: [3, 8] }, { occupied: true, stack: 400, street_bet: 2 }],
        legal: { can_check: true, can_fold: true, to_call: 0, min_raise_to: 4, max_raise_to: 400, all_in_to: 400 },
      } : null,
    },
  };
}

function setBalance(balance, seated) {
  account.value = { me: { balances: { play: balance }, games: { tables: seated ? [{ id: 'test', game: 'game' }] : [] } } };
  account.changed.emit(account.value);
}

test('top-up limits replace the editor in place, never leaving a lone Cancel', async (t) => {
  const root = new Element('div');
  setBalance(80, true);
  const screen = mountTable(root, { name: 'table', id: 'test' });
  t.after(() => screen.destroy());
  const stack = (amount) => {
    const snapshot = view({ seated: true });
    snapshot.table.seats[0].stack = amount;
    offerTable(snapshot);
  };
  stack(400);
  const leave = root.querySelector('.act-leave');
  assert.match(root.querySelector('.act-notice').textContent, /table maximum/);
  assert.equal(root.querySelector('.act-topup'), undefined);
  stack(310);
  root.querySelector('.act-topup').click();
  assert.ok(root.querySelector('.amount-control'));
  setBalance(0, true);
  assert.match(root.querySelector('.act-notice').textContent, /Not enough balance/);
  assert.equal(root.querySelector('.amount-control'), undefined);
  assert.doesNotMatch(root.querySelector('.act-body').textContent, /Cancel/);
  setBalance(80, true);
  root.querySelector('.act-topup').click();
  stack(420);
  assert.match(root.querySelector('.act-notice').textContent, /420.*table maximum/);
  assert.equal(root.querySelector('.act-main'), undefined);
  assert.equal(root.querySelector('.act-leave'), leave);
  stack(399);
  root.querySelector('.act-topup').click();
  assert.equal(root.querySelector('.amount-control'), undefined);
  assert.match(root.querySelector('.act-main').textContent, /1$/);
  const requests = [];
  globalThis.tablePost = async (path, body) => {
    requests.push([path, body]);
    return view({ seated: true });
  };
  root.querySelector('.act-main').click();
  await new Promise(setImmediate);
  assert.deepEqual(requests, [['/v1/tables/test/rebuy', { chips: 1 }]]);
  assert.match(root.querySelector('.act-notice').textContent, /table maximum/);
});

test('Sit down → Leave waits for cash-out, then a fixed rejoin shows the amount on Sit down', async (t) => {
  globalThis.refreshes = 0;
  const joins = [];
  globalThis.tablePost = async (path, body) => {
    if (path.endsWith('/leave-after-hand')) return view({ min: 400 });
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

test('the same Leave control survives a deal and queued departure keeps normal play enabled', async (t) => {
  globalThis.tableNow = 11_000;
  const requests = [];
  globalThis.tablePost = async (path, body) => {
    requests.push([path, body]);
    return view({ seated: true, actor: 1, leaving: true, handNumber: 2 });
  };
  setBalance(0, true);
  const root = new Element('div');
  const screen = mountTable(root, { name: 'table', id: 'test' });
  t.after(() => { screen.destroy(); delete globalThis.tableNow; });
  offerTable(view({ seated: true, actor: 1 }));
  const leave = root.querySelector('.act-leave');
  const footer = root.querySelector('.actions');
  assert.equal(leave.textContent, 'Leave after hand');
  leave.click();
  offerTable(view({ seated: true, handNumber: 1 }));
  offerTable(view({ seated: true, actor: 1, handNumber: 2 }));
  assert.equal(root.querySelector('.act-leave'), leave);
  assert.equal(root.querySelector('.actions'), footer);
  assert.match(leave.textContent, /again/);
  root.querySelectorAll('.pre-btn').at(-1).click();
  leave.click();
  await new Promise(setImmediate);
  assert.deepEqual(requests, [['/v1/tables/test/leave-after-hand', undefined]]);
  assert.ok(root.querySelector('.act-leaving'));
  assert.equal(root.querySelector('.act-leave'), undefined);
  const preAction = root.querySelectorAll('.pre-btn').at(-1);
  assert.equal(preAction.getAttribute('aria-pressed'), 'true');
  preAction.click();
  offerTable(view({ seated: true, actor: 0, leaving: true, handNumber: 2 }));
  assert.ok(root.querySelector('.act-leaving'));
  root.querySelector('.act-call').click();
  await new Promise(setImmediate);
  assert.deepEqual(requests.at(-1)[1].action, { type: 'check' });
});

test('a room without leave-after-hand never falls back to immediate fold and leave', async (t) => {
  const requests = [];
  globalThis.tablePost = async (path) => {
    requests.push(path);
    throw new Error('Unsupported room endpoint');
  };
  setBalance(0, true);
  const root = new Element('div');
  const screen = mountTable(root, { name: 'table', id: 'test' });
  t.after(() => screen.destroy());
  offerTable(view({ seated: true, actor: 1 }));
  const leave = root.querySelector('.act-leave');
  leave.click();
  leave.click();
  await new Promise(setImmediate);
  assert.deepEqual(requests, ['/v1/tables/test/leave-after-hand']);
  assert.equal(leave.disabled, false);
  assert.match(toasts.querySelector('.toast-error').textContent, /Unsupported room endpoint/);
});

test('the seat perimeter and action clock use the real deadline, including after a clock jump', (t) => {
  globalThis.tableNow = 11_000;
  setBalance(0, true);
  const root = new Element('div');
  const screen = mountTable(root, { name: 'table', id: 'test' });
  t.after(() => { screen.destroy(); delete globalThis.tableNow; });
  offerTable(view({ seated: true, actor: 0 }));
  const { el, scene } = globalThis.fixtureStage;
  const spot = { x: 60, y: 60, w: 100, h: 60, hero: true };
  el.append(scene().seat(0, spot));
  const ring = el.querySelector('.seat-timer');
  const bar = root.querySelector('.turn-bar');
  frame();
  assert.equal(ring.style.get('--left'), '0.5000');
  assert.equal(bar.style.get('--left'), '0.5000');
  assert.equal(root.querySelector('.turn-time').textContent, '0:10');
  globalThis.tableNow = 22_000;
  frame();
  assert.equal(ring.style.get('--left'), '0.0000');
  assert.equal(bar.style.get('--left'), '0.0000');
  assert.ok(ring.classList.contains('low'));
  assert.equal(root.querySelector('.turn-time').textContent, '0:00');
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
