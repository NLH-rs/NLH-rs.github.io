// Feedback for a control that never moves the page: spoken, or in the tooltip
// bubble. Both work inside a modal dialog, where a page toast is inert.

import { h } from '../core/dom.js';
import { showTip } from './tooltip.js';

const regions = new WeakMap();

/** Tells screen readers `text`. The region sits in the open dialog, if any: the rest of the page is inert. */
export function announce(el, text) {
  const host = el.closest('dialog') ?? document.body;
  let region = regions.get(host);
  if (!region?.isConnected) {
    region = h('div', { class: 'sr-only announcer', role: 'status' });
    regions.set(host, region);
    host.append(region);
  }
  region.textContent = text;
}

/** Shows a short problem beside `el` until the next tap, and speaks it. */
export function notice(el, text) {
  showTip(el, text);
  announce(el, text);
}
