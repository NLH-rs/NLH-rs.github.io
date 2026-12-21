import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.document = { documentElement: {} };
globalThis.location = new URL('https://room.example/');
globalThis.localStorage = { getItem: () => null };
const { tableModel, occupant, isHero, myTurn, seatName, wagers } = await import('../js/poker/table-model.js');

const first = {
  tournament: 'cup', names: { a: 'Ann', b: 'Bo' }, revision: 1,
  table: {
    id: 0, hand_number: 2, hand_live: true, you: 0,
    seats: [{ player: 'a', stack: 100 }, { player: 'b', stack: 100 }],
    hand: {
      actor: 0, street: 'flop', pot: 30,
      actions: [{ seat: 0, kind: 'check', street: 'flop' }, { seat: 1, kind: 'bet', street: 'flop' }],
      players: [{ occupied: true, street_bet: 0 }, { occupied: true, street_bet: 10 }],
    },
  },
};

test('a replacement seat cannot take credit for the previous hand, even on a cold load', () => {
  const previous = tableModel(first);
  const result = {
    ...first, names: { c: 'Chris', b: 'Bo' }, revision: 3,
    table: {
      ...first.table, hand_live: false, seats: [{ player: 'c', stack: 500 }, first.table.seats[1]],
      dealt: ['a', 'b'],
      hand: { ...first.table.hand, finished: true, actor: null, pots: [{ amount: 30, winners: [{ seat: 0, amount: 30 }] }] },
    },
  };
  const model = tableModel(result, previous);
  assert.equal(model.seats[0].player, 'c');
  assert.equal(occupant(model, 0).player, 'a');
  assert.equal(occupant(model, 0).name, 'Ann');
  assert.ok(!isHero(model, 0));
  assert.equal(model.result.steps[0].winners[0].amount, 30);
  assert.equal(occupant(tableModel(result), 0).player, 'a');
  const otherTable = tableModel({ ...result, table: { ...result.table, id: 1 } }, previous);
  assert.notEqual(occupant(otherTable, 0).name, 'Ann', 'no table-global roster');
  assert.notEqual(otherTable.id, model.id);
  assert.equal(previous.seats[0].player, 'a');
});

test('street actions and collected chips come from the authoritative hand', () => {
  const model = tableModel(first);
  assert.ok(myTurn(model));
  assert.deepEqual([...model.actions], [[0, 'check'], [1, 'bet']]);
  assert.deepEqual(wagers(model), { bets: [0, 10], collected: 20 });
  const turn = structuredClone(first);
  turn.table.hand.actions.push({ seat: 0, kind: 'call', street: 'flop' });
  turn.table.hand.street = 'turn';
  assert.deepEqual([...tableModel(turn, model).actions], [[0, 'call']]);
  turn.table.hand.actions.push({ seat: 1, kind: 'all_in', street: 'turn' });
  assert.deepEqual([...tableModel(turn, model).actions], [[1, 'allin']]);
});

test('live table names follow the current published alias, without caching it', () => {
  const view = structuredClone(first);
  const seat = view.table.seats[0];
  assert.equal(seatName(tableModel(view), 0), 'Ann');
  Object.assign(seat, { agent: true, agent_alias: 'Model A' });
  const playing = tableModel(view);
  assert.equal(seatName(playing, 0), 'Model A');
  seat.agent_alias = 'Model B';
  assert.equal(seatName(tableModel(view, playing), 0), 'Model B');
  delete seat.agent_alias;
  assert.equal(seatName(tableModel(view, playing), 0), 'Ann');
  Object.assign(seat, { agent: false, agent_alias: 'Model B' });
  assert.equal(seatName(tableModel(view, playing), 0), 'Ann');
});
