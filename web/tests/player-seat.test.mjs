import assert from 'node:assert/strict';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

globalThis.location = new URL('https://room.example/');
globalThis.Node = globalThis.Element = Node;
globalThis.window = new EventTarget();
globalThis.localStorage = { getItem: () => null };
globalThis.document = Object.assign(new EventTarget(), {
  documentElement: new Node('html'),
  createElement: (tag) => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
});
const { avatar } = await import('../js/ui/components.js');
const { normalizeAvatars } = await import('../js/core/room-avatars.js');
const { playerSeat, seatStackUnit } = await import('../js/ui/seat.js');

// The outline has another id in every portrait.
const svgArt = (node) => [node.tag, [...node.attrs].map(([name, value]) => [name, String(value).replace(/avatar-\d+/, 'avatar')]), node.children.map(svgArt)];

test('SVG portraits follow the stable ID through renames, sizes, and repeated renders', () => {
  const human = avatar('Alice', 'player-٤٢');
  const renamed = avatar('Renamed', 'player-٤٢', 'lg');
  const agent = avatar('Renamed', 'player-٤٢', 'xl', { agent: true });
  assert.equal(human.tag, 'svg');
  assert.equal(human.getAttribute('aria-hidden'), 'true');
  assert.equal(human.getAttribute('focusable'), 'false');
  assert.equal(human.textContent, '');
  assert.deepEqual(human.children.map(svgArt), renamed.children.map(svgArt));
  assert.notDeepEqual(human.children.map(svgArt), avatar('Alice', 'player-٤٣').children.map(svgArt));
  assert.notDeepEqual(agent.children.map(svgArt), human.children.map(svgArt));
  assert.deepEqual(agent.children.map(svgArt), avatar('Model', 'player-٤٢', '', { agent: true }).children.map(svgArt));
});

// Pinned in the server's tests too (`share_art/avatar.rs`).
test('a room\'s own parts make the same portrait here and on the server\'s pictures', () => {
  const avatars = normalizeAvatars({
    colors: [[{ base: '#111111' }, { base: '#222222' }, { base: '#333333' }], [{ trim: '#aaaaaa' }, { trim: '#bbbbbb' }]],
    player: [[[{ d: 'M0 0h64', fill: 'base' }]], [[{ d: 'M1 1', stroke: 'trim' }], [{ d: 'M2 2', stroke: 'trim', width: 1.5 }], []]],
    agent: [[[{ d: 'M9 9', fill: '#12345680' }]]],
    frame: { player: [{ stroke: 'trim', width: 3 }] },
  });
  const drawn = (id, agent = false) => avatar('', id, '', { agent, from: { avatars } }).children[1].children
    .map((path) => ['d', 'fill', 'stroke'].map((name) => path.getAttribute(name) ?? 'none').join(' ')).join('; ');
  assert.equal(drawn('ada', true), 'M9 9 #12345680 none');
  assert.deepEqual(['ada', 'max', 'zoë', '00000000-0000-4000-8000-000000000001'].map((id) => drawn(id)), [
    'M0 0h64 #111111 none; M1 1 none #bbbbbb',
    'M0 0h64 #111111 none; M1 1 none #aaaaaa',
    'M0 0h64 #333333 none',
    'M0 0h64 #111111 none; M1 1 none #aaaaaa',
  ]);
});

test('a portrait is cut to the shape of the room and framed along it', () => {
  const parts = { colors: [], player: [[[{ d: 'M0 0h64v64z', fill: '#111111' }]]], agent: [[[{ d: 'M0 0h64v64z', fill: '#222222' }]]] };
  const avatars = normalizeAvatars({ ...parts, frame: { player: [{ stroke: '#333333' }] } });
  const outlines = (shape, agent) => {
    const [clip, art, ...frame] = avatar('', 'ada', '', { agent, from: { avatars, layout: { avatars: shape } } }).children;
    assert.equal(art.getAttribute('clip-path'), `url(#${clip.getAttribute('id')})`);
    assert.equal(frame.length, agent ? 0 : 1);
    const outline = clip.children[0].getAttribute('d');
    for (const line of frame) assert.equal(line.getAttribute('d'), outline);
    return outline;
  };
  assert.equal(new Set(['circle', 'rounded', 'square'].map((shape) => outlines(shape, false))).size, 3);
  assert.notEqual(outlines('circle', true), outlines('circle', false));
  assert.equal(outlines('rounded', true), outlines('rounded', false));
  assert.equal(normalizeAvatars({ ...parts, frame: { agent: [{ stroke: 'nobody' }] } }), null);
});

const options = {
  spot: { x: 62, y: 230, w: 64, h: 48, hero: false },
  id: 'player-1', name: 'Long display name', stack: '1 965', label: 'Long display name, 1965 chips',
};

test('seat keeps the real name, AI badge, complete amount, cards and action status separate', () => {
  const seat = playerSeat({ ...options, agent: true, folded: true, cards: [0, 51], showdown: true, tag: 'fold', marks: ['dim', ''] });
  assert.ok(seat.classList.contains('folded'));
  assert.ok(seat.querySelector('.avatar-agent'));
  assert.ok(seat.querySelector('.seat-ai'));
  assert.match(seat.getAttribute('aria-label'), /AI agent/);
  assert.equal(seat.querySelector('.seat-name').textContent, options.name);
  assert.equal(seat.querySelector('.seat-stack').textContent, options.stack);
  assert.equal(seat.querySelector('.seat-unit'), undefined, 'grouped digits are not an amount unit');
  assert.equal(seat.querySelectorAll('.hole').length, 2);
  assert.equal(seat.querySelector('.tag-fold').textContent, 'Fold');

  const unit = seatStackUnit('bb', null, 2);
  const next = playerSeat({ ...options, stack: '1 965 BB', stackUnit: unit, stackTitle: '3930 chips', acting: true, cards: [null, null], timer: new Node('span') });
  assert.ok(next.classList.contains('acting'));
  assert.ok(next.querySelector('.avatar-human'));
  assert.equal(next.querySelector('.seat-unit').textContent, ' BB');
  assert.equal(next.querySelector('.seat-stack').getAttribute('title'), '3930 chips');
  assert.equal(next.querySelectorAll('.pcard-back').length, 2);
});

test('cameras replace only the reserved art surface and remain independent controls', () => {
  const video = new Node('video');
  let opened = 0;
  let zoomed = 0;
  const make = (spot) => playerSeat({ ...options, spot, video, onOpen: () => opened++, onVideo: () => zoomed++ });
  const visitor = make(options.spot);
  assert.ok(visitor.classList.contains('has-video'));
  assert.equal(visitor.querySelector('.seat-avatar'), undefined);
  visitor.querySelector('.seat-video').click();
  visitor.querySelector('.seat-plate').click();
  assert.equal(zoomed, 1);
  assert.equal(opened, 1);
  assert.equal(visitor.querySelector('video'), video);

  const compact = make({ ...options.spot, h: 40 });
  assert.ok(compact.classList.contains('compact-video'));
  assert.ok(compact.querySelector('.seat-avatar'), 'the plate reserves space for the sibling camera button');
  assert.ok(compact.querySelector('.seat-video').contains(video));
  const hero = make({ ...options.spot, hero: true });
  assert.equal(hero.querySelector('.seat-video'), undefined);
  assert.ok(hero.querySelector('.seat-cam').contains(video));
});

test('live seats expose a complete identity on the focusable plate and an inert timer perimeter', () => {
  const seat = playerSeat({
    ...options, live: true, acting: true, agent: true, cards: [null, null],
    timer: { deadline: 21_000, start: 1_000 }, clock: '0:10',
  });
  assert.ok(seat.classList.contains('seat-live'));
  const plate = seat.querySelector('.seat-plate');
  assert.match(plate.getAttribute('aria-label'), /Long display name/);
  assert.match(plate.getAttribute('aria-description'), /1965 chips.*AI agent/);
  const timer = seat.querySelector('.seat-timer');
  assert.equal(timer.getAttribute('aria-hidden'), 'true');
  assert.equal(timer.getAttribute('focusable'), 'false');
  assert.equal(timer.querySelector('.seat-timer-progress').getAttribute('pathLength'), '1');
  assert.equal(timer.dataset.deadline, 21_000);
  assert.equal(seat.querySelector('.seat-clock').getAttribute('role'), 'timer');
  assert.match(seat.querySelector('.seat-clock').getAttribute('aria-label'), /Long display name/);
  assert.equal(seat.querySelectorAll('.hole').length, 2);
});
