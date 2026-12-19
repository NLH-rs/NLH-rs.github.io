// A small, status-free portrait drawn from the public identity, not the name
// or anything about the hand. Broad silhouettes survive at dock/seat sizes.
import { s } from '../core/dom.js';

// Background, secondary tone, and light trim, inspired by club chip sets.
const PALETTES = [
  ['#174d43', '#268675', '#b9efc1'],
  ['#713340', '#ad4a5d', '#ffd0b4'],
  ['#263e74', '#3c67a5', '#c8e1ff'],
  ['#533963', '#88589b', '#f6d2ff'],
  ['#674624', '#ab7636', '#ffe0a3'],
  ['#155169', '#25849c', '#b6f5f3'],
  ['#3e4e36', '#647e45', '#e3efae'],
  ['#603b52', '#9c5d79', '#ffd1e7'],
];
const SKIN = ['#ffdbba', '#eab287', '#ce966f', '#aa6d4c', '#88553e', '#754831'];
const HAIR = ['#221d24', '#412923', '#682d32', '#633e26', '#513957', '#f3d0a0', '#e4d6d2'];
const HAIRSTYLES = [
  'M16 26v-3a16 16 0 0 1 32 0v3c-8-1-15-4-19-9-3 5-8 8-13 9Z',
  'M16 28c-3-5-3-14 3-15 1-6 9-8 14-4 7-4 16 2 16 10l-1 9-5-7c-8 2-14-1-17-4l-10 11Z',
  'M15 30v-7c0-17 22-19 28-9 6 1 7 6 6 14l-5-8-22 2-7 8Z',
  'M15 30V18c0-11 12-15 18-10 11-3 18 4 18 15v12l-6-5-3-12c-6 6-13 8-22 7l-2 9Z',
  'M16 25v-2a16 16 0 0 1 32-1v3l-5-5H21Z',
];
const VISORS = [
  'M20 25h24v11l-5 4H25l-5-4Z',
  'M18 26l9-4h10l9 4-4 12H22Z',
  'M20 24h24l-2 15-10 4-10-4Z',
];

function identityBits(identity) {
  // A stable non-security hash, with subsequent draws mixed independently
  // so sequential player IDs don't march through the same set of features.
  let bits = 2166136261;
  for (const ch of String(identity)) bits = Math.imul(bits ^ ch.codePointAt(0), 16777619);
  return (count) => {
    bits = (bits + 0x6d2b79f5) | 0;
    let v = Math.imul(bits ^ (bits >>> 15), bits | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) % count;
  };
}

const path = (d, fill, props) => s('path', { d, fill, ...props });
const circle = (cx, cy, r, fill, props) => s('circle', { cx, cy, r, fill, ...props });
const line = (d, stroke, width) => path(d, 'none', { stroke, 'stroke-width': width, 'stroke-linecap': 'round' });

function portrait(draw, shade, trim) {
  const skin = SKIN[draw(SKIN.length)];
  const hair = HAIR[draw(HAIR.length)];
  const cut = HAIRSTYLES[draw(HAIRSTYLES.length)];
  const glasses = draw(4) === 0;
  return [
    path('M8 52c5-8 12-11 24-11s19 3 24 11a30 30 0 0 1-48 0Z', shade),
    path('M23 43l9 12 9-12-9-3Z', trim),
    path('M27 39h10v7l-5 4-5-4Z', skin),
    circle(17, 29, 4, skin), circle(47, 29, 4, skin),
    path('M16 24a16 16 0 1 1 32 0v5c0 10-8 16-16 16s-16-6-16-16Z', skin),
    path(cut, hair),
    glasses ? path('M19 26h11v6h-8Zm15 0h11l-3 6h-8Z', '#221d24') : circle(26, 29, 1.7, '#221d24'),
    glasses ? line('M30 28h4', '#221d24', 2) : circle(38, 29, 1.7, '#221d24'),
    line(draw(2) ? 'M28 36q4 4 8 0' : 'M29 36h6', '#602e30', 1.6),
  ];
}

function robot(draw, shade, trim) {
  const visor = VISORS[draw(VISORS.length)];
  const eyes = ['M25 30h3m8 0h3', 'M25 29v3m14-3v3', 'M25 31l3-2m8 0 3 2'][draw(3)];
  return [
    path('M19 55v-8l7-4h12l7 4v8Z', shade),
    line(draw(2) ? 'M32 18V9h7' : 'M32 18V9', trim, 2.5),
    circle(32, 9, 2.5, trim),
    path('M10 27h6v11h-6Zm38 0h6v11h-6Z', trim),
    path('M21 16h22l6 7v17l-7 7H22l-7-7V23Z', trim),
    path(visor, '#151b2c'),
    line(eyes, trim, 2.8),
    line('M30 36h4', trim, 1.5),
  ];
}

/** Decorative SVG; the surrounding row or button already names the player. */
export function avatar(label, identity = label, className = '', { agent = false } = {}) {
  const draw = identityBits(identity ?? label);
  const [base, shade, trim] = PALETTES[draw(PALETTES.length)];
  const frame = 'M15 2h34l13 13v34L49 62H15L2 49V15Z';
  return s('svg', { class: `avatar ${agent ? 'avatar-agent' : 'avatar-human'} ${className}`.trim(), viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' },
    agent ? path(frame, base) : circle(32, 32, 31, base),
    agent ? path('M7 19l12-12h26l12 12v26L45 57H19L7 45Z', shade) : circle(32, 31, 24, shade),
    agent ? robot(draw, base, trim) : portrait(draw, base, trim),
    agent ? path(frame, 'none', { stroke: trim, 'stroke-width': 2 }) : circle(32, 32, 30, 'none', { stroke: trim, 'stroke-width': 2 }),
  );
}
