import assert from 'node:assert/strict';
import { withBrowser } from './browser-fixture.mjs';

const id = '00000000-0000-4000-8000-000000000001';
const path = `/hand/${id}`;

function api(pathname) {
  if (pathname === '/v1/room') return { name: 'Fixture', money_mode: 'play' };
  if (pathname === '/v1/assets') return [{ id: 'play', kind: 'play', symbol: 'PLAY' }];
  if (pathname === `/v1/hands/${id}`) return {
    table: id, hand_number: 123, ended_at: Date.now(), asset: 'play',
    small_blind: 5, big_blind: 10, button: 0, pot: 15, streets: {}, reveal: 'partial',
    seats: ['Hero', 'Player'].map((name, seat) => ({ seat, name, player: `p${seat}`, stack: 5000 })),
    actions: [
      { street: 'preflop', seat: 0, type: 'small_blind', amount: 5, to: 5, pot: 5 },
      { street: 'preflop', seat: 1, type: 'big_blind', amount: 10, to: 10, pot: 15 },
      { street: 'preflop', seat: 0, type: 'fold', amount: 0, pot: 15 },
    ],
    pots: [{ amount: 15, winners: [{ seat: 1, amount: 15 }] }],
  };
  return [];
}

await withBrowser({ api }, async ({ origin, call, run, wait }) => {
  const inspect = () => run(`(() => {
    const dialog = document.querySelector('dialog[open]');
    const fieldset = dialog.querySelector('.replay-share-layout');
    const field = dialog.querySelector('input[type="url"]');
    const destinations = [field.value, ...Array.from(dialog.querySelectorAll('a'), a => a.href),
      document.querySelector('meta[property="og:image"]').content].map(href => new URL(href));
    const radios = [...fieldset.querySelectorAll('input[type="radio"]')];
    return {
      selected: radios.find(r => r.checked).value,
      layouts: destinations.map(url => url.searchParams.get('layout')),
      paths: destinations.map(url => url.pathname),
      fits: fieldset.scrollWidth <= fieldset.clientWidth + 1 &&
        radios.every(r => r.labels[0].getBoundingClientRect().height >= 40),
    };
  })()`);
  for (const [width, height, lang, incoming] of [[1280, 720, 'en', ''], [280, 600, 'fa', '&layout=portrait']]) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await call('Page.navigate', { url: `${origin}${path}?lang=${lang}${incoming}` });
    await wait(`html[lang="${lang}"] .replay-screen:not(.loading) .seat-plate`);
    await run(`document.querySelector('.rbar [aria-haspopup="dialog"]').click()`);
    await wait('dialog[open] .replay-share-layout');
    const expected = incoming ? 'portrait' : 'landscape';
    const check = async (layout, label) => assert.deepEqual(await inspect(), {
      selected: layout, layouts: [layout, layout, layout, null, layout],
      paths: [path, `${path}.png`, `${path}.svg`, `${path}.json`, `${path}.png`], fits: true,
    }, label);
    await check(expected, `${width}x${height} ${lang}: initial layout`);
    await run(`document.querySelector('.replay-share-layout input:checked').focus()`);
    await call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await call('Input.dispatchKeyEvent', { type: 'keyUp', key: 'ArrowDown', code: 'ArrowDown', windowsVirtualKeyCode: 40 });
    await check(incoming ? 'landscape' : 'portrait', `${width}x${height} ${lang}: keyboard selection`);
    console.log(`PASS ${width}x${height} ${lang}: keyboard layout chooser updates the replay link, exports and social image`);
  }
});
