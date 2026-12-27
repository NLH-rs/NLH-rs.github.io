// A small, status-free portrait put together from the public identity, not the
// name or anything about the hand. The parts are the look's own
// (js/core/room-avatars.js), so a player is a cat in one room and a cowboy in
// the next, and always the same one there.
//
// The server draws the same portraits on shared pictures. Both take their
// choices from the id in this order: a row of every colour group, then a
// variant of every layer.
import { s } from '../core/dom.js';
import { room } from '../core/room.js';

/** The outlines a portrait is cut to (`room.layout.avatars`), the same as the server's `Avatars::outline`. */
const OUTLINES = {
  circle: 'M2 32a30 30 0 1 0 60 0a30 30 0 1 0 -60 0Z',
  rounded: 'M17 2H47A15 15 0 0 1 62 17V47A15 15 0 0 1 47 62H17A15 15 0 0 1 2 47V17A15 15 0 0 1 17 2Z',
  square: 'M6 2H58A4 4 0 0 1 62 6V58A4 4 0 0 1 58 62H6A4 4 0 0 1 2 58V6A4 4 0 0 1 6 2Z',
};
/** Among discs, an agent stands out by its shape. */
const AGENT_AMONG_DISCS = 'M20 2H44L62 20V44L44 62H20L2 44V20Z';
export const avatarOutline = (shape, agent = false) => (agent && shape === 'circle' ? AGENT_AMONG_DISCS : OUTLINES[shape]);

/** `clip-path` finds its outline by id, so every portrait needs its own. */
let serial = 0;

/** A stable, non-security hash (FNV-1a), with each draw mixed on its own (mulberry32) so ids in sequence don't march through the same parts. */
function identityBits(identity) {
  let bits = 2166136261;
  for (const byte of new TextEncoder().encode(String(identity))) bits = Math.imul(bits ^ byte, 16777619);
  return (list) => {
    bits = (bits + 0x6d2b79f5) | 0;
    let v = Math.imul(bits ^ (bits >>> 15), bits | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return list[((v ^ (v >>> 14)) >>> 0) % list.length];
  };
}

/** Decorative SVG; the surrounding row or button already names the player. `from`: the look whose parts it uses. */
export function avatar(label, identity = label, className = '', { agent = false, from = room } = {}) {
  const pick = identityBits(identity ?? label);
  const { avatars } = from;
  const colors = Object.assign({}, ...avatars.colors.map(pick));
  const paint = (color) => colors[color] ?? color;
  const kind = agent ? 'agent' : 'player';
  const shapes = avatars[kind].flatMap(pick);
  const outline = avatarOutline(from.layout?.avatars ?? 'circle', agent);
  const clip = `avatar-${++serial}`;
  return s('svg', { class: `avatar ${agent ? 'avatar-agent' : 'avatar-human'} ${className}`.trim(), viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' },
    s('clipPath', { id: clip }, s('path', { d: outline })),
    s('g', { 'clip-path': `url(#${clip})` }, shapes.map(({ d, fill, stroke, width }) => s('path', {
      d, fill: fill ? paint(fill) : 'none',
      ...(stroke ? { stroke: paint(stroke), 'stroke-width': width ?? 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : {}),
    }))),
    avatars.frame[kind].map(({ stroke, width }) => s('path', { d: outline, fill: 'none', stroke: paint(stroke), 'stroke-width': width ?? 2 })));
}
