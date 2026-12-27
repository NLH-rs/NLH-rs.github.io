import assert from 'node:assert/strict';
import test from 'node:test';
import { roomCopy, setRoomCopy } from '../js/core/room-copy.js';
import { applyRoomDesign } from '../js/core/room-design.js';

test('regional room copy falls back per field and is replaced on a new response', () => {
  setRoomCopy({
    'pt-br': { name: 'Brasil', description: '' },
    pt: { name: 'Clube', tagline: 'Pôquer', links: { '/rules': 'Regras' }, messages: { 'title.cashGames': 'Mesas' } },
  });
  assert.equal(roomCopy('pt-BR', 'name', 'Room'), 'Brasil');
  assert.equal(roomCopy('pt-BR', 'tagline', 'Poker'), 'Pôquer');
  assert.equal(roomCopy('pt-BR', 'description', 'Welcome'), '');
  assert.equal(roomCopy('pt-BR', 'links', 'Rules', '/rules'), 'Regras');
  assert.equal(roomCopy('pt-BR', 'messages', 'Tables', 'title.cashGames'), 'Mesas');
  assert.equal(roomCopy('fr', 'name', 'Room'), 'Room');
  setRoomCopy({});
  assert.equal(roomCopy('pt-BR', 'name', 'Room'), 'Room');
});

test('design roles apply numeric values only, and omitted values restore defaults', () => {
  const applied = new Map();
  const style = { setProperty: applied.set.bind(applied), removeProperty: applied.delete.bind(applied) };
  applyRoomDesign(style, {
    shape: { surface: 32, border: 0, unknown: 1 },
    layout: { page_width: 1440, gap: 'url(https://example.test)', control: 900 },
    elevation: { overlay: 12 },
  });
  assert.deepEqual(Object.fromEntries(applied), { '--edge': '0px', '--r-surface': '32px', '--page-w': '1440px', '--lift-overlay': '12px' });
  applyRoomDesign(style, null);
  assert.equal(applied.size, 0);
});
