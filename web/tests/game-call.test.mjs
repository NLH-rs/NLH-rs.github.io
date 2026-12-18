import assert from 'node:assert/strict';
import test from 'node:test';
import { callAction, gameCalls } from '../js/core/game-call.js';

const memory = () => {
  const map = new Map();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

test('a tournament calls once, when it is seen to go from registering to running with a table', () => {
  const storage = memory();
  const calls = gameCalls(storage);
  assert.deepEqual(calls.tournaments([{ id: 't1', phase: 'registering', table: null }]), []);
  assert.deepEqual(calls.tournaments([{ id: 't1', phase: 'running', table: null }]), [], 'no table yet');
  assert.deepEqual(calls.tournaments([{ id: 't1', phase: 'running', table: 2 }]).map((tn) => tn.table), [2]);
  assert.deepEqual(calls.tournaments([{ id: 't1', phase: 'running', table: 3 }]), [], 'rebalancing does not call again');
  // A reload in the same tab does not call again, even if registering is seen once more.
  const again = gameCalls(storage);
  again.tournaments([{ id: 't1', phase: 'registering', table: null }]);
  assert.deepEqual(again.tournaments([{ id: 't1', phase: 'running', table: 0 }]), []);
});

test('a tournament already running when first seen does not call', () => {
  const calls = gameCalls(memory());
  assert.deepEqual(calls.tournaments([{ id: 't2', phase: 'running', table: 0 }]), []);
});

test('a cash table calls once when its first hand is dealt, and again only after the player sat down anew', () => {
  const calls = gameCalls(memory());
  assert.equal(calls.table('c1', true), false, 'already playing when first seen');
  assert.equal(calls.table('c2', false), false);
  assert.equal(calls.table('c2', true), true, 'the second player arrived');
  assert.equal(calls.table('c2', false), false);
  assert.equal(calls.table('c2', true), false, 'the next hand does not call');
  calls.tables(['c1']); // left c2
  assert.equal(calls.table('c2', false), false);
  assert.equal(calls.table('c2', true), true, 'a new seating calls again');
});

test('only a free player is moved; others get a notice, the player at that table nothing', () => {
  const base = { target: '/table/a', current: '/', atTable: false, busy: false, autoOpen: true, lastOpen: 0, now: 100_000 };
  assert.equal(callAction(base), 'open');
  assert.equal(callAction({ ...base, current: '/table/a' }), 'quiet');
  assert.equal(callAction({ ...base, current: '/table/b', atTable: true }), 'notify', 'multi-tabling');
  assert.equal(callAction({ ...base, busy: true }), 'notify', 'dialog or typing');
  assert.equal(callAction({ ...base, autoOpen: false }), 'notify');
  assert.equal(callAction({ ...base, lastOpen: 95_000 }), 'notify', 'two games starting together open one');
});
