// Open-room layout: all utilities are present, including the server chooser.
import assert from 'node:assert/strict';
import { LOCALES } from '../js/core/locales.js';
import { rowFaults, withBrowser } from './browser-fixture.mjs';

function api(path) {
  if (path === '/v1/room') return { name: 'River Club', money_mode: 'both', play_money_default: true };
  if (path === '/v1/assets') return [{ id: 'play', symbol: 'PLAY', kind: 'play' },
    { id: 'usd', symbol: 'USDC', kind: 'erc20', chain: 'Base', chain_id: 8453, decimals: 6, unit: '1000' }];
  if (path === '/v1/games') return [2, 6, 9, 6, 9, 2].map((seats, i) => ({
    id: `game-${i}`, preset: `Play ${i + 1}`, asset: 'play', seats, tables: 10, players: 12 + i,
    free_seats: seats * 10 - 12 - i, small_blind: 5, big_blind: 10, min_buy_in: 100, max_buy_in: 10000,
  }));
  return [];
}

const inspect = `(() => {
  const errors = ${rowFaults};
  for (const el of document.querySelectorAll('#dock, #screen, .poster, .catalog-tools, .ticket, .ticket-head, .modal-body')) {
    if (el.scrollWidth > el.clientWidth + 1) errors.push([el.className || el.id, el.scrollWidth, el.clientWidth]);
  }
  const controls = document.querySelectorAll('#dock .tab, #dock .utility-control');
  if (controls.length !== 9) errors.push(['navigation controls', controls.length]);
  for (const el of controls) {
    const { x, y, width, height } = el.getBoundingClientRect();
    if (x < -0.5 || x + width > innerWidth + 0.5 || width < 30 || height < 30 ||
        !el.contains(document.elementFromPoint(x + width / 2, y + height / 2))) errors.push([el.className, x, width]);
    const visible = [...el.querySelectorAll('svg, span, img')].some(child => {
      const r = child.getBoundingClientRect();
      return r.width > 6 && r.height > 6;
    });
    if (!visible) errors.push(['blank', el.className]);
  }
  return errors;
})()`;

await withBrowser({ api, mode: 'path' }, async ({ origin, call, run, wait }) => {
  const failures = [];
  const resize = (width, height) => call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await call('Page.navigate', { url: `${origin}/cash?server=${encodeURIComponent(origin)}&lang=en` });
  await wait('.tickets a.ticket');
  for (const { code, dir } of LOCALES) {
    await run(`import('/source/js/core/i18n.js').then(i => i.setLocale(${JSON.stringify(code)}))`);
    await wait(`html[lang="${code}"][dir="${dir}"] .tickets a.ticket`);
    await run('document.fonts.ready.then(() => true)');
    for (const [width, height] of [[240, 320], [280, 600], [320, 480], [360, 740], [390, 844], [480, 360],
      [568, 320], [768, 1024], [820, 480], [900, 600], [1101, 720], [1440, 900]]) {
      await resize(width, height);
      const errors = await run(inspect);
      if (errors.length) failures.push({ code, width, height, errors });
    }
    await resize(320, 480);
    await run(`document.querySelector('.locale-control').click()`);
    await wait('dialog.language-modal[open] .lang-chip');
    const modal = await run(`(() => {
      const el = document.querySelector('.language-modal');
      const body = el.querySelector('.modal-body');
      return { count: el.querySelectorAll('.lang-chip').length, selected: el.querySelector('[aria-checked="true"]').lang,
        fits: body.clientHeight > 0 && body.scrollWidth <= body.clientWidth + 1 && el.offsetHeight <= innerHeight };
    })()`);
    assert.deepEqual(modal, { count: LOCALES.length, selected: code, fits: true });
    await run(`document.querySelector('.modal-close').click()`);
    await run(`new Promise(resolve => requestAnimationFrame(() => resolve(true)))`);
  }
  assert.equal(failures.length, 0, JSON.stringify(failures.slice(0, 10)));
  console.log(`PASS lobby navigation, controls, tickets and language picker: ${LOCALES.length} languages, 12 viewport sizes`);
});
