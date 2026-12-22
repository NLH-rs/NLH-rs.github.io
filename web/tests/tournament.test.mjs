import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

// Exercise the source modules without assembling dist.
// Network/session and unrelated dialogs, audio playback and history are replaced.
const club = new URL('../', import.meta.url);
const stubs = `data:text/javascript,${encodeURIComponent(`
  export const feed = {
    use(handler) { this.deliver = handler; return () => { this.deliver = null; }; },
  };
  const changed = { handlers: new Set(), on(handler) { this.handlers.add(handler); return () => this.handlers.delete(handler); }, emit(value) { for (const handler of this.handlers) handler(value); } };
  export const tournamentFeed = () => feed, assetById = (id) => globalThis.testAssets?.[id] ?? null, refreshAccount = () => {};
  export const account = { changed: Object.assign({}, changed, { handlers: new Set() }), value: null, balance: (id) => globalThis.testBalances?.[id] ?? 0 }, sessionChanged = changed, session = {};
  export const get = async (path, options) => path.startsWith('/v1/tournaments/discover?')
    ? globalThis.testDiscovery?.(path, options) ?? { items: [], next: null } : globalThis.testDeposit;
  export const serverNow = () => 0, setMeta = () => {}, go = () => {};
  export const registerViewParam = () => {}, routeChanged = changed, syncView = () => {}, viewParam = () => null, setHome = () => {};
  export const href = (...parts) => '/' + parts.join('/');
  export const linkHref = path => path;
  export const inviteButton = () => null, openDeposit = () => {}, joinPanel = () => {};
  export const handList = () => ({ el: document.createElement('div'), destroy() {} });
  export const tableSound = cue => globalThis.testSounds?.push(cue), warmTableSounds = () => () => {};
`)}`;
const mock = new Set(['api', 'router', 'session', 'store', 'meta', 'hands', 'invite', 'cashier', 'join', 'feedback']);
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(club.href) && specifier.startsWith('.')) {
      const url = new URL(specifier, context.parentURL);
      if (url.href.startsWith(`${club.href}js/`)) {
        if (mock.has(url.pathname.split('/').at(-1).slice(0, -3))) return { url: stubs, shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
});

class Element extends EventTarget {
  ownerDocument = document;
  children = [];
  attrs = new Map();
  dataset = {};
  style = { setProperty() {} };
  classList = {
    add: name => this.classList.toggle(name, true),
    remove: name => this.classList.toggle(name, false),
    toggle: (name, on) => {
      const names = new Set(this.getAttribute('class')?.split(' '));
      if (on) names.add(name);
      else names.delete(name);
      this.setAttribute('class', [...names].join(' '));
    },
  };
  constructor(tag) { super(); this.tag = tag; }
  contains(node) { return !!node && (node === this || this.children.some(child => child instanceof Element && child.contains(node))); }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren() {
    if (this.contains(document.activeElement) && document.activeElement !== this) document.activeElement = null;
    this.children = [];
  }
  setAttribute(key, value) { this.attrs.set(key, value); }
  removeAttribute(key) { this.attrs.delete(key); }
  getAttribute(key) { return this.attrs.get(key) ?? null; }
  hasAttribute(key) { return this.attrs.has(key); }
  get lastElementChild() { return this.children.filter(child => child instanceof Element).at(-1); }
  get textContent() { return this.children.map(child => child instanceof Element ? child.textContent : child).join(''); }
  set textContent(text) { this.replaceChildren(); this.children.push(text); }
  closest() { return null; }
  focus() { document.activeElement = this; }
  click() { this.focus(); this.dispatchEvent(new Event('click')); }
  matches(selector) {
    if (selector.startsWith('.')) return this.getAttribute('class')?.split(' ').includes(selector.slice(1));
    if (selector.startsWith('#')) return this.getAttribute('id') === selector.slice(1);
    const attr = selector.match(/^\[([\w-]+)(?:="([^"]+)")?\]$/);
    return attr ? this.hasAttribute(attr[1]) && (!attr[2] || this.getAttribute(attr[1]) === attr[2]) : this.tag === selector;
  }
  querySelectorAll(selector) {
    return this.children.filter(child => child instanceof Element).flatMap(child =>
      [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

globalThis.document = { createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag), addEventListener() {} };
document.documentElement = new Element('html');
globalThis.Node = Element;
globalThis.window = new EventTarget();
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.getComputedStyle = () => ({ direction: document.documentElement.dir });
Object.defineProperty(globalThis, 'localStorage', { value: { getItem: () => 'en' } });
const { mountTournament } = await import('../js/screens/tournament.js');
const { feed } = await import(stubs);
hooks.deregister();

const entrant = { player: 'a', place: null, stack: 100, table: null };
const state = (tournament = {}) => ({
  id: 'cup', name: 'Club cup', lobby: 'sit-and-go', names: { a: 'Ada', b: 'Ben' },
  tournament: {
    phase: 'registering', entrants: [entrant], standings: [], tables: [], alive: 1, your_table: null,
    config: { max_entrants: 3, min_entrants: 2, starting_stack: 100, entry_fee: 101, fee: 9, level_secs: 60,
      blinds: [[2, 4], [5, 10]], payouts_bps: [5000, 3000, 2000] },
    ...tournament,
  },
});

function mount(context) {
  const root = new Element('div');
  const view = mountTournament(root, { id: 'cup' });
  context.after(() => { view.destroy(); document.activeElement = null; });
  return root;
}

test('payouts are selected on load; keyboard tabs and live updates retain controls', context => {
  const root = mount(context);
  assert.equal(root.querySelectorAll('.sk-payouts').length, 1);
  feed.deliver(state());
  assert.equal(root.querySelector('.sk-payouts'), null);
  const structure = root.querySelector('#tourney-tab-overview');
  const payouts = root.querySelector('#tourney-tab-payouts');
  const tabs = root.querySelector('[role="tablist"]');
  assert.equal(payouts.getAttribute('aria-selected'), 'true');
  payouts.focus();
  const previous = new Event('keydown', { cancelable: true });
  Object.defineProperty(previous, 'key', { value: 'ArrowLeft' });
  tabs.dispatchEvent(previous);
  assert.equal(document.activeElement, structure);
  const steps = root.querySelectorAll('.blind-step');
  assert.equal(steps.length, 2);
  assert.match(steps[0].textContent, /2 \/ 4/);
  const next = new Event('keydown', { cancelable: true });
  Object.defineProperty(next, 'key', { value: 'ArrowRight' });
  tabs.dispatchEvent(next);
  assert.equal(next.defaultPrevented, true);
  assert.equal(document.activeElement, payouts);
  assert.equal(root.querySelector('#tourney-panel-overview').hidden, true);
  const ledger = root.querySelector('.tourney-payouts');
  assert.match(ledger.textContent, /303/);
  assert.deepEqual(ledger.querySelectorAll('.payout').map(row => row.querySelector('strong').textContent.match(/\d+/)[0]), ['153', '90', '60']);
  feed.deliver(state());
  assert.equal(root.querySelector('.tourney-payouts'), ledger);
  assert.equal(document.activeElement, payouts);

  feed.deliver(state({ phase: 'running', prize_pool: 303, blind_level: { level: 2, small_blind: 5, big_blind: 10 } }));
  structure.click();
  assert.equal(root.querySelectorAll('.blind-step')[1], steps[1]);
  assert.equal(steps[1].getAttribute('aria-current'), 'step');
  const tables = root.querySelector('#tourney-tab-tables');
  tables.click();
  feed.deliver(state({ phase: 'finished', prize_pool: 303 }));
  assert.equal(tables.hidden, true);
  assert.equal(document.activeElement, payouts);
  assert.equal(payouts.getAttribute('aria-selected'), 'true');
});

test('players preserve their list through tab switches, unchanged pushes, and recovery', context => {
  const root = mount(context);
  feed.deliver(state({ entrants: [] }));
  const players = root.querySelector('#tourney-tab-players');
  players.click();
  assert.match(root.querySelector('.tourney-players').textContent, /Nobody/);
  feed.deliver(state());
  const list = root.querySelector('.players-list');
  const player = list.querySelector('a');
  assert.match(player.textContent, /Ada.*Registered/);
  player.focus();
  feed.deliver(state());
  assert.equal(document.activeElement, player);
  root.querySelector('#tourney-tab-payouts').click();
  players.click();
  assert.equal(list.querySelector('a'), player);
  feed.deliver(state({ entrants: [entrant, { ...entrant, player: 'b', stack: 120 }] }));
  assert.deepEqual(list.querySelectorAll('a').map(link => link.dataset.player), ['b', 'a']);
  feed.deliver(null);
  assert.equal(root.querySelector('.players-list'), null);
  feed.deliver(state());
  assert.equal(root.querySelector('.players-list'), list);
  assert.equal(players.getAttribute('aria-selected'), 'true');
});

test('the tournament Tables tab finds a seated player from the scoped discovery API', { timeout: 2000 }, async context => {
  const root = mount(context);
  let searched;
  const started = new Promise(resolve => { searched = resolve; });
  const requests = [];
  globalThis.testDiscovery = (path, options) => {
    const params = new URL(path, 'https://room.example').searchParams;
    requests.push([params.get('scope'), params.get('q'), options.auth]);
    if (!params.has('q')) return { items: [], next: null };
    searched();
    return { items: [{ tournament: 'cup', id: 5, name: 'Club cup', players: 3, hand_number: 1, matched_players: ['Ada'] }], next: null };
  };
  context.after(() => { delete globalThis.testDiscovery; });
  feed.deliver(state({ phase: 'running', prize_pool: 303 }));
  root.querySelector('#tourney-tab-tables').click();
  const search = root.querySelector('#tourney-panel-tables').querySelector('input');
  search.value = 'Ada';
  search.dispatchEvent(new Event('input'));
  await started;
  await new Promise(setImmediate);
  const link = root.querySelector('.spectator-row');
  assert.equal(link.getAttribute('href'), '/tournament/cup/table/5');
  assert.match(link.textContent, /Ada/);
  assert.deepEqual(requests, [['cup', null, false], ['cup', 'ada', false]]);
});

test('the payout ledger uses settled ties and the cancellation message, not projected shares', context => {
  const root = mount(context);
  feed.deliver(state({ phase: 'finished', prize_pool: 200, finished_inactive: true,
    standings: [{ player: 'a', place: 1, prize: 100 }, { player: 'b', place: 1, prize: 100 }] }));
  root.querySelector('#tourney-tab-payouts').click();
  assert.deepEqual(root.querySelectorAll('.place-1').map(row => row.querySelector('a').textContent), ['Ada', 'Ben']);
  assert.equal(root.querySelectorAll('.po-share').length, 0);
  feed.deliver(state({ phase: 'cancelled' }));
  assert.equal(root.querySelectorAll('.payout').length, 0);
  assert.match(root.querySelector('#tourney-panel-payouts').textContent, /refund/i);
});

const asset = { id: 'usdc', symbol: 'USDC', kind: 'erc20', chain_id: 8453, decimals: 2, unit: '10000', chain: 'Base' };
const tick = () => new Promise(setImmediate);

function shape(hero) {
  const tags = el => el.children.filter(child => child instanceof Element).map(child => `${child.tag}.${child.getAttribute('class') ?? ''}`);
  return {
    parts: ['th-top', 'th-title', 'th-sub', 'th-stats'].map(name => hero.querySelectorAll(`.${name}`).length),
    top: tags(hero.querySelector('.th-title')),
    stats: hero.querySelectorAll('.stat').map(stat => [stat.getAttribute('class'), tags(stat).slice(0, 2)]),
  };
}

test('the hero shows the current figures only, and its skeleton is built from the same boxes', context => {
  const root = mount(context);
  const loading = shape(root.querySelector('.tourney-hero'));
  assert.equal(loading.stats.length, 3);
  feed.deliver(state());
  const hero = root.querySelector('.tourney-hero');
  const loaded = shape(hero);
  assert.equal(root.querySelector('.sk-tourney'), null);
  assert.deepEqual(loaded.parts, loading.parts);
  assert.deepEqual(loaded.top, loading.top);
  assert.deepEqual(loaded.stats, loading.stats);
  const text = hero.querySelector('.th-stats').textContent;
  assert.doesNotMatch(text, /Buy-in/);
  assert.match(text, /Prize pool/);
  assert.match(text, /Players/);
  assert.match(text, /Stack/);
  feed.deliver(state({ phase: 'running', prize_pool: 303, blind_level: { level: 1, small_blind: 2, big_blind: 4 } }));
  assert.deepEqual(shape(root.querySelector('.tourney-hero')).stats.map(([, parts]) => parts), loading.stats.map(([, parts]) => parts));
  assert.match(root.querySelector('.th-stats').textContent, /Blinds/);
});

test('a short balance shows the deposit panel in the card, which survives deposits and gives way to Register', async context => {
  const { session, account } = await import(stubs);
  globalThis.testAssets = { usdc: asset };
  globalThis.testBalances = { usdc: 0 };
  globalThis.testDeposit = { address: `0x${'ab'.repeat(20)}`, chains: [{ chain_id: 8453, name: 'Base', assets: ['usdc'] }] };
  session.signedIn = true;
  context.after(() => { session.signedIn = false; delete globalThis.testAssets; delete globalThis.testBalances; });
  const root = mount(context);
  feed.deliver({ ...state(), asset: 'usdc' });
  await tick();
  const panel = root.querySelector('.dp');
  assert.ok(panel, 'the deposit address is on the page');
  assert.ok(root.querySelector('.cta-card').querySelector('.dp'));
  assert.ok(root.querySelector('.qr'));
  assert.equal(root.querySelector('.cta-actions'), null);
  assert.match(root.querySelector('.dp-min').textContent, /Min\. 11,000 USDC/);
  // A partial deposit and a pushed update keep the same panel (no new address request, no flicker).
  globalThis.testBalances.usdc = 50;
  account.changed.emit({ deposits: [] });
  feed.deliver({ ...state(), asset: 'usdc' });
  assert.equal(root.querySelector('.dp'), panel);
  assert.match(root.querySelector('.dp-min').textContent, /Min\. 6,000 USDC/);
  // Enough: the page offers registration without a reload.
  globalThis.testBalances.usdc = 110;
  account.changed.emit({ deposits: [] });
  assert.equal(root.querySelector('.dp'), null);
  assert.match(root.querySelector('.cta-actions').textContent, /Register/);
});

test('a visitor who is not playing still sees the card, so the page keeps its height', context => {
  const root = mount(context);
  feed.deliver(state({ phase: 'running', prize_pool: 303, your_table: null }));
  assert.match(root.querySelector('.cta-card').textContent, /Running/);
  feed.deliver(state({ phase: 'cancelled', prize_pool: 0 }));
  assert.match(root.querySelector('.cta-card').textContent, /Cancelled/);
  feed.deliver(state({ phase: 'finished', prize_pool: 0 }));
  assert.match(root.querySelector('.cta-card').textContent, /Finished/);
});

test('overview sounds use live level and prize transitions, not the current snapshot', async context => {
  const { session } = await import(stubs);
  globalThis.testSounds = [];
  session.id = 'a';
  context.after(() => { delete session.id; delete globalThis.testSounds; });
  mount(context);
  const running = { phase: 'running', prize_pool: 202, blind_level: { level: 1, small_blind: 2, big_blind: 4 } };
  feed.deliver(state(running));
  assert.deepEqual(globalThis.testSounds, []);
  feed.deliver(state({ ...running, blind_level: { level: 2, small_blind: 5, big_blind: 10 } }));
  const finished = state({ phase: 'finished', prize_pool: 202, standings: [{ player: 'a', place: 1, prize: 202 }] });
  feed.deliver(finished);
  feed.deliver(finished);
  assert.deepEqual(globalThis.testSounds, ['level', 'prizes']);
});
