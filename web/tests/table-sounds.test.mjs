import assert from 'node:assert/strict';
import test from 'node:test';
import { showdownSound, tableSoundCues } from '../js/poker/table-sounds.js';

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

test('deals once with blind posts, then sounds only newly committed actions', () => {
  const opened = view(1, 0, null);
  const dealt = view(2, 1, hand(blinds));
  const raised = view(3, 1, hand([...blinds, action('raise', 'preflop', 25)]));
  assert.deepEqual(cues(null, dealt), []);
  assert.deepEqual(cues(opened, dealt), ['blind', 'blind', 'deal']);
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
  assert.deepEqual(cues(past, next), ['call', 'check', 'collect', 'board', 'check', 'bet', 'call', 'collect', 'board', 'bet', 'fold', 'collect']);
  assert.deepEqual(cues(next, { ...next, revision: 11 }), []);
});

test('all-in runout sounds each street without fabricating actions', () => {
  const past = view(5, 1, hand(blinds));
  const next = view(6, 1, hand([...blinds, action('all_in', 'preflop', 100)], 5, { finished: true }));
  assert.deepEqual(cues(past, next), ['all_in', 'collect', 'board', 'board', 'board']);
  assert.equal(showdownSound({ showdown: true }, 0), 'reveal');
  assert.equal(showdownSound({ showdown: false }, 0), null);
  assert.equal(showdownSound({ showdown: true }, 1), 'award');
  assert.equal(showdownSound({ showdown: true }, 2), 'award');
  assert.equal(showdownSound({ showdown: false }, 1), 'award');
});

test('seat changes are independent, and reconnects do not replay old betting', () => {
  const past = view(1, 0, null);
  const staleHand = hand([action('small_blind', 'preflop', 5, 1000), action('fold', 'preflop', 0, 1001)]);
  assert.deepEqual(cues(past, view(4, 1, staleHand, ['a', 'c'])), ['leave', 'join']);
  const resumed = view(5, 1, hand([...staleHand.actions, action('bet', 'flop', 10, 2500), action('call', 'flop', 10)], 3));
  assert.deepEqual(cues(past, resumed), ['call']);
});
