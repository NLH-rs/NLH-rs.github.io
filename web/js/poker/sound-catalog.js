// Version-relative URLs work in standalone, path-routed and hosted builds.
// The profile names select existing synthesized fallbacks, not other files.
export const soundProfiles = Object.freeze({
  deal: 'deal', hole: 'board', flip: 'reveal', flop: 'board', turn: 'board', river: 'board', shuffle: 'deal',
  fold: 'fold', blind: 'blind', check: 'check', call: 'call', bet: 'bet',
  raise: 'raise', 'three-bet': 'raise', 'four-bet': 'raise', 'all-in': 'all_in',
  'pot-sweep': 'collect', 'pot-split': 'award', slider: 'check', 'quick-bet': 'call',
  'your-turn': 'your-turn', reminder: 'hurry', 'pre-action': 'check', tick: 'check',
  urgent: 'hurry', timeout: 'leave', runout: 'deal', showdown: 'reveal',
  'win-small': 'award', 'win-big': 'award', 'win-huge': 'award', tie: 'award',
  lose: 'leave', rare: 'reveal', sit: 'join', stand: 'leave', click: 'check',
  tournament: 'game-start', level: 'game-start', rebuy: 'bet', bust: 'leave',
  prizes: 'award', disconnect: 'leave', reconnect: 'join',
});

// Reserved recordings: no independent event in the current client/protocol.
// Do not request or play them in response to a vaguely similar event.
// rabbit, time-bank, chat, bounty
export function soundURL(cue) {
  return Object.hasOwn(soundProfiles, cue) ? new URL(`../../art/sounds/${cue}.mp3`, import.meta.url) : null;
}
