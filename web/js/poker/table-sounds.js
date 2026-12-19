// Derive live cues from the server's append-only action log, not button
// clicks or guesses about the previous actor. Push and command responses
// can contain the same action; polling can contain several at once.

const STREET_CARDS = new Map([['preflop', 0], ['flop', 3], ['turn', 4], ['river', 5]]);
const ACTION_CUE = new Map([
  ['small_blind', 'blind'], ['big_blind', 'blind'], ['ante', 'blind'],
  ['fold', 'fold'], ['check', 'check'], ['call', 'call'], ['bet', 'bet'], ['raise', 'raise'], ['all_in', 'all_in'],
]);
// The fallback poll runs every 2.5–3 s. Include a live poll's actions, but
// don't play a long stale history after a reconnect or a background tab.
export const isRecentTableEvent = (at, now) => !at || now - at <= 5000;

export function tableSoundCues(before, next, now) {
  if (!before || before.id !== next.id || next.revision <= before.revision) return [];
  const cues = [];
  if (before.seats.some((seat, i) => seat && next.seats[i]?.player !== seat.player)) cues.push('leave');
  if (next.seats.some((seat, i) => seat && before.seats[i]?.player !== seat.player)) cues.push('join');

  const hand = next.hand;
  if (!hand) return cues;
  const sameHand = Boolean(before.hand) && before.handNumber === next.handNumber;
  if (sameHand && before.hand.finished) return cues;
  const actions = hand.actions ?? [];
  const lastAt = actions.at(-1)?.at || (hand.finished ? next.handEndedAt : next.turnStartedAt);
  if (!isRecentTableEvent(lastAt, now)) return cues;

  const start = sameHand ? (before.hand.actions?.length ?? 0) : 0;
  const freshDeal = !sameHand && isRecentTableEvent(actions[0]?.at, now);
  let deal = freshDeal;
  let cards = sameHand ? before.hand.board.length : 0;
  let wagers = sameHand && before.hand.players.some((player) => player?.street_bet > 0);
  const advance = (count) => {
    while (cards < count) {
      if (wagers) cues.push('collect');
      cues.push('board');
      wagers = false;
      cards = cards === 0 ? 3 : cards + 1; // the flop is one deal, not three
    }
  };
  for (const action of actions.slice(start)) {
    const street = STREET_CARDS.get(action.street) ?? cards;
    if (isRecentTableEvent(action.at, now)) {
      const cue = ACTION_CUE.get(action.kind);
      if (deal && cue !== 'blind') {
        cues.push('deal');
        deal = false;
      }
      advance(street);
      if (cue) cues.push(cue);
    } else {
      // Advance silently through stale streets; a recent wager should not
      // sound as though it followed a just-dealt board after reconnecting.
      if (street > cards) wagers = false;
      cards = Math.max(cards, street);
    }
    wagers ||= action.amount > 0;
  }
  if (deal) cues.push('deal');
  advance(hand.board.length);
  const oldReturns = sameHand ? (before.hand.returns?.length ?? 0) : 0;
  if (oldReturns < (hand.returns?.length ?? 0) && (sameHand || freshDeal)) {
    cues.push('collect');
  }
  return cues;
}

/** The same phase that reveals hands or moves a pot on the felt. */
export function showdownSound(result, phase) {
  if (phase > 0) return 'award';
  return result.showdown ? 'reveal' : null;
}
