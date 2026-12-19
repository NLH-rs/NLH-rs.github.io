// Run from the repository root: CHROME=/path/to/chrome node web/tests/table-actions.browser.mjs
// Uses the live source CSS and table screen, with a local fixture for the room API.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const dir = new URL('../', import.meta.url);
const html = (await readFile(new URL('index.html', dir), 'utf8'))
  .replaceAll('/%BASE%', '/source').replace('%MODULEPRELOAD%', '');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };
const tables = new Map();

function view(id, { actor, revision, leaving, seated, live }) {
  const config = { seats: 2, small_blind: 5, big_blind: 10, min_buy_in: 100, max_buy_in: 5000 };
  const seats = [
    seated ? { player: 'hero', stack: 5000, in_hand: live, leaving } : null,
    { player: 'other', stack: 5000, in_hand: live },
  ];
  return {
    id, revision, game: 'g1', asset: 'play', name: 'Play table',
    names: { hero: 'Hero', other: 'A very long opponent name' },
    turn_deadline: live ? Date.now() + 30000 : null,
    table: {
      config, seats, button: 0, you: seated ? 0 : null, hand_live: live,
      hand_number: live ? 1 : 2, turn_started_at: live ? Date.now() - 3000 : null,
      hand: live ? {
        ...config, players: seats.map(seat => ({ occupied: Boolean(seat), stack: 5000, street_bet: 0 })),
        actor, street: 'flop', finished: false, board: [12, 23, 40], pot: 80, current_bet: 0,
        actions: [], legal: { can_check: true, to_call: 0, min_raise_to: 10, max_raise_to: 5000, all_in_to: 5000 },
      } : null,
    },
  };
}

const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (path.startsWith('/v1/')) {
    let data = [];
    const match = /^\/v1\/tables\/([^/]+)(\/leave-after-hand)?$/.exec(path);
    if (match) {
      const [, id, leave] = match;
      const state = tables.get(id);
      if (leave) {
        assert.equal(req.method, 'POST');
        state.revision++;
        state.actor = 1;
        state.leaving = state.live;
        state.seated = state.live;
      }
      data = view(id, state);
    } else if (path.startsWith('/v1/hands/')) {
      data = {
        table: path.split('/').at(-1), hand_number: 123, ended_at: Date.now(), asset: 'play',
        small_blind: 5, big_blind: 10, button: 0, pot: 15, streets: {}, reveal: 'partial',
        seats: ['Hero', 'An unusually long name for testing replay captions'].map((name, seat) =>
          ({ seat, player: `p${seat}`, name, stack: 5000, cards: null })),
        actions: [
          { street: 'preflop', seat: 0, type: 'small_blind', amount: 5, to: 5, pot: 5 },
          { street: 'preflop', seat: 1, type: 'big_blind', amount: 10, to: 10, pot: 15 },
          { street: 'preflop', seat: 0, type: 'fold', amount: 0, pot: 15 },
        ],
        pots: [{ amount: 15, winners: [{ seat: 1, amount: 15 }] }],
      };
    } else if (path === '/v1/room') data = { name: 'Fixture', money_mode: 'play' };
    else if (path === '/v1/assets') data = [{ id: 'play', kind: 'play', symbol: 'PLAY' }];
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(data));
  }
  if (path.startsWith('/table/') || path.startsWith('/hand/')) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(html);
  }
  if (!path.startsWith('/source/')) return res.writeHead(404).end();
  const file = path.slice('/source/'.length);
  try {
    res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
    const data = await readFile(new URL(file, dir));
    res.end(file === 'theme-init.js'
      ? data.toString().replaceAll('%ASSETS%', '/source').replaceAll('%MODE%', 'hosted')
      : data);
  } catch { res.writeHead(404).end(); }
});

const sizes = [
  [500, 200], [1500, 200], [200, 1500], [500, 200, 'fa'], [200, 1500, 'it'],
  [280, 480], [320, 240], [375, 667], [400, 176], [414, 896], [1024, 768],
  [240, 320], [300, 300], [360, 320], [480, 360], [1280, 720],
  [320, 568], [320, 480], [320, 480, 'it'], [390, 844], [390, 844, 'fa'], [568, 320], [640, 240], [720, 160],
  [720, 184], [844, 390], [844, 400], [768, 1024], [1000, 640], [1440, 900],
];
await mkdir('.agent-logs', { recursive: true });
const profile = await mkdtemp(resolve('.agent-logs/table-actions-'));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ['--headless', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
const chromeExit = once(chrome, 'exit');
let socket;
try {
  let address = '';
  for await (const output of chrome.stderr) {
    address += output;
    if (address.includes('DevTools listening on ws://')) break;
  }
  const base = address.match(/ws:\/\/[^/]+/)?.[0].replace('ws:', 'http:');
  assert.ok(base, address);
  const targets = await (await fetch(`${base}/json/list`)).json();
  socket = new WebSocket(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    const done = pending.get(msg.id);
    if (done) { pending.delete(msg.id); done(msg); }
  });
  const call = async (method, params = {}) => {
    const id = ++sequence;
    const msg = await new Promise(done => {
      pending.set(id, done);
      socket.send(JSON.stringify({ id, method, params }));
    });
    if (msg.error) throw new Error(JSON.stringify(msg.error));
    return msg.result;
  };
  const run = async expression => {
    const result = await call('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception.description);
    return result.result?.value;
  };
  const wait = async selector => {
    for (let i = 0; i < 80; i++) {
      if (await run(`!!document.querySelector(${JSON.stringify(selector)})`)) return;
      await delay(50);
    }
    throw new Error(`Missing ${selector}: ${await run('document.body?.innerText')}`);
  };
  const geometry = `(() => {
    const box = el => {
      const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
      return { left, top, right, bottom, width, height };
    };
    return {
      stage: box(document.querySelector('.stage')),
      dock: box(document.querySelector('.actions')),
      controls: [...document.querySelectorAll('.act-head :is(button, .act-leaving), .act-body :is(button, input, a.btn)')]
        .filter(el => el.getClientRects().length).map(el => ({
          name: el.textContent.trim() || el.ariaLabel, body: Boolean(el.closest('.act-body')),
          decision: Boolean(el.closest('.act-row')), ...box(el),
        })),
      shortColumns: [...document.querySelectorAll('.actions.turn .act-row > :is(.act-fold, .act-call)')].map(el => box(el).width),
    };
  })()`;
  const contains = (outer, inner) => inner.left >= outer.left - .5 && inner.top >= outer.top - .5
    && inner.right <= outer.right + .5 && inner.bottom <= outer.bottom + .5;
  // Exercise the real shared renderer at the measured size, including the
  // worst case that a two-player mock API cannot reproduce: every camera,
  // wager, status, pair of exposed cards and the full board simultaneously.
  const crowded = async (live, viewport) => {
    const failures = await run(`(async () => {
      const { createStage, betChips, dealerButton, chipStack, payoutChips } = await import('/source/js/ui/stage.js');
      const { playerSeat } = await import('/source/js/ui/seat.js');
      const { card } = await import('/source/js/poker/cards.js');
      const videos = Array.from({ length: 9 }, () => {
        const el = document.createElement('video');
        el.className = 'seat-video-el';
        return el;
      });
      let cameras = false;
      const stage = createStage({ corners: ${live ? 52 : 0}, scene: () => {
        const pot = document.createElement('span');
        pot.className = 'pot';
        pot.append(chipStack(42000), '42,000');
        return {
          count: 9, hero: true, board: [3, 8, 12, 14, 19].map(c => card(c)), pot,
          seat: (k, spot) => playerSeat({ spot, id: 'p' + k, name: 'Player ' + k, label: 'Player ' + k,
            live: ${live}, stack: '12.4K', cards: [8, 25], showdown: true, tag: 'raise', winner: k === 2 && 'now',
            video: cameras ? videos[k] : null, voice: cameras ? 'mic' : null }),
          chips: (k, spot) => [k === 2 ? payoutChips(spot, { total: 1500 }, String) : betChips(spot, '1,000', 1000), k === 3 ? dealerButton(spot) : null],
        };
      } });
      const original = document.querySelector('.stage');
      original.replaceWith(stage.el);
      const errors = [];
      const all = selector => [...stage.el.querySelectorAll(selector)];
      const rect = el => el.getBoundingClientRect();
      const overlap = (a, b) => a.left < b.right - .6 && b.left < a.right - .6 && a.top < b.bottom - .6 && b.top < a.bottom - .6;
      function inspect() {
        stage.paint();
        const boxes = all('.seat, .board, .pot, .bet, .dealer');
        if (boxes.length !== 21) errors.push('missing table elements');
        if (all('.bet-won')[0]?.textContent !== '+1500' || all('.seat-result, .rs-hand').length) errors.push('misplaced payout');
        if (all('.winner .seat-stack')[0]?.textContent !== '12.4K' || all('.winner .seat-name')[0]?.textContent !== 'Player 2') errors.push('lost player identity');
        for (const [i, a] of boxes.entries()) {
          for (const b of boxes.slice(i + 1)) if (overlap(rect(a), rect(b))) errors.push(a.className + ' vs ' + b.className);
        }
        for (const seat of all('.seat')) {
          const parts = [...seat.querySelectorAll('.seat-plate, .seat-cards, .seat-tag')];
          for (const [i, a] of parts.entries()) {
            for (const b of parts.slice(i + 1)) if (overlap(rect(a), rect(b))) errors.push(a.className + ' vs ' + b.className);
          }
          const tag = seat.querySelector('.seat-tag');
          if (tag.scrollWidth > tag.clientWidth + 1) errors.push('clipped action: ' + tag.clientWidth);
          const stack = seat.querySelector('.seat-stack');
          if (stack.scrollWidth > stack.clientWidth + 1) errors.push('clipped stack: ' + stack.clientWidth);
        }
        return boxes.map(el => rect(el).toJSON());
      }
      const before = inspect();
      if (${live}) {
        cameras = true;
        if (JSON.stringify(before) !== JSON.stringify(inspect())) errors.push('camera layout shift');
        const tiles = all('.seat');
        stage.paint();
        if (all('video').length !== 9 || all('.seat').some((el, i) => el !== tiles[i])) errors.push('camera remounted');
      }
      stage.destroy();
      stage.el.replaceWith(original);
      return errors;
    })()`);
    assert.deepEqual(failures, [], viewport);
  };
  for (const [width, height, language = 'en'] of sizes) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const viewport = `${width}x${height} (${language})`;
    const check = async phase => {
      const data = await run(geometry);
      const at = `${viewport} ${phase}`;
      assert.ok(contains({ left: 0, top: 0, right: width, bottom: height }, data.dock), `${at}: dock is in viewport ${JSON.stringify(data.dock)}`);
      assert.ok(data.stage.width > 0 && data.stage.height > 0, `${at}: stage has room`);
      if (height === 200) assert.deepEqual([data.stage.width, data.stage.height], [width - 150, height], at);
      if (width === 200) assert.ok(data.stage.width === width && data.stage.height >= height - 270, at);
      assert.ok(data.controls.length > 0, `${at}: controls are rendered`);
      for (const control of data.controls) {
        assert.ok(contains(data.dock, control), `${at}: ${JSON.stringify(control)} escapes ${JSON.stringify(data.dock)}`);
        assert.ok(control.width > 0 && control.height > 0, `${at}: ${control.name} is visible`);
        if (control.body) assert.ok(data.dock.bottom - control.bottom >= 7, `${at}: ${control.name} needs bottom clearance`);
        if (control.decision) assert.ok(control.height >= 44, `${at}: ${control.name} needs a 44px target`);
      }
      for (const [i, a] of data.controls.entries()) {
        for (const b of data.controls.slice(i + 1)) {
          assert.ok(a.right <= b.left + .5 || b.right <= a.left + .5 || a.bottom <= b.top + .5 || b.bottom <= a.top + .5,
            `${at}: ${a.name} and ${b.name} overlap`);
        }
      }
      if (width >= 560 && height >= 180 && height <= 390 && data.shortColumns.length === 2) {
        assert.ok(Math.abs(data.shortColumns[0] - data.shortColumns[1]) <= .5, `${at}: short landscape uses equal decision columns`);
      }
      return { stage: data.stage, dock: data.dock };
    };
    const open = async (live, leaving = false) => {
      const id = `00000000-0000-4000-8000-${String(width * 10000 + height * 10 + Number(live) + Number(leaving)).padStart(12, '0')}`;
      tables.set(id, { actor: 0, revision: 1, leaving, seated: true, live });
      const url = `http://127.0.0.1:${server.address().port}/table/${id}?lang=${language}`;
      await call('Page.navigate', { url });
      for (let i = 0; i < 80 && await run('location.href') !== url; i++) await delay(50);
      await wait(live ? `.actions.turn ${leaving ? '.act-leaving' : '.act-leave'}` : '.actions:not(.turn) .act-leave');
      await wait(`html[lang="${language}"]`);
      await run('document.fonts.ready.then(() => true)');
    };
    const click = selector => run(`document.querySelector(${JSON.stringify(selector)}).click()`);
    await open(true);
    const before = await check('turn');
    assert.ok(await run(`document.querySelector('.act-exit').getBoundingClientRect().left <= document.querySelector('.act-info').getBoundingClientRect().left`),
      `${viewport}: Leave is in the left corner`);
    await crowded(true, viewport);
    if (width <= 600) {
      const portraits = await run(`Array.from(document.querySelectorAll('.seat-live .seat-avatar'), avatar => {
        const plate = avatar.closest('.seat-plate');
        const a = avatar.getBoundingClientRect(), b = plate.getBoundingClientRect();
        return {
          hidden: getComputedStyle(plate.querySelector('.seat-name')).display === 'none',
          centered: Math.abs((a.top + a.height / 2) - (b.top + b.height / 2)) <= 1,
          named: Boolean(plate.ariaLabel),
        };
      })`);
      assert.ok(portraits.length > 0 && portraits.every(({ hidden, centered, named }) => hidden && centered && named),
        `${viewport}: compact portraits are centered and seats keep their accessible names`);
    }
    if (width === 320 && height === 568) {
      const ring = await run(`(() => {
        const source = document.querySelector('.seat-timer');
        const { width, height } = source.getBoundingClientRect();
        const svg = source.cloneNode(true);
        Object.assign(svg.style, { width: width + 'px', height: height + 'px' });
        document.body.append(svg);
        const stroke = svg.querySelector('.seat-timer-progress');
        const length = stroke.getTotalLength();
        const start = stroke.getPointAtLength(0);
        const centered = Math.abs(start.x - width / 2) < .1 && start.y < 2;
        const plate = getComputedStyle(source.closest('.seat').querySelector('.seat-plate'));
        const clean = plate.boxShadow === 'none' && plate.borderTopColor === 'rgba(0, 0, 0, 0)';
        const clockwise = stroke.getPointAtLength(length / 8).x > stroke.getPointAtLength(0).x;
        const visible = time => {
          svg.style.setProperty('--left', String(time));
          return [.125, .375, .625, .875].map(at => stroke.isPointInStroke(stroke.getPointAtLength(length * at)));
        };
        const samples = [visible(.75), visible(.25)];
        svg.remove();
        return { centered, clean, clockwise, samples };
      })()`);
      assert.deepEqual(ring, { centered: true, clean: true, clockwise: true, samples: [[false, true, true, true], [false, false, false, true]] });
      await call('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
      assert.equal(await run(`getComputedStyle(document.querySelector('.seat-timer-progress')).strokeDasharray`), 'none');
      await call('Emulation.setEmulatedMedia', { features: [] });
    }
    if (width >= 1000 && height >= 640) {
      await wait('.act-side .ac-range');
    } else {
      await click('.act-caret');
      await wait('.act-tray .ac-range');
      const tray = await run(`(async () => {
        const el = document.querySelector('.act-tray');
        await Promise.all(el.getAnimations().map(animation => animation.finished));
        return el.getBoundingClientRect().toJSON();
      })()`);
      assert.ok(contains({ left: 0, top: 0, right: width, bottom: height }, tray), `${viewport}: tray stays in viewport`);
      assert.deepEqual(await check('open sizing tray'), before);
      await click('.tray-head button');
    }
    await click('.act-leave');
    await wait('.act-leave.armed');
    assert.deepEqual(await check('armed on turn'), before);
    await click('.act-leave');
    await wait('.act-leaving');
    assert.equal(await run('document.querySelectorAll(".pre-btn").length'), 3);
    assert.deepEqual(await check('queued with preactions'), before);
    await click('.pre-btn');
    await wait('.pre-btn[aria-pressed="true"]');
    assert.deepEqual(await check('selected preaction'), before);
    await open(true, true);
    assert.deepEqual(await check('queued on turn'), before);
    await open(false);
    assert.deepEqual(await check('idle'), before);
    assert.ok(await run(`(() => {
      const el = document.querySelector('.act-notice');
      return el && el.clientHeight > 0 && el.scrollHeight <= el.clientHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1 && !document.querySelector('.act-topup');
    })()`), `${viewport}: stack limit is visible without opening a dead-end editor`);
    await click('.act-leave');
    assert.deepEqual(await check('armed while idle'), before);
    await click('.act-leave');
    await wait('.actions .act-row .btn-primary');
    assert.deepEqual(await check('after immediate cash-out'), before);
    const handUrl = (await run('location.href')).replace('/table/', '/hand/');
    await call('Page.navigate', { url: handUrl });
    await wait('.replay-screen:not(.loading) .rlog-item.current');
    const replayGeometry = `(() => {
      const box = el => el.getBoundingClientRect().toJSON();
      return {
        stage: box(document.querySelector('.stage')),
        dock: box(document.querySelector('.rcontrols')),
        bar: box(document.querySelector('.rbar')),
        keys: [...document.querySelectorAll('.rbar .icon-btn, .rcontrols :is(input, button)')]
          .filter(el => el.getClientRects().length).map(el => ({
            name: el.ariaLabel, header: !!el.closest('.rbar'), ...box(el),
          })),
      };
    })()`;
    const replayCheck = async () => {
      const { stage, dock, bar, keys } = await run(replayGeometry);
      if (height === 200) assert.deepEqual([stage.width, stage.height], [width - 160, height], viewport);
      if (width === 200) assert.ok(stage.width === width && stage.height >= height - 260, viewport);
      for (const box of [stage, dock, bar]) {
        assert.ok(contains({ left: 0, top: 0, right: width, bottom: height }, box), `${viewport}: replay ${JSON.stringify(box)}`);
      }
      assert.ok(keys.length >= 8, `${viewport}: replay transport present`);
      for (const [i, key] of keys.entries()) {
        assert.ok(key.name && key.width >= 28 && key.height >= 28 && contains(key.header ? bar : dock, key),
          `${viewport}: replay ${JSON.stringify(key)} outside ${JSON.stringify(key.header ? bar : dock)}`);
        for (const other of keys.slice(i + 1)) {
          assert.ok(key.right <= other.left + .5 || other.right <= key.left + .5 || key.bottom <= other.top + .5 || other.bottom <= key.top + .5,
            `${viewport}: replay ${key.name} overlaps ${other.name}`);
        }
      }
      return { stage, dock, bar };
    };
    const initial = await replayCheck();
    await crowded(false, viewport);
    const press = key => run(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)} }))`);
    await press(language === 'fa' ? 'ArrowLeft' : 'ArrowRight');
    await wait('.rlog-item[data-step="1"].current [aria-current="step"]');
    await click('.rspeed');
    await click('.rplay');
    await wait('.replay-screen.playing');
    await click('.rplay');
    if (await run(`!!document.querySelector('.rlog-toggle').offsetWidth`)) {
      await click('.rlog-toggle');
      await wait('.rlog-toggle[aria-expanded="true"]');
    }
    await click('.rlog-item[data-step="2"] button');
    await wait('.rlog-item[data-step="2"].current');
    assert.deepEqual(await replayCheck(), initial);
    await press('End');
    await wait('.kind-result.current');
    assert.deepEqual(await replayCheck(), initial);
    console.log(`PASS ${viewport}: fixed live and replay controls, responsive seats`);
  }
} finally {
  socket?.close();
  chrome.kill();
  await chromeExit;
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
