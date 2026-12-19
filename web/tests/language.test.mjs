import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { LOCALES } from '../js/core/locales.js';
import { Node } from './dom-fixture.mjs';

globalThis.location = new URL('https://room.example/?lang=en');
globalThis.Node = globalThis.Element = Node;
globalThis.window = Object.assign(new EventTarget(), { matchMedia: () => new EventTarget() });
globalThis.localStorage = { getItem: () => null };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'), documentElement: new Node('html'),
  querySelector: () => null, querySelectorAll: () => [],
  createElement: (tag) => new Node(tag), createElementNS: (_, tag) => new Node(tag),
});

const { languagePicker } = await import('../js/ui/language.js');
const { languageMenu } = await import('../js/ui/dock.js');
const flags = new URL('../art/flags/', import.meta.url);

test('each language radio has its unchanged endonym and one local, decorative SVG flag', () => {
  const picker = languagePicker();
  assert.equal(picker.getAttribute('role'), 'radiogroup');
  const buttons = picker.querySelectorAll('button[role="radio"]');
  assert.deepEqual(buttons.map((button) => button.getAttribute('lang')), LOCALES.map((def) => def.code));

  const sources = new Map();
  for (const [index, def] of LOCALES.entries()) {
    const button = buttons[index];
    const [flag, label] = button.children;
    assert.equal(button.children.length, 2, def.code);
    assert.equal(button.getAttribute('dir'), def.dir);
    assert.equal(button.dataset.focusKey, `lang-${def.code}`);
    assert.equal(button.getAttribute('aria-checked'), String(def.code === 'en'));
    assert.equal(button.getAttribute('tabindex'), def.code === 'en' ? '0' : '-1');
    assert.equal(button.textContent, def.name);
    assert.equal(label.getAttribute('class'), 'chip-label');
    assert.equal(flag.tag, 'img');
    assert.equal(flag.getAttribute('aria-hidden'), 'true');
    assert.equal(flag.getAttribute('alt'), '');
    const url = new URL(flag.getAttribute('src'));
    const filename = url.pathname.split('/').at(-1);
    assert.match(filename, /^[a-z]{2}\.svg$/);
    assert.equal(url.href, new URL(filename, flags).href);
    assert.match(readFileSync(url, 'utf8'), /<svg\b[^>]*\bviewBox=/);
    sources.set(def.code, filename);
  }
  assert.equal(new Set(sources.values()).size, LOCALES.length);
  for (const [code, country] of [['en', 'gb'], ['ja', 'jp'], ['pt-BR', 'br'], ['zh-CN', 'cn'], ['uk', 'ua']]) {
    assert.equal(sources.get(code), `${country}.svg`);
  }
});

test('the masthead language sheet used on mobile opens the flagged picker and focuses the active language', () => {
  const opener = languageMenu();
  document.body.append(opener);
  opener.click();
  const dialog = document.body.querySelector('.language-modal');
  assert.equal(dialog.open, true);
  const picker = dialog.querySelector('.lang-grid');
  assert.equal(picker.querySelectorAll('.lang-flag').length, LOCALES.length);
  assert.equal(document.activeElement, picker.querySelector('[aria-checked="true"]'));
  dialog.close();
  opener.remove();
});
