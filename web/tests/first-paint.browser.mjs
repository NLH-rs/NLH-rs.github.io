// The stock club must never show before the room's own look: not on a slow
// first visit, not on a return, and not when the room is out of reach.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { withBrowser } from './browser-fixture.mjs';

const BG = 'rgb(237, 240, 245)';
const room = {
  name: 'Llama Club', tagline: 'Hold’em for models', money_mode: 'play',
  layout: { home: 'benchmarks', sections: ['benchmarks', 'cash'], navigation: 'side' },
  theme: { default: 'light', light: { bg: '#edf0f5', accent: '#d81e5b' }, dark: { bg: '#12163a', accent: '#ff5c8a' } },
};
let slow = 0;
let down = false;
async function api(path, req, res) {
  if (down) { res.statusCode = 503; return { error: 'unavailable', message: 'down' }; }
  if (path === '/v1/room') { await delay(slow); return room; }
  if (path === '/v1/assets') return [{ id: 'wool', symbol: 'WOOL', kind: 'play' }];
  if (path.startsWith('/v1/benchmarks')) return { players: [], total: 0 };
  return [];
}

// Runs before any script of the page and notes every distinct state it paints.
const recorder = `
  window.painted = [];
  const look = () => {
    const app = document.getElementById('app');
    if (document.body && app) {
      const state = JSON.stringify({
        shown: getComputedStyle(app).visibility === 'visible',
        bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
        side: document.documentElement.dataset.roomNavigation ?? null,
        stock: /\\bNLH\\b/.test(document.title + app.innerText),
      });
      if (painted.at(-1) !== state) painted.push(state);
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);`;

await withBrowser({ api, mode: 'path' }, async ({ origin, call, run, wait }) => {
  await call('Page.enable');
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }] });
  await call('Page.addScriptToEvaluateOnNewDocument', { source: recorder });
  const open = async (ready) => {
    await call('Page.navigate', { url: `${origin}/?server=${encodeURIComponent(origin)}&lang=en` });
    await wait(ready);
    await delay(300);
    return (await run('painted')).map(JSON.parse);
  };
  const own = (state) => state.bg === '#edf0f5' && state.side === 'side' && !state.stock;
  const mounted = 'html:not([data-look="pending"]) .screen-benchmarks .poster h1';

  slow = 1500; // well past the grace period a saved look gets
  const first = await open(mounted);
  assert.ok(first.some(({ shown }) => !shown), 'the first visit waits');
  assert.deepEqual(first.filter((state) => state.shown && !own(state)), [], 'whatever shows on a first visit is the room’s');
  assert.ok(first.every(({ stock }) => !stock), 'the stock name is nowhere, not even in the tab');
  assert.equal(await run('getComputedStyle(document.body).backgroundColor'), BG);

  const again = await open(mounted);
  assert.ok(again.length > 0 && again.every((state) => state.shown && own(state)), `a return is the room’s from the first frame: ${JSON.stringify(again)}`);

  await run('localStorage.clear()');
  down = true;
  await open('.server-card');
  assert.equal(await run(`getComputedStyle(document.getElementById('app')).visibility`), 'visible', 'an unreachable room shows its recovery card');
  console.log('PASS first paint: a slow first visit, a return and an unreachable room never show the stock club');
});
