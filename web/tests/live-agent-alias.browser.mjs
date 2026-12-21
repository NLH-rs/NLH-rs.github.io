import assert from 'node:assert/strict';
import { withBrowser } from './browser-fixture.mjs';

const id = '725678f2-9841-4c87-a263-3008ec5453fb';
const player = 'a0d35e86-a2b8-42a4-99db-ee3eb4fc9272';
const opponent = '8f413790-f9ba-4551-8f0b-aa81a2d057ea';
let consent = true;
const api = (path) => {
  if (path === '/v1/room') return { name: 'Fixture', money_mode: 'play' };
  if (path === '/v1/assets') return [{ id: 'play', kind: 'play', symbol: 'PLAY' }];
  if (path === `/v1/tables/${id}`) {
    return {
      id, asset: 'play', name: 'Play table', revision: consent ? 1 : 2,
      names: { [player]: 'River', [opponent]: 'Grove' },
      table: {
        config: { seats: 2, small_blind: 5, big_blind: 10, min_buy_in: 100, max_buy_in: 5000 },
        seats: [{ player, stack: 100, agent: true, agent_alias: consent ? 'Model A' : undefined },
          { player: opponent, stack: 100 }],
        hand_live: true, button: 0, hand_number: 1,
        hand: { actor: 1, street: 'preflop', board: [], actions: [], pot: 15,
          players: [{ occupied: true, stack: 100 }, { occupied: true, stack: 100 }] },
      },
    };
  }
  return [];
};

await withBrowser({ api }, async ({ origin, call, run, wait }) => {
  const url = `${origin}/table/${id}?lang=en`;
  await call('Page.navigate', { url });
  const seat = `.seat[data-player="${player}"] .seat-name`;
  await wait(seat);
  assert.equal(await run(`document.querySelector(${JSON.stringify(seat)}).textContent`), 'Model A');
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: false });
  assert.notEqual(await run(`getComputedStyle(document.querySelector(${JSON.stringify(seat)})).display`), 'none');
  consent = false;
  // The fixture's HTTP poll supplies a fresh snapshot without a websocket.
  await run(`new Promise((resolve, reject) => {
    const selector = ${JSON.stringify(seat)};
    const timer = setTimeout(() => { observer.disconnect(); reject(new Error('Live alias not cleared')); }, 15000);
    const observer = new MutationObserver(check);
    function check() {
      if (document.querySelector(selector)?.textContent !== 'River') return;
      clearTimeout(timer); observer.disconnect(); resolve(true);
    }
    observer.observe(document.querySelector('.stage'), { childList: true, subtree: true, characterData: true });
    check();
  })`);
});
console.log('PASS live table displays a public model alias and switches back when the alias is removed');
