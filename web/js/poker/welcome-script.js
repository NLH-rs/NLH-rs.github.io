// What the welcome screen's table plays while no room is chosen: a few hands,
// dealt street by street, over and over. Plain data: js/ui/welcome-scene.js
// animates it, and the native clients read the same script.
//
// Cards are 0..51 as everywhere (suit * 13 + rank). `win` are the five that
// make the hand and `name` is its message key.

export const WELCOME_HANDS = [
  { hole: [51, 50], board: [47, 18, 49, 26, 48], win: [51, 50, 49, 48, 47], name: 'table.handFull.royal_flush' },
  { hole: [33, 7], board: [24, 20, 41, 3, 37], win: [33, 7, 20, 24, 37], name: 'table.hand.full_house' },
  { hole: [38, 30], board: [36, 1, 33, 48, 26], win: [38, 36, 33, 30, 26], name: 'table.hand.flush' },
  { hole: [10, 23], board: [36, 42, 49, 6, 25], win: [10, 23, 36, 49, 25], name: 'table.hand.four_of_a_kind' },
];

/** Milliseconds from the start of a hand. A card takes `deal` to land and turns over in `turn` on the way. */
export const WELCOME_TIMES = {
  hole: [0, 140],
  board: [900, 1020, 1140, 2100, 3100],
  deal: 460,
  turn: 340,
  /** The winning cards rise, the others dim and the hand is named. */
  result: 3900,
  /** The cards leave, `sweep` long. */
  clear: 6900,
  sweep: 380,
  next: 7500,
};
