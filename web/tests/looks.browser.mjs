// The welcome screen and Settings, where a look is chosen, in every language
// and on narrow and wide screens. The choice restyles the page at
// once, holds in a room without a look of its own and yields to one that has it.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { readFile } from 'node:fs/promises';
import { LOCALES } from '../js/core/locales.js';
import { LOOKS } from '../js/core/looks.js';
import { rowFaults, withBrowser } from './browser-fixture.mjs';

const { app } = JSON.parse(await readFile(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
let room = { name: 'Plain', money_mode: 'play', themed: false };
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
  for (const el of document.querySelectorAll('#screen, .welcome-copy, .settings-body, .settings-body > .card, .settings-columns > .card')) {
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

/** Nothing is cut off, the form is whole and the cards stay on the felt. */
const inspectWelcome = `(() => {
  const faults = ${rowFaults};
  for (const el of document.querySelectorAll('#screen, .welcome-copy, .server-form')) {
    if (el.scrollWidth > el.clientWidth + 1) faults.push([el.className || el.id, el.scrollWidth, el.clientWidth]);
  }
  const box = (el) => el.getBoundingClientRect(), felt = document.querySelector('.welcome-table');
  if (felt.clientHeight) for (const card of felt.querySelectorAll('.pcard')) {
    const [a, b] = [box(card), box(felt)];
    if (a.left < b.left || a.right > b.right || a.top < b.top || a.bottom > b.bottom) faults.push(['card off the felt', a.top, a.bottom, b.bottom]);
  }
  const [bar, board] = [box(document.querySelector('.welcome-bar')), box(document.querySelector('.wt-board'))];
  if (felt.clientHeight && board.top < bar.bottom && board.left < bar.right && bar.left < board.right) faults.push(['bar over the board', bar.bottom, board.top]);
  return faults;
})()`;

const [club, , neon, , , candy] = LOOKS;
const sizes = [[280, 600], [390, 844], [700, 900], [844, 390], [1000, 700], [1440, 900]];

// Every language and size. Installed Chrome can quit by itself after half a
// minute, so a browser takes only two languages.
for (let start = 0; start < LOCALES.length; start += 2) {
  await withBrowser({ api, mode: 'path', csp: app.security.csp }, async ({ origin, call, run, wait }) => {
    const failures = [];
    await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    for (const { code } of LOCALES.slice(start, start + 2)) {
      const check = async (page, faultsOf) => {
        for (const [width, height] of sizes) {
          await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
          await delay(120);
          const faults = await run(faultsOf);
          if (faults.length) failures.push({ page, code, width, height, faults });
        }
      };
      await call('Page.navigate', { url: `${origin}/?lang=${code}` });
      await wait(`html[lang="${code}"] .welcome-screen .wt-name.is-on`);
      await check('welcome', inspectWelcome);
      await call('Page.navigate', { url: `${origin}/settings?server=${encodeURIComponent(origin.replace('127.0.0.1', 'localhost'))}&lang=${code}` });
      await wait(`html[lang="${code}"] .screen-settings .look-card`);
      await run(`document.querySelector('[data-focus-key="look-${neon.id}"]').click()`);
      await wait('.screen-settings [data-focus-key="look-' + neon.id + '"][aria-checked="true"]');
      await check('settings', inspect);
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
  await wait('.welcome-screen .wt-name.is-on');
  assert.deepEqual(await run(state), { theme: 'dark', bg: '#17171b', nav: 'top', blocked: [] });
  // A draft address survives another language.
  await run(`document.querySelector('.server-form input').value = 'draft.example'`);
  await run(`document.querySelector('.locale-control').click()`);
  await wait('dialog.language-modal[open] .lang-chip');
  await run(`document.querySelector('.language-modal [lang="fa"]').click()`);
  await wait('html[lang="fa"] .welcome-screen');
  assert.equal(await run(`document.querySelector('.server-form input').value`), 'draft.example');

  // A room without its own look wears the choice; from the first frame on a return.
  room = { name: 'Plain', money_mode: 'play', themed: false, layout: { sections: ['cash', 'benchmarks'] } };
  const visit = async () => {
    await call('Page.navigate', { url: `${origin}/settings?server=${encodeURIComponent(server)}&lang=en` });
    await wait('html:not([data-look="pending"]) .screen-settings .prefs');
  };
  await visit();
  assert.deepEqual(await run(state), { theme: 'dark', bg: '#17171b', nav: 'top', chosen: club.name, blocked: [] });
  await choose(neon.id);
  await run(`document.querySelector('.prefs [role="tablist"] [role="tab"]:last-child').click()`);
  await visit();
  assert.deepEqual(await run(state), { theme: 'light', bg: neon.theme.light.bg, nav: 'side', chosen: neon.name, blocked: [] });
  assert.equal(await run(`document.querySelectorAll('.sections .tab').length`), 2, 'the room still says which screens it leads with');

  // Letters stand in the middle of a control in every look, whatever its fonts are.
  for (const look of LOOKS) {
    await choose(look.id);
    await delay(60);
    const off = await run(`(() => {
      const canvas = document.createElement('canvas').getContext('2d');
      return [...document.querySelectorAll('.server-form .btn-label, .settings-columns h2 > span, .settings-body > h1')].map((el) => {
        const { fontWeight, fontFamily, fontSize, lineHeight, translate } = getComputedStyle(el), size = parseFloat(fontSize);
        canvas.font = fontWeight + ' ' + fontSize + ' ' + fontFamily;
        const m = canvas.measureText('H');
        const above = m.fontBoundingBoxDescent + m.actualBoundingBoxAscent / 2 - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent) / 2;
        return Math.abs(above - parseFloat(translate.split(' ')[1] ?? 0)) / size;
      });
    })()`);
    assert.ok(off.length >= 4 && off.every((part) => part <= 0.03), `${look.id}: capitals off the middle by ${off}`);
  }

  // Settings rebuild themselves around the choice and keeps the focus on it.
  await run(`document.querySelector('[data-focus-key="look-${candy.id}"]').focus()`);
  await choose(candy.id);
  assert.equal((await run(state)).bg, candy.theme.light.bg);
  assert.equal(await run('document.activeElement.dataset.focusKey'), `look-${candy.id}`);

  // A room with its own look shows that, whatever was chosen, and offers no choice in Settings.
  room = { ...room, name: 'Own', themed: true, theme: { light: { bg: '#abcdef' } } };
  await visit();
  await wait('.wordmark strong');
  assert.deepEqual(await run(state), { theme: 'light', bg: '#abcdef', nav: 'top', blocked: [] });
  console.log(`PASS looks: ${LOOKS.length} looks, ${LOCALES.length} languages, ${sizes.length} viewport sizes, the welcome, Settings and rooms with and without their own`);
});
