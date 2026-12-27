// Fonts put their letters at different heights of the line box: the capitals of
// Rockwell sit 19% of the size above its middle, those of Arial Black 4% below.
// So text that is centred in a control or beside an icon is placed by its
// capitals. The fonts in use are measured here, and css/base.css moves the text
// by `--font-shift` and `--headline-shift` (parts of the font size, down is
// positive). Only the drawing moves, never the layout.

const LIMIT = 0.25;
const FACES = [['--font', '--font-shift', 500], ['--headline', '--headline-shift', 900]];

/** How far to lower text whose line box has these metrics (one unit for all three) and `size`, in parts of the size. */
export function capShift({ ascent, descent, cap, size }) {
  const shift = (descent + cap / 2 - (ascent + descent) / 2) / size;
  return Number.isFinite(shift) ? Math.round(Math.max(-LIMIT, Math.min(LIMIT, shift)) * 1000) / 1000 : 0;
}

const SIZE = 100;
let canvas;
function measure(stack, weight) {
  canvas ??= document.createElement('canvas').getContext?.('2d');
  if (!canvas || !stack) return 0;
  canvas.font = `${weight} ${SIZE}px ${stack}`;
  const { fontBoundingBoxAscent: ascent, fontBoundingBoxDescent: descent, actualBoundingBoxAscent: cap } = canvas.measureText('H');
  return capShift({ ascent, descent, cap, size: SIZE });
}

/** Measures the page's fonts again: after a look, a language or a loaded file changed them. */
export function placeFonts() {
  const root = document.documentElement;
  const computed = getComputedStyle(root);
  for (const [family, name, weight] of FACES) {
    const shift = measure(computed.getPropertyValue(family).trim(), weight);
    if (shift) root.style.setProperty(name, String(shift));
    else root.style.removeProperty(name);
  }
}

/** The measured shifts, to keep with a saved look. */
export const fontShifts = () => FACES.map(([, shift]) => [shift, document.documentElement.style.getPropertyValue?.(shift)]).filter(([, value]) => value);

globalThis.document?.fonts?.addEventListener?.('loadingdone', placeFonts);
