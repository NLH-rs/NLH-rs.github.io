// A small picture of a look: the navigation, a screen's header and a table in
// play, drawn from the tokens, artwork, portraits and arrangement of the look
// itself, the table and the portraits by the same code as in a game. Both
// themes share the frame, cut along its diagonal: dark at the start, light at
// the end. Decorative: whoever shows it names the look in text.

import { h, s } from '../core/dom.js';
import { roomArt, styleRoom } from '../core/room.js';
import { outlineOf } from '../poker/geometry.js';
import { avatar } from './avatar.js';
import { chainLogo } from './chains.js';
import { pokerTable } from './felt.js';
import { icon } from './icons.js';

const [WIDTH, HEIGHT] = [320, 212];
const RAIL = 9;
const FACE = 25;
const CARD = { width: 20, height: 28 };
/** The cash header of a look without one of its own (css/lobby.css). */
const STOCK_HEADER = new URL('../../art/cash.svg', import.meta.url).href;
/** Width to height of a poster's artwork. */
const POSTER_RATIO = 440 / 204;
/** Who sits at the table and stands beside the look's name: ids whose portraits differ in every kit. */
const PLAYERS = ['ada', 'max', 'zoe', 'kai', 'eva'];
let serial = 0;

const box = (name, x, y, width, height) => s('rect', { class: `lp-${name}`, x, y, width, height });
const label = (name, x, y, text) => s('text', { class: `lp-${name}`, x, y }, text);
const canvas = (...children) => s('svg', { viewBox: `0 0 ${WIDTH} ${HEIGHT}` }, children);

/** Places an `<svg>` built for the page on the picture. */
function place(el, x, y, size) {
  for (const [name, value] of Object.entries({ x, y, width: size, height: size })) el.setAttribute(name, value);
  return el;
}

/** The main navigation; returns where the page beside or under it starts. */
function navigation(look) {
  const side = look.layout.navigation === 'side';
  const mark = s('circle', { class: 'lp-mark', cx: side ? 22 : 17, cy: side ? 17 : 12, r: side ? 8 : 6 });
  const tabs = [0, 1, 2].map((i) => (side ? box(i ? 'tab' : 'tab-on', 7, 34 + i * 16, 30, 10) : box(i ? 'tab' : 'tab-on', 32 + i * 34, 6.5, 29, 11)));
  return {
    left: side ? 44 : 0, top: side ? 0 : 24,
    el: s('g', null, side ? box('nav', -2, -2, 46, HEIGHT + 4) : box('nav', -2, -2, WIDTH + 4, 26), mark, tabs,
      side ? box('fill', 7, HEIGHT - 20, 30, 11) : box('fill', WIDTH - 46, 6.5, 38, 11)),
  };
}

/** The header of a lobby in the arrangement of the look. */
function header(look, name, { left, top }) {
  const { hero } = look.layout;
  const [x, y, width, height] = hero === 'banner' ? [left, top, WIDTH - left, 58] : [left + 9, top + 8, WIDTH - left - 18, 48];
  const art = roomArt('cash', look) ?? STOCK_HEADER;
  // A poster's artwork stands at its end. The box has the artwork's shape: browsers centre an SVG in a wider one.
  const span = hero === 'poster' ? height * POSTER_RATIO : width;
  const clip = `look-hero-${++serial}`;
  return s('g', null,
    hero === 'plain' ? null : [box(hero, x, y, width, height),
      s('clipPath', { id: clip }, s('rect', { class: `lp-${hero}`, x, y, width, height })),
      s('image', { href: art, x: x + width - span, y, width: span, height, 'clip-path': `url(#${clip})`, preserveAspectRatio: hero === 'banner' ? 'xMaxYMid slice' : 'xMaxYMax meet' })],
    label(hero === 'plain' ? 'title lp-on-page' : 'title', x + 11, y + 27, name),
    box('fill', x + 11, y + 34, 34, 7), box('ghost', x + 50, y + 34, 22, 7));
}

const print = (href, x, y) => (href ? s('image', { href, x, y, ...CARD, preserveAspectRatio: 'none' }) : null);

function face(look, x, y, rank, suit) {
  const bold = look.layout.cards === 'bold';
  const mirrored = look.layout.cards === 'mirrored';
  const index = label('rank', x + (bold ? 10 : 6), y + (bold ? 13 : 10), rank);
  index.setAttribute('font-size', bold ? 14 : mirrored ? 8.5 : 10);
  const pip = label('pip', x + (bold || mirrored ? 10 : 13.5), y + (mirrored ? 19 : 25), suit);
  pip.setAttribute('font-size', bold ? 11 : 13);
  return s('g', { class: '♥♦'.includes(suit) ? 'lp-red' : 'lp-black' },
    box('card', x, y, CARD.width, CARD.height), print(roomArt('card_face', look), x, y), index, pip);
}

const back = (look, x, y) => s('g', { transform: `translate(${x} ${y}) scale(.72)` },
  box('back', 0, 0, CARD.width, CARD.height),
  print(roomArt('card_back', look), 0, 0) ?? s('circle', { class: 'lp-mark', cx: CARD.width / 2, cy: CARD.height / 2, r: 5 }));

/** A player: the plate with its two lines, and the portrait at its start. */
const seat = (look, id, x, y, agent = false) => s('g', null,
  box('plate', x - 27, y - 9, 56, 18), box('name', x + 1, y - 4.5, 17, 3), box('stack', x + 1, y + 1.2, 23, 4),
  place(avatar(id, id, 'lp-avatar', { agent, from: look }), x - 32, y - FACE / 2, FACE));

/** A table in play. Returns the table and, for the layer above it, what lies on it. */
function table(look, { left, top }) {
  const [cx, a, b] = [left + (WIDTH - left) / 2, (WIDTH - left) / 2 - 38, 45];
  const cy = (top + 62 + HEIGHT) / 2 + 1;
  const felt = { cx, cy, a, b, shape: outlineOf(look.layout.table, false) };
  const [bx, by] = [cx - 34, cy - 19];
  const [one, two, three, four] = PLAYERS;
  return [
    pokerTable({ w: WIDTH, h: HEIGHT, felt, rail: RAIL, material: look.layout.rail, art: roomArt('table', look) }),
    s('g', null,
      back(look, cx - a - 14, cy - 27), back(look, cx - a, cy - 27),
      ['A♠', 'K♥', '7♦'].map(([rank, suit], i) => face(look, bx + i * 24, by, rank, suit)),
      box('pot', cx - 19, cy + 14, 38, 11), place(chainLogo(null, { from: look }), cx - 23, cy + 12, 15),
      seat(look, one, cx - a + 1, cy + 2), seat(look, two, cx + a + 2, cy + 2, true),
      seat(look, three, cx - a * 0.36, cy + b + 1), seat(look, four, cx + a * 0.42, cy + b + 1)),
  ];
}

function scene(look, name, theme) {
  const el = h('div', { class: 'look-scope look-scene', dataset: { theme, felt: look.theme.felt ?? 'emerald', roomShadow: look.theme.shadow } });
  styleRoom(el.style, theme, look.theme.felt, null, look);
  el.toggleAttribute('data-art-pattern', roomArt('pattern', look) !== null);
  const page = navigation(look);
  const [ground, pieces] = table(look, page);
  el.append(canvas(header(look, name, page)), ground, canvas(pieces, page.el));
  return el;
}

/** The picture of `look` (a `lookRoom`), titled `name`. */
export function lookPreview(look, name) {
  return h('span', { class: 'look-preview', 'aria-hidden': 'true' },
    scene(look, name, 'dark'), scene(look, name, 'light'),
    h('span', { class: 'look-badge look-badge-dark' }, icon('moon')), h('span', { class: 'look-badge look-badge-light' }, icon('sun')));
}

/** The portraits of a look: a few players, and an AI agent. */
export function lookCast(look) {
  return h('span', { class: 'look-cast', 'aria-hidden': 'true' },
    PLAYERS.map((id, i) => avatar(id, id, '', { agent: i === PLAYERS.length - 1, from: look })));
}
