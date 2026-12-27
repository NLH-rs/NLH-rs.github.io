import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { Node } from './dom-fixture.mjs';

globalThis.Node = Node;
globalThis.window = new EventTarget();
globalThis.document = Object.assign(new EventTarget(), {
  body: new Node('body'),
  documentElement: new Node('html'),
  createElement: (tag) => new Node(tag),
  createElementNS: (_, tag) => new Node(tag),
});
const { openModal } = await import('../js/ui/modal.js');
const { t } = await import('../js/core/i18n.js');

const dialogs = () => document.body.querySelectorAll('dialog');
const pointer = (type, init) => Object.assign(new Event(type), { button: 0, ...init });
const boxed = (dialog) => { dialog.getBoundingClientRect = () => ({ left: 10, right: 110, top: 10, bottom: 110 }); };

test('a modal has an icon, title, subtitle and close button in its header, and no footer', () => {
  const modal = openModal({ icon: 'key', title: 'Title', subtitle: 'Subtitle', body: 'Body', className: 'mine', size: 'sm', opener: null });
  const [dialog] = dialogs();
  assert.equal(dialog, modal.el);
  assert.ok(dialog.classList.contains('modal') && dialog.classList.contains('mine'));
  assert.equal(dialog.dataset.size, 'sm');
  assert.deepEqual(dialog.children.map((child) => child.tag), ['header', 'div']);
  const head = dialog.querySelector('header');
  assert.ok(head.querySelector('.modal-icon').querySelector('svg'));
  const title = dialog.querySelector('h2');
  const sub = dialog.querySelector('.modal-sub');
  assert.equal(title.textContent, 'Title');
  assert.equal(dialog.getAttribute('aria-labelledby'), title.id);
  assert.equal(dialog.getAttribute('aria-describedby'), sub.id);
  const close = head.querySelector('.modal-close');
  assert.equal(close.getAttribute('aria-label'), t('common.close'));
  assert.equal(dialog.querySelector('.modal-body').textContent, 'Body');
  assert.equal(dialog.querySelector('footer'), undefined);
  modal.close();
});

test('the close button, Esc, the backdrop and close() each remove the modal and report why', () => {
  const reasons = [];
  const open = () => {
    const opener = new Node('button');
    document.body.append(opener);
    opener.focus();
    const modal = openModal({ title: 'T', onClose: (why) => reasons.push(why) });
    boxed(modal.el);
    return { modal, opener };
  };

  let { modal, opener } = open();
  modal.el.querySelector('.modal-close').click();
  assert.equal(dialogs().length, 0);
  assert.equal(document.activeElement, opener, 'focus returns to the opener');

  ({ modal } = open());
  const cancel = new Event('cancel', { cancelable: true });
  modal.el.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true, 'Esc is handled here, not by the browser');
  assert.equal(dialogs().length, 0);

  ({ modal } = open());
  modal.el.dispatchEvent(pointer('pointerdown', { clientX: 5, clientY: 5 }));
  modal.el.dispatchEvent(pointer('click', { clientX: 5, clientY: 5 }));
  assert.equal(dialogs().length, 0);

  ({ modal } = open());
  modal.close();
  assert.equal(dialogs().length, 0);
  assert.deepEqual(reasons, ['dismiss', 'dismiss', 'dismiss', 'api']);
});

test('clicks inside the box and drags that start inside do not close it', () => {
  const modal = openModal({ title: 'T', opener: null });
  boxed(modal.el);
  modal.el.dispatchEvent(pointer('pointerdown', { clientX: 50, clientY: 50 }));
  modal.el.dispatchEvent(pointer('click', { clientX: 50, clientY: 50 }));
  modal.el.dispatchEvent(pointer('pointerdown', { clientX: 50, clientY: 50 }));
  modal.el.dispatchEvent(pointer('click', { clientX: 5, clientY: 5 }));
  modal.el.dispatchEvent(pointer('click', { clientX: 5, clientY: 5 }));
  assert.equal(dialogs().length, 1);
  modal.close();
});

test('closing waits for the leave animation and update() changes the header in place', async () => {
  const modal = openModal({ title: 'First', opener: null });
  let finish;
  modal.el.getAnimations = () => [{ finished: new Promise((resolve) => { finish = resolve; }) }];
  modal.update({ title: 'Second', subtitle: 'More', icon: 'cash' });
  assert.equal(modal.el.querySelector('h2').textContent, 'Second');
  assert.equal(modal.el.getAttribute('aria-describedby'), modal.el.querySelector('.modal-sub').id);
  modal.update({ subtitle: null });
  assert.equal(modal.el.getAttribute('aria-describedby'), null);
  modal.close();
  assert.equal(modal.el.dataset.closing, '');
  assert.equal(dialogs().length, 1);
  finish();
  await new Promise(setImmediate);
  assert.equal(dialogs().length, 0);
});

test('an infinite animation inside the body never keeps a closed modal on the page', async () => {
  const modal = openModal({ title: 'Deposit', opener: null });
  const never = new Promise(() => {});
  modal.el.getAnimations = () => [
    { finished: never, effect: { getComputedTiming: () => ({ endTime: Infinity }) } },
    { finished: Promise.resolve(), effect: { getComputedTiming: () => ({ endTime: 200 }) } },
  ];
  modal.close();
  await new Promise(setImmediate);
  assert.equal(dialogs().length, 0);
});

test('a dialog opened from another one is a page of the same window', () => {
  const log = [];
  const button = new Node('button');
  const first = openModal({ title: 'Game', body: [button], className: 'seat-sheet', opener: null, onClose: (why) => log.push(`game ${why}`) });
  const watch = () => openModal({ title: 'Watch', className: 'spectator-modal', size: 'lg', opener: button, onClose: (why) => log.push(`watch ${why}`) });
  const [dialog] = dialogs();
  const shown = () => dialog.querySelectorAll('.modal-head').filter((head) => !head.hidden);

  let second = watch();
  assert.equal(second.el, first.el);
  assert.equal(dialogs().length, 1);
  assert.equal(shown().length, 1);
  assert.equal(shown()[0].querySelector('h2').textContent, 'Watch');
  assert.ok(dialog.classList.contains('spectator-modal') && !dialog.classList.contains('seat-sheet'));
  assert.equal(dialog.dataset.size, 'lg');
  assert.equal(dialog.getAttribute('aria-labelledby'), shown()[0].querySelector('h2').id);

  // A header that changes behind the page shows when it is left.
  first.update({ title: 'Renamed' });
  assert.equal(shown()[0].querySelector('h2').textContent, 'Watch');
  const back = shown()[0].querySelector('.modal-back');
  assert.equal(back.getAttribute('aria-label'), t('common.back'));
  back.click();
  assert.equal(shown()[0].querySelector('h2').textContent, 'Renamed');
  assert.equal(shown()[0].querySelector('.modal-back'), undefined, 'the first page has nowhere to go back to');
  assert.ok(dialog.classList.contains('seat-sheet') && dialog.dataset.size === 'md');
  assert.equal(document.activeElement, button);

  // Esc leaves one page, the handle of a page takes the later ones with it.
  watch();
  dialog.dispatchEvent(new Event('cancel', { cancelable: true }));
  assert.equal(dialogs().length, 1);
  second = watch();
  second.close();
  second.close();
  assert.deepEqual(log, ['watch dismiss', 'watch dismiss', 'watch api']);

  // The close button closes the window with all its pages.
  watch();
  shown()[0].querySelector('.modal-close').click();
  assert.equal(dialogs().length, 0);
  assert.deepEqual(log.slice(3), ['watch dismiss', 'game dismiss']);
});

test('the shared styles lock page scroll, honour reduced motion and keep language cells equal', () => {
  const css = readFileSync(new URL('../css/shell.css', import.meta.url), 'utf8');
  assert.match(css, /html:has\(dialog\.modal:modal\) \{ overflow: hidden; \}/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{\s*dialog\.modal, dialog\.modal::backdrop \{ animation: none !important; \}/);
  assert.match(css, /\.language-modal \.lang-grid \{[^}]*grid-auto-rows: 1fr;/);
});
