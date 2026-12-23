import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = new URL('https://room.test/');
globalThis.localStorage = { getItem: () => null };
const invitations = await import('../js/core/invitations.js');
const { playerNumber, invitationLink, captureInvitation, clearInvitation } = invitations;

test('only canonical decimal player numbers are invitations', () => {
  for (const search of ['?', '?0', '?-2', '?001', '?123&foo', '?9007199254740992', '?request=123']) {
    assert.equal(playerNumber(search), null);
  }
  assert.equal(playerNumber('?123'), 123);
  assert.equal(invitationLink('/table/game?key=secret#token', 123), 'https://room.test/table/game?123');
});

test('an invitation survives navigation and is consumed once', () => {
  const storage = new Map();
  globalThis.sessionStorage = { setItem: storage.set.bind(storage), getItem: storage.get.bind(storage), removeItem: storage.delete.bind(storage) };
  captureInvitation('?456');
  captureInvitation('');
  assert.equal(invitations.invitedBy, 456);
  clearInvitation();
  captureInvitation('');
  assert.equal(invitations.invitedBy, null);
});

test('a shared hand invites through ref, next to its own query', () => {
  const { invitationNumber } = invitations;
  assert.equal(invitationNumber('?step=3&theme=dark&ref=123'), 123);
  assert.equal(invitationNumber('?123'), 123);
  for (const search of ['', '?step=3', '?ref=', '?ref=0', '?ref=abc', '?ref=12%2634']) assert.equal(invitationNumber(search), null, search);
});
