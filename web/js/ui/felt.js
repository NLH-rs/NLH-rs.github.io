// The poker table itself: the floor's shadow, the rail in the look's material
// (`[room.layout] rail`) and the felt with its nap, light and print. Drawn as
// vector shapes once per size for the stage and the pictures of the looks;
// every colour comes from tokens (css/table.css).

import { s } from '../core/dom.js';
import { feltPath } from '../poker/geometry.js';

/**
 * The velvet's nap: a tiny tile of fine dark and light speckle (SVG turbulence,
 * rasterised once by the browser and repeated), laid over the felt's colour at
 * low opacity. Static, so it costs nothing while cards and chips move.
 */
const NAP_TILE = 96;
const NAP = `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${NAP_TILE}" height="${NAP_TILE}">` +
    [['0', 3, -1.15, 7], ['1', 3, -1.3, 23]]
      .map(([tone, gain, bias, seed], i) => `<filter id="n${i}" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" seed="${seed}" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 ${tone} 0 0 0 0 ${tone} 0 0 0 0 ${tone} ${gain} 0 0 0 ${bias}"/></filter><rect width="100%" height="100%" filter="url(#n${i})"/>`)
      .join('') +
    '</svg>',
)}`;

/** The rail reaches from the felt's edge to its own outer edge, in rail widths from the seats' line. */
const INNER = -0.5;
const OUTER = 1.1;
const MIDDLE = (INNER + OUTER) / 2;

/**
 * The materials: bands along the rail, from the bottom up. `at` is a band's
 * middle and `width` its breadth, in rail widths (`px`: in pixels); `dash` is
 * in rail widths too. `tone` is its colour: a class of css/table.css, or one
 * of the gradients and the nap below.
 */
const nap = { at: MIDDLE, width: OUTER - INNER, tone: 'nap', opacity: 0.16 };
/** A stuffed roll: dark where it turns away, lit along its crown. */
const PADDING = [
  { at: 0.94, width: 0.34, tone: 'dark', opacity: 0.34 },
  { at: -0.36, width: 0.3, tone: 'dark', opacity: 0.42 },
  { at: 0.38, width: 0.74, tone: 'sheen', opacity: 0.16 },
  { at: 0.42, width: 0.38, tone: 'shine', opacity: 0.2 },
  { at: 0.46, width: 0.13, tone: 'shine', opacity: 0.3 },
  nap,
];
const stitch = (at) => [{ at, px: 2.6, tone: 'dark', opacity: 0.4 }, { at, px: 1.2, tone: 'stitch', dash: [0.2, 0.2], opacity: 0.8 }];
const tube = (at, tone) => [[0.62, 0.13], [0.34, 0.24], [0.17, 0.45]].map(([width, opacity]) => ({ at, width, tone, opacity }))
  .concat({ at, px: 2.2, tone }, { at, px: 0.8, tone: 'light', opacity: 0.85 });
const grain = [[-0.02, 0.05, [5, 1.3, 9, 2.2]], [0.16, 0.035, [3, 0.8, 7, 1.7]], [0.3, 0.07, [11, 2, 4, 1]], [0.52, 0.04, [6, 1.4, 2.5, 0.9]],
  [0.68, 0.06, [8, 2.6, 5, 1.2]], [0.9, 0.04, [4, 0.7, 10, 2]]].map(([at, width, dash]) => ({ at, width, dash, tone: 'dark', opacity: 0.32 }));
const MATERIALS = {
  leather: [...PADDING, ...stitch(-0.2), ...stitch(0.88)],
  studded: [
    ...PADDING, ...stitch(-0.2),
    { at: 0.8, width: 0.32, dash: [0, 0.78], tone: 'dark', opacity: 0.55 },
    { at: 0.8, width: 0.24, dash: [0, 0.78], tone: 'stitch' },
    { at: 0.83, width: 0.09, dash: [0, 0.78], tone: 'light', opacity: 0.75 },
  ],
  wood: [
    { at: 0.42, width: 0.9, tone: 'sheen', opacity: 0.12 }, ...grain,
    { at: 0.98, width: 0.24, tone: 'dark', opacity: 0.36 },
    { at: 0.74, width: 0.12, tone: 'shine', opacity: 0.55 },
    // A leather armrest inside, set off by a metal inlay.
    { at: -0.27, width: 0.46, tone: 'edge' }, { at: -0.27, width: 0.46, tone: 'nap', opacity: 0.2 }, { at: -0.24, width: 0.12, tone: 'shine', opacity: 0.28 },
    { at: -0.01, width: 0.12, tone: 'dark', opacity: 0.6 }, { at: 0, width: 0.075, tone: 'stitch' },
  ],
  lit: [
    { at: MIDDLE, width: 0.5, tone: 'sheen', opacity: 0.12 }, { at: 0.34, width: 0.05, tone: 'dark', opacity: 0.8 },
    { at: 0.34, width: 0.5, dash: [0.05, 2.6], tone: 'dark', opacity: 0.8 },
    ...tube(-0.2, 'lip'), ...tube(0.84, 'stitch'),
  ],
  flat: [{ at: 0.95, width: 0.3, tone: 'dark', opacity: 0.14 }, { at: 0.44, width: 0.5, tone: 'shine', opacity: 0.12 }, { at: -0.4, width: 0.2, tone: 'dark', opacity: 0.2 }],
  striped: [
    { at: 0.5, width: 1.2, dash: [0.85, 0.85], butt: true, tone: 'stitch' },
    { at: 0.98, width: 0.26, tone: 'dark', opacity: 0.2 }, { at: 0.02, width: 0.26, tone: 'dark', opacity: 0.2 },
    { at: 0.68, width: 0.2, tone: 'light', opacity: 0.5 },
    { at: -0.3, width: 0.4, tone: 'edge' }, { at: -0.27, width: 0.1, tone: 'light', opacity: 0.3 },
  ],
};

let serial = 0;

const gradient = (tag, id, attributes, stops) => s(tag, { id, ...attributes },
  stops.map(([offset, name, opacity]) => s('stop', { offset, class: `stop-${name}`, 'stop-opacity': opacity })));

/**
 * The table on a canvas of `w` x `h` pixels. `felt`: its middle, half axes and
 * outline (`layoutTable`); `rail`: the rail's unit in pixels; `material`: one
 * of `MATERIALS`; `art`: the look's print on the felt, in place of the line.
 */
export function pokerTable({ w, h, felt, rail, material, art = null }) {
  const { cx, cy, a, b, shape } = felt;
  const id = (name) => `table-${serial}-${name}`;
  serial += 1;
  const url = (name) => `url(#${id(name)})`;
  const along = (at) => feltPath(cx, cy, a + at * rail, b + at * rail, shape);
  const inner = along(INNER);
  const middle = along(MIDDLE);
  const breadth = (OUTER - INNER) * rail;
  const paints = { shine: url('shine'), nap: url('nap') };
  const fall = { x1: 0, y1: cy - b - rail, x2: 0, y2: cy + b + rail, gradientUnits: 'userSpaceOnUse' };
  const [rx, ry] = [a + INNER * rail, b + INNER * rail];
  const band = ({ at, width, px, dash, butt, tone, opacity }) => s('path', {
    d: along(at), class: `rail-band tone-${tone}`, stroke: paints[tone], 'stroke-width': px ?? width * rail, opacity,
    'stroke-dasharray': dash?.map((part) => part * rail).join(' '), 'stroke-linecap': dash && !butt ? 'round' : null,
  });
  return s('svg', { viewBox: `0 0 ${w} ${h}`, class: 'felt-svg' },
    s('defs', null,
      gradient('radialGradient', id('felt'), { cx: '50%', cy: '42%', r: '68%' }, [['0%', 'felt-hi'], ['62%', 'felt-mid'], ['100%', 'felt-lo']]),
      gradient('radialGradient', id('lamp'), { cx: '50%', cy: '30%', r: '58%' }, [['0%', 'light', 0.2], ['100%', 'light', 0]]),
      gradient('linearGradient', id('body'), fall, [['0%', 'rail-hi'], ['34%', 'rail-mid'], ['100%', 'rail-lo']]),
      gradient('linearGradient', id('shine'), fall, [['0%', 'shine', 1], ['48%', 'shine', 0.3], ['100%', 'shine', 0.5]]),
      s('filter', { id: id('soft'), x: '-10%', y: '-10%', width: '120%', height: '130%' }, s('feGaussianBlur', { stdDeviation: rail * 0.42 })),
      s('pattern', { id: id('nap'), width: NAP_TILE, height: NAP_TILE, patternUnits: 'userSpaceOnUse' }, s('image', { href: NAP, width: NAP_TILE, height: NAP_TILE })),
      s('clipPath', { id: id('clip') }, s('path', { d: inner }))),
    s('path', { d: along(OUTER), class: 'table-shadow', filter: url('soft'), transform: `translate(0 ${rail * 0.5})` }),
    s('path', { d: middle, class: 'rail-rim', 'stroke-width': breadth + 3 }),
    s('path', { d: middle, class: 'rail-body', stroke: url('body'), 'stroke-width': breadth }),
    MATERIALS[material].map(band),
    s('path', { d: inner, class: 'felt', fill: url('felt') }),
    s('path', { d: inner, class: 'felt-nap', fill: paints.nap }),
    s('g', { 'clip-path': url('clip') },
      art ? s('image', { href: art, x: cx - rx, y: cy - ry, width: rx * 2, height: ry * 2, preserveAspectRatio: 'none', class: 'felt-print' })
        : s('path', { d: feltPath(cx, cy, rx * 0.8, ry * 0.74, shape), class: 'felt-line' }),
      s('path', { d: inner, fill: url('lamp') }),
      // The rail stands above the cloth and shades its edge.
      s('path', { d: inner, class: 'felt-shade', filter: url('soft'), 'stroke-width': rail * 1.1, transform: `translate(0 ${rail * 0.25})` })),
    s('path', { d: inner, class: 'rail-lip-under' }), s('path', { d: inner, class: 'rail-lip' }));
}
