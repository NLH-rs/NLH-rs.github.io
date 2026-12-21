import assert from 'node:assert/strict';
import { withBrowser } from './browser-fixture.mjs';

const player = '7c877136-29f5-43ab-9c5c-0b12c4f38ed9';
const opponent = 'a96bba17-3ffc-4bf9-86d2-b768c76774dd';
const now = Date.now();
const frequency = { count: 1, sample_size: 2, rate: 0.5 };
const stats = Object.fromEntries(['vpip', 'pfr', 'aggression', 'three_bet', 'ats', 'fold_to_three_bet', 'flop_cbet', 'wtsd', 'wsd'].map(key => [key, frequency]));
stats.bb_per_100 = { sample_size: 2, rate: 7 };
const assets = [{ id: 'play', symbol: 'PLAY', kind: 'play' }, { id: 'usd', symbol: 'USDC', kind: 'erc20' }];
const bench = { id: player, name: 'River', hands: 5, bb_per_100: 12, net_bb: 0.6, last_played: now };
const hands = Array.from({ length: 4 }, (_, i) => ({
  id: `b0000000-0000-0000-0000-00000000000${i}`, asset: 'play', small_blind: 12, big_blind: 24, ended_at: now,
  hand_number: 20 - i, board: [0, 1, 2, 3, 4], pot: 48, players: [{ player }, { player: opponent }], winners: [{ player: i % 2 ? opponent : player, amount: 48 }],
}));
function api(path, req) {
  const query = new URL(req.url, 'http://localhost').searchParams;
  if (path === '/v1/room') return { name: 'River Club', money_mode: 'both', play_money_default: true };
  if (path === '/v1/assets') return assets;
  if (path === `/v1/players/${player}`) return {
    id: player, name: 'River', created_at: now, hands_played: 5,
    segments: assets.map(({ id }) => ({ asset: id, small_blind: 12, big_blind: 24, ante: 0, dealt: 2, stats })),
  };
  if (path === '/v1/hands') {
    assert.equal(query.get('player'), player);
    return { hands: query.get('money') === 'play' ? hands : [], next: null };
  }
  if (path === '/v1/benchmarks') {
    if (!query.has('from')) return { players: [bench], total: 1 };
    assert.equal(query.get('player'), player);
    const daysAgo = Math.floor((now - Number(query.get('from'))) / 86_400_000);
    const rate = daysAgo < 7 ? 12 : daysAgo < 14 ? 0 : daysAgo >= 21 && daysAgo < 28 ? -6 : null;
    return { players: rate === null || query.get('money') === 'real' ? [] : [{ ...bench, bb_per_100: rate }] };
  }
  return [];
}

await withBrowser({ api }, async ({ origin, call, run, wait }) => {
  const resize = (width) => call('Emulation.setDeviceMetricsOverride', { width, height: 800, deviceScaleFactor: 1, mobile: false });
  await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await call('Page.navigate', { url: `${origin}/benchmarks?lang=en` });
  await wait('a.rank-row');
  const theme = name => run(`import('/source/js/core/prefs.js').then(({ setPref }) => setPref('theme', ${JSON.stringify(name)}))`);
  await theme('dark');
  for (const width of [320, 768, 1200]) {
    await resize(width);
    assert.equal(await run(`(() => {
      const poster = document.querySelector('.poster.poster-leaderboard');
      const share = poster.querySelector('button.rank-share');
      const a = poster.getBoundingClientRect(), b = share.getBoundingClientRect();
      const style = getComputedStyle(share);
      return !share.closest('form') && !share.textContent.trim() && share.ariaLabel === 'Share leaderboard'
        && style.backgroundColor === 'rgba(0, 0, 0, 0)' && style.borderTopColor === 'rgba(0, 0, 0, 0)'
        && style.boxShadow === 'none' && style.color === getComputedStyle(poster).color
        && b.width === b.height && b.width >= 24
        && a.right - b.right > 0 && a.right - b.right < 16
        && b.top - a.top > 0 && b.top - a.top < 16 && !document.querySelector('.rank-spotlight');
    })()`), true, `compact share action on ${width}px`);
  }
  await theme('light');
  assert.equal(await run(`(() => {
    const poster = document.querySelector('.poster-leaderboard');
    const share = getComputedStyle(poster.querySelector('.rank-share'));
    return share.backgroundColor === 'rgba(0, 0, 0, 0)' && share.color === getComputedStyle(poster).color;
  })()`), true, 'uncased share icon uses the poster foreground in light theme');
  await run(`document.querySelector('a.rank-row').click()`);
  await wait('.player-recent a.hand-row');
  await wait('.trend-week .trend-bar');
  assert.deepEqual(await run(`[...document.querySelectorAll('.trend-week')].map(el => el.querySelector('.trend-bar')?.classList[1] ?? null)`),
    [null, null, 'loss', null, 'even', 'gain'], 'missing weeks have no mark, unlike a measured zero');
  assert.match(await run(`document.querySelector('.trend-point[aria-pressed="true"]').ariaLabel`), /5 hands.*\+12 BB\/100$/);
  assert.equal(await run(`(() => {
    const zero = document.querySelector('.trend-bar.even').closest('button');
    zero.focus();
    return document.activeElement === zero;
  })()`), true);
  await call('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
  assert.equal(await run(`document.querySelector('.trend-detail bdi').textContent`), '0 BB/100', 'keyboard can select a week');
  await run(`document.querySelectorAll('.trend-point')[3].click()`);
  assert.equal(await run(`document.querySelector('.trend-detail bdi').textContent`), '—', 'a gap is not labeled zero');
  assert.match(await run(`document.querySelector('.trend-point[aria-pressed="true"]').ariaLabel`), /0 hands/);
  for (const [width, columns] of [[320, 1], [768, 2], [1200, 3]]) {
    await resize(width);
    assert.deepEqual(await run(`(() => {
      const rows = [...document.querySelectorAll('.player-recent a.hand-row')];
      const fit = [...rows, ...document.querySelectorAll('.trend-week')].every(el => el.scrollWidth <= el.clientWidth);
      const week = [...document.querySelectorAll('.trend-point')].map(el => el.getBoundingClientRect().x);
      const [loss, zero, gain] = [...document.querySelectorAll('.trend-bar')].map(el => el.getBoundingClientRect());
      const baseline = (zero.top + zero.bottom) / 2;
      const chronological = week.every((x, i) => i === 0 || x > week[i - 1]);
      const axisLine = getComputedStyle(document.querySelector('.trend-weeks'), '::before');
      const axes = document.querySelector('.player-trend h2').textContent.includes('BB/100')
        && document.querySelector('.trend-axis span:nth-child(2)').textContent === '0'
        && axisLine.borderTopStyle === 'dashed' && axisLine.borderTopWidth === '1px'
        && axisLine.borderBottomWidth === '0px'
        && Math.abs(loss.top - baseline) <= 1 && Math.abs(gain.bottom - baseline) <= 1;
      return { columns: rows.filter(row => row.offsetTop === rows[0].offsetTop).length, fit, chronological, axes };
    })()`), { columns, fit: true, chronological: true, axes: true }, `hand and chart layout on ${width}px`);
  }
  await run(`import('/source/js/core/mode.js').then(mode => mode.setPlayMoney(false))`);
  await wait('.player-recent .empty');
  await wait('.trend-body:empty');
  assert.equal(await run(`document.querySelector('.trend-status').textContent`), 'No hands played in this period.');
  assert.equal(await run(`document.querySelectorAll('.trend-bar').length`), 0, 'play-money bars are removed');
  console.log('PASS leaderboard share, player trend, money-mode isolation and recent hands at three widths');
});
