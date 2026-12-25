// Choosing a look: on the first page and in the Room server dialog, in every
// language and on narrow and wide screens. The choice restyles the page at
// once, holds in a room without a look of its own and yields to one that has it.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { LOCALES } from '../js/core/locales.js';
import { LOOKS } from '../js/core/looks.js';
import { rowFaults, withBrowser } from './browser-fixture.mjs';

const { app } = JSON.parse(await readFile(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
let room;
const api = (path, req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (path === '/v1/room') return room;
  return path === '/v1/assets' ? [{ id: 'play', symbol: 'PLAY', kind: 'play' }] : [];
};
const state = `(() => {
  const root = document.documentElement, token = (name) => getComputedStyle(root).getPropertyValue(name).trim();
  return { theme: root.dataset.theme, bg: token('--bg'), nav: root.dataset.roomNavigation, chosen: document.querySelector('.look-card[aria-checked="true"] strong')?.textContent, blocked };
})()`;
const inspect = `(() => {
  const faults = ${rowFaults};
  for (const el of document.querySelectorAll('#screen, .server-card, .server-join, .look-head, .modal-body')) {
    if (el.scrollWidth > el.clientWidth + 1) faults.push([el.className || el.id, el.scrollWidth, el.clientWidth]);
  }
  const strip = document.querySelector('.look-strip'), cards = [...strip.children];
  const slides = getComputedStyle(strip).overflowX === 'auto';
  const chosen = strip.querySelector('[aria-checked="true"]').getBoundingClientRect(), box = strip.getBoundingClientRect();
  if (chosen.left < box.left - 12 || chosen.right > box.right + 12) faults.push(['the chosen look is out of sight', chosen.left, box.left]);
  if (cards.some((el) => el.clientWidth < 150)) faults.push(['card', cards[0].clientWidth]);
  if (slides === (getComputedStyle(document.querySelector('.look-dots')).display === 'none')) faults.push('dots');
  if (slides && document.querySelectorAll('.look-dots [data-on]').length !== 1) faults.push('no dot is on');
  return faults;
})()`;

const [club, , neon, , , candy] = LOOKS;
const sizes = [[280, 600], [390, 844], [700, 900], [844, 390], [1000, 700], [1440, 900]];

// Every language and size. Installed Chrome can quit by itself after half a
// minute, so a browser takes only a few languages.
for (let start = 0; start < LOCALES.length; start += 5) {
  await withBrowser({ api, mode: 'path', csp: app.security.csp }, async ({ origin, call, run, wait }) => {
    const failures = [];
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const { code } of LOCALES.slice(start, start + 5)) {
      await call('Page.navigate', { url: `${origin}/?lang=${code}` });
      await wait(`html[lang="${code}"] .server-setup .look-card`);
      for (const [width, height] of sizes) {
        await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
        await run(`document.querySelector('[data-focus-key="look-${neon.id}"]').click()`);
        await delay(120);
        const faults = await run(inspect);
        if (faults.length) failures.push({ code, width, height, faults });
      }
    }
    assert.deepEqual(failures, []);
  });
}

await withBrowser({ api, mode: 'path', csp: app.security.csp }, async ({ origin, call, run, wait }) => {
  const resize = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const colorScheme = (value) => call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  const choose = (id) => run(`document.querySelector('[data-focus-key="look-${id}"]').click()`);
  const server = origin.replace('127.0.0.1', 'localhost');
  await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `window.blocked = []; document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.violatedDirective + ' ' + e.blockedURI));` });
  await colorScheme('dark');
  await resize(1280, 800);
  await call('Page.navigate', { url: `${origin}/?lang=en` });
  await wait('.server-setup .look-card');
  assert.deepEqual(await run(state), { theme: 'dark', bg: '#17171b', nav: 'top', chosen: club.name, blocked: [] });

  // A draft address survives the choice, and both themes of the look follow the switch.
  await run(`document.querySelector('.server-form input').value = 'draft.example'`);
  await choose(candy.id);
  assert.deepEqual(await run(state), { theme: 'dark', bg: candy.theme.dark.bg, nav: 'side', chosen: candy.name, blocked: [] });
  await run(`document.querySelector('.look-theme [role="tab"]:last-child').click()`);
  assert.equal((await run(state)).bg, candy.theme.light.bg);
  assert.equal(await run(`document.querySelector('.server-form input').value`), 'draft.example');

  // A room without its own look wears the choice; from the first frame on a return.
  await choose(neon.id);
  room = { name: 'Plain', money_mode: 'play', themed: false, layout: { sections: ['cash', 'benchmarks'] } };
  const visit = async () => {
    await call('Page.navigate', { url: `${origin}/profile?server=${encodeURIComponent(server)}&lang=en` });
    await wait('html:not([data-look="pending"]) .screen-profile .prefs');
  };
  await visit();
  assert.deepEqual(await run(state), { theme: 'light', bg: neon.theme.light.bg, nav: 'side', chosen: neon.name, blocked: [] });
  assert.equal(await run(`document.querySelectorAll('.sections .tab').length`), 2, 'the room still says which screens it leads with');

  // The profile rebuilds itself around the choice and keeps the focus on it.
  await run(`document.querySelector('[data-focus-key="look-${candy.id}"]').focus()`);
  await choose(candy.id);
  assert.equal((await run(state)).bg, candy.theme.light.bg);
  assert.equal(await run('document.activeElement.dataset.focusKey'), `look-${candy.id}`);

  for (const [width, height] of [[390, 844], [1280, 800]]) {
    await resize(width, height);
    await visit();
    await run(`document.querySelector('.server-control').click()`);
    await wait('dialog.server-modal[open] .look-card');
    await delay(120);
    assert.deepEqual(await run(`(() => {
      const el = document.querySelector('.server-modal'), body = el.querySelector('.modal-body');
      return { fits: el.offsetHeight <= innerHeight && body.scrollWidth <= body.clientWidth + 1, cards: el.querySelectorAll('.look-card').length };
    })()`), { fits: true, cards: LOOKS.length });
  }

  // A room with its own look shows that, whatever was chosen, and offers no choice on the profile.
  room = { ...room, name: 'Own', themed: true, theme: { light: { bg: '#abcdef' } } };
  await visit();
  await wait('.wordmark strong');
  assert.deepEqual(await run(state), { theme: 'light', bg: '#abcdef', nav: 'top', blocked: [] });
  console.log(`PASS looks: ${LOOKS.length} looks, ${LOCALES.length} languages, ${sizes.length} viewport sizes, the dialog, the profile and rooms with and without their own`);
});
