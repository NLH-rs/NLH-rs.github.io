// One room, two opposite looks, under the security policy of the native apps:
// the data of `GET /v1/room` alone must restyle the client of any platform.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withBrowser } from './browser-fixture.mjs';

const { app } = JSON.parse(await readFile(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8v8H0z"/></svg>';

const looks = [{
  name: 'Terminal', money_mode: 'play',
  art: { pattern: '/art.svg' },
  fonts: [{ family: 'Room Mono', src: '/room.woff2', weight: '400' }],
  layout: { home: 'cash', sections: ['cash', 'benchmarks'], navigation: 'side', hero: 'plain', catalog: 'list', table: 'octagon' },
  theme: {
    default: 'dark', felt: 'room', shadow: 'none', heading_case: 'upper',
    font: ['Room Mono', 'monospace'], font_display: ['Room Mono', 'monospace'], font_mono: [],
    dark: { bg: '#001100', surface: '#002200', text: '#66ff66', accent: '#00ff00', tint_mint: '#33cc33', felt_hi: '#003300', felt_mid: '#002200', felt_lo: '#001100' },
    light: {}, design: { shape: { border: 1, control: 0, surface: 0, pill: 0 }, layout: { control: 36 }, elevation: { surface: 0 } },
  },
}, {
  name: 'Candy', money_mode: 'play',
  layout: { home: 'cash', sections: ['cash', 'tournaments'], navigation: 'top', hero: 'banner', table: 'oval' },
  theme: {
    default: 'light', shadow: 'soft', font: ['Georgia', 'serif'], font_display: [], font_mono: [],
    light: { bg: '#fff0f6', surface: '#ffffff', text: '#4a0d2b', accent: '#ff2e88' }, dark: {},
    design: { shape: { border: 4, control: 24, surface: 40 }, layout: { control: 56 } },
  },
}];

let look;
const cors = (res) => res.setHeader('Access-Control-Allow-Origin', '*');
async function api(path, req, res) {
  cors(res);
  res.setHeader('Access-Control-Allow-Headers', '*');
  if (path === '/v1/room') return look;
  if (path === '/v1/assets') return [{ id: 'chips', symbol: 'CHIPS', kind: 'play' }];
  if (path.startsWith('/v1/benchmarks')) return { players: [], total: 0 };
  return [];
}
const requested = new Set();
async function exported(req, res) {
  if (!['/art.svg', '/room.woff2'].includes(req.url)) return false;
  requested.add(req.url);
  cors(res);
  res.setHeader('Content-Type', req.url.endsWith('.svg') ? 'image/svg+xml' : 'font/woff2');
  res.end(svg);
  return true;
}

await withBrowser({ api, exported, mode: 'path', csp: app.security.csp }, async ({ origin, call, run, wait }) => {
  await call('Page.enable');
  await call('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.blocked = []; document.addEventListener('securitypolicyviolation', (e) => blocked.push(e.violatedDirective + ' ' + e.blockedURI));`,
  });
  // The room lives on another origin, as it does for every native app.
  const server = origin.replace('127.0.0.1', 'localhost');
  const seen = [];
  for (look of looks) {
    await call('Page.navigate', { url: `${origin}/?server=${encodeURIComponent(server)}&lang=en` });
    await wait('html:not([data-look="pending"]) .screen .poster h1');
    await run('document.fonts.ready.then(() => new Promise((done) => setTimeout(done, 300)))');
    const shown = await run(`(() => {
      const root = document.documentElement, body = getComputedStyle(document.body), token = (name) => getComputedStyle(root).getPropertyValue(name).trim();
      return { theme: root.dataset.theme, nav: root.dataset.roomNavigation, shadow: root.dataset.roomShadow, bg: token('--bg'), text: body.color, font: body.fontFamily,
        accent: token('--accent-src'), radius: token('--r-surface'), border: token('--edge'), control: token('--h'), mint: token('--tint-mint'),
        title: document.title, blocked };
    })()`);
    assert.deepEqual(shown.blocked, [], look.name);
    assert.ok(shown.title.includes(look.name), shown.title);
    const { default: theme, design, font } = look.theme;
    const colors = look.theme[theme];
    assert.equal(shown.theme, theme);
    assert.equal(shown.nav, look.layout.navigation);
    assert.equal(shown.shadow, look.theme.shadow);
    assert.equal(shown.bg, colors.bg);
    assert.equal(shown.accent, colors.accent);
    assert.equal(shown.text, `rgb(${colors.text.match(/[0-9a-f]{2}/g).map((part) => parseInt(part, 16)).join(', ')})`);
    assert.ok(shown.font.replaceAll('"', '').startsWith(font[0]), shown.font);
    assert.deepEqual([shown.radius, shown.border, shown.control], [`${design.shape.surface}px`, `${design.shape.border}px`, `${design.layout.control}px`]);
    seen.push(shown.mint);
  }
  assert.deepEqual([...requested].sort(), ['/art.svg', '/room.woff2']);
  assert.equal(seen[0], '#33cc33');
  assert.notEqual(seen[1], seen[0], 'the next look keeps nothing of the last');
  console.log('PASS room theme: two opposite looks from another origin under the native security policy');
});
