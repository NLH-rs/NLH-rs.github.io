// The room's identity and look, from the server's `[room]` section
// (`GET /v1/room`): name, copy, logo, links, artwork, portraits, fonts, the arrangement of
// the screens (room-layout.js), theme colours and design tokens
// (room-design.js).
//
// A client may hold the keys of other rooms, so what a room sends is checked
// here again: only hex colours, plain family names, its own paths and known
// names are ever used. Anything else falls back to the stock club.
//
// A room without a look of its own (`themed: false`) wears the ready-made one
// the visitor chose (look-choice.js).
//
// The last answer is kept in localStorage so the next visit paints with the
// room's look at once. Colours are applied as CSS custom properties through the CSSOM, which
// the strict Content Security Policy allows. No markup is written here.

import * as api from './api.js';
import { Emitter } from './emitter.js';
import { readableOn } from './contrast.js';
import { setRoomCopy } from './room-copy.js';
import { normalizeAvatars } from './room-avatars.js';
import { applyRoomDesign } from './room-design.js';
import { applyRoomFonts } from './room-fonts.js';
import { applyRoomLayout, normalizeLayout } from './room-layout.js';
import { setHome } from './router.js';
import { API_ORIGIN, roomKey } from './server.js';
import { chosenLook, saveLookChoice } from './look-choice.js';
import { LOOKS } from './looks.js';

const KEY = roomKey('branding');

/** The club's portraits, for a room that brings none (the first look is the stock one). */
const STOCK_AVATARS = normalizeAvatars(LOOKS[0].avatars);

export const DEFAULT_ROOM = Object.freeze({
  themed: false,
  money_mode: null,
  play_money_default: false,
  web_url: null,
  invitations: null,
  name: 'NLH',
  tagline: 'No-Limit Hold\'em',
  // The room's own words. Empty until the host writes some: the client then uses its translated default (`meta.default`).
  description: '',
  logo: null,
  website: null,
  links: [],
  locales: {},
  art: {},
  avatars: STOCK_AVATARS,
  fonts: [],
  layout: normalizeLayout(),
  theme: { default: null, felt: null, font: [], font_display: [], font_mono: [], shadow: 'offset', heading_case: 'none', dark: {}, light: {} },
  // Server features: voice and video chat at the tables (`[voice]`).
  voice: { enabled: false, real_money: false },
});

/** Theme keys from the server mapped to the CSS custom properties they set. */
const TOKENS = {
  ink: ['--ink'],
  paper: ['--paper'],
  outline: ['--outline'],
  accent: ['--accent-src'],
  accent_hi: ['--accent-hi'],
  accent_lo: ['--accent-lo'],
  accent_text: ['--accent-text'],
  on_accent: ['--on-accent'],
  bg: ['--bg'],
  surface: ['--surface-solid'],
  surface_3: ['--surface-3'],
  nav: ['--nav-bg'],
  on_nav: ['--nav-fg'],
  hero: ['--hero'],
  on_hero: ['--on-hero'],
  text: ['--text'],
  text_2: ['--text-2'],
  muted: ['--muted'],
  line: ['--line'],
  ok: ['--ok'],
  warn: ['--warn'],
  danger: ['--danger'],
  info: ['--info'],
  win: ['--win'],
  tint_violet: ['--tint-violet'],
  tint_mint: ['--tint-mint'],
  tint_coral: ['--tint-coral'],
  tint_sky: ['--tint-sky'],
  fold: ['--act-fold'],
  call: ['--act-call'],
  card_face: ['--card-face'],
  card_back: ['--card-back', '--card-back-alt'],
  suit_black: ['--suit-s'],
  suit_red: ['--suit-h'],
  felt_line: ['--felt-chalk'],
  chip: ['--chip-red'],
  chip_pot: ['--chip-blue'],
  rail: ['--rail-mid'],
  rail_hi: ['--rail-hi'],
  rail_edge: ['--rail-lo'],
  rail_lip: ['--rail-lip'],
  rail_stitch: ['--rail-stitch'],
};
const FELT_TOKENS = { felt_hi: '--felt-hi', felt_mid: '--felt-mid', felt_lo: '--felt-lo' };

const COLOR = /^#(?:[0-9a-f]{6}|[0-9a-f]{8})$/;
const FAMILY = /^[\p{Alphabetic}\p{N}][\p{Alphabetic}\p{N} -]{0,63}$/u;
const GENERIC_FAMILY = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-(?:serif|sans-serif|monospace|rounded))$/;

const colorsOf = (value) => Object.fromEntries(Object.entries(value ?? {}).filter(([, color]) => typeof color === 'string' && COLOR.test(color)));
const familiesOf = (value) => (Array.isArray(value) ? value.filter((name) => typeof name === 'string' && FAMILY.test(name)) : []);

/** A list of families as a CSS `font-family` value, or null for the client's own. */
const fontStack = (families) => families.map((name) => (GENERIC_FAMILY.test(name) ? name : `"${name}"`)).join(', ') || null;

/** Emits after the room changed (a fresh answer from the server). */
export const roomChanged = new Emitter();

function read() {
  try {
    const stored = KEY && JSON.parse(localStorage.getItem(KEY));
    if (stored && typeof stored.name === 'string') return stored;
  } catch {
    // Unreadable cache: defaults.
  }
  return DEFAULT_ROOM;
}

/** A ready-made look in the shape of a room's answer: its artwork is markup until here. */
const lookOf = ({ layout, art, avatars, theme }) => ({
  layout, avatars, theme,
  art: Object.fromEntries(Object.entries(art ?? {}).map(([key, svg]) => [key, `data:image/svg+xml,${encodeURIComponent(svg)}`])),
});

/** The room as it is shown: in its own look, or in the visitor's choice for one without. */
function dress(value) {
  if (value.themed !== false) return normalize(value);
  const look = lookOf(chosenLook());
  return normalize({ ...value, ...look, layout: { ...value.layout, ...look.layout } });
}

function normalize(value) {
  const theme = { ...DEFAULT_ROOM.theme, ...(value.theme ?? {}) };
  const money_mode = ['play', 'real', 'both'].includes(value.money_mode) ? value.money_mode : null;
  return { ...DEFAULT_ROOM, ...value, themed: value.themed !== false, money_mode, layout: normalizeLayout(value.layout), art: { ...(value.art ?? {}) }, avatars: normalizeAvatars(value.avatars) ?? STOCK_AVATARS, fonts: Array.isArray(value.fonts) ? value.fonts : [], voice: { ...DEFAULT_ROOM.voice, ...(value.voice ?? {}) }, theme: { ...theme, font: familiesOf(theme.font), font_display: familiesOf(theme.font_display), font_mono: familiesOf(theme.font_mono), dark: colorsOf(theme.dark), light: colorsOf(theme.light) }, links: Array.isArray(value.links) ? value.links : [] };
}

/** The current room (cached, then the server's). */
let answer = read();
export const room = dress(answer);
setRoomCopy(room.locales);
setHome(room.layout.home);

/** The site name for the felt: the configured one or the host serving the client. */
export const roomSite = () => room.website || (API_ORIGIN ? new URL(API_ORIGIN).host : '');

/** A ready-made look as `styleRoom` and the pickers take it. */
export const lookRoom = (look) => normalize({ ...DEFAULT_ROOM, ...lookOf(look) });

/** Whether the room defines its own felt colours (the `room` felt). */
export const hasRoomFelt = () => ['felt_hi', 'felt_mid', 'felt_lo'].every((k) => room.theme.dark[k] || room.theme.light[k]);

/** Resolve the room's own paths at the API origin, not the app host. */
export function roomPath(path) {
  if (!API_ORIGIN || !/^\/(?!\/)/.test(path) || /[\\\s]/.test(path)) return null;
  return new URL(path, API_ORIGIN).href;
}

function safeAsset(url, images) {
  if (typeof url !== 'string') return null;
  if (url.startsWith('/')) return roomPath(url);
  return images && url.startsWith('data:image/') ? url : null;
}

/** The accent's keys: a visitor's own accent replaces all of them. */
const ACCENT_KEYS = ['accent', 'accent_hi', 'accent_lo', 'accent_text', 'on_accent'];

/**
 * Sets the colours and fonts for the chosen light or dark theme and felt.
 * `accent` is the visitor's own accent colour (or null): it takes the place of
 * the room's accent, and every shade is derived from it (css/tokens.css).
 */
export function applyRoomTheme(theme, felt, accent = null, style = document.documentElement.style, from = room) {
  applyRoomDesign(style, from.theme.design);
  const colors = from.theme[theme] ?? {};
  for (const [key, props] of Object.entries(TOKENS)) {
    const own = accent && ACCENT_KEYS.includes(key);
    for (const prop of props) {
      if (colors[key] && !own) style.setProperty(prop, colors[key]);
      else style.removeProperty(prop);
    }
  }
  if (accent) style.setProperty('--accent-src', accent);
  // For browsers without relative colours (css/tokens.css, `@supports not`): the black or
  // white that reads on the accent as it is, since the stylesheet cannot work it out there.
  const readable = readableOn(accent ?? colors.accent?.slice(0, 7));
  if (readable) style.setProperty('--on-accent-fallback', readable);
  else style.removeProperty('--on-accent-fallback');
  // A configured surface also tints the translucent panels built from it.
  if (colors.surface) {
    style.setProperty('--surface', `color-mix(in srgb, ${colors.surface} 86%, transparent)`);
    style.setProperty('--surface-2', colors.surface_2 ?? `color-mix(in srgb, ${colors.surface} 82%, var(--text) 8%)`);
  } else {
    style.removeProperty('--surface');
    if (colors.surface_2) style.setProperty('--surface-2', colors.surface_2);
    else style.removeProperty('--surface-2');
  }
  // The room's felt colours apply only while the room felt is chosen.
  const feltColors = { ...from.theme.dark, ...from.theme.light, ...colors };
  for (const [key, prop] of Object.entries(FELT_TOKENS)) {
    if (felt === 'room' && feltColors[key]) style.setProperty(prop, feltColors[key]);
    else style.removeProperty(prop);
  }
  for (const [prop, families] of [['--font', from.theme.font], ['--font-display', from.theme.font_display],
    ['--headline', from.theme.font_display], ['--mono', from.theme.font_mono]]) {
    const stack = fontStack(families);
    if (stack) style.setProperty(prop, stack);
    else style.removeProperty(prop);
  }
}

/** Artwork the room may replace, by its key in `[room.art]`. */
const ART = ['cash', 'tournaments', 'benchmarks', 'navigation', 'pattern', 'card_face', 'card_back'];
const SHADOWS = ['offset', 'soft', 'glow', 'none'];
const HEADING_CASES = { upper: 'uppercase', lower: 'lowercase' };

/** The room's artwork for `key` as a URL, or null for the client's own. */
export const roomArt = (key, from = room) => safeAsset(from.art[key], true);

const artName = (key) => key.replace('_', '-');

function applyRoomArt(style, from = room) {
  for (const key of ART) {
    const url = roomArt(key, from);
    if (url) style.setProperty(`--art-${artName(key)}`, `url(${JSON.stringify(url)})`);
    else style.removeProperty(`--art-${artName(key)}`);
  }
  const heading = HEADING_CASES[from.theme.heading_case];
  if (heading) style.setProperty('--heading-case', heading);
  else style.removeProperty('--heading-case');
}

/** Every custom property of the look of `from` in one `theme`, set on `style`. */
export function styleRoom(style, theme, felt, accent, from = room) {
  applyRoomTheme(theme, felt, accent, style, from);
  applyRoomArt(style, from);
}

/** What does not depend on the visitor's theme: arrangement, artwork, fonts, shadows and heading case. */
function applyRoomLook() {
  const root = document.documentElement;
  applyRoomLayout(root, room.layout);
  root.dataset.roomShadow = SHADOWS.includes(room.theme.shadow) ? room.theme.shadow : SHADOWS[0];
  for (const key of ART) root.toggleAttribute(`data-art-${artName(key)}`, roomArt(key) !== null);
  applyRoomArt(root.style);
  root.toggleAttribute('data-room-headline', room.theme.font_display.length > 0);
  applyRoomFonts(room.fonts.flatMap(({ family, src, weight }) => {
    const url = safeAsset(src, false);
    return url && typeof family === 'string' ? [{ family, url, weight: String(weight ?? 400) }] : [];
  }));
}

/** Everything outside the screens: the look and the favicon (the title and description are `meta.js`). */
export function applyRoomDocument() {
  applyRoomLook();
  const logo = safeAsset(room.logo, true);
  const icon = document.querySelector('link[rel="icon"]');
  if (icon) {
    icon.setAttribute('href', logo ?? new URL('../../favicon.svg', import.meta.url).href);
    if (logo) icon.removeAttribute('type');
    else icon.setAttribute('type', 'image/svg+xml');
  }
}

/** The logo to show instead of the built-in mark, or null. */
export const roomLogo = () => safeAsset(room.logo, true);

/** Loads branding, falling back to the defaults if `/v1/room` is unavailable. */
export async function loadRoom({ signal } = {}) {
  let next;
  try {
    next = await api.get('/v1/room', { auth: false, signal });
  } catch (error) {
    if (error?.status === 404) next = DEFAULT_ROOM;
    else return; // Offline or failing: keep the cached look.
  }
  answer = next;
  try {
    if (KEY) localStorage.setItem(KEY, JSON.stringify(answer));
  } catch {
    // Storage unavailable: the room is fetched again next time.
  }
  wear();
}

/** Shows the last answer in the look that is due now. */
function wear() {
  const next = dress(answer);
  const changed = JSON.stringify(next) !== JSON.stringify(room);
  Object.assign(room, next);
  setRoomCopy(room.locales);
  setHome(room.layout.home);
  applyRoomDocument();
  if (changed) roomChanged.emit(room);
}

/** The visitor's look for every room without its own. */
export function chooseLook(id) {
  saveLookChoice(id);
  wear();
}
