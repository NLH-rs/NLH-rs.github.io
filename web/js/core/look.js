// The room's look before the first paint. Everything `<html>` needs to wear it
// (attributes and custom properties for both themes) is kept per room, and
// theme-init.js puts it on before anything is drawn, so a returning visitor
// never sees another room's colours or the stock club's. Without a saved look
// theme-init.js marks the page `data-look="pending"`: a neutral, unbranded
// wait (css/loading.css) that app.js ends once the room is known.

import { lookChoice } from './look-choice.js';
import { roomArt, roomLogo, room, styleRoom } from './room.js';
import { fontShifts } from './font-place.js';
import { roomFontsReady } from './room-fonts.js';

/** Artwork and fonts are worth a short wait, not a stalled page. */
const READY_LIMIT_MS = 1500;
const root = document.documentElement;

export const lookPending = () => root.dataset.look === 'pending';

/** Ends the neutral wait; the page fades in. */
export function showLook() {
  if (lookPending()) root.dataset.look = 'shown';
}

/** Keeps the current look for the next visit. `lookKey` is set by theme-init.js, which reads it back. */
export function saveLook(felt, accent) {
  const key = root.dataset.lookKey;
  if (!key) return;
  const css = (theme) => {
    const { style } = document.createElement('i');
    styleRoom(style, theme, felt, accent);
    for (const [name, value] of fontShifts()) style.setProperty(name, value);
    return style.cssText;
  };
  const attrs = Object.fromEntries([...root.attributes ?? []]
    .filter(({ name }) => /^data-(?:room-|art-|felt$)/.test(name)).map(({ name, value }) => [name, value]));
  try {
    localStorage.setItem(key, JSON.stringify({
      // The ready-made look it was saved in; theme-init.js drops it once the visitor chose another.
      ...(room.themed ? {} : { look: lookChoice() }),
      theme: room.theme.default, home: room.layout.home, name: room.name, icon: roomLogo(),
      attrs, light: css('light'), dark: css('dark'),
    }));
  } catch {
    // Storage is full or unavailable: the next visit waits for the room again.
  }
}

/** Settles when the fonts and the first artwork on screen can be painted, or after a short limit. `art`: keys of `[room.art]`. */
export function lookReady(art = []) {
  const images = typeof Image === 'function' ? [roomLogo(), ...['navigation', ...art].map((key) => roomArt(key))].filter(Boolean) : [];
  const decoded = images.map((src) => {
    const image = new Image();
    image.src = src;
    return image.decode();
  });
  let timer;
  const limit = new Promise((resolve) => { timer = setTimeout(resolve, READY_LIMIT_MS); });
  return Promise.race([Promise.allSettled([roomFontsReady(), ...decoded]), limit]).then(() => clearTimeout(timer));
}
