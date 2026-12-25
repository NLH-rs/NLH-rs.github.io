// Source client + local API fixtures in a disposable headless Chrome profile.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';

const dir = new URL('../', import.meta.url);
const html = (await readFile(new URL('index.html', dir), 'utf8'))
  .replaceAll('/%BASE%', '/source').replace('%MODULEPRELOAD%', '');
const types = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

function clientServer(api, mode, exported, csp) {
  return createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    if (path.startsWith('/v1/')) {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify(await api(path, req, res)));
    }
    if (!path.startsWith('/source/')) {
      if (await exported?.(req, res)) return;
      if (!req.headers.accept?.includes('text/html')) return res.writeHead(404).end();
      res.setHeader('Content-Type', 'text/html');
      if (csp) res.setHeader('Content-Security-Policy', csp);
      return res.end(html);
    }
    const file = path.slice('/source/'.length);
    if (!file || file.startsWith('/')) return res.writeHead(404).end();
    try {
      res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
      const data = await readFile(new URL(file, dir));
      if (file === 'theme-init.js') return res.end(data.toString().replaceAll('%ASSETS%', '/source').replaceAll('%MODE%', mode).replaceAll('%LOCKED%', 'false').replaceAll('%LOOK%', 'club'));
      if (file === 'config.js') return res.end(data.toString().replace("'hosted'", `'${mode}'`));
      res.end(data);
    } catch { res.writeHead(404).end(); }
  });
}

async function controls(socket) {
  await once(socket, 'open');
  const pending = new Map();
  let sequence = 0;
  socket.addEventListener('close', event => {
    for (const done of pending.values()) done({ error: `Browser connection closed (${event.code} ${event.reason})` });
    pending.clear();
  });
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    const done = pending.get(msg.id);
    if (done) { pending.delete(msg.id); done(msg); }
  });
  const call = async (method, params = {}) => {
    if (socket.readyState !== WebSocket.OPEN) throw new Error(`Browser disconnected before ${method}`);
    const id = ++sequence;
    const msg = await new Promise(done => {
      const timeout = setTimeout(() => done({ error: `Timed out waiting for ${method}` }), 30_000);
      pending.set(id, response => { clearTimeout(timeout); done(response); });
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
  return { call, run, wait };
}

/** Page code: neighbouring controls on one line that differ in height or middle (README, "Visual system"). */
export const rowFaults = `(() => {
  const control = 'button:not(.info-tip), a.btn, input:not([type="radio"], [type="checkbox"], [type="range"]), select, .chip, .tab, .utilities';
  const faults = [];
  for (const el of document.querySelectorAll(control)) {
    const next = el.nextElementSibling;
    if (!next?.matches(control) || !el.checkVisibility({ visibilityProperty: true }) || !next.checkVisibility({ visibilityProperty: true })) continue;
    if ([el, next].some(node => !/static|relative/.test(getComputedStyle(node).position))) continue;
    const a = el.getBoundingClientRect(), b = next.getBoundingClientRect();
    if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) < Math.min(a.height, b.height) / 2) continue;
    if (Math.abs(a.height - b.height) > 1 || Math.abs(a.top + a.height / 2 - b.top - b.height / 2) > 1) {
      faults.push(['row', el.className, a.height, next.className, b.height].join(' '));
    }
  }
  return faults;
})()`;

export async function withBrowser({ api, mode = 'hosted', exported, csp }, check) {
  const server = clientServer(api, mode, exported, csp);
  const profile = await mkdtemp(join(tmpdir(), 'nlh-browser-'));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    // Without the last three a fresh profile starts Chrome's updater, which can end the headless process mid-test.
    ['--headless', '--mute-audio', '--disable-gpu', '--no-first-run', '--disable-background-networking', '--disable-component-update', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'],
    { stdio: ['ignore', 'ignore', 'pipe'] });
  const chromeExit = once(chrome, 'exit');
  let socket;
  let diagnostics = '';
  try {
    let address = '';
    // Keep draining the pipe after discovery. Closing Chrome's stderr while
    // the process is still running can terminate it on a later log write.
    for await (const output of chrome.stderr.iterator({ destroyOnReturn: false })) {
      address += output;
      if (address.includes('DevTools listening on ws://')) break;
    }
    chrome.stderr.on('data', output => { diagnostics = (diagnostics + output).slice(-1500); });
    const base = address.match(/ws:\/\/[^/]+/)?.[0].replace('ws:', 'http:');
    assert.ok(base, address);
    const targets = await (await fetch(`${base}/json/list`)).json();
    socket = new WebSocket(targets.find(({ type }) => type === 'page').webSocketDebuggerUrl);
    await check({ ...await controls(socket), origin: `http://127.0.0.1:${server.address().port}` });
  } catch (error) {
    if (diagnostics) console.error(diagnostics);
    if (chrome.exitCode !== null || chrome.signalCode) {
      throw new Error(`Chrome exited: ${chrome.signalCode ?? chrome.exitCode}`, { cause: error });
    }
    throw error;
  } finally {
    socket?.close();
    chrome.kill();
    await chromeExit;
    server.closeAllConnections();
    server.close();
    // Chrome's helpers may finish writing profile state just after its exit.
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}
