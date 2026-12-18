// Readable text on a colour (WCAG 2 contrast). css/tokens.css derives
// `--on-accent` itself in OKLCH; this is the same choice made in script, for
// browsers without relative colour syntax (core/room.js sets the result as
// `--on-accent-fallback`, which only that fallback reads).

// Pure black and white: against any colour the better of the two reaches at
// least 4.58:1, where a softer ink would dip under 4.5:1 for mid tones.
export const BLACK = '#000000';
export const WHITE = '#ffffff';

const SHORT_HEX = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const LONG_HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

/** `#rgb` or `#rrggbb` as [r, g, b] (0-255), or null for anything else. */
export function parseHex(value) {
  if (typeof value !== 'string') return null;
  const short = SHORT_HEX.exec(value);
  const parts = short ? short.slice(1).map((digit) => digit + digit) : LONG_HEX.exec(value)?.slice(1);
  return parts ? parts.map((part) => parseInt(part, 16)) : null;
}

const linear = (channel) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Relative luminance of [r, g, b] (0-255): 0 black, 1 white. */
export const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

/** Contrast ratio of two hex colours, 1 to 21; null if either is not a hex colour. */
export function contrast(a, b) {
  const [pa, pb] = [parseHex(a), parseHex(b)];
  if (!pa || !pb) return null;
  const [hi, lo] = [luminance(pa), luminance(pb)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** Whichever of black and white reads better on `color` (a hex colour), or null if it is not one. */
export function readableOn(color) {
  const black = contrast(color, BLACK);
  const white = contrast(color, WHITE);
  if (black === null || white === null) return null;
  return black >= white ? BLACK : WHITE;
}
