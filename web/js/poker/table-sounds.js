// Derive live cues from the server's append-only action log, not button
// clicks or guesses about the previous actor. Push and command responses
// can contain the same action; polling can contain several at once.

const STREET_CARDS = new Map([['preflop', 0], ['flop', 3], ['turn', 4], ['river', 5]]);
const BOARD_CUE = { 3: 'flop', 4: 'turn', 5: 'river' };
const ACTION_CUE = new Map([
  ['small_blind', 'blind'], ['big_blind', 'blind'], ['ante', 'blind'],
  ['fold', 'fold'], ['check', 'check'], ['call', 'call'], ['bet', 'bet'], ['raise', 'raise'], ['all_in', 'all-in'],
]);
export const actionSoundCue = (kind) => ACTION_CUE.get(kind);
// The fallback poll runs every 2.5–3 s. Include a live poll's actions, but
// don't play a long stale history after a reconnect or a background tab.
export const isRecentTableEvent = (at, now) => !at || now - at <= 5000;

export function tableSoundCues(before, next, now) {
  if (!before || before.id !== next.id || next.revision <= before.revision) return [];
  const cues = [];
  // Tournament tables rebalance and break automatically, not by sit/stand.
  if (next.kind !== 'tournament') {
    if (before.seats.some((seat, i) => seat && next.seats[i]?.player !== seat.player)) cues.push('stand');
    if (next.seats.some((seat, i) => seat && before.seats[i]?.player !== seat.player)) cues.push('sit');
  }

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
  if (freshDeal) cues.push('shuffle');
  let cards = sameHand ? before.hand.board.length : 0;
  let wagers = sameHand && before.hand.players.some((player) => player?.street_bet > 0);
  const hole = next.you != null && hand.players[next.you]?.hole_cards?.length === 2;
  const soundDeal = () => {
    cues.push(hole ? 'hole' : 'deal');
    deal = false;
  };
  const advance = (count) => {
    while (cards < count) {
      if (wagers) cues.push('pot-sweep');
      wagers = false;
      cards = cards === 0 ? 3 : cards + 1; // the flop is one deal, not three
      cues.push(BOARD_CUE[cards]);
    }
  };

  // Preflop the big blind is the first bet. Count full raises from the whole
  // log, even if the latest push includes only the last one. A short shove
  // changes the price but does not count as a full re-raise.
  let price = hand.big_blind;
  let fullRaise = price;
  let bets = 1;
  const lastWager = new Map();
  actions.forEach((action, index) => {
    if (action.amount > 0) lastWager.set(action.seat, index);
  });
  for (const [i, action] of actions.entries()) {
    const street = STREET_CARDS.get(action.street) ?? cards;
    let cue = actionSoundCue(action.kind);
    if (action.street === 'preflop' && (cue === 'raise' || cue === 'all-in') && action.to > price) {
      const increment = action.to - price;
      if (increment >= fullRaise) {
        fullRaise = increment;
        bets += 1;
        if (cue === 'raise' && bets === 3) cue = 'three-bet';
        if (cue === 'raise' && bets >= 4) cue = 'four-bet';
      }
      price = action.to;
    }
    if (i < start) continue;
    if (cue && cue !== 'blind' && lastWager.get(action.seat) === i && hand.players[action.seat]?.all_in) cue = 'all-in';
    if (isRecentTableEvent(action.at, now)) {
      if (deal && cue !== 'blind') soundDeal();
      advance(street);
      if (action.timed_out === true) cues.push('timeout');
      else if (cue) cues.push(cue);
    } else {
      // Advance silently through stale streets; a recent wager should not
      // sound as though it followed a just-dealt board after reconnecting.
      if (street > cards) wagers = false;
      cards = Math.max(cards, street);
    }
    wagers ||= action.amount > 0;
  }
  if (deal) soundDeal();
  // A finished showdown that grew the board beyond the last action's street
  // is an automatic runout. An ordinary river showdown doesn't qualify.
  const lastStreet = STREET_CARDS.get(actions.at(-1)?.street);
  if (hand.finished && hand.showdown && hand.board.length > cards && lastStreet === cards) cues.push('runout');
  advance(hand.board.length);
  return cues;
}

/** The same phase that reveals hands or moves a pot on the felt. */
export function showdownSound(result, phase, you, bigBlind) {
  if (!phase) {
    if (!result.showdown) return [];
    const rare = ['full_house', 'four_of_a_kind', 'straight_flush'].includes(result.shown.get(you)?.hand);
    return rare ? ['showdown', 'flip', 'rare'] : ['showdown', 'flip'];
  }
  const winners = result.steps[phase - 1]?.winners;
  if (!winners?.length) return [];
  const split = winners.length > 1;
  const cues = [split ? 'pot-split' : 'pot-sweep'];
  const won = winners.some((winner) => winner.seat === you);
  const earlierWin = result.steps.slice(0, phase - 1).some((step) => step.winners.some((winner) => winner.seat === you));
  if (won && split) cues.push('tie');
  else if (won && !earlierWin) {
    const total = result.steps.reduce((sum, step) => sum + (step.winners.find((winner) => winner.seat === you)?.amount ?? 0), 0);
    const blinds = bigBlind > 0 ? total / bigBlind : 0;
    cues.push(blinds >= 100 ? 'win-huge' : blinds >= 20 ? 'win-big' : 'win-small');
  } else if (phase === result.steps.length && !earlierWin && result.showdown && result.shown.has(you)) cues.push('lose');
  return cues;
}

export function tournamentSoundCues(before, next, player) {
  if (!before || !next || before.phase !== 'running') return [];
  const cues = [];
  if (next.phase === 'running' && next.blind_level?.level > before.blind_level?.level) cues.push('level');
  const wasIn = before.entrants.some((entry) => entry.player === player && entry.place === null);
  if (next.phase === 'running' && wasIn && next.entrants.some((entry) => entry.player === player && entry.place != null)) cues.push('bust');
  if (next.phase === 'finished') {
    if (next.standings.some((entry) => entry.player === player && entry.prize > 0)) cues.push('prizes');
    else if (wasIn && !next.finished_inactive && next.entrants.some((entry) => entry.player === player && entry.place > 1)) cues.push('bust');
  }
  return cues;
}

/** Current countdown band only: never replay missed seconds after a pause. */
export function turnClockSound(left) {
  if (!(left > 0)) return null;
  const second = Math.ceil(left / 1000);
  if (second <= 10) return { key: second, cue: second <= 4 ? 'urgent' : 'tick' };
  if (left <= 15000) return { key: 'reminder', cue: 'reminder' };
  return null;
}
