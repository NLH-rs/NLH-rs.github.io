import assert from 'node:assert/strict';
import test from 'node:test';
import en from '../locales/en.js';
import { bestHand } from '../js/poker/handrank.js';
import { WELCOME_HANDS, WELCOME_TIMES as TIMES } from '../js/poker/welcome-script.js';
import { Node } from './dom-fixture.mjs';

const CATEGORY = { 'table.hand.flush': 5, 'table.hand.full_house': 6, 'table.hand.four_of_a_kind': 7, 'table.handFull.royal_flush': 8 };

test('every hand of the welcome script is a legal deal, won by the five it names', () => {
  for (const { hole, board, win, name } of WELCOME_HANDS) {
    const all = [...hole, ...board];
    assert.equal(hole.length, 2);
    assert.equal(board.length, 5);
    assert.equal(new Set(all).size, 7, 'no card twice');
    assert.ok(all.every((card) => Number.isInteger(card) && card >= 0 && card < 52));
    assert.ok(win.every((card) => all.includes(card)));
    assert.deepEqual(bestHand(win), bestHand(all));
    assert.equal(bestHand(all)[0], CATEGORY[name]);
    assert.ok(en[name]);
  }
  const steps = [...TIMES.hole, ...TIMES.board, TIMES.result, TIMES.clear, TIMES.next];
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
  assert.ok(TIMES.board.at(-1) + TIMES.deal + TIMES.turn / 2 <= TIMES.result, 'the last card is up before the result');
  assert.ok(TIMES.clear + TIMES.sweep <= TIMES.next);
});

test('the welcome screen shows one finished hand without motion, deals with it, and stops', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let still = true;
  globalThis.location = new URL('https://client.example/');
  globalThis.history = { replaceState() {} };
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.Node = globalThis.Element = Node;
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => Object.defineProperty(new EventTarget(), 'matches', { get: () => still }) });
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  globalThis.document = Object.assign(new EventTarget(), {
    body: new Node('body'), documentElement: new Node('html'), querySelector: () => null, querySelectorAll: () => [],
    createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag),
  });
  Node.prototype.animate ??= () => ({});
  Node.prototype.getBoundingClientRect ??= () => ({ left: 0, top: 0, width: 0, height: 0 });
  const { welcomeScreen } = await import('../js/ui/server-settings.js');
  const { el, stop } = welcomeScreen();
  document.body.append(el);
  assert.equal(el.querySelector('.welcome-table').getAttribute('aria-hidden'), 'true');
  assert.equal(el.querySelector('.look-picker'), undefined, 'looks are a setting');
  const cards = () => el.querySelectorAll('.pcard').filter((card) => card.dataset.card !== undefined).length;

  t.mock.timers.tick(0);
  assert.equal(cards(), 7);
  assert.equal(el.querySelector('.wt-name').textContent, 'Royal flush');

  still = false;
  document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(cards(), 0);
  t.mock.timers.tick(TIMES.board[2]);
  assert.equal(cards(), 5, 'the hole cards and the flop');
  t.mock.timers.tick(TIMES.result);
  assert.equal(cards(), 7);

  stop();
  document.dispatchEvent(new Event('visibilitychange'));
  t.mock.timers.tick(TIMES.next * 2);
  assert.equal(el.querySelector('.wt-name').textContent, 'Royal flush', 'nothing is dealt after the end');
});
