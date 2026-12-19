// Replay audio follows the frame actually being played, not the hand's age
// or a catch-up diff across everything the viewer skipped.
import { replayFlips } from './replay.js';
import { actionSoundCue, showdownSound } from './table-sounds.js';

const faceUp = (cards) => cards?.[0] != null;

export function replaySoundCues(hand, before, frame, viewer) {
  if (frame.kind === 'deal') {
    const own = hand.seats.find((seat) => seat.player === viewer);
    return ['shuffle', faceUp(own?.cards) ? 'hole' : 'deal'];
  }
  if (!before || frame.index !== before.index + 1) return [];
  if (frame.kind === 'action') {
    const { action } = frame;
    if (action.timed_out === true) return ['timeout'];
    const cue = actionSoundCue(action.type);
    if (!cue) return [];
    return [cue !== 'blind' && frame.seats[action.seat].allIn ? 'all-in' : cue];
  }
  if (frame.kind === 'runout') return replayFlips(hand, before, frame, viewer) ? ['runout', 'flip'] : ['runout'];
  if (frame.kind === 'street') {
    const sweep = Object.values(before.seats).some((s) => s.bet > 0);
    return sweep ? ['pot-sweep', frame.street] : [frame.street];
  }
  return []; // Result sounds follow each pot's animation instead.
}

export function replayResultCues(hand, before, frame, result, phase, viewer) {
  if (!before || frame.index !== before.index + 1) return [];
  const you = hand.seats.find((seat) => seat.player === viewer)?.seat;
  const cues = showdownSound(result, phase, you, hand.big_blind);
  return phase || replayFlips(hand, before, frame, viewer) ? cues : cues.filter((cue) => cue !== 'flip');
}
