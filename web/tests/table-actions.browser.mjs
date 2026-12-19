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
    } else if (path === '/v1/room') data = { name: 'Fixture', money_mode: 'play' };
    else if (path === '/v1/assets') data = [{ id: 'play', kind: 'play', symbol: 'PLAY' }];
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(data));
  }
  if (path.startsWith('/table/')) {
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
  for (const [width, height, language = 'en'] of sizes) {
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const viewport = `${width}x${height} (${language})`;
    const check = async phase => {
      const data = await run(geometry);
      const at = `${viewport} ${phase}`;
      assert.ok(contains({ left: 0, top: 0, right: width, bottom: height }, data.dock), `${at}: dock is in viewport ${JSON.stringify(data.dock)}`);
      assert.ok(data.stage.width > 0 && data.stage.height > 0, `${at}: stage has room`);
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
        const clockwise = stroke.getPointAtLength(length / 8).x > stroke.getPointAtLength(0).x;
        const visible = time => {
          svg.style.setProperty('--left', String(time));
          return [.125, .375, .625, .875].map(at => stroke.isPointInStroke(stroke.getPointAtLength(length * at)));
        };
        const samples = [visible(.75), visible(.25)];
        svg.remove();
        return { clockwise, samples };
      })()`);
      assert.deepEqual(ring, { clockwise: true, samples: [[false, true, true, true], [false, false, false, true]] });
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
    await click('.act-leave');
    assert.deepEqual(await check('armed while idle'), before);
    await click('.act-leave');
    await wait('.actions .act-row .btn-primary');
    assert.deepEqual(await check('after immediate cash-out'), before);
    console.log(`PASS ${viewport}: action containment, fixed stage, and responsive seat checks`);
  }
} finally {
  socket?.close();
  chrome.kill();
  await chromeExit;
  server.closeAllConnections();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
