// A live table has two seat maps: the current seats used by commands and
// the people dealt into the displayed hand. Never identify a winner by the
// player who happened to take that seat after settlement.
import { buildResult } from './showdown.js';

const ACTION_TAG = new Map([
  ['small_blind', 'sb'], ['big_blind', 'bb'], ['ante', 'ante'], ['fold', 'fold'],
  ['check', 'check'], ['call', 'call'], ['bet', 'bet'], ['raise', 'raise'], ['all_in', 'allin'],
]);

function actionsOf(hand, previous) {
  const tags = new Map();
  if (!hand || hand.finished) return tags;
  const log = hand.actions ?? [];
  const last = log.at(-1);
  // Show the action that closed the street until someone acts on the next.
  if (last && previous && previous.street !== hand.street && last.street !== hand.street) {
    const tag = ACTION_TAG.get(last.kind);
    if (tag) tags.set(last.seat, tag);
  }
  for (const entry of log) {
    const tag = ACTION_TAG.get(entry.kind);
    if (entry.street === hand.street && tag) tags.set(entry.seat, tag);
  }
  return tags;
}

function resultOf(hand) {
  if (!hand?.finished) return null;
  const shown = new Map();
  hand.players.forEach((p, seat) => {
    if (p?.hand) shown.set(seat, { hand: p.hand, best: p.best ?? null });
  });
  return buildResult({ showdown: hand.showdown && shown.size > 0, shown, pots: hand.pots });
}

/** Derive one snapshot without mutating the live feed or retaining older hands. */
export function tableModel(view, previous = null) {
  const table = view.table;
  const cash = view.tournament == null;
  const id = cash ? view.id : `${view.tournament}:${table.id}`;
  const handNumber = table.hand_number ?? 0;
  const before = previous?.id === id && previous.handNumber === handNumber ? previous : null;
  const hand = table.hand ?? null;
  const names = view.names ?? {};
  const occupants = table.seats.map((seat, index) => {
    if (!hand?.finished || !hand.players[index]?.occupied) return seat;
    const dealt = table.dealt?.[index];
    if (seat && seat.player === dealt) return seat;
    const old = before?.occupants[index];
    const known = old && old.player === dealt;
    return {
      player: dealt, name: names[dealt] ?? (known ? before.names[dealt] ?? old.name : null),
      agent: known && old.agent, stack: 0, in_hand: false, gone: true,
    };
  });
  return {
    id, kind: cash ? 'cash' : 'tournament', revision: view.revision, names, occupants,
    seats: table.seats, you: table.you ?? null, button: table.button ?? hand?.button ?? null,
    hand, handNumber, handLive: Boolean(table.hand_live), handEndedAt: table.hand_ended_at ?? null,
    turnStartedAt: table.turn_started_at ?? null, deadline: view.turn_deadline ?? null,
    lastHand: view.last_hand ?? null, game: view.game ?? null, buyIn: view.buy_in ?? null,
    result: resultOf(hand), actions: actionsOf(hand, before?.hand),
  };
}

export const occupant = (model, seat) => model.occupants[seat];
/** Published live alias from the current snapshot; never reuse an old alias. */
export function seatName(model, seat) {
  const player = occupant(model, seat);
  if (!player) return null;
  if (player.agent && typeof player.agent_alias === 'string' && player.agent_alias) return player.agent_alias;
  return model.names[player.player] ?? player.name ?? null;
}
export const isHero = (model, seat) => model.you === seat && !occupant(model, seat)?.gone;
export const playerOf = (model, seat) => model.hand?.players?.[seat] ?? null;
export const myTurn = m => m.you !== null && m.handLive && m.hand?.actor === m.you;
export const turnKey = m => m && myTurn(m)
  ? `${m.handNumber}:${m.hand.street}:${m.you}:${m.hand.actions?.length}:${m.turnStartedAt}` : null;

export function turnTime({ deadline, turnStartedAt }, now) {
  const left = Math.max(0, deadline - now);
  const duration = Math.max(1, deadline - (turnStartedAt ?? deadline - 30_000));
  return { left, fraction: Math.min(1, left / duration), low: left < 8_000 };
}

/** Chips in front of each seat this street, and the pot already collected. */
export function wagers({ hand }) {
  if (!hand || hand.finished) return { bets: [], collected: 0 };
  const bets = hand.players.map(p => p?.occupied ? p.street_bet : 0);
  return { bets, collected: hand.pot - bets.reduce((a, b) => a + b, 0) };
}
