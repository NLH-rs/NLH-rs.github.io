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
//   onClose    called once after the dialog is closed and removed, with 'dismiss'
//              (close button, backdrop, Esc) or 'api' (`modal.close()`)
//
// It returns `{ el, close(), update({ icon, title, subtitle, actions }) }`; `update` changes the
// header in place (a game's name once it has loaded). A modal has a header (icon, title, subtitle, close)
// and a body, never a footer: put the actions in the body. Clicking the backdrop or
// pressing Esc closes it, page scrolling is locked while it is open (css/shell.css),
// and the element is removed from the page on close. The enter and leave animations
// are CSS; the leave one is awaited here, so reduced motion (no animation) closes at once.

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

export function openModal({ icon = null, title, subtitle = null, body = null, actions = [], size = 'md', className = '', opener = document.activeElement, onClose } = {}) {
  const id = `modal-${++serial}`;
  const iconSlot = h('span', { class: 'modal-icon' });
  const heading = h('h2', { id: `${id}-title`, class: 'modal-title' });
  const caption = h('p', { id: `${id}-sub`, class: 'modal-sub' });
  const extra = h('div', { class: 'modal-actions' });
  const content = h('div', { class: 'modal-body' }, body);
  const dialog = h('dialog', {
    class: ['modal', className].filter(Boolean).join(' '),
    'aria-labelledby': heading.id,
    dataset: { size: SIZES.has(size) ? size : 'md' },
  },
  h('header', { class: 'modal-head' }, iconSlot, h('div', { class: 'modal-heading' }, heading, caption), extra,
    iconButton({ icon: 'close', label: t('common.close'), class: 'modal-close', onclick: () => dismiss('dismiss') })),
  content);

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
      if (next.subtitle) dialog.setAttribute('aria-describedby', caption.id);
      else dialog.removeAttribute('aria-describedby');
    }
    if ('actions' in next) render(extra, next.actions);
  }
  update({ icon, title, subtitle, actions });

  let reason = 'dismiss';
  let closing = false;

  /** Plays the leave animation (when there is one), then closes natively. */
  function dismiss(why) {
    if (closing || !dialog.open) return;
    closing = true;
    reason = why;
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

  // Esc: take over the native close so it animates and cannot skip the cleanup.
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    dismiss('dismiss');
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
    dialog.remove();
    if (opener && opener !== document.body && opener.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
    onClose?.(reason);
  }, { once: true });

  document.body.append(dialog);
  dialog.showModal();
  return { el: dialog, close: () => dismiss('api'), update };
}
