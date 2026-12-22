// The money mode: play money or real money. A room preference, not a
// permission. Seats and history remain accessible through direct links even if
// the player switches lobbies mid-hand.
//
//   playMoney()            the effective mode (a room with one kind has no choice)
//   canSwitchMoneyMode()   whether both kinds exist, i.e. whether a toggle makes sense
//   setPlayMoney(on)       the visitor's choice: saved, shown in the address, announced
//   modeChanged            fires with the new `playMoney()` after any change
//
// A single-mode room always uses its only mode. With both available, an
// explicit `mode=play|real` in the address wins for that view without being
// saved; otherwise use the saved choice, then the room's default.
import { Emitter } from './emitter.js';
import { room, roomChanged } from './room.js';
import { registerViewParam, routeChanged, syncView, viewParam } from './router.js';
import { session, sessionChanged } from './session.js';
import { roomKey } from './server.js';
import { allAssets, assetById, assetsChanged } from './store.js';

/** Fires with the new `playMoney()` value and, if triggered by navigation, the destination route. */
export const modeChanged = new Emitter();

const MODES = { play: true, real: false };
const fromParam = (value) => (Object.hasOwn(MODES, value) ? MODES[value] : null);
const toParam = (play) => (play ? 'play' : 'real');

/** The mode this view was asked for, by its address or by the visitor's toggle. */
let explicit = fromParam(viewParam('mode'));

const choices = new Map();
const key = (id = session.id ?? 'guest') => roomKey(`playMoney.${id}`);

function selected(id = key()) {
  if (!choices.has(id)) {
    let saved;
    try {
      saved = localStorage.getItem(id);
    } catch { /* Storage is optional. */ }
    choices.set(id, saved == null ? null : saved === 'true');
  }
  return choices.get(id);
}

function save(enabled) {
  const id = key();
  choices.set(id, enabled);
  try {
    localStorage.setItem(id, String(enabled));
  } catch { /* Keep the selection for this session. */ }
}

// Older servers don't declare a mode; infer it from the asset catalogue.
export const hasPlay = () => room.money_mode === null
  ? allAssets().some((asset) => asset.kind === 'play')
  : room.money_mode !== 'real';
const hasReal = () => room.money_mode === null
  ? allAssets().some((asset) => asset.kind !== 'play')
  : room.money_mode !== 'play';
/** Whether the lobby holds one currency only: its symbol then tells no two games apart, their names do. */
export const oneCurrency = () => allAssets().filter(({ id }) => inMode(id)).length === 1;
export const canSwitchMoneyMode = () => hasPlay() && hasReal();

// An old choice must not hide the only kind of game this room offers.
export const playMoney = () => hasPlay() && (!hasReal() || (explicit ?? selected() ?? room.play_money_default));

// Every way the effective mode can change (the toggle, a link, a sign-in with
// another saved choice, the play currency appearing) is announced once, as a change.
let announced = playMoney();
function announce(route) {
  const now = playMoney();
  if (now === announced) return;
  announced = now;
  modeChanged.emit(now, route);
}

assetsChanged.on(() => announce());
roomChanged.on(() => announce());

sessionChanged.on((event) => {
  if (event?.registered) {
    const guest = selected(key('guest'));
    if (guest !== null) save(guest);
  }
  announce();
});

// A link to another mode, followed inside the app (or Back/Forward to one).
routeChanged.on((route) => {
  const wanted = fromParam(route.view.get('mode'));
  if (wanted === null || wanted === explicit) return;
  explicit = wanted;
  announce(route);
});

// Keep the mode on pages whose content depends on it.
registerViewParam('mode', {
  routes: ['lobby', 'benchmarks', 'cashier'],
  address: () => (explicit === null ? null : toParam(explicit)),
  share: () => (canSwitchMoneyMode() ? (playMoney() ? 'play' : room.play_money_default ? 'real' : null) : null),
});

export function inMode(id) {
  const asset = assetById(id);
  return Boolean(asset) && (asset.kind === 'play') === playMoney();
}

/** The visitor's choice. Ignored in a room with only one kind of money. */
export function setPlayMoney(enabled) {
  if (!canSwitchMoneyMode()) return;
  save(enabled);
  explicit = enabled;
  syncView();
  announce();
}

/** Flips the mode (for a toggle that has no state of its own). */
export const togglePlayMoney = () => setPlayMoney(!playMoney());
