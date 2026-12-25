import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import vm from 'node:vm';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const html = readFileSync(join(dist, 'index.html'), 'utf8');
const [, prefix, base] = html.match(/src="(\.\/|\/)(club-[\d.]+)\/app.js"/);
const root = join(dist, base);
const read = name => readFileSync(join(root, name), 'utf8');

test('social previews work without JavaScript and reference a large, local PNG', () => {
  const titles = new Set();
  for (const file of ['index', 'hand', 'table', 'tournament']) {
    const page = readFileSync(join(dist, `${file}.html`), 'utf8');
    assert.doesNotMatch(page, /%[A-Z]+%/);
    const meta = key => page.match(new RegExp(`<meta (?:name|property)="${key}" content="([^"]+)"`))?.[1];
    assert.ok(meta('og:title') && meta('og:description'));
    titles.add(meta('og:title'));
    const image = new URL(meta('og:image'));
    assert.ok(image.pathname.endsWith(`/${base}/art/share.png`));
    assert.equal(meta('twitter:card'), 'summary_large_image');
    assert.equal(meta('twitter:image'), image.href);
    const png = readFileSync(join(root, 'art/share.png'));
    assert.equal(png.toString('ascii', 1, 4), 'PNG');
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
  }
  assert.equal(titles.size, 4);
});

test('favicon includes small, native icons and is also available at the site root', () => {
  const ico = readFileSync(join(dist, 'favicon.ico'));
  assert.deepEqual(ico, readFileSync(join(root, 'favicon.ico')));
  assert.equal(ico.readUInt16LE(2), 1);
  const sizes = Array.from({ length: ico.readUInt16LE(4) }, (_, i) => ico[6 + 16 * i]);
  for (const size of [16, 32, 48, 64]) assert.ok(sizes.includes(size));
});

test('release is self-contained, with versioned entry points and no test tools', () => {
  assert.equal(base, `club-${readFileSync(join(dist, '../VERSION'), 'utf8').trim()}`);
  for (const [, url] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (url.startsWith('#')) continue;
    assert.ok(url.startsWith(`${prefix}${base}/`) && existsSync(join(dist, url.slice(prefix.length))), url);
  }
  for (const path of readdirSync(root, { recursive: true })) {
    assert.doesNotMatch(path, /^(tests|tools|node_modules)\//);
    if (!path.endsWith('.js')) continue;
    for (const [, specifier] of read(path).matchAll(/(?:from |import |new URL\()['"](\.[^'"]+)['"]/g)) {
      assert.ok(existsSync(join(root, dirname(path), specifier)), `${path}: ${specifier}`);
    }
  }
});

test('club-specific translations are shipped in the active language, not as fallback text', async () => {
  const labels = JSON.parse(readFileSync(new URL('club-messages.json', import.meta.url), 'utf8'));
  const locales = readdirSync(join(root, 'locales')).filter(name => name.endsWith('.js'));
  assert.deepEqual(Object.keys(labels).sort(), locales.map(name => name.slice(0, -3)).sort());
  for (const [code, overrides] of Object.entries(labels)) {
    const messages = (await import(join(root, 'locales', `${code}.js`))).default;
    assert.ok(overrides['invite.friend']?.trim(), code);
    for (const [key, value] of Object.entries(overrides)) assert.equal(messages[key], value, `${code}: ${key}`);
    for (const [key, value] of Object.entries(messages)) assert.doesNotMatch(value, /[;；؛]/u, `${code}: ${key}`);
  }
});

test('saved themes, language and direction apply before first paint in all 20 locales', () => {
  const codes = readdirSync(join(root, 'locales')).filter(name => name.endsWith('.js')).map(name => name.slice(0, -3));
  assert.equal(codes.length, 20);
  const boot = new vm.Script(read('theme-init.js'));
  for (const code of codes) {
    assert.ok(read('js/core/locales.js').includes(`code: '${code}'`), code);
    for (const theme of ['light', 'dark']) {
      const documentElement = { dataset: {} };
      const hints = [];
      boot.runInNewContext({
        localStorage: { getItem: key => ({ 'nlh.lang': code, 'nlh.theme': theme })[key] ?? null },
        document: { documentElement, createElement: () => ({}), querySelectorAll: () => [], head: { appendChild: node => hints.push(node.href) } },
      });
      assert.equal(documentElement.lang, code);
      assert.equal(documentElement.dir, ['fa', 'ur'].includes(code) ? 'rtl' : 'ltr');
      assert.equal(documentElement.dataset.theme, theme);
      assert.deepEqual(hints, code === 'en' ? [] : [`${prefix}${base}/locales/${code}.js`]);
    }
  }
});

test('a language in the address applies before first paint, for every routing mode, without being saved', () => {
  const source = readFileSync(new URL('../theme-init.js', import.meta.url), 'utf8');
  const run = (mode, page, saved) => {
    const documentElement = { dataset: {} };
    const hints = [];
    const writes = [];
    new vm.Script(source.replaceAll('%MODE%', mode).replaceAll('%ASSETS%', '/club')).runInNewContext({
      location: { pathname: '/', search: '', hash: '', ...page },
      localStorage: { getItem: key => (key === 'nlh.lang' ? saved ?? null : null), setItem: (...args) => writes.push(args) },
      window: { matchMedia: () => ({ matches: false }) },
      document: { documentElement, createElement: () => ({}), querySelectorAll: () => [], head: { appendChild: node => hints.push(node.href) } },
    });
    assert.deepEqual(writes, []);
    return { lang: documentElement.lang, dir: documentElement.dir, hints };
  };
  const hash = run('standalone', { search: '?server=x', hash: '#/tournaments?kind=a&lang=fa' }, 'de');
  assert.deepEqual(hash, { lang: 'fa', dir: 'rtl', hints: ['/club/locales/fa.js'] });
  assert.equal(run('path', { pathname: '/tournaments', search: '?42&lang=pt-BR' }).lang, 'pt-BR');
  assert.equal(run('hosted', { search: '?lang=zh' }).lang, 'zh-CN', 'aliases agree with i18n.js');
  assert.equal(run('hosted', { search: '?lang=pt-PT' }).lang, 'pt-BR');
  assert.equal(run('hosted', { search: '?lang=xx' }, 'ur').lang, 'ur', 'an unknown language falls back to the saved one');
  assert.equal(run('hosted', { search: '?lang=%E0%A4' }, 'de').lang, 'de', 'a malformed value is ignored');
  assert.equal(run('standalone', { search: '?lang=ru', hash: '#/' }).lang, undefined, 'hash routes read the route query');
});

test('the native apps may load everything a room can bring', () => {
  const config = JSON.parse(readFileSync(new URL('../../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const policy = Object.fromEntries(config.app.security.csp.split(';').map(part => part.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));
  for (const directive of ['connect-src', 'img-src', 'font-src']) {
    for (const source of ["'self'", 'https:', 'http:', ...(directive === 'connect-src' ? ['wss:', 'ws:'] : [])]) {
      assert.ok(policy[directive]?.includes(source), `${directive} ${source}`);
    }
  }
  assert.deepEqual(policy['style-src'], ["'self'"]);
  assert.deepEqual(policy['script-src'] ?? policy['default-src'], ["'self'"]);
});
