// The one modal window. Every dialog in the app is opened here:
//
//   const modal = openModal({ icon, title, subtitle, body, actions, size, className, opener, onClose })
//
//   icon       an icon name (see icons.js) or a node (a token mark); optional
//   title      text or a node you may update later; names the dialog (aria-labelledby)
//   subtitle   text or a node under the title; describes the dialog (aria-describedby)
//   body       the content (node, text or an array): it is the only part that scrolls
//   actions    extra icon buttons in the header, before the close button
//   size       'sm', 'md' (default) or 'lg': the widths are tokens in css/tokens.css
//   className  extra class on the <dialog> for the content's own styles
//   opener     the element that gets focus back on close (default: the focused one; null for none)
//   onClose    called once after the dialog has gone, with 'dismiss'
//              (back or close button, backdrop, Esc) or 'api' (`modal.close()`)
//
// It returns `{ el, close(), update({ icon, title, subtitle, actions }) }`; `update` changes the
// header in place (a game's name once it has loaded). A modal has a header (icon, title, subtitle, close)
// and a body, never a footer: put the actions in the body.
//
// Windows never lie on top of each other. A dialog opened from an open one becomes a page of the
// same window: it takes the place of the page before, which keeps its state, and has a Back button.
// Back and Esc return to that page; the close button and the backdrop close the window with all
// its pages, the last one first. Closing a page through its handle takes the later ones with it.
//
// Page scrolling is locked while a window is open (css/shell.css), and the element is removed from
// the page on close. The enter and leave animations are CSS; the leave one is awaited here, so
// reduced motion (no animation) closes at once.

import { h, render } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { iconButton } from './button.js';
import { icon as iconSvg } from './icons.js';

const SIZES = new Set(['sm', 'md', 'lg']);
let serial = 0;
// The longest a leave animation may hold the dialog open (well above --modal-ms).
const CLOSE_LIMIT_MS = 600;

/** True for an animation that finishes on its own (not `infinite`). */
function finite(animation) {
  const timing = animation.effect?.getComputedTiming?.();
  return !timing || Number.isFinite(timing.endTime ?? timing.activeDuration ?? 0);
}

/** The open window, which takes further dialogs as pages. */
let current = null;

function createWindow() {
  const pages = [];
  const dialog = h('dialog', { class: 'modal' });
  const self = { push };
  let reason = 'dismiss';
  let closing = false;

  /** Shows the last page; the others wait behind it, hidden. */
  function present() {
    const top = pages.at(-1);
    for (const page of pages) page.head.hidden = page.content.hidden = page !== top;
    dialog.setAttribute('class', ['modal', top.className].filter(Boolean).join(' '));
    dialog.dataset.size = top.size;
    dialog.setAttribute('aria-labelledby', top.heading.id);
    if (top.caption.hidden) dialog.removeAttribute('aria-describedby');
    else dialog.setAttribute('aria-describedby', top.caption.id);
  }

  /** Removes the pages from `index` on, the last one first. */
  function drop(index, why) {
    while (pages.length > index) {
      const page = pages.pop();
      page.head.remove();
      page.content.remove();
      page.onClose?.(why);
    }
  }

  /** Leaves `page` for the one before it; the first page closes the window. */
  function leave(page, why) {
    const index = pages.indexOf(page);
    if (index === 0) dismiss(why);
    if (index < 1 || closing) return;
    drop(index, why);
    present();
    refocus(page.opener);
  }

  /** Plays the leave animation (when there is one), then closes natively. */
  function dismiss(why) {
    if (closing || !dialog.open) return;
    closing = true;
    reason = why;
    if (current === self) current = null;
    if (typeof dialog.getAnimations !== 'function') {
      dialog.close();
      return;
    }
    dialog.dataset.closing = '';
    // Only finite animations end: an infinite one inside the body (a spinner, a pulse,
    // a skeleton shimmer) would keep the invisible dialog open and block the page.
    const leaving = dialog.getAnimations({ subtree: true }).filter(finite).map((animation) => animation.finished);
    const timeout = new Promise((resolve) => setTimeout(resolve, CLOSE_LIMIT_MS));
    Promise.race([Promise.allSettled(leaving), timeout]).then(() => { if (dialog.open) dialog.close(); });
  }

  function push({ icon = null, title, subtitle = null, body = null, actions = [], size = 'md', className = '', opener = document.activeElement, onClose } = {}) {
    const id = `modal-${++serial}`;
    const iconSlot = h('span', { class: 'modal-icon' });
    const heading = h('h2', { id: `${id}-title`, class: 'modal-title' });
    const caption = h('p', { id: `${id}-sub`, class: 'modal-sub' });
    const extra = h('div', { class: 'modal-actions' });
    const back = pages.length
      ? iconButton({ icon: 'back', label: t('common.back'), class: 'modal-back', onclick: () => leave(page, 'dismiss') }) : null;
    const page = {
      heading, caption, opener, onClose, className,
      size: SIZES.has(size) ? size : 'md',
      head: h('header', { class: 'modal-head' }, back, iconSlot, h('div', { class: 'modal-heading' }, heading, caption), extra,
        iconButton({ icon: 'close', label: t('common.close'), class: 'modal-close', onclick: () => dismiss('dismiss') })),
      content: h('div', { class: 'modal-body' }, body),
    };

    /** Sets any of the header's parts; omitted ones stay as they are. */
    function update(next) {
      if ('icon' in next) {
        render(iconSlot, typeof next.icon === 'string' ? iconSvg(next.icon) : next.icon);
        iconSlot.hidden = !next.icon;
      }
      if ('title' in next) render(heading, next.title);
      if ('subtitle' in next) {
        render(caption, next.subtitle);
        caption.hidden = !next.subtitle;
      }
      if ('actions' in next) render(extra, next.actions);
      if (pages.at(-1) === page) present();
    }

    pages.push(page);
    dialog.append(page.head, page.content);
    update({ icon, title, subtitle, actions });
    back?.focus({ preventScroll: true });
    return { el: dialog, close: () => leave(page, 'api'), update };
  }

  // Esc: take over the native close so it animates and cannot skip the cleanup.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    leave(pages.at(-1), 'dismiss');
  });

  // A press and release on the backdrop (the dialog element itself, outside its box).
  // Drags that start inside a form or end on the scrollbar do not count.
  const outside = (event) => {
    if (event.target !== dialog) return false;
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom;
  };
  let pressed = false;
  dialog.addEventListener('pointerdown', (event) => { pressed = event.button === 0 && outside(event); });
  dialog.addEventListener('click', (event) => {
    const hit = pressed && outside(event);
    pressed = false;
    if (hit) dismiss('dismiss');
  });

  dialog.addEventListener('close', () => {
    if (current === self) current = null;
    dialog.remove();
    refocus(pages[0].opener);
    drop(0, reason);
  }, { once: true });

  return { self, dialog };
}

/** Gives the focus back to the element that opened a page, if it is still there. */
function refocus(opener) {
  if (opener && opener !== document.body && opener.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
}

export function openModal(options) {
  if (current) return current.push(options);
  const { self, dialog } = createWindow();
  const modal = self.push(options);
  document.body.append(dialog);
  dialog.showModal();
  current = self;
  return modal;
}
