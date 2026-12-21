import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

// Placeholders are built from the classes of the content they stand for. These checks keep the two
// in step (heights are measured in a browser; here the structure and the choice of variant).
const root = new Node('html');
globalThis.Node = Node;
globalThis.location = new URL('https://club.test/');
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
globalThis.document = Object.assign(new EventTarget(), { documentElement: root, body: new Node('body'), createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag) });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });

const { joinPanel, joinSkeleton } = await import('../js/ui/join.js');
const { benchmarksSkeleton } = await import('../js/screens/benchmarks.js');
const { tournamentSkeleton } = await import('../js/screens/tournament.js');
const { loadingPlayer } = await import('../js/screens/player.js');
const { account } = await import('../js/core/store.js');
const { session } = await import('../js/core/session.js');
const { PAGE_SIZE } = await import('../js/core/benchmarks.js');

const classes = el => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
const kids = el => el.children.filter(child => child instanceof Node);

test('the sign-up placeholder has the loaded form\'s heading, field and two buttons', () => {
  const loaded = joinPanel({ title: 'Join', autofocus: false });
  const bones = joinSkeleton({ title: true });
  for (const el of [loaded, bones]) assert.deepEqual(classes(el).filter(name => name !== 'sk-join'), ['join', 'join-card']);
  const parts = form => kids(form).map(child => classes(child)[0]);
  assert.deepEqual(parts(bones.querySelector('.join-form')), ['join-head', 'field', 'sk', 'sk']);
  assert.ok(loaded.querySelector('.join-head') && bones.querySelector('.join-head'));
  assert.ok(loaded.querySelector('.field').querySelector('.join-caption') && bones.querySelector('.field').querySelector('.join-caption'));
  // The loaded form has one input and two buttons; the placeholder one bone for each.
  assert.equal(bones.querySelectorAll('.sk-btn').length, loaded.querySelectorAll('.input').length + loaded.querySelectorAll('.btn').length);
  assert.equal(joinSkeleton().querySelector('.join-head'), undefined, 'an untitled panel has no heading');
});

test('registration shows one busy key preview across repaints, then requires acknowledgement', async ctx => {
  const request = Promise.withResolvers();
  const register = ctx.mock.method(session, 'register', () => request.promise);
  const announce = ctx.mock.method(session, 'announce', () => {});
  const panel = joinPanel({ autofocus: false });
  document.body.replaceChildren(panel);
  document.body.focus();
  const form = panel.querySelector('form');
  form.querySelector('input').value = 'River';
  form.dispatchEvent(new Event('submit'));
  form.dispatchEvent(new Event('submit'));
  const replacement = joinPanel();
  document.body.replaceChildren(replacement);
  await Promise.resolve();
  assert.equal(register.mock.callCount(), 1);
  for (const view of [panel, replacement]) {
    const busy = view.querySelector('.key-reveal');
    assert.equal(busy.getAttribute('aria-busy'), 'true');
    assert.equal(view.querySelector('[role="status"]').textContent, 'Creating your player...');
    assert.equal(busy.querySelectorAll('.sk-btn').length, 2);
    assert.ok(busy.querySelector('.key-vault').querySelector('.sk-line'));
    assert.equal(view.querySelectorAll('input,button,code').length, 0);
  }
  request.resolve('test-private-key');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(replacement.querySelector('.sk'), undefined);
  assert.equal(replacement.querySelector('code').textContent, 'test-private-key');
  assert.equal(document.activeElement, replacement.querySelector('[role="heading"]'));
  const go = replacement.querySelector('.btn-primary');
  assert.equal(go.disabled, true);
  const ack = replacement.querySelector('input');
  ack.checked = true;
  ack.dispatchEvent(new Event('change'));
  go.click();
  assert.equal(announce.mock.callCount(), 1);
});

test('failed registration restores the editable name and can be retried without stealing focus', async ctx => {
  const register = ctx.mock.method(session, 'register', async () => { throw new Error('Name taken'); });
  const panel = joinPanel({ autofocus: false });
  const other = new Node('button');
  document.body.replaceChildren(panel, other);
  document.body.focus();
  const field = panel.querySelector('.input');
  field.value = 'River';
  panel.querySelector('form').dispatchEvent(new Event('submit'));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(document.activeElement, field);
  assert.equal(field.value, 'River');
  assert.equal(panel.querySelector('.msg').textContent, 'Name taken');
  assert.equal(panel.querySelector('.key-reveal'), undefined);
  assert.ok(panel.querySelectorAll('button').every(button => !button.disabled));
  field.value = 'Turn';
  field.dispatchEvent(new Event('input'));
  assert.equal(panel.querySelector('.msg').textContent, '');
  panel.querySelector('form').dispatchEvent(new Event('submit'));
  other.focus();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(register.mock.calls[1].arguments[0], 'Turn');
  assert.equal(document.activeElement, other);
});

test('the leaderboard placeholder mirrors the filter rows, strips and rows of the page', () => {
  const page = benchmarksSkeleton();
  assert.deepEqual(classes(page).slice(0, 2), ['catalog', 'benchmarks']);
  assert.ok(page.querySelector('.poster-leaderboard').querySelector('.totals').querySelector('.metric'));
  const tools = kids(page.querySelector('.rank-tools')).map(el => classes(el).filter(name => /^(search|rank-pick-|rank-picker-)/.test(name)));
  assert.deepEqual(tools, [['search'], ['rank-picker-3', 'rank-pick-players'], ['rank-picker-3', 'rank-pick-kind'], ['rank-picker-2', 'rank-pick-order']]);
  const dates = kids(page.querySelector('.rank-dates')).map(el => classes(el).find(name => /^rank-field-(?!sk)|^view-switch/.test(name)));
  assert.deepEqual(dates, ['rank-field-from', 'rank-field-to', 'rank-field-min_hands', 'view-switch']);
  const strips = page.querySelector('.rank-strips').querySelectorAll('.network-strip');
  assert.equal(strips.length, 2, 'assets, then sorting');
  assert.equal(strips[1].querySelectorAll('.sk-pill').length, 5, 'one chip per sort key');
  assert.equal(page.querySelector('.rank-list').querySelectorAll('li').length, PAGE_SIZE);
  assert.ok(page.querySelector('.rank-results').querySelector('.is-loading'));
});

test('an account that holds nothing is expected to see the deposit panel', () => {
  session.adopt({ token: 'test-token', id: 'test-user', name: 'Player' });
  account.value = null;
  assert.equal(account.hasFunds(), false);
  const kinds = card => ({ panel: Boolean(card.querySelector('.dp')), actions: Boolean(card.querySelector('.cta-actions')) });
  assert.deepEqual(kinds(tournamentSkeleton().action), { panel: false, actions: true }, 'balance not known yet');
  account.value = { me: { balances: { usdc: 0 } } };
  assert.equal(account.hasFunds(), false);
  const short = tournamentSkeleton().action;
  assert.deepEqual(kinds(short), { panel: true, actions: false });
  assert.ok(classes(short).includes('warn'), 'the loaded card for a short balance is a warning');
  account.value = { me: { balances: { usdc: 5 } } };
  assert.equal(account.hasFunds(), true);
  assert.deepEqual(kinds(tournamentSkeleton().action), { panel: false, actions: true });
});

test('text placeholders sit in the elements of the text, and the player page keeps its sections', () => {
  const page = loadingPlayer(false);
  assert.deepEqual(kids(page).map(el => classes(el)[0]), ['card', 'card', 'card', 'card']);
  assert.ok(classes(page.querySelector('.identity').querySelector('h1')).includes('sk-text'));
  assert.ok(page.querySelector('.identity').querySelector('h1').querySelector('.sk'));
  assert.equal(page.querySelectorAll('.player-metric').length, 10);
  assert.equal(page.querySelector('.player-scorecard').querySelector('h2').getAttribute('class'), 'sk-heading', 'the heading is the loaded card\'s own element');
  const chart = page.querySelector('.player-trend').querySelector('.trend-chart');
  assert.ok(chart.querySelector('.trend-plot-bone'));
  assert.ok(chart.querySelector('.trend-detail-bone'));
  assert.ok(page.querySelector('.player-recent').querySelector('.hand-list'));
});
