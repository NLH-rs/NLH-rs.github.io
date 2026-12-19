// Turns a recorded hand (GET /v1/hands/{id}) into frames a replay can step
// through: the deal, every blind and action, the all-in reveal, each street's
// cards, and the result. Pure data in, pure data out.

const STREETS = ['preflop', 'flop', 'turn', 'river'];

/**
 * A frame is the whole table after one event:
 *   kind      'deal' | 'action' | 'runout' | 'street' | 'result'
 *   street    the street in play
 *   action    the recorded action (kind 'action')
 *   board     community cards shown so far
 *   pot       chips in the pot (the bets in front of seats included)
 *   seats     by seat index: { stack, bet, folded, allIn, last }
 *   actor     seat that just acted, or null
 *   runout    the remaining board runs automatically; tabled cards are visible
 *   beforeRunout  keep opponents' tabled hands hidden until the runout reveal
 *   result    (kind 'result') { payouts: {seat: chips}, returns: {seat: chips}, showdown }
 */
export function buildReplay(hand) {
  const dealt = [...hand.seats].sort((a, b) => a.seat - b.seat);
  const state = new Map(dealt.map((s) => [s.seat, { stack: s.stack, bet: 0, committed: 0, folded: false, allIn: false, last: null }]));
  const frames = [];
  let board = [];
  let pot = 0;
  let street = 'preflop';
  let runout = false;

  const snapshot = (kind, extra = {}) => {
    const seats = {};
    for (const [seat, st] of state) seats[seat] = { ...st };
    frames.push({ index: frames.length, kind, street, board: [...board], pot, seats, actor: null, runout, ...extra });
  };

  snapshot('deal');

  /** Moves to `target`, dealing every street on the way (an all-in runout skips actions). */
  const advanceTo = (target) => {
    while (STREETS.indexOf(street) < STREETS.indexOf(target)) {
      street = STREETS[STREETS.indexOf(street) + 1];
      const cards = hand.streets?.[street];
      if (!cards) break;
      for (const st of state.values()) {
        st.bet = 0;
        st.last = st.folded ? 'fold' : null;
      }
      board = [...board, ...cards];
      snapshot('street');
    }
  };

  for (const action of hand.actions) {
    advanceTo(action.street);
    const st = state.get(action.seat);
    st.stack -= action.amount;
    st.committed += action.amount;
    st.bet = action.to;
    st.last = action.type;
    if (action.type === 'fold') st.folded = true;
    if ((st.stack === 0 || action.type === 'all_in') && !st.folded) st.allIn = true;
    pot = action.pot;
    snapshot('action', { action, actor: action.seat });
  }

  // An all-in doesn't itself close betting: opponents may still have a call
  // or fold to make, or enough chips to play a side pot on a later street.
  // Only the end of the action log can start an automatic board runout.
  const showdown = dealt.some((s) => s.shown);
  const live = [...state.values()].filter((s) => !s.folded);
  const nextStreet = STREETS[STREETS.indexOf(street) + 1];
  if (hand.actions.length && showdown && hand.streets?.[nextStreet]?.length &&
      live.length > 1 && live.filter((s) => !s.allIn).length < 2) {
    for (const frame of frames) frame.beforeRunout = true;
    runout = true;
    snapshot('runout');
  }
  for (const s of ['flop', 'turn', 'river']) if (hand.streets?.[s]) advanceTo(s);

  // The result: pots paid out, an uncalled bet back to its owner, bets swept in.
  const payouts = {};
  for (const p of hand.pots) {
    for (const w of p.winners) {
      payouts[w.seat] = (payouts[w.seat] ?? 0) + w.amount;
    }
  }
  const contested = hand.pots.reduce((sum, p) => sum + p.amount, 0) + (hand.rake ?? 0);
  const returns = {};
  if (pot > contested) {
    const [owner] = [...state].sort(([, a], [, b]) => b.committed - a.committed)[0];
    returns[owner] = pot - contested;
  }
  for (const [seat, st] of state) {
    st.bet = 0;
    st.stack += (payouts[seat] ?? 0) + (returns[seat] ?? 0);
  }
  if (showdown) street = 'showdown';
  pot = 0;
  snapshot('result', { result: { payouts, returns, showdown } });
  return { seats: dealt, frames };
}

/**
 * The hole cards to draw for `seat` in `frame`: two cards, two backs (null),
 * or null for nothing. The server returns cards only when the viewer may see
 * them (their own, those tabled at showdown, everyone's once `reveal` is
 * 'all'). Tabled cards turn over once betting ends before an automatic runout,
 * or at the result when the last action was on the river.
 */
export function holeCards(hand, seat, frame, me) {
  const st = frame.seats[seat.seat];
  const own = me !== null && seat.player === me;
  let cards = [null, null];
  if (seat.cards) {
    const publicCards = hand.reveal === 'all' && !(seat.shown && frame.beforeRunout);
    if (own || publicCards || (!st.folded && seat.shown && (frame.runout || frame.kind === 'result'))) cards = seat.cards;
  }
  // A folded hand is mucked: only the viewer's own, or a fully revealed one, stays on view.
  if (st.folded && cards[0] === null) return null;
  if (st.folded && !own && hand.reveal !== 'all') return null;
  return cards;
}

/** How many hands turn face up between these two frames, for this viewer. */
export function replayFlips(hand, before, frame, viewer) {
  return hand.seats.filter((seat) =>
    holeCards(hand, seat, before, viewer)?.[0] == null &&
    holeCards(hand, seat, frame, viewer)?.[0] != null).length;
}
