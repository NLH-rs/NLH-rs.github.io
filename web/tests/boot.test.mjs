import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { Node } from './dom-fixture.mjs';

const source = name => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

function bootFor(pathname, hash = '', mode = 'hosted') {
  const documentElement = { dataset: {} };
  new vm.Script(source('theme-init.js').replaceAll('%MODE%', mode)).runInNewContext({
    localStorage: { getItem: () => null },
    matchMedia: () => ({ matches: false }),
    location: { pathname, hash },
    document: { documentElement, createElement: () => ({}), head: { appendChild() {} } },
    window: { matchMedia: () => ({ matches: false }) },
  });
  return documentElement.dataset.boot;
}

test('the static shell is chosen from the route before any module loads', () => {
  assert.equal(bootFor('/'), 'cash');
  assert.equal(bootFor('/cash/abc'), 'cash');
  assert.equal(bootFor('/tournaments'), 'tournaments');
  assert.equal(bootFor('/benchmarks'), 'benchmarks');
  assert.equal(bootFor('/profile'), 'profile');
  assert.equal(bootFor('/profile/extra'), 'page');
  assert.equal(bootFor('/tournament/5'), 'page');
  assert.equal(bootFor('/tournament/5/table/2'), 'full');
  assert.equal(bootFor('/table/5'), 'full');
  assert.equal(bootFor('/hand/5'), 'full');
});

test('the standalone shell recognizes hash routes under a static subdirectory', () => {
  assert.equal(bootFor('/project/', '#/hand/5?123', 'standalone'), 'full');
  assert.equal(bootFor('/project/index.html', '#/tournaments', 'standalone'), 'tournaments');
  assert.equal(bootFor('/project/index.html', '#/profile?123', 'standalone'), 'profile');
  assert.equal(bootFor('/project/', '', 'standalone'), 'cash');
});

test('Profile has a static welcome poster beside an inert join form', () => {
  const html = source('index.html');
  const profile = html.match(/<div class="page profile boot-profile" aria-hidden="true">([\s\S]+?)<\/section>/)[1];
  assert.match(profile, /<section class="welcome sk-welcome">\s*<div class="welcome-art">/);
  assert.match(profile, /class="sk sk-circle brand-mark"/);
  assert.match(profile, /class="join"><div class="join-form">\s*<div class="field"><div class="join-caption">/);
  assert.equal([...profile.matchAll(/class="sk sk-btn(?: lg)?"/g)].length, 3);
  assert.doesNotMatch(profile, /<(?:input|button|form)\b/);
  assert.match(source('css/loading.css'), /html\[data-boot="profile"\] \.boot-profile \{ display: grid; \}/);
});

test('the boot Profile mirrors the signed-out welcome and keeps the signed-in skeleton separate', async () => {
  const root = new Node('html');
  globalThis.Node = Node;
  globalThis.location = new URL('https://club.test/profile');
  globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
  globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
  globalThis.document = Object.assign(new EventTarget(), { documentElement: root, createElement: tag => new Node(tag), createElementNS: (_, tag) => new Node(tag) });
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });

  const { bootSkeleton } = await import('../js/ui/boot.js');
  const { room } = await import('../js/core/room.js');
  const { session } = await import('../js/core/session.js');
  const profile = () => bootSkeleton({ name: 'profile' });
  const host = profile();
  assert.match(host.getAttribute('class'), /\bscreen-host\b.*\bscreen-profile\b/, 'laid out like the mounted screen');
  const page = host.firstElementChild;
  assert.equal(page.getAttribute('aria-busy'), 'true');
  const welcome = page.querySelector('.welcome');
  assert.equal(welcome.getAttribute('aria-hidden'), 'true');
  assert.deepEqual(welcome.children.map(child => child.getAttribute('class')), ['welcome-art', 'join']);
  assert.ok(welcome.querySelector('.welcome-art').querySelector('.brand-mark'));
  assert.equal(welcome.querySelector('p'), undefined, 'no empty description track');
  const form = welcome.querySelector('.join-form');
  assert.ok(form.querySelector('.field').querySelector('.join-caption'));
  assert.equal(form.querySelectorAll('.sk-btn').length, 3);
  assert.equal(form.querySelectorAll('input,button,form').length, 0);
  assert.equal(page.querySelector('.prefs').inert, true, 'the loaded page\'s own preferences, not reachable until it mounts');

  room.description = 'Cached room description';
  assert.equal(profile().querySelector('.welcome-art').querySelector('p').textContent, room.description);
  session.adopt({ token: 'test-token', id: 'test-user', name: 'Player' });
  assert.equal(profile().querySelector('.welcome'), undefined);
  assert.ok(profile().querySelector('.identity'));
  assert.ok(profile().querySelector('.identity').querySelector('.profile-actions'), 'the identity card keeps room for its actions');
  assert.ok(profile().querySelector('.workspace'));
});

test('index.html ships the masthead and a lobby skeleton that mirror the mounted app', () => {
  const html = source('index.html');
  assert.match(html, /<nav id="dock"[^>]*>\s*(?:<!--[\s\S]*?-->\s*)?<div class="masthead boot-dock"/);
  assert.equal([...html.matchAll(/class="ticket placeholder"/g)].length, 8);
  for (const part of ['poster', 'catalog-tools', 'network-strip', 'tickets']) assert.ok(html.includes(`class="${part}`) || html.includes(`${part} `), part);
  assert.match(html, /%MODULEPRELOAD%/);
  const css = source('css/loading.css');
  for (const rule of ['.boot-catalog', '.boot-page', 'prefers-reduced-motion']) assert.ok(css.includes(rule), rule);
  assert.doesNotMatch(html, /Loading/);
});
