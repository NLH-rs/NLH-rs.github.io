import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Node } from './dom-fixture.mjs';

const SERVER = 'http://192.168.52.58:34567';
const file = (name) => `/v1/room/assets/${name}`;

const config = new URL('../config.js', import.meta.url).href;
const standalone = `export const WEB_MODE = 'standalone', SERVER_PRESET = null, PUBLIC_CLIENT_URL = 'https://client.example/';`;

test('a room reshapes the client from its data alone, and leaves no trace when it stops', async (t) => {
  globalThis.location = new URL(`https://client.example/?server=${SERVER.slice(7)}`);
  globalThis.history = { replaceState() {}, pushState() {} };
  globalThis.Node = globalThis.Element = Node;
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
  const saved = new Map([['nlh.accent', '#123456'], ['nlh.felt', 'burgundy']]);
  globalThis.localStorage = {
    getItem: (name) => saved.get(name) ?? null, setItem: (name, value) => saved.set(name, value), removeItem: (name) => saved.delete(name),
  };
  const root = new Node('html');
  const style = new Map();
  root.style = { setProperty: (name, value) => style.set(name, value), removeProperty: (name) => style.delete(name) };
  const loaded = new Set();
  globalThis.FontFace = class {
    constructor(family, source, options) { Object.assign(this, { family, source, options }); }
    load() { return Promise.reject(new Error('offline')); }
  };
  globalThis.document = Object.assign(new EventTarget(), {
    body: new Node('body'), head: new Node('head'), documentElement: root, fonts: loaded,
    querySelector: () => null, querySelectorAll: () => [], getElementById: () => null,
    createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag),
  });
  let answer = {
    name: 'llama.poker', money_mode: 'play', logo: file('logo.svg'),
    art: { cash: file('cash.svg'), table: file('felt.svg'), card_face: file('face.svg'), card_back: file('back.svg'), pattern: 'https://cdn.example/x.svg', navigation: null },
    fonts: [{ family: 'Room Sans', src: file('sans.woff2'), weight: '200 800' }, { family: 'Evil', src: 'https://cdn.example/x.woff2' }],
    layout: { home: 'benchmarks', sections: ['benchmarks', 'cash', 'nonsense'], navigation: 'side', hero: 'banner', table: 'octagon', rail: 'wood', cards: 'triangle' },
    avatars: { colors: [[{ skin: '#112233' }]], player: [[[{ d: 'M0 0h64v64z', fill: 'skin' }]]], agent: [[[]]] },
    theme: { default: 'light', felt: 'room', font: ['Inter; x', 'url(x)'], font_display: ['Room Sans', 'sans-serif'], font_mono: ['monospace'], shadow: 'soft', heading_case: 'lower',
      light: { accent: '#c2185b', tint_sky: '#abcdef', bg: 'url(https://cdn.example/x)', text: 'red', line: 7, nav: '#1f2a63', suit_red: '#c2185b', surface_2: '#eeeeee', felt_hi: '#111111', felt_mid: '#222222', felt_lo: '#333333' } },
  };
  t.mock.method(globalThis, 'fetch', async (url) => {
    assert.equal(url, `${SERVER}/v1/room`, 'a bare private address is reached over HTTP');
    return Response.json(answer);
  });
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      const resolved = next(specifier, context);
      return resolved.url === config ? { url: `data:text/javascript,${encodeURIComponent(standalone)}`, shortCircuit: true } : resolved;
    },
  });
  t.after(() => hooks.deregister());
  const { loadRoom, room, roomArt, roomLogo } = await import('../js/core/room.js');
  const { prefs, setPref } = await import('../js/core/prefs.js');
  const { parse } = await import('../js/core/router.js');
  const { paintDock } = await import('../js/ui/dock.js');
  assert.equal(parse().name, 'lobby');
  await loadRoom();

  // Arrangement: known values apply, unknown ones fall back.
  assert.deepEqual(room.layout, { home: 'benchmarks', sections: ['benchmarks', 'cash'], navigation: 'side', hero: 'banner',
    catalog: 'grid', leaderboard: 'list', ranking: 'players', table: 'octagon', rail: 'wood', cards: 'classic', avatars: 'circle' });
  assert.equal(root.dataset.roomNavigation, 'side');
  assert.equal(root.dataset.roomShadow, 'soft');
  const home = parse();
  assert.equal(home.name, 'benchmarks');
  assert.equal(home.canonical, '/');
  assert.equal(parse(new URL('https://client.example/cash'), false, false).canonical, '/cash');

  // Portraits are drawn from the room's own parts.
  assert.deepEqual(room.avatars.player, answer.avatars.player);

  // Artwork and fonts come from the room's server and nowhere else.
  assert.equal(roomLogo(), SERVER + file('logo.svg'));
  assert.equal(roomArt('table'), SERVER + file('felt.svg'));
  assert.equal(style.get('--art-cash'), `url("${SERVER}${file('cash.svg')}")`);
  assert.ok(root.hasAttribute('data-art-card-back') && root.hasAttribute('data-art-card-face'));
  assert.ok(!style.has('--art-pattern') && !root.hasAttribute('data-art-pattern'), 'a third-party image is refused');
  assert.deepEqual([...loaded].map(({ family, source, options }) => [family, source, options.weight]),
    [['Room Sans', `url("${SERVER}${file('sans.woff2')}")`, '200 800']]);

  // Theme, untouched by an accent and felt picked in another room.
  assert.equal(prefs.felt, 'room');
  assert.equal(prefs.accent, null);
  for (const [name, value] of Object.entries({ '--accent-src': '#c2185b', '--nav-bg': '#1f2a63', '--suit-h': '#c2185b', '--surface-2': '#eeeeee',
    '--felt-mid': '#222222', '--headline': '"Room Sans", sans-serif', '--tint-sky': '#abcdef', '--mono': 'monospace', '--heading-case': 'lowercase' })) {
    assert.equal(style.get(name), value, name);
  }
  for (const name of ['--bg', '--text', '--line', '--font']) assert.ok(!style.has(name), `${name} is not a value a theme may hold`);
  setPref('accent', '#35c487');
  assert.equal(saved.get(`nlh.room@${encodeURIComponent(SERVER)}.accent`), '#35c487');
  assert.equal(saved.get('nlh.accent'), '#123456');

  // Navigation: the room's sections in its order, the cashier among them or absent.
  const dock = new Node('nav');
  document.body.append(dock);
  paintDock(dock, home);
  const tabs = () => dock.querySelectorAll('.tab').map((el) => el.getAttribute('class').split('tab-')[1]);
  assert.deepEqual(tabs(), ['benchmarks', 'cash', 'profile']);
  const tools = dock.querySelector('.utilities');
  answer = { ...answer, layout: { ...answer.layout, sections: ['cashier', 'benchmarks'] } };
  await loadRoom();
  paintDock(dock, home);
  assert.deepEqual(tabs(), ['cashier', 'benchmarks', 'profile']);
  assert.equal(dock.querySelector('.utilities'), tools, 'the utilities keep their nodes');

  answer = { name: 'Plain' };
  await loadRoom();
  setPref('accent', null);
  paintDock(dock, parse());
  assert.deepEqual(tabs(), ['cash', 'tournaments', 'benchmarks', 'cashier', 'profile']);
  assert.equal(parse().name, 'lobby');
  assert.equal(root.dataset.roomNavigation, 'top');
  assert.equal(loaded.size, 0);
  assert.deepEqual([...style.keys()], []);

  // A room that says it has no look of its own wears the visitor's choice, and still leads with its own screens.
  const { chooseLook } = await import('../js/core/room.js');
  const { LOOKS } = await import('../js/core/looks.js');
  const neon = LOOKS.find(({ id }) => id === 'neon');
  answer = { name: 'Plain', themed: false, layout: { sections: ['cash', 'cashier'], table: 'racetrack' } };
  await loadRoom();
  assert.deepEqual([...style.keys()], [], 'the default look is the stock club');
  chooseLook('neon');
  assert.equal(saved.get('nlh.look'), 'neon');
  assert.equal(room.themed, false);
  assert.equal(room.name, 'Plain');
  assert.deepEqual(room.layout.sections, ['cash', 'cashier']);
  assert.equal(room.layout.table, neon.layout.table);
  assert.equal(style.get('--bg'), neon.theme.dark.bg);
  assert.match(roomArt('table'), /^data:image\/svg\+xml,/);

  // A room with its own look, or an older server that cannot say, is shown as it is.
  for (const themed of [true, undefined]) {
    answer = { name: 'Own', themed, theme: { dark: { bg: '#abcdef' } } };
    await loadRoom();
    assert.equal(style.get('--bg'), '#abcdef');
    assert.equal(roomArt('table'), null);
    assert.equal(room.layout.table, 'racetrack');
  }
});

test('every ready-made look draws its own headers and play chip', async () => {
  const { LOOKS } = await import('../js/core/looks.js');
  const [club, ...dressed] = LOOKS;
  assert.equal(club.art, undefined, 'the club is the stock client');
  for (const key of ['cash', 'tournaments', 'benchmarks', 'coin']) {
    const pictures = dressed.map(({ art }) => art[key]);
    assert.equal(new Set(pictures).size, dressed.length, `${key}: no two looks share one`);
    for (const [i, svg] of pictures.entries()) {
      const name = `${dressed[i].id} ${key}`;
      const [, box] = svg.match(/^<svg xmlns='http:\/\/www\.w3\.org\/2000\/svg' viewBox='0 0 (\d+ \d+)'>/) ?? [];
      assert.equal(box, key === 'coin' ? '64 64' : dressed[i].layout.hero === 'banner' ? '1200 400' : '440 204', name);
      const ids = new Set([...svg.matchAll(/ id='([^']+)'/g)].map(([, id]) => id));
      for (const [, id] of svg.matchAll(/(?:href='|url\()#([^')]+)/g)) assert.ok(ids.has(id), `${name}: #${id}`);
      assert.doesNotMatch(svg, /<(?:script|text|foreignObject)|\bon\w+=/, name);
    }
  }
});

test('every ready-made look has its own table, cards and portraits', async () => {
  const { LOOKS } = await import('../js/core/looks.js');
  const { normalizeAvatars } = await import('../js/core/room-avatars.js');
  const { lookRoom } = await import('../js/core/room.js');
  const own = (name, values) => assert.equal(new Set(values.map((value) => JSON.stringify(value))).size, values.length, `${name}: no two looks share one`);
  const dressed = LOOKS.slice(1);
  own('table', dressed.map(({ art }) => art.table));
  own('card back', dressed.map(({ art }) => art.card_back));
  own('rail', LOOKS.map((look) => lookRoom(look).layout.rail));
  own('portraits', LOOKS.map(({ avatars }) => avatars));
  for (const { id, avatars } of LOOKS) assert.deepEqual(normalizeAvatars(avatars), { frame: { player: [], agent: [] }, ...avatars }, id);
});

test('portrait parts that are not plain colours and paths are refused whole', async () => {
  const { normalizeAvatars } = await import('../js/core/room-avatars.js');
  const kit = (colors, ...shapes) => normalizeAvatars({ colors, player: [[shapes]], agent: [[[]]] });
  const skin = [[{ skin: '#112233' }, { skin: '#445566' }]];
  assert.ok(kit(skin, { d: 'M1 1h2z', fill: 'skin', stroke: '#abcdef80', width: 1.5 }));
  assert.ok(kit([], { d: 'M1 1h2z' }));
  for (const [colors, shape] of [
    [skin, { d: 'url(#x)' }], [skin, { d: '' }], [skin, { d: 7 }], [skin, { d: `M${'1 '.repeat(600)}` }], [skin, null],
    [skin, { d: 'M0 0', fill: 'hair' }], [skin, { d: 'M0 0', fill: 'url(https://cdn.example/x)' }], [skin, { d: 'M0 0', stroke: 'red;' }],
    [skin, { d: 'M0 0', width: 0 }], [skin, { d: 'M0 0', width: '2' }],
    [[[{ a: '#000000' }, { b: '#000000' }]]], [[[{ a: '#000000' }], [{ a: '#000000' }]]], [[[{ A: '#000000' }]]], [[[{ a: 'red' }]]], [[[]]], [{}],
  ]) assert.equal(kit(colors, ...(shape === undefined ? [] : [shape])), null, JSON.stringify([colors, shape]).slice(0, 80));
  for (const value of [undefined, null, 'x', [], {}, { colors: [], player: [], agent: [[[]]] }, { colors: [], player: [[]], agent: [[[]]] }]) assert.equal(normalizeAvatars(value), null);
});
