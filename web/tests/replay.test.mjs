import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';
import { buildReplay, holeCards, replayFlips } from '../js/poker/replay.js';
import { replayResultCues, replaySoundCues } from '../js/poker/replay-sounds.js';
import { soundProfiles } from '../js/poker/sound-catalog.js';

const seat = (seat, stack, cards, shown = true) => ({ seat, stack, cards, shown, player: `p${seat}` });
const action = (street, seat, type, amount, to = amount, extra = {}) => ({ street, seat, type, amount, to, ...extra });
const streets = { flop: [26, 31, 33], turn: [51], river: [18] };
const pot = (seat, amount) => ({ amount, winners: [{ seat, amount }] });
function hand(seats, actions, overrides = {}) {
  let chips = 0;
  const logged = actions.map((a) => ({ ...a, pot: chips += a.amount }));
  return { seats, actions: logged, streets, pot: chips, pots: [pot(0, chips)], reveal: 'partial', big_blind: 10, ...overrides };
}

test('preflop all-in only tables available hands after the final call and before the flop', () => {
  const [a, b, c] = [seat(0, 300, [0, 1]), seat(1, 50, [2, 3]), seat(2, 260, [4, 5], false)];
  const record = hand([a, b, c], [
    action('preflop', 0, 'big_blind', 10),
    action('preflop', 1, 'all_in', 50),
    action('preflop', 2, 'fold', 0),
    action('preflop', 0, 'call', 40, 50),
  ]);
  const { frames } = buildReplay(record);
  assert.deepEqual(frames.map((f) => f.kind), ['deal', 'action', 'action', 'action', 'action', 'runout', 'street', 'street', 'street', 'result']);
  const [, blind, shove, fold, call, runout, flop, turn, river, result] = frames;
  const look = (s, f, viewer = null, history = record) => holeCards(history, s, f, viewer);
  for (const frame of [blind, shove, fold, call]) {
    assert.deepEqual(look(a, frame), [null, null]);
    assert.deepEqual(look(b, frame), [null, null]);
    assert.deepEqual(look(b, frame, b.player), b.cards);
  }
  assert.deepEqual(runout.board, []);
  assert.equal(runout.pot, call.pot, 'no award or sweep before the board');
  assert.deepEqual(flop.board, streets.flop);
  for (const frame of [runout, flop, turn, river, result]) {
    assert.deepEqual(look(a, frame), a.cards, 'the covering player tables their hand too');
    assert.deepEqual(look(b, frame), b.cards);
    assert.equal(look(c, frame), null, 'mucked cards stay hidden in a partial replay');
    assert.deepEqual(look(c, frame, c.player), c.cards);
    assert.deepEqual(look({ ...b, cards: null }, frame), [null, null], 'never invent missing cards');
  }
  const publicHand = { ...record, reveal: 'all' };
  assert.deepEqual(look(c, frames[0], null, publicHand), c.cards, 'the public replay retains access to folded hands');
  assert.deepEqual(look(a, call, null, publicHand), [null, null], 'the reveal is kept for the runout even in a public replay');
  assert.equal(replayFlips(record, call, runout, null), 2);
  assert.equal(replayFlips(record, call, runout, b.player), 1);
  assert.equal(replayFlips(publicHand, call, runout, null), 2);
});

test('multiway main and side pots keep cards hidden while two players can still bet', () => {
  const [a, b, c] = [seat(0, 30, [0, 1]), seat(1, 100, [2, 3]), seat(2, 200, [4, 5])];
  const record = hand([a, b, c], [
    action('preflop', 0, 'all_in', 30),
    action('preflop', 1, 'call', 30),
    action('preflop', 2, 'call', 30),
    action('flop', 1, 'check', 0),
    action('flop', 2, 'check', 0),
    action('turn', 2, 'bet', 70),
    action('turn', 1, 'call', 70),
  ], { pots: [pot(0, 90), pot(2, 140)] });
  const { frames } = buildReplay(record);
  const reveal = frames.findIndex((f) => f.kind === 'runout');
  assert.ok(reveal > 0);
  const before = frames[reveal - 1];
  assert.equal(before.action.type, 'call');
  assert.equal(before.seats[1].allIn, true, 'an exhausting call counts as all-in');
  assert.equal(frames[reveal].street, 'turn');
  assert.deepEqual(frames[reveal].board, [...streets.flop, ...streets.turn]);
  assert.equal(frames[reveal + 1].street, 'river');
  for (const s of record.seats) {
    assert.deepEqual(holeCards(record, s, before, null), [null, null]);
    assert.deepEqual(holeCards(record, s, frames[reveal], null), s.cards);
  }
  assert.deepEqual(frames.at(-1).result.payouts, { 0: 90, 2: 140 });
});

test('river all-ins, non-all-in checks, and uncontested shoves have no runout reveal', () => {
  const a = seat(0, 100, [0, 1]);
  const b = seat(1, 100, [2, 3]);
  for (const record of [
    hand([a, b], [action('river', 0, 'all_in', 100), action('river', 1, 'call', 100)]),
    hand([a, b], [action('river', 0, 'check', 0), action('river', 1, 'check', 0)]),
    hand([{ ...a, shown: false }, { ...b, shown: false }], [action('preflop', 0, 'all_in', 100), action('preflop', 1, 'fold', 0)], { streets: {} }),
  ]) {
    const { frames } = buildReplay(record);
    assert.ok(frames.every((f) => !f.runout));
    assert.deepEqual(holeCards(record, record.seats[0], frames.at(-2), null), [null, null]);
    assert.deepEqual(holeCards(record, record.seats[0], frames.at(-1), null), record.seats[0].shown ? a.cards : [null, null]);
  }
});

test('replay cues follow adjacent frames and result phases, with one actual flip', () => {
  const record = hand([seat(0, 100, [0, 1]), seat(1, 50, [2, 3])], [
    action('preflop', 1, 'small_blind', 5),
    action('preflop', 0, 'big_blind', 10),
    action('flop', 1, 'check', 0, 0, { timed_out: true }),
    action('flop', 0, 'bet', 45),
    action('flop', 1, 'call', 45),
  ]);
  const { frames } = buildReplay(record);
  const view = 'p0';
  const cues = frames.map((frame, i) => replaySoundCues(record, frames[i - 1], frame, view));
  assert.deepEqual(cues, [
    ['shuffle', 'hole'], ['blind'], ['blind'], ['pot-sweep', 'flop'], ['timeout'], ['bet'], ['all-in'],
    ['runout', 'flip'], ['pot-sweep', 'turn'], ['river'], [],
  ]);
  assert.deepEqual(replaySoundCues(record, null, frames[0], null), ['shuffle', 'deal']);
  assert.deepEqual(replaySoundCues(record, frames[0], frames[3], view), [], 'a jump does not replay missed events');
  assert.deepEqual(replaySoundCues(record, frames[3], frames[2], view), [], 'reverse navigation is silent');
  const result = { showdown: true, shown: new Map(), steps: record.pots };
  const resultCues = (phase, before = frames.at(-2)) => replayResultCues(record, before, frames.at(-1), result, phase, view);
  assert.deepEqual(resultCues(0), ['showdown'], 'do not flip the cards again');
  assert.deepEqual(resultCues(1), ['pot-sweep', 'win-small']);
  assert.deepEqual(resultCues(1, frames[0]), []);
  assert.ok([...cues.flat(), ...resultCues(0), ...resultCues(1)].every((cue) => Object.hasOwn(soundProfiles, cue)));

  const riverHand = hand(record.seats, [action('river', 0, 'check', 0), action('river', 1, 'check', 0)]);
  const normal = buildReplay(riverHand).frames;
  assert.deepEqual(replayResultCues(riverHand, normal.at(-2), normal.at(-1), result, 0, view), ['showdown', 'flip']);
});

test('hand screen plays on transport, not load, scrubbing, reverse or hidden steps', async (t) => {
  const handPath = '/hand/f0ee4959-781d-4800-a183-d45cf6e9e75c';
  const handId = handPath.split('/').at(-1);
  globalThis.location = new URL(`https://replay.example${handPath}?lang=es`);
  const viewport = Object.assign(new EventTarget(), { matches: false });
  globalThis.window = Object.assign(new EventTarget(), {
    matchMedia: (query) => query.startsWith('(min-width: 1000px)') ? viewport : new EventTarget(),
  });
  globalThis.Node = globalThis.Element = Node;
  globalThis.document = Object.assign(new EventTarget(), {
    documentElement: new Node('html'),
    head: new Node('head'),
    body: new Node('body'),
    getElementById: () => ({ append: (node) => assert.fail(node.textContent) }),
    querySelector: (selector) => document.head.querySelector(selector),
    querySelectorAll: (selector) => document.head.querySelectorAll(selector),
    createElement: (tag) => Object.assign(new Node(tag), { clientWidth: 0, clientHeight: 0 }),
    createElementNS: (_, tag) => new Node(tag),
  });
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.ResizeObserver = class { observe() {} disconnect() {} };
  globalThis.cancelAnimationFrame = () => {};
  const storage = new Map();
  globalThis.localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  const image = new Node('meta');
  image.setAttribute('property', 'og:image');
  image.content = 'https://replay.example/default.png';
  document.head.append(image);
  const record = hand([seat(0, 10, [0, 1]), seat(1, 15, [2, 3])], [
    action('preflop', 0, 'small_blind', 5),
    action('preflop', 1, 'big_blind', 10),
    action('preflop', 0, 'call', 5, 10),
  ], { hand_number: 1, table: 'table-id', small_blind: 5, ended_at: 1000 });
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(new URL(url).pathname, `/v1/hands/${handId}`);
    return Response.json(record);
  });
  const cues = [];
  let warming = 0;
  globalThis.replayFeedback = {
    tableSound: (cue) => { if (prefs.sound) cues.push(cue); },
    warmTableSounds: () => { warming++; return () => { warming--; }; },
  };
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (specifier === '../ui/feedback.js' && context.parentURL?.endsWith('/screens/hand.js')) {
        const source = 'export const { tableSound, warmTableSounds } = globalThis.replayFeedback;';
        return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
      }
      return next(specifier, context);
    },
  });
  t.after(() => { hook.deregister(); delete globalThis.replayFeedback; });
  const { prefs, setPref } = await import('../js/core/prefs.js');
  const { mountHand } = await import('../js/screens/hand.js');
  const root = new Node('div');
  const appearance = { theme: 'light', felt: 'graphite', deck: 'four', accent: '#123abc' };
  const mounted = mountHand(root, { id: handId, params: new URLSearchParams(appearance), canonical: handPath });
  t.after(() => { if (warming) mounted.destroy(); });
  await new Promise(setImmediate);
  assert.equal(warming, 1);
  assert.equal(root.querySelector('.replay-screen').classList.contains('failed'), false);
  assert.deepEqual(cues, []);
  const click = (selector) => root.querySelector(selector).click();
  const pane = root.querySelector('.rside');
  const toggle = root.querySelector('.rlog-toggle');
  const assertClosed = () => {
    assert.equal(pane.classList.contains('open'), false);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(pane.children.length, 0, 'closing does not reveal the hand log');
  };
  assertClosed();
  viewport.matches = true;
  viewport.dispatchEvent(new Event('change'));
  assert.ok(pane.querySelector('.rlog'), 'wide replay still starts with the log');
  click('.log-close');
  assertClosed();
  viewport.matches = false;
  viewport.dispatchEvent(new Event('change'));
  toggle.click();
  assert.ok(pane.querySelector('.rlog'), 'a closed pane can be reopened');
  click('.log-close');
  assertClosed();

  const assertVisual = (url, path, step, layout = 'landscape') => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, 'https://replay.example');
    assert.equal(parsed.pathname, path);
    assert.deepEqual(Object.fromEntries(parsed.searchParams), { step: String(step), ...appearance, layout, lang: 'es' });
  };
  assert.deepEqual(document.documentElement.dataset, { theme: 'light', felt: 'graphite', deck: 'four' });
  assertVisual(image.content, `${handPath}.png`, 0);
  assert.equal(storage.get('nlh.theme'), undefined);
  assert.equal(storage.get('nlh.accent'), undefined);
  const next = () => click('[aria-keyshortcuts="ArrowRight"]');
  const scrub = root.querySelector('.rscrub');
  const seek = (i) => {
    scrub.value = String(i);
    scrub.dispatchEvent(new Event('input'));
  };
  const sound = root.querySelector('.rbar-sound');

  t.mock.timers.enable({ apis: ['setTimeout'] });
  click('.rplay');
  click('.rplay');
  click('.rplay');
  assert.deepEqual(cues.splice(0), ['shuffle', 'deal'], 'resume does not re-deal');
  t.mock.timers.tick(1500);
  assert.deepEqual(cues.splice(0), ['blind']);
  click('.rplay');
  sound.click();
  assert.equal(sound.getAttribute('aria-pressed'), 'false');
  assert.equal(storage.get('nlh.sound'), 'false');
  next();
  assert.deepEqual(cues, []);
  setPref('sound', true);
  assert.equal(sound.getAttribute('aria-pressed'), 'true', 'tracks the shared preference');
  document.hidden = true;
  next();
  document.hidden = false;
  assert.deepEqual(cues, []);
  next();
  assert.deepEqual(cues.splice(0), ['runout', 'flip']);
  click('.rspeed');
  click('.rspeed');
  click('.rplay');
  t.mock.timers.tick(609);
  assert.equal(scrub.value, '4', '4x still leaves time for both hands to turn over');
  t.mock.timers.tick(1);
  assert.deepEqual(cues.splice(0), ['pot-sweep', 'flop']);
  click('.rplay');
  seek(8);
  click('[aria-keyshortcuts="ArrowLeft"]');
  assert.deepEqual(cues, []);
  seek(7);
  next();
  assert.deepEqual(cues.splice(0), ['showdown']);

  seek(0);
  click('.rplay');
  click('[aria-haspopup="dialog"]');
  t.mock.timers.tick(2000);
  assert.equal(scrub.value, '0', 'opening share pauses playback');
  let dialog = document.body.querySelector('dialog');
  const [landscape, portrait] = dialog.querySelectorAll('input[type="radio"]');
  assert.equal(landscape.checked, true);
  assert.equal(portrait.checked, false);
  const link = dialog.querySelector('input[type="url"]');
  const [png, svg, json] = dialog.querySelectorAll('a');
  assertVisual(link.value, handPath, 0);
  assertVisual(png.getAttribute('href'), `${handPath}.png`, 0);
  assertVisual(svg.getAttribute('href'), `${handPath}.svg`, 0);
  assert.equal(json.getAttribute('href'), `https://replay.example${handPath}.json`);

  // The DOM fixture has no native radio behavior; dispatch the committed change.
  landscape.checked = false;
  portrait.checked = true;
  portrait.dispatchEvent(new Event('change'));
  assert.equal(dialog.querySelector('input[type="url"]'), link);
  assert.deepEqual(dialog.querySelectorAll('a'), [png, svg, json]);
  assertVisual(link.value, handPath, 0, 'portrait');
  assertVisual(png.getAttribute('href'), `${handPath}.png`, 0, 'portrait');
  assertVisual(svg.getAttribute('href'), `${handPath}.svg`, 0, 'portrait');
  assertVisual(image.content, `${handPath}.png`, 0, 'portrait');
  assert.equal(json.getAttribute('href'), `https://replay.example${handPath}.json`, 'JSON remains the unmodified public endpoint');
  const clipboard = [];
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value) => clipboard.push(value) } });
  t.after(() => descriptor ? Object.defineProperty(navigator, 'clipboard', descriptor) : delete navigator.clipboard);
  const picture = dialog.querySelector('img');
  assert.equal(picture.getAttribute('src'), png.getAttribute('href'), 'the preview follows the orientation');
  assert.deepEqual([picture.getAttribute('width'), picture.getAttribute('height')], ['720', '1280']);
  dialog.querySelector('.copy').click();
  await new Promise(setImmediate);
  assert.deepEqual(clipboard, [link.value], 'copy uses the updated orientation');
  dialog.querySelector('.modal-close').click();
  seek(3);
  click('[aria-haspopup="dialog"]');
  dialog = document.body.querySelector('dialog');
  assertVisual(dialog.querySelector('input[type="url"]').value, handPath, 3, 'portrait');
  assert.equal(dialog.querySelectorAll('input[type="radio"]')[1].checked, true, 'the choice persists when the share dialog is reopened');

  mounted.destroy();
  assert.equal(warming, 0);
  assert.equal(document.body.querySelector('dialog'), undefined);
  assert.deepEqual(document.documentElement.dataset, { theme: 'dark', felt: 'emerald', deck: 'two' });
  const { setMeta } = await import('../js/core/meta.js');
  setMeta();
  assert.equal(image.content, 'https://replay.example/default.png');
  for (const [incoming, expected] of [['portrait', 'portrait'], ['invalid', 'landscape']]) {
    const screen = mountHand(root, { id: handId, params: new URLSearchParams({ ...appearance, step: '2', layout: incoming }), canonical: handPath });
    try {
      await new Promise(setImmediate);
      assertVisual(image.content, `${handPath}.png`, 2, expected);
      click('[aria-haspopup="dialog"]');
      dialog = document.body.querySelector('dialog');
      assert.equal(dialog.querySelectorAll('input[type="radio"]').find((radio) => radio.checked).value, expected);
      assertVisual(dialog.querySelector('input[type="url"]').value, handPath, 2, expected);
    } finally {
      screen.destroy();
    }
  }
});
