// The signed-in profile: full-width tabs, one Keys dialog and a compact hand history, in every language.
import assert from 'node:assert/strict';
import { LOCALES } from '../js/core/locales.js';
import { rowFaults, withBrowser } from './browser-fixture.mjs';

const player = '7c877136-29f5-43ab-9c5c-0b12c4f38ed9';
const now = Date.now();
const key = { created_at: now, last_used_at: null, app: null, benchmark_label: null, benchmark_profile: false, default: false };
const keys = [
  { ...key, id: 'default', name: 'Default', default: true, last_used_at: now },
  { ...key, id: 'laptop', name: 'Laptop', benchmark_label: 'model-high' },
  { ...key, id: 'app', name: 'Desktop', app: { name: 'MCP client' } },
];
const hands = Array.from({ length: 6 }, (_, i) => ({
  id: `b0000000-0000-0000-0000-00000000000${i}`, asset: 'play', small_blind: 50, big_blind: 100, ended_at: now - i * 9e7,
  hand_number: 1284 - i, tournament: i === 3 ? 'cup' : null, table_number: 0, board: [0, 14, 28, 33, 51].slice(0, i % 2 ? 0 : 5),
  pot: 12400, players: [{ player }], winners: i % 2 ? [] : [{ player, amount: 12400 }],
}));

function api(path, req) {
  if (path === '/v1/room') return { name: 'River Club', money_mode: 'both', play_money_default: true };
  if (path === '/v1/assets') return [{ id: 'play', symbol: 'PLAY', kind: 'play' }];
  if (path === '/v1/me/agent-keys/default') return { id: 'default', token: `nlh_agent_${'k'.repeat(43)}` };
  if (path === '/v1/me/agent-keys') return req.method === 'POST' ? { id: 'new', name: 'agent', token: `nlh_agent_${'n'.repeat(43)}` } : { keys, max: 5 };
  if (path === '/v1/hands') return { hands, next: null };
  return [];
}

const overflow = `(() => {
  const errors = ${rowFaults};
  for (const el of document.querySelectorAll('#screen, .workspace, .audience, .modal-body, .agent-keys, .hand-list')) {
    if (el.scrollWidth > el.clientWidth + 1) errors.push([el.className || el.id, el.scrollWidth, el.clientWidth].join(' '));
  }
  return errors;
})()`;

await withBrowser({ api }, async ({ origin, call, run, wait }) => {
  const click = selector => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const closed = () => run(`new Promise(done => { const poll = () => document.querySelector('dialog.modal') ? setTimeout(poll, 10) : done(true); poll(); })`);
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await call('Page.navigate', { url: `${origin}/profile?lang=en` });
  await wait('.page.profile');
  await run(`import('/source/js/core/session.js').then(({ session }) => session.adopt({ token: 'nlh_test', id: ${JSON.stringify(player)}, name: 'River' }))`);
  for (const { code, dir } of LOCALES) {
    await run(`import('/source/js/core/i18n.js').then(i => i.setLocale(${JSON.stringify(code)}))`);
    await wait(`html[lang="${code}"][dir="${dir}"] .workspace .agent-client`);
    for (const [width, height] of [[320, 640], [390, 844], [1100, 800]]) {
      const context = `${code} ${width}px`;
      await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      assert.deepEqual(await run(`(() => {
        const card = document.querySelector('.workspace'), tabs = card.querySelector('.audience');
        const style = getComputedStyle(card);
        return { fills: Math.abs(tabs.offsetWidth - (card.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))) <= 1,
          folds: card.querySelectorAll('details, .agent-keys').length, faults: ${overflow} };
      })()`), { fills: true, folds: 0, faults: [] }, context);

      await click('.key-open');
      await wait('.key-modal .agent-keys');
      await run(`document.querySelector('.agent-new').requestSubmit()`);
      await wait('.agent-revealed .key-value');
      await click('.key-modal [aria-controls="edit-key-laptop"]');
      assert.deepEqual(await run(`({ sections: document.querySelectorAll('.key-modal .keys-section').length,
        keys: document.querySelectorAll('.agent-keys > li').length, faults: ${overflow} })`), { sections: 2, keys: 3, faults: [] }, `${context}, keys`);
      await click('.modal-close');
      await closed();

      // A long title may take a second line beside the board.
      await click('.profile-hands-open');
      await wait('.profile-hands-modal a.hand-row');
      assert.deepEqual(await run(`({ rows: document.querySelectorAll('a.hand-row').length,
        compact: [...document.querySelectorAll('a.hand-row')].every(row => row.offsetHeight >= 44 && row.offsetHeight <= 66), faults: ${overflow} })`),
      { rows: hands.length, compact: true, faults: [] }, `${context}, hands`);
      await click('.modal-close');
      await closed();
    }
  }
  console.log(`PASS profile tabs, keys and hand history: ${LOCALES.length} languages, 3 viewport sizes`);
});
