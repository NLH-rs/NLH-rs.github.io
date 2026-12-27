// The table of the welcome screen: hands dealt over and over
// (js/poker/welcome-script.js) on the look's own felt with its own cards. It is
// a picture: hidden from screen readers and never in the way of the form.
// Reduced motion shows one finished hand and nothing moves.

import { h, render } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { card, cardSlot } from '../poker/cards.js';
import { WELCOME_HANDS, WELCOME_TIMES as TIMES } from '../poker/welcome-script.js';
import { centerOf, flip, fly, reduced, sweep } from './motion.js';

/** `el` and `stop()`, which ends the show. */
export function welcomeScene() {
  const board = h('div', { class: 'wt-board' });
  const hole = h('div', { class: 'wt-hole' });
  const name = h('p', { class: 'wt-name' });
  const felt = h('div', { class: 'wt-felt' }, board, name, hole);
  const el = h('div', { class: 'welcome-table', 'aria-hidden': 'true' }, felt);
  let timers = [];
  let index = 0;

  const at = (ms, step) => timers.push(setTimeout(step, ms));
  function halt() {
    for (const timer of timers) clearTimeout(timer);
    timers = [];
  }

  function result(hand) {
    name.textContent = t(hand.name);
    name.classList.add('is-on');
    for (const el of felt.querySelectorAll('.pcard[data-card]')) el.classList.add(hand.win.includes(Number(el.dataset.card)) ? 'is-win' : 'is-dim');
  }

  function still(hand) {
    render(board, hand.board.map((value) => card(value)));
    render(hole, hand.hole.map((value) => card(value)));
    result(hand);
  }

  function deal(slots, i, value) {
    const el = card(value);
    slots.children[i].replaceWith(el);
    const { x, y } = centerOf(felt);
    fly(el, { x, y: y - felt.clientHeight }, { duration: TIMES.deal });
    flip(el, { delay: TIMES.deal - TIMES.turn / 2, duration: TIMES.turn });
  }

  function play() {
    halt();
    const hand = WELCOME_HANDS[index];
    name.classList.remove('is-on');
    if (reduced()) return still(hand);
    render(board, hand.board.map(cardSlot));
    render(hole, hand.hole.map(cardSlot));
    hand.hole.forEach((value, i) => at(TIMES.hole[i], () => deal(hole, i, value)));
    hand.board.forEach((value, i) => at(TIMES.board[i], () => deal(board, i, value)));
    at(TIMES.result, () => result(hand));
    at(TIMES.clear, () => {
      name.classList.remove('is-on');
      const { x, y } = centerOf(felt);
      // `sweep` takes the card away when it is gone; its place waits for the next hand.
      for (const el of felt.querySelectorAll('.pcard[data-card]')) sweep(el, { x, y: y - felt.clientHeight }, { duration: TIMES.sweep });
    });
    at(TIMES.next, () => {
      index = (index + 1) % WELCOME_HANDS.length;
      play();
    });
  }

  // A hidden page deals nothing: its timers would run on while its animations wait.
  const watch = () => (document.hidden ? halt() : play());
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  document.addEventListener('visibilitychange', watch);
  motion.addEventListener('change', watch);
  // The first deal measures the felt, so it waits until the scene is on the page.
  at(0, watch);
  return {
    el,
    stop() {
      halt();
      document.removeEventListener('visibilitychange', watch);
      motion.removeEventListener('change', watch);
    },
  };
}
