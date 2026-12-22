import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { rowFaults, withBrowser } from './browser-fixture.mjs';

// SCREENSHOTS=dir saves the dialog's states there.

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

// Stands in for the room's image export: held until released, or failing.
let failing = false;
let holding = true;
let held = [];
const release = () => { holding = false; for (const send of held.splice(0)) send(); };
function exported(req, res) {
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.endsWith('.png')) return false;
  held.push(() => {
    if (failing) return res.writeHead(503).end();
    const [w, h] = url.searchParams.get('layout') === 'portrait' ? [720, 1280] : [1200, 630];
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#0a5c43"/><circle cx="50%" cy="50%" r="200" fill="#fff"/></svg>`);
  });
  if (!holding) release();
  return true;
}

await withBrowser({ api, exported }, async ({ origin, call, run, wait }) => {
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

    // Everything under the preview stays put while it loads, changes shape or fails, and on copy.
    const boxes = () => run(`JSON.stringify([...document.querySelectorAll('dialog[open], dialog[open] :is(.share-stage, .share-link, .copy, .share-actions, .replay-share-layout)')]
      .map(el => { const { x, y, width, height } = el.getBoundingClientRect(); return [el.tagName, x, y, width, height].join(' '); }))`);
    const shot = async (name) => {
      if (!process.env.SCREENSHOTS) return;
      await mkdir(process.env.SCREENSHOTS, { recursive: true });
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      await writeFile(`${process.env.SCREENSHOTS}/${width}-${lang}-${name}.png`, data, 'base64');
    };
    await run(`Promise.all(document.querySelector('dialog[open]').getAnimations().map(a => a.finished)).then(() => {})`);
    await wait('dialog[open] .share-frame[data-state="loading"] .share-bone');
    const before = await boxes();
    await shot('loading');
    release();
    await wait('dialog[open] .share-frame[data-state="ready"]');
    assert.equal(await boxes(), before, 'loading the preview moves nothing');
    await run(`new Promise(done => setTimeout(done, 300))`);
    await shot('ready');
    assert.ok(await run(`(() => {
      const dialog = document.querySelector('dialog[open]');
      const image = dialog.querySelector('.share-frame img').getBoundingClientRect();
      const stage = dialog.querySelector('.share-stage').getBoundingClientRect();
      const body = dialog.querySelector('.modal-body');
      return image.width > 40 && image.height <= stage.height + 1 && image.width <= stage.width + 1
        && Math.abs(image.width / image.height - ${incoming ? '1200 / 630' : '720 / 1280'}) < .05
        && body.scrollWidth <= body.clientWidth;
    })()`), 'the whole image fits its stage');

    await run(`Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => { if (window.blocked) throw new Error('denied'); } } });
      document.querySelector('dialog[open] .copy').click()`);
    await wait('dialog[open] .copy.done');
    assert.equal(await boxes(), before, 'copying moves nothing');
    await shot('copied');
    await run(`window.blocked = true; document.querySelector('dialog[open] .copy').click()`);
    await wait('.tip:popover-open');
    await run(`new Promise(done => setTimeout(done, 200))`);
    assert.deepEqual(await run(`(() => {
      const field = document.querySelector('dialog[open] input[type="url"]');
      return [document.activeElement === field, field.selectionEnd - field.selectionStart === field.value.length, document.querySelector('.tip').matches(':popover-open')];
    })()`), [true, true, true], 'a blocked copy selects the link and says why');
    assert.equal(await boxes(), before, 'a blocked copy moves nothing');
    await shot('blocked');

    // Nothing in the dialog may cover its neighbour, however short the window gets.
    for (const short of [height, 560, 420]) {
      await call('Emulation.setDeviceMetricsOverride', { width, height: short, deviceScaleFactor: 1, mobile: false });
      assert.deepEqual(await run(`(() => {
        const body = document.querySelector('dialog[open] .modal-body');
        const rows = [...body.children].map(el => [el.className, el.getBoundingClientRect(), el]);
        return rows.flatMap(([name, box, el], i) => {
          const inside = el.firstElementChild.getBoundingClientRect();
          const covers = rows[i + 1] && Math.max(box.bottom, inside.bottom) > rows[i + 1][1].top + .5;
          return covers || inside.top < box.top - .5 ? [name] : [];
        });
      })()`), [], `rows of the share dialog stay apart at ${width}x${short}`);
      assert.deepEqual(await run(rowFaults), [], `controls share one height at ${width}x${short}`);
    }
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

    const swap = () => run(`document.querySelector('.replay-share-layout input:not(:checked)').click()`);
    await swap();
    await wait('dialog[open] .share-frame[data-state="ready"]');
    await swap();
    assert.equal(await run(`document.querySelector('.share-frame').dataset.state`), 'ready', 'a loaded shape returns at once');
    assert.equal(await boxes(), before, 'changing shape moves nothing');
    await shot('switched');

    // Another step has another image: this one fails, then recovers.
    failing = true;
    await run(`document.querySelector('dialog[open] .modal-close').click()`);
    for (let i = 0; i < 40 && await run(`!!document.querySelector('dialog[open]')`); i++) await run(`new Promise(done => setTimeout(done, 25))`);
    await run(`document.querySelector('[aria-keyshortcuts="${lang === 'fa' ? 'ArrowLeft' : 'ArrowRight'}"]').click(); document.querySelector('.rbar [aria-haspopup="dialog"]').click()`);
    await wait('dialog[open] .share-frame[data-state="failed"] button');
    assert.equal(await boxes(), before, 'a failed preview moves nothing');
    await shot('failed');
    failing = false;
    await run(`document.querySelector('.share-frame button').click()`);
    await wait('dialog[open] .share-frame[data-state="ready"]');
    assert.equal(await boxes(), before, 'a recovered preview moves nothing');
    await shot('recovered');
    holding = true;
    console.log(`PASS ${width}x${height} ${lang}: keyboard layout chooser updates the replay link, exports and social image`);
  }
});
