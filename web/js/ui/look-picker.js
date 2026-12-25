// The choice of a ready-made look (js/core/look-choice.js), on the page and in
// the dialog where a visitor enters a room server, and on the profile of a room
// without a look of its own. Choosing one restyles the page at once.
//
// Where there is room all looks stand in a grid; a narrow container turns the
// same radio group into a strip that swipes (scroll snapping, css/looks.css),
// with a dot per look.

import { h, render } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { chosenLook } from '../core/look-choice.js';
import { LOOKS } from '../core/looks.js';
import { prefs, setPref } from '../core/prefs.js';
import { chooseLook, lookRoom, room } from '../core/room.js';
import { API_ORIGIN } from '../core/server.js';
import { segmented } from './components.js';
import { icon } from './icons.js';
import { lookCast, lookPreview } from './look-preview.js';
import { navigateChoices } from './navigation.js';

const THEMES = [['system', 'monitor'], ['dark', 'moon'], ['light', 'sun']];

/** Dark, light or the device's: the other half of a look. */
function themeSwitch() {
  const slot = h('div', { class: 'look-theme' });
  function paint() {
    render(slot, segmented({
      label: t('pref.theme'), value: prefs.theme, items: THEMES.map(([key, glyph]) => ({ key, icon: glyph, label: t(`pref.theme.${key}`) })),
      onChange: (theme) => {
        setPref('theme', theme);
        paint();
        slot.querySelector('[aria-selected="true"]')?.focus({ preventScroll: true });
      },
    }));
  }
  paint();
  return slot;
}

/** `theme`: include the light and dark switch, where the page has none in reach. */
export function lookPicker({ theme = false } = {}) {
  const cards = LOOKS.map((look) => {
    const dressed = lookRoom(look);
    return h('button', {
      type: 'button', role: 'radio', class: 'look-card', dataset: { focusKey: `look-${look.id}` }, onclick: () => choose(look.id),
    }, lookPreview(dressed, look.name),
    h('span', { class: 'look-copy' }, h('strong', null, look.name), h('small', null, t(`look.${look.id}`)), lookCast(dressed)),
    h('span', { class: 'look-check' }, icon('check')));
  });
  const strip = navigateChoices(h('div', { class: 'look-strip', role: 'radiogroup', 'aria-label': t('look.title') }, cards), 'aria-checked', true);
  const dots = h('div', { class: 'look-dots', 'aria-hidden': 'true' }, cards.map(() => h('i')));

  function paint() {
    cards.forEach((card, i) => {
      const on = LOOKS[i] === chosenLook();
      card.setAttribute('aria-checked', String(on));
      card.tabIndex = on ? 0 : -1;
    });
  }
  function reveal(card, behavior = 'auto') {
    // Only the strip scrolls: scrollIntoView would also move the page. And to a
    // position: scroll snapping takes scrollBy on to the next card.
    const [outer, inner] = [strip.getBoundingClientRect(), card.getBoundingClientRect()];
    strip.scrollTo?.({ left: strip.scrollLeft + inner.left + inner.width / 2 - outer.left - outer.width / 2, behavior });
  }
  function choose(id) {
    chooseLook(id);
    paint();
    reveal(cards[LOOKS.indexOf(chosenLook())]);
  }

  // The dot of the look in the middle of the strip.
  if (typeof IntersectionObserver === 'function') {
    const middle = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) dots.children[cards.indexOf(target)].toggleAttribute('data-on', isIntersecting);
    }, { root: strip, rootMargin: '0px -49.9%' });
    for (const card of cards) middle.observe(card);
  }
  // The choice is in sight at first and after the strip changed its width (a turned phone).
  if (typeof ResizeObserver === 'function') {
    let width;
    new ResizeObserver(() => {
      if (strip.clientWidth === width) return;
      width = strip.clientWidth;
      reveal(cards[LOOKS.indexOf(chosenLook())], 'instant');
    }).observe(strip);
  }
  paint();
  const own = API_ORIGIN && room.themed;
  return h('section', { class: 'look-picker' },
    h('div', { class: 'look-head' }, h('h2', null, t('look.title')), theme ? themeSwitch() : null),
    h('p', { class: 'look-hint' }, t(own ? 'look.roomOwn' : 'look.hint')),
    strip, dots);
}
