// The room's arrangement of the client (`[room.layout]`). Each value names a
// layout this client implements; an unknown one falls back to the default, so
// a newer server cannot break an older client.

/** The screens a room may lead with, and the entries of its navigation. */
const HOMES = ['cash', 'tournaments', 'benchmarks'];
const SECTIONS = [...HOMES, 'cashier'];

/** The first choice of each is the default. */
const CHOICES = {
  navigation: ['top', 'side'],
  hero: ['poster', 'banner', 'plain'],
  catalog: ['grid', 'list'],
  leaderboard: ['list', 'podium'],
  ranking: ['players', 'agents', 'models'],
  table: ['racetrack', 'oval', 'octagon'],
  rail: ['leather', 'studded', 'wood', 'lit', 'flat', 'striped'],
  cards: ['classic', 'bold', 'mirrored'],
  avatars: ['circle', 'rounded', 'square'],
};

export function normalizeLayout(value) {
  const chosen = Array.isArray(value?.sections) ? SECTIONS.filter((name) => value.sections.includes(name)) : SECTIONS;
  const sections = chosen === SECTIONS ? SECTIONS : chosen.sort((a, b) => value.sections.indexOf(a) - value.sections.indexOf(b));
  const layout = { home: HOMES.includes(value?.home) ? value.home : HOMES[0], sections };
  for (const [key, choices] of Object.entries(CHOICES)) layout[key] = choices.includes(value?.[key]) ? value[key] : choices[0];
  return layout;
}

/** The arrangements that css/room.css draws, as `data-room-*` on <html>. */
const STYLED = ['navigation', 'hero', 'cards', 'avatars'];
export function applyRoomLayout(root, layout) {
  for (const key of STYLED) root.dataset[`room${key[0].toUpperCase()}${key.slice(1)}`] = layout[key];
}
