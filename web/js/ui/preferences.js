// The controls of the visitor's preferences (js/core/prefs.js), each in one
// place: the Settings screen shows them all, and a table opens the same
// `tableSettings` in a dialog, so nobody has to leave a hand.

import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { felts, prefs, prefsChanged, setPref } from '../core/prefs.js';
import { room } from '../core/room.js';
import { card } from '../poker/cards.js';
import { accentPicker } from './accent.js';
import { roomName } from './brand.js';
import { cardTitle, segmented, toggle } from './components.js';
import { languagePicker } from './language.js';
import { openModal } from './modal.js';

const row = (label, control) => h('div', { class: 'pref-row' }, h('span', { class: 'pref-label' }, label), control);

const choice = (pref, label, items) => segmented({ label, value: prefs[pref], items, onChange: (value) => setPref(pref, value) });

function roomSwatch() {
  const colours = { ...room.theme.light, ...room.theme.dark };
  return { 'sw-hi': colours.felt_hi ?? colours.felt_mid, 'sw-lo': colours.felt_lo ?? colours.felt_mid };
}

const feltPicker = () => h('div', { class: 'swatches', role: 'radiogroup', 'aria-label': t('pref.felt.label') },
  felts().map((felt) => h('button', {
    type: 'button', role: 'radio', class: `swatch felt-${felt}`, 'aria-checked': String(prefs.felt === felt),
    'aria-label': felt === 'room' ? t('pref.felt.room', { room: roomName() }) : t(`pref.felt.${felt}`),
    vars: felt === 'room' ? roomSwatch() : null, onclick: () => setPref('felt', felt),
  })));

/** Theme, accent and language: what every page shows. */
export const displaySettings = () => h('section', { class: 'card prefs' }, cardTitle('palette', t('settings.display')),
  row(t('pref.theme'), choice('theme', t('pref.theme'), [
    { key: 'system', label: t('pref.theme.system'), icon: 'monitor' },
    { key: 'dark', label: t('pref.theme.dark'), icon: 'moon' },
    { key: 'light', label: t('pref.theme.light'), icon: 'sun' },
  ])),
  row(t('pref.accent'), accentPicker()),
  row(t('pref.language'), languagePicker()));

const tableControls = () => [
  row(t('pref.deck'), h('div', { class: 'deck-pick' },
    choice('deck', t('pref.deck.label'), ['two', 'four'].map((key) => ({ key, label: t(`pref.deck.${key}`) }))),
    h('span', { class: 'deck-preview' }, card(12), card(25), card(38), card(51)))),
  row(t('pref.felt'), feltPicker()),
  row(t('pref.amounts'), choice('amounts', t('pref.amounts.label'), ['chips', 'coin', 'bb'].map((key) => ({ key, label: t(`pref.amounts.${key}`) })))),
  toggle({ label: t('pref.sound'), checked: prefs.sound, onChange: (v) => setPref('sound', v) }),
  toggle({ label: t('pref.haptics'), hint: t('pref.hapticsHint'), checked: prefs.haptics, onChange: (v) => setPref('haptics', v) }),
  toggle({ label: t('pref.handHints'), hint: t('pref.handHintsHint'), checked: prefs.handHints, onChange: (v) => setPref('handHints', v) }),
  toggle({ label: t('pref.autoOpen'), hint: t('pref.autoOpenHint'), checked: prefs.autoOpen, onChange: (v) => setPref('autoOpen', v) }),
];

/** Cards, felt, amounts, sound and help: what a table shows. */
export const tableSettings = () => h('section', { class: 'card prefs' }, cardTitle('cards', t('settings.table')), tableControls());

/** These show their own state; every other choice is painted by building the controls again. */
const OWN_STATE = new Set(['sound', 'haptics', 'handHints', 'autoOpen', 'accent']);

/** Calls `paint` after a choice and gives the focus back to the control that made it. Returns the release. */
export function repaintOnChoice(root, paint) {
  return prefsChanged.on((key) => {
    if (OWN_STATE.has(key)) return;
    const focused = [...root.querySelectorAll('button')].indexOf(document.activeElement);
    paint();
    if (focused >= 0) root.querySelectorAll('button')[focused]?.focus({ preventScroll: true });
  });
}

/** The table's settings over the table. */
export function openTableSettings(opener) {
  const body = h('div', { class: 'prefs' }, tableControls());
  const release = repaintOnChoice(body, () => body.replaceChildren(...tableControls()));
  return openModal({ icon: 'settings', title: t('settings.table'), body, className: 'table-settings-modal', opener, onClose: release });
}
