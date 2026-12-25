// A small picture of a look: the navigation, a screen's header and the table,
// drawn from the tokens, artwork and arrangement of the look itself. Both
// themes share the frame, cut along its diagonal: dark at the start, light at
// the end. Decorative: whoever shows it names the look in text.

import { h, s } from '../core/dom.js';
import { roomArt, styleRoom } from '../core/room.js';
import { feltPath, outlineOf } from '../poker/geometry.js';
import { icon } from './icons.js';

const [WIDTH, HEIGHT] = [320, 200];
const RAIL = 9;
/** The cash header of a look without one of its own (css/lobby.css). */
const STOCK_HEADER = new URL('../../art/cash.svg', import.meta.url).href;
/** Width to height of a poster's artwork. */
const POSTER_RATIO = 440 / 204;
let serial = 0;

const box = (name, x, y, width, height) => s('rect', { class: `lp-${name}`, x, y, width, height });
const label = (name, x, y, text) => s('text', { class: `lp-${name}`, x, y }, text);

/** The main navigation; returns where the page beside or under it starts. */
function navigation(look) {
  const side = look.layout.navigation === 'side';
  const mark = s('circle', { class: 'lp-mark', cx: side ? 24 : 17, cy: side ? 18 : 13, r: side ? 8 : 6 });
  const tabs = [0, 1, 2].map((i) => (side ? box(i ? 'tab' : 'tab-on', 8, 36 + i * 17, 32, 11) : box(i ? 'tab' : 'tab-on', 32 + i * 34, 7, 29, 12)));
  return {
    left: side ? 48 : 0, top: side ? 0 : 26,
    el: s('g', null, side ? box('nav', -2, -2, 50, HEIGHT + 4) : box('nav', -2, -2, WIDTH + 4, 28), mark, tabs,
      side ? null : box('fill', WIDTH - 46, 7, 38, 12)),
  };
}

/** The header of a lobby in the arrangement of the look. */
function header(look, name, { left, top }) {
  const { hero } = look.layout;
  const [x, y, width, height] = hero === 'banner' ? [left, top, WIDTH - left, 56] : [left + 10, top + 9, WIDTH - left - 20, 45];
  const art = roomArt('cash', look) ?? STOCK_HEADER;
  // A poster's artwork stands at its end. The box has the artwork's shape: browsers centre an SVG in a wider one.
  const span = hero === 'poster' ? height * POSTER_RATIO : width;
  const clip = `look-hero-${++serial}`;
  return s('g', null,
    hero === 'plain' ? null : [box(hero, x, y, width, height),
      s('clipPath', { id: clip }, s('rect', { class: `lp-${hero}`, x, y, width, height })),
      s('image', { href: art, x: x + width - span, y, width: span, height, 'clip-path': `url(#${clip})`, preserveAspectRatio: hero === 'banner' ? 'xMaxYMid slice' : 'xMaxYMax meet' })],
    label(hero === 'plain' ? 'title lp-on-page' : 'title', x + 11, y + 26, name),
    box('fill', x + 11, y + 33, 34, 7), box('ghost', x + 50, y + 33, 22, 7));
}

function face(look, x, y, rank, suit) {
  const bold = look.layout.cards === 'bold';
  return s('g', { class: suit === '♥' ? 'lp-red' : 'lp-black' }, box('card', x, y, 19, 26.6),
    s('text', { class: 'lp-rank', x: bold ? x + 9.5 : x + 6.5, y: y + 12, 'font-size': bold ? 13 : 10 }, rank),
    s('text', { class: 'lp-pip', x: bold ? x + 9.5 : x + 13, y: y + 23.5, 'font-size': bold ? 11 : 12 }, suit));
}

function table(look, { left }) {
  const [cx, cy, a, b] = [left + (WIDTH - left) / 2, 145, (WIDTH - left) / 2 - 26, 36];
  const shape = outlineOf(look.layout.table, false);
  const outline = (grow) => feltPath(cx, cy, a + grow, b + grow, shape);
  const print = roomArt('table', look);
  const back = roomArt('card_back', look);
  const felt = `look-felt-${++serial}`;
  const seats = [[cx - a - 4, cy], [cx + a + 4, cy], [cx - a * 0.55, cy - b - 3], [cx + a * 0.55, cy - b - 3]];
  const board = [['A', '♠'], ['K', '♥'], ['7', '♠']];
  return s('g', null,
    s('radialGradient', { id: felt, r: '65%' }, [['0%', 'hi'], ['70%', 'mid'], ['100%', 'lo']].map(([offset, tone]) => s('stop', { offset, class: `lp-felt-${tone}` }))),
    s('path', { class: 'lp-rail-edge', d: outline(RAIL) }), s('path', { class: 'lp-rail', d: outline(RAIL / 2), 'stroke-width': RAIL - 2 }),
    s('path', { class: 'lp-lip', d: outline(0), fill: `url(#${felt})` }),
    print ? s('image', { href: print, x: cx - a, y: cy - b, width: a * 2, height: b * 2, preserveAspectRatio: 'none' })
      : s('path', { class: 'lp-chalk', d: feltPath(cx, cy, a * 0.8, b * 0.74, shape) }),
    seats.map(([x, y], i) => s('g', null, s('circle', { class: 'lp-seat', cx: x, cy: y, r: 9 }), s('circle', { class: `lp-avatar-${i}`, cx: x, cy: y, r: 5.5 }))),
    [0, 1].map((i) => s('g', null, box('back', cx + a - 34 + i * 6, cy - 10, 14, 19.6),
      back ? s('image', { href: back, x: cx + a - 34 + i * 6, y: cy - 10, width: 14, height: 19.6 }) : null)),
    box('pot', cx - 17, cy - 27, 34, 9),
    board.map(([rank, suit], i) => face(look, cx - 32.5 + i * 23, cy - 13, rank, suit)));
}

function scene(look, name, theme) {
  const el = h('div', { class: 'look-scope look-scene', dataset: { theme, felt: look.theme.felt ?? 'emerald', roomShadow: look.theme.shadow } });
  styleRoom(el.style, theme, look.theme.felt, null, look);
  el.toggleAttribute('data-art-pattern', roomArt('pattern', look) !== null);
  const page = navigation(look);
  el.append(s('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}` }, header(look, name, page), table(look, page), page.el));
  return el;
}

/** The picture of `look` (a `lookRoom`), titled `name`. */
export function lookPreview(look, name) {
  return h('span', { class: 'look-preview', 'aria-hidden': 'true' },
    scene(look, name, 'dark'), scene(look, name, 'light'),
    h('span', { class: 'look-badge look-badge-dark' }, icon('moon')), h('span', { class: 'look-badge look-badge-light' }, icon('sun')));
}
