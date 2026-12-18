import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const source = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the default accent in script is the one in the stylesheet', () => {
  const inScript = /export const DEFAULT_ACCENT = '(#[0-9a-f]{6})'/.exec(source('js/core/prefs.js'))?.[1];
  const inStyle = /--accent-src: (#[0-9a-f]{6});/.exec(source('css/tokens.css'))?.[1];
  assert.ok(inScript && inStyle);
  assert.equal(inScript, inStyle);
});

test('every accent-filled rule pairs --fill with --on-accent, never a fixed text colour', () => {
  for (const file of ['base', 'shell', 'lobby', 'pages', 'table', 'actions', 'admin', 'replay', 'profile', 'deposit']) {
    for (const [, selector, body] of source(`css/${file}.css`).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (!/(background|--btn-bg)(-color)?:\s*var\(--fill\)/.test(body)) continue;
      assert.doesNotMatch(body, /(^|[;\s])color:\s*(#|rgb|white|black|var\(--(ink|text|bg|on-dark)\))/, `${file}.css ${selector.trim()}`);
    }
  }
});

test('no stylesheet but the tokens and the skeletons names a literal colour', () => {
  for (const file of ['base', 'shell', 'lobby', 'pages', 'table', 'actions', 'admin', 'replay', 'profile', 'deposit', 'player', 'coins']) {
    const css = source(`css/${file}.css`).replace(/\/\*[\s\S]*?\*\//g, '');
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(\s*\d/, `${file}.css`);
  }
});

test('scripts never set --fill on an element: it is the accent colour, not a percentage', async () => {
  const { readdirSync, readFileSync: read } = await import('node:fs');
  const root = new URL('../js/', import.meta.url);
  for (const dir of readdirSync(root)) {
    for (const file of readdirSync(new URL(`${dir}/`, root)).filter((name) => name.endsWith('.js'))) {
      const source = read(new URL(`${dir}/${file}`, root), 'utf8');
      assert.doesNotMatch(source, /vars\([^)]*\{\s*fill\s*:|--fill['"]\s*,/, `${dir}/${file}`);
    }
  }
});

test('a busy button keeps its colours and centres its spinner in any layout', () => {
  const css = source('css/base.css');
  assert.match(css, /\.btn\.is-busy::after \{[^}]*position: absolute; inset: 0; margin: auto;/);
  assert.match(css, /\.btn-primary\.is-busy:disabled \{[^}]*--btn-bg: var\(--fill\)/);
  assert.match(css, /\.btn\.is-busy, \.btn\.is-busy:disabled \{[^}]*opacity: 1;/);
});
