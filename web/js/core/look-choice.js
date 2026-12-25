// The ready-made look a visitor wears in rooms that have none of their own
// (`themed: false` in `GET /v1/room`), and before any room is chosen. One
// choice for all of them; a build may set another default (`NLH_LOOK`).
import * as build from '../../config.js';
import { LOOKS } from './looks.js';

const KEY = 'nlh.look';
const find = (id) => LOOKS.find((look) => look.id === id);

function read() {
  try {
    return find(localStorage.getItem(KEY));
  } catch { return undefined; }
}

let chosen = read() ?? find(build.DEFAULT_LOOK) ?? LOOKS[0];

export const chosenLook = () => chosen;
export const lookChoice = () => chosen.id;

export function saveLookChoice(id) {
  chosen = find(id) ?? chosen;
  try {
    localStorage.setItem(KEY, chosen.id);
  } catch { /* Storage unavailable: the choice lasts until reload. */ }
}
