// The room's portraits (`avatars` of `GET /v1/room`, `[room.avatars]` on the
// server): a kit of parts from which js/ui/avatar.js puts a face together for
// every player id. A kit is data: names, hex colours and SVG path data on a
// 64 x 64 canvas, checked here again, so it can hold no markup, address or code.
//
// {
//   colors: [[{ name: '#rrggbb' }]]   groups; one row of each names the colours
//   player: [[[shape]]]               layers, bottom first; one variant of each is drawn
//   agent:  [[[shape]]]               the same, for a hand an AI agent plays
//   frame?: { player?: [line], agent?: [line] }   lines along the outline, lowest first
// }
// The parts fill the canvas; `room.layout.avatars` names the outline that cuts them.
// line: { stroke, width? }
// shape: { d, fill?, stroke?, width? }, where a colour is a name or hex.
//
// Limits and rules mirror the server's `RoomAvatars`.

const COLOR = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/;
const NAME = /^[a-z][a-z0-9_]{0,15}$/;
const PATH = /^[Mm][MmLlHhVvCcSsQqTtAaZz0-9 ,.-]{0,1023}$/;
const MAX = { groups: 6, layers: 12, choices: 16, shapes: 16, lines: 4, width: 64 };

const listOf = (value, max, valid) => Array.isArray(value) && value.length <= max && value.every(valid);
const some = (value, max, valid) => listOf(value, max, valid) && value.length > 0;

/** The colour names a group offers, or null: every row must set the same ones. */
function groupNames(rows) {
  const valid = some(rows, MAX.choices, (row) => row && typeof row === 'object'
    && Object.entries(row).every(([name, color]) => NAME.test(name) && COLOR.test(color)));
  if (!valid) return null;
  const names = Object.keys(rows[0]);
  return rows.every((row) => Object.keys(row).length === names.length && names.every((name) => Object.hasOwn(row, name))) ? names : null;
}

/** The kit in `value`, or null if any of it is not usable. */
export function normalizeAvatars(value) {
  const { colors, player, agent } = value ?? {};
  if (!listOf(colors, MAX.groups, Array.isArray)) return null;
  const groups = colors.map(groupNames);
  if (groups.includes(null)) return null;
  const names = new Set(groups.flat());
  if (names.size !== groups.flat().length) return null;
  const paint = (color) => color === undefined || color === null || names.has(color) || COLOR.test(color);
  const width = (value) => value === undefined || value === null || (typeof value === 'number' && value > 0 && value <= MAX.width);
  const shape = (part) => typeof part?.d === 'string' && PATH.test(part.d) && paint(part.fill) && paint(part.stroke) && width(part.width);
  const line = (part) => typeof part?.stroke === 'string' && paint(part.stroke) && width(part.width);
  const frame = { player: value.frame?.player ?? [], agent: value.frame?.agent ?? [] };
  const layers = (list) => some(list, MAX.layers, (variants) => some(variants, MAX.choices, (shapes) => listOf(shapes, MAX.shapes, shape)));
  return layers(player) && layers(agent) && listOf(frame.player, MAX.lines, line) && listOf(frame.agent, MAX.lines, line)
    ? { colors, player, agent, frame } : null;
}
