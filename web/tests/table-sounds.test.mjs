import assert from 'node:assert/strict';
import { readdirSync, statSync } from 'node:fs';
import test from 'node:test';
import { soundProfiles, soundURL } from '../js/poker/sound-catalog.js';
import { showdownSound, tableSoundCues, tournamentSoundCues, turnClockSound } from '../js/poker/table-sounds.js';

const now = 10000;
const view = (revision, handNumber, hand, seats = ['a', 'b']) => ({
  id: 'table', revision, handNumber, hand, seats: seats.map((player) => player ? { player } : null),
});
const hand = (actions, n = 0, extra = {}) => ({
  actions, board: [0, 1, 2, 3, 4].slice(0, n), players: [], ...extra,
});
const action = (kind, street = 'preflop', amount = 0, at = now) => ({ kind, street, amount, at });
const blinds = [action('small_blind', 'preflop', 5), action('big_blind', 'preflop', 10)];
const cues = (before, next) => tableSoundCues(before, next, now);

test('every sound event resolves to a bundled recording; unimplemented events stay silent', () => {
  const files = readdirSync(new URL('../art/sounds/', import.meta.url)).filter((file) => file.endsWith('.mp3'));
  const reserved = ['bounty', 'chat', 'rabbit', 'time-bank'];
  assert.deepEqual(files.sort(), [...Object.keys(soundProfiles), ...reserved].map((cue) => `${cue}.mp3`).sort());
  for (const cue of Object.keys(soundProfiles)) assert.ok(statSync(soundURL(cue)).size > 350);
  for (const cue of reserved) assert.equal(soundURL(cue), null);
});

test('deals once with blind posts, then sounds only newly committed actions', () => {
  const opened = view(1, 0, null);
  const dealt = view(2, 1, hand(blinds));
  const raised = view(3, 1, hand([...blinds, action('raise', 'preflop', 25)]));
  assert.deepEqual(cues(null, dealt), []);
  assert.deepEqual(cues(opened, dealt), ['shuffle', 'blind', 'blind', 'deal']);
  assert.deepEqual(cues(dealt, raised), ['raise']);
  assert.deepEqual(cues(raised, { ...raised }), []);
  assert.deepEqual(cues(raised, { ...raised, revision: 4 }), []);
  assert.deepEqual(cues(raised, dealt), []);
});

test('coalesced updates preserve the order of checks, wagers, a fold and street deals', () => {
  const past = view(5, 1, hand(blinds, 0, { players: [{ street_bet: 5 }, { street_bet: 10 }] }));
  const next = view(10, 1, hand([
    ...blinds, action('call', 'preflop', 5), action('check'),
    action('check', 'flop'), action('bet', 'flop', 20), action('call', 'flop', 20),
    action('bet', 'turn', 40), action('fold', 'turn'),
  ], 4, { finished: true, returns: [{ amount: 40 }] }));
  assert.deepEqual(cues(past, next), ['call', 'check', 'pot-sweep', 'flop', 'check', 'bet', 'call', 'pot-sweep', 'turn', 'bet', 'fold']);
  assert.deepEqual(cues(next, { ...next, revision: 11 }), []);
});

test('all-in runout sounds each street without fabricating actions', () => {
  const past = view(5, 1, hand(blinds));
  const next = view(6, 1, hand([...blinds, action('all_in', 'preflop', 100)], 5, { finished: true, showdown: true }));
  assert.deepEqual(cues(past, next), ['all-in', 'runout', 'pot-sweep', 'flop', 'turn', 'river']);
  const river = view(7, 1, hand([...blinds, action('all_in', 'river', 100)], 5, { finished: true, showdown: true }));
  assert.deepEqual(cues(past, river), ['flop', 'turn', 'river', 'all-in']);
});

test('seat changes are independent, and reconnects do not replay old betting', () => {
  const past = view(1, 0, null);
  const staleHand = hand([action('small_blind', 'preflop', 5, 1000), action('fold', 'preflop', 0, 1001)]);
  assert.deepEqual(cues(past, view(4, 1, staleHand, ['a', 'c'])), ['stand', 'sit']);
  assert.deepEqual(cues(past, { ...view(4, 1, staleHand, ['a', 'c']), kind: 'tournament' }), []);
  const resumed = view(5, 1, hand([...staleHand.actions, action('bet', 'flop', 10, 2500), action('call', 'flop', 10)], 3));
  assert.deepEqual(cues(past, resumed), ['call']);
});

test('own hole cards sound only on a newly observed deal, not viewer-only refreshes', () => {
  const opened = view(1, 0, null);
  const dealt = { ...view(2, 1, hand(blinds, 0, { players: [{ hole_cards: [0, 51] }] })), you: 0 };
  assert.deepEqual(cues(opened, dealt), ['shuffle', 'blind', 'blind', 'hole']);
  assert.deepEqual(cues({ ...dealt, you: null }, { ...dealt, revision: 3 }), []);
});

test('preflop re-raises are counted from the log, excluding a short shove', () => {
  const raise = (to, kind = 'raise') => ({ ...action(kind, 'preflop', to), to });
  const early = [...blinds, raise(25), raise(35, 'all_in')];
  const past = view(5, 1, hand(early, 0, { big_blind: 10 }));
  const next = view(6, 1, hand([...early, raise(55), raise(105), raise(200)], 0, { big_blind: 10 }));
  assert.deepEqual(cues(past, next), ['three-bet', 'four-bet', 'four-bet']);
});

test('only a fresh authoritative timeout marker adds the timeout cue in either mode', () => {
  const timedOut = { ...action('check'), timed_out: true };
  const stale = { ...action('fold', 'preflop', 0, 1000), timed_out: true };
  const notMarked = { ...action('fold'), timed_out: 'true' };
  const past = view(5, 1, hand(blinds));
  const next = view(6, 1, hand([...blinds, stale, timedOut, action('check'), notMarked]));
  for (const kind of ['cash', 'tournament']) {
    assert.deepEqual(cues({ ...past, kind }, { ...next, kind }), ['timeout', 'check', 'fold']);
  }
  const oldProtocol = view(6, 1, hand([...blinds, action('check')]));
  past.seats[0].missed_turns = 0;
  oldProtocol.seats[0].missed_turns = 1;
  assert.deepEqual(cues(past, oldProtocol), ['check'], 'no cue inferred from a seat counter');
  assert.deepEqual(cues(next, { ...next, revision: 7 }), []);
});

test('showdown cues distinguish the shown player, pots split, and the size of their award', () => {
  const shown = new Map([[0, { hand: 'four_of_a_kind' }], [1, { hand: 'pair' }]]);
  const step = (...winners) => ({ winners: winners.map(([seat, amount]) => ({ seat, amount })) });
  const result = { showdown: true, shown, steps: [step([0, 100]), step([0, 100], [2, 100])] };
  assert.deepEqual(showdownSound(result, 0, 0, 10), ['showdown', 'flip', 'rare']);
  assert.deepEqual(showdownSound(result, 0, null, 10), ['showdown', 'flip']);
  assert.deepEqual(showdownSound(result, 1, 0, 10), ['pot-sweep', 'win-big']);
  assert.deepEqual(showdownSound(result, 1, 0, 1), ['pot-sweep', 'win-huge']);
  assert.deepEqual(showdownSound(result, 1, 0, 100), ['pot-sweep', 'win-small']);
  assert.deepEqual(showdownSound(result, 2, 0, 10), ['pot-split', 'tie']);
  assert.deepEqual(showdownSound(result, 2, 1, 10), ['pot-split', 'lose']);
  assert.deepEqual(showdownSound(result, 2, null, 10), ['pot-split']);
  assert.deepEqual(showdownSound({ ...result, showdown: false }, 0, 0, 10), []);
  assert.deepEqual(showdownSound({ ...result, showdown: false }, 2, 1, 10), ['pot-split']);
});

test('tournament overview only cues new levels, own eliminations, and an actual prize', () => {
  const before = { phase: 'running', entrants: [{ player: 'a', place: null }], blind_level: { level: 1 } };
  const level = { ...before, blind_level: { level: 2 } };
  const bust = { ...before, entrants: [{ player: 'a', place: 2 }] };
  const paid = { ...bust, phase: 'finished', standings: [{ player: 'a', prize: 10 }] };
  assert.deepEqual(tournamentSoundCues(null, level, 'a'), []);
  assert.deepEqual(tournamentSoundCues(before, level, 'a'), ['level']);
  assert.deepEqual(tournamentSoundCues(level, level, 'a'), []);
  assert.deepEqual(tournamentSoundCues(before, bust, 'a'), ['bust']);
  assert.deepEqual(tournamentSoundCues(before, paid, 'a'), ['prizes']);
  assert.deepEqual(tournamentSoundCues(paid, paid, 'a'), []);
  assert.deepEqual(tournamentSoundCues(before, paid, 'b'), []);
});

test('the clock reports only the current reminder, urgent or final tick band', () => {
  assert.equal(turnClockSound(16000), null);
  assert.deepEqual(turnClockSound(15000), { key: 'reminder', cue: 'reminder' });
  assert.deepEqual(turnClockSound(12000), { key: 'reminder', cue: 'reminder' });
  assert.deepEqual(turnClockSound(7900), { key: 8, cue: 'tick' });
  assert.deepEqual(turnClockSound(2500), { key: 3, cue: 'urgent' });
  assert.deepEqual(turnClockSound(1200), { key: 2, cue: 'urgent' });
  assert.equal(turnClockSound(0), null);
});
