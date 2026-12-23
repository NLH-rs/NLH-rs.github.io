// The share dialog: a preview of the public image, the link with its copy
// button, the system share sheet and the other public exports.

import { h, render, vars } from '../core/dom.js';
import { locale, t } from '../core/i18n.js';
import { API_ORIGIN } from '../core/server.js';
import { button } from './button.js';
import { copyButton, resetCopy, sk } from './components.js';
import { openModal } from './modal.js';
import { notice } from './notice.js';

/** The pixel sizes the room renders, so the preview's box is right before the image arrives. */
const IMAGE_SIZES = { landscape: [1200, 630], portrait: [720, 1280] };
/** A busy room answers 503 and asks for a retry after a second. */
const RETRY_MS = 1200;
/** Walking through steps asks for the image it stops at, not for every one it passes. */
const SETTLE_MS = 180;

/** Public exports live on the selected room, not on a standalone client's static host. */
export function shareExports(path, query, formats) {
  if (!API_ORIGIN) return [];
  return formats.map(format => {
    const url = new URL(`${path}.${format}`, API_ORIGIN);
    if (format !== 'json') {
      url.search = new URLSearchParams(query);
      url.searchParams.set('lang', locale());
    }
    return { format, href: url.href };
  });
}

/**
 * The room's PNG, asked for only when the dialog opens, in a box of its final size: a skeleton (or the
 * last image of the same shape) until it loads, one quiet retry, then a message with a button. Loaded images
 * are kept, so going back to a step or a layout is instant.
 */
function sharePreview() {
  const frame = h('div', { class: 'share-frame', tabindex: '-1' });
  const loaded = new Map();
  let active = null;
  let shown = null; // the loaded image on screen
  let shape = null; // the layout of the image wanted now
  let timer = 0;

  function mark(state) {
    frame.dataset.state = state;
    frame.setAttribute('aria-busy', String(state === 'loading'));
  }
  function paint(state, ...content) {
    mark(state);
    render(frame, content);
  }

  function load(href, retries) {
    const [width, height] = IMAGE_SIZES[shape];
    // The next step fades in over the one on screen, without a flash of the skeleton.
    const previous = shown;
    const under = previous ?? sk('box', 'share-bone');
    const image = h('img', {
      alt: t('share.preview'), width, height, decoding: 'async',
      onload: () => {
        loaded.set(href, image);
        image.dataset.loaded = '';
        if (active !== image) return;
        shown = image;
        mark('ready');
        if (!previous) under.remove();
        else Promise.allSettled(image.getAnimations().map(({ finished }) => finished)).then(() => previous !== shown && previous.remove());
      },
      onerror: () => {
        if (active !== image) return;
        if (retries) {
          timer = setTimeout(() => load(href, retries - 1), RETRY_MS);
          return;
        }
        shown = null;
        paint('failed',
          h('p', { role: 'status' }, t('share.previewFailed')),
          button({ label: t('common.tryAgain'), icon: 'refresh', size: 'sm', collapse: false, onclick: () => {
            // The button goes away: keep the keyboard focus in the preview.
            frame.focus({ preventScroll: true });
            load(href, 1);
          } }));
      },
      src: href,
    });
    active = image;
    paint('loading', under, image);
  }

  return {
    el: h('div', { class: 'share-stage' }, frame),
    show(href, layout) {
      clearTimeout(timer);
      if (layout !== shape) shown = null;
      shape = layout;
      const [width, height] = IMAGE_SIZES[layout];
      vars(frame, { ratio: width / height });
      active = loaded.get(href) ?? null;
      if (active) {
        shown = active;
        paint('ready', active);
      } else if (shown) {
        mark('loading');
        timer = setTimeout(() => load(href, 1), SETTLE_MS);
      } else load(href, 1);
    },
    stop() {
      clearTimeout(timer);
      active = null;
    },
  };
}

/** `layout` is the shape of the PNG export: 'landscape' (default) or 'portrait'; `actions` join the exports. */
export function openShare({ title, subtitle, url, exports, layout = 'landscape', options = null, actions = null, opener, onClose }) {
  const link = h('input', {
    class: 'input', dir: 'ltr', type: 'url', readonly: true, value: url,
    'aria-label': t('share.link'), onfocus: () => link.select(),
  });
  const copy = copyButton(() => link.value, t('common.copy'), {
    variant: 'primary', onBlocked: () => link.focus({ preventScroll: true }),
  });
  const send = typeof navigator.share === 'function' ? button({
    label: t('share.send'), icon: 'share', size: 'sm', collapse: false, class: 'share-send',
    onclick: async () => {
      try {
        await navigator.share({ title, url: link.value });
      } catch (error) {
        if (error?.name !== 'AbortError') notice(send, t('error.fallback'));
      }
    },
  }) : null;
  const exportLinks = new Map(exports.map(({ format, href }) => [format, button({
    label: format.toUpperCase(), icon: 'external', collapse: false, href, target: '_blank', rel: 'noopener noreferrer', size: 'sm',
  })]));
  const pictureOf = (list) => list.find(({ format }) => format === 'png')?.href;
  const preview = pictureOf(exports) ? sharePreview() : null;
  preview?.show(pictureOf(exports), layout);
  const modal = openModal({
    icon: 'share', title, subtitle, className: 'share-modal', opener,
    onClose: (reason) => {
      preview?.stop();
      onClose?.(reason);
    },
    body: [
      preview?.el,
      options,
      h('div', { class: 'share-link' }, link, copy),
      exports.length || send ? h('div', { class: 'share-actions' },
        exports.length ? h('div', { class: 'share-exports', role: 'group', 'aria-label': t('share.exports') },
          [...exportLinks.values()], actions) : null,
        send) : null,
    ],
  });
  return {
    ...modal,
    // Change destinations without replacing the picker, the focused control, or the export links.
    updateLinks({ url, exports, layout = 'landscape' }) {
      link.value = url;
      resetCopy(copy);
      for (const { format, href } of exports) exportLinks.get(format)?.setAttribute('href', href);
      preview?.show(pictureOf(exports), layout);
    },
  };
}
