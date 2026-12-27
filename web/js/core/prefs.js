// Display preferences, stored locally. theme-init.js applies theme and deck
// to <html> before the first paint. A visitor who never chose a theme, felt or
// accent gets the room's defaults (`[room.theme]`). Felt and accent repaint the
// room itself, so they are kept per room: a pick in one never recolours another.

import { Emitter } from './emitter.js';
import { placeFonts } from './font-place.js';
import { lookPending, saveLook } from './look.js';
import { applyRoomTheme, hasRoomFelt, room, roomChanged } from './room.js';
import { roomKey } from './server.js';

const root = document.documentElement;
const systemLight = window.matchMedia('(prefers-color-scheme: light)');

export const prefsChanged = new Emitter();

// `handHints`: name the player's own hand on the felt (off: players read their cards themselves).
// `autoOpen`: open the table when a game the player is in starts (js/ui/game-call.js).
const DEFAULTS = { theme: 'system', deck: 'two', felt: 'emerald', accent: null, amounts: 'chips', sound: true, haptics: true, handHints: false, autoOpen: true };
const BASE_FELTS = ['emerald', 'sapphire', 'burgundy', 'graphite'];
export const CHOICES = {
  theme: ['system', 'dark', 'light'],
  deck: ['two', 'four'],
  felt: BASE_FELTS,
  amounts: ['chips', 'coin', 'bb'],
};

/**
 * Accent presets (their names are `accent.<key>` in the locale files): the first (null) is the room's own accent. A visitor may
 * also pick any colour (`#rrggbb`). The values are sources: css/tokens.css
 * derives every shade, and keeps each readable in the dark and light themes.
 */
export const ACCENTS = [
  { key: 'room', value: null },
  { key: 'azure', value: '#4f8cff' },
  { key: 'violet', value: '#9b7bff' },
  { key: 'rose', value: '#ec5f8c' },
  { key: 'coral', value: '#f0814a' },
  { key: 'emerald', value: '#35c487' },
  { key: 'teal', value: '#2bb5c4' },
  { key: 'slate', value: '#9aa7bd' },
];
/** The accent a room that names none shows: the `--accent-src` of css/tokens.css (a test keeps them equal). */
export const DEFAULT_ACCENT = '#ffcb42';
const HEX = /^#[0-9a-f]{6}$/i;
export const isAccent = (value) => typeof value === 'string' && HEX.test(value);

/** Felt choices: the four built-in felts and, when the room defines one, its own. */
export const felts = () => (hasRoomFelt() ? ['room', ...BASE_FELTS] : BASE_FELTS);

function fallback(key) {
  if (key === 'theme' && CHOICES.theme.includes(room.theme.default)) return room.theme.default;
  if (key === 'felt' && felts().includes(room.theme.felt)) return room.theme.felt;
  return DEFAULTS[key];
}

const PER_ROOM = new Set(['felt', 'accent']);
/** Where a choice is stored; null while no room is selected. */
const storageKey = (key) => (PER_ROOM.has(key) ? roomKey(key) : `nlh.${key}`);

function read(key) {
  try {
    const at = storageKey(key);
    const raw = at && localStorage.getItem(at);
    if (raw === null) return fallback(key);
    if (key === 'accent') return isAccent(raw) ? raw.toLowerCase() : null;
    if (typeof DEFAULTS[key] === 'boolean') return raw === 'true';
    const choices = key === 'felt' ? felts() : CHOICES[key];
    return choices.includes(raw) ? raw : fallback(key);
  } catch {
    return fallback(key);
  }
}

function write(key, value) {
  try {
    // An unset choice (null) goes back to the room's default.
    const at = storageKey(key);
    if (!at) return;
    if (value === null) localStorage.removeItem(at);
    else localStorage.setItem(at, String(value));
  } catch {
    // Storage unavailable: the choice lasts until reload.
  }
}

let preview = null;
export const activeAccent = () => preview?.accent ?? prefs.accent;

/** Puts the current choices and the room's defaults on the page. */
export function applyPrefs() {
  const choice = preview?.theme ?? prefs.theme;
  const theme = choice === 'system' ? (systemLight.matches ? 'light' : 'dark') : choice;
  const felt = preview?.felt ?? prefs.felt;
  root.dataset.theme = theme;
  root.dataset.deck = preview?.deck ?? prefs.deck;
  root.dataset.felt = felt;
  applyRoomTheme(theme, felt, activeAccent());
  placeFonts();
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
  // What a replay link previews is not the visitor's own look; nor is the stock look before the room is known.
  if (!preview && !lookPending()) saveLook(felt, prefs.accent);
}

export const prefs = { ...Object.fromEntries(Object.keys(DEFAULTS).map((k) => [k, read(k)])) };

/** Use a replay link's appearance until its screen unmounts, without saving it. */
export function previewAppearance(params) {
  const values = {};
  for (const [key, choices] of Object.entries({ theme: ['light', 'dark'], felt: felts(), deck: CHOICES.deck })) {
    const value = params.get(key);
    if (choices.includes(value)) values[key] = value;
  }
  const accent = params.get('accent');
  if (isAccent(accent)) values.accent = accent.toLowerCase();
  if (!Object.keys(values).length) return () => {};
  preview = values;
  applyPrefs();
  return () => {
    if (preview !== values) return;
    preview = null;
    applyPrefs();
  };
}

export function setPref(key, value) {
  prefs[key] = value;
  write(key, value);
  applyPrefs();
  prefsChanged.emit(key);
}

systemLight.addEventListener('change', () => {
  if (prefs.theme === 'system') {
    applyPrefs();
    prefsChanged.emit('theme');
  }
});

// The room arrived or changed: re-read the choices that fall back to its defaults.
roomChanged.on(() => {
  prefs.theme = read('theme');
  prefs.felt = read('felt');
  applyPrefs();
  prefsChanged.emit('theme');
});

applyPrefs();
