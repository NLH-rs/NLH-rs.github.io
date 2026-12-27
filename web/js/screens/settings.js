// Settings: the only place for what the visitor may choose about the client
// (its look, theme, language and table) and for the room server.

import { h, render } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { room } from '../core/room.js';
import { lookPicker } from '../ui/look-picker.js';
import { displaySettings, repaintOnChoice, tableSettings } from '../ui/preferences.js';
import { serverSettings } from '../ui/server-settings.js';

const choices = () => [displaySettings(), tableSettings()];

export function settingsPage() {
  return h('div', { class: 'settings-body' },
    h('h1', null, t('settings.title')),
    h('div', { class: 'settings-columns' }, choices()),
    // A room with its own look leaves nothing to choose.
    room.themed ? null : h('section', { class: 'card look-pref' }, lookPicker()),
    serverSettings());
}

export function mountSettings(root) {
  const page = settingsPage();
  render(root, h('div', { class: 'page settings' }, page));
  // Only these are built again: a half-typed address and the strip of looks stay as they are.
  const columns = page.querySelector('.settings-columns');
  const release = repaintOnChoice(columns, () => columns.replaceChildren(...choices()));
  return { destroy: release };
}
