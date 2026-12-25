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
  const shapes = avatars[agent ? 'agent' : 'player'].flatMap(pick);
  return s('svg', { class: `avatar ${agent ? 'avatar-agent' : 'avatar-human'} ${className}`.trim(), viewBox: '0 0 64 64', 'aria-hidden': 'true', focusable: 'false' },
    shapes.map(({ d, fill, stroke, width }) => s('path', {
      d, fill: fill ? paint(fill) : 'none',
      ...(stroke ? { stroke: paint(stroke), 'stroke-width': width ?? 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' } : {}),
    })));
}
