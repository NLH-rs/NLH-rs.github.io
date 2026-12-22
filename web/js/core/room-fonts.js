// The room's own fonts (`[[room.fonts]]`), loaded with the CSS Font Loading
// API: no stylesheet of another origin is ever applied. Text shows in the
// fallback of its stack until a face arrives.

const faces = new Map();

/** Settles once every face has loaded or failed. */
export const roomFontsReady = () => Promise.allSettled([...faces.values()].map((face) => face.loaded));

/** Loads the faces of `fonts` ([{ family, url, weight }]) and drops those no longer used. */
export function applyRoomFonts(fonts) {
  if (typeof FontFace !== 'function' || !document.fonts) return;
  const wanted = new Map(fonts.map((font) => [JSON.stringify([font.family, font.url, font.weight]), font]));
  for (const [key, face] of faces) {
    if (wanted.has(key)) continue;
    document.fonts.delete(face);
    faces.delete(key);
  }
  for (const [key, { family, url, weight }] of wanted) {
    if (faces.has(key)) continue;
    const face = new FontFace(family, `url(${JSON.stringify(url)})`, { weight, display: 'swap' });
    faces.set(key, face);
    document.fonts.add(face);
    // A missing file leaves the stack's fallback in place.
    face.load().catch(() => {});
  }
}
