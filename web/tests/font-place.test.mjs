import assert from 'node:assert/strict';
import test from 'node:test';
import { capShift } from '../js/core/font-place.js';

test('text is lowered by how far its capitals sit above the middle of the line box', () => {
  assert.equal(capShift({ ascent: 67, descent: 32, cap: 73, size: 100 }), 0.19, 'Rockwell');
  assert.equal(capShift({ ascent: 110, descent: 30, cap: 72, size: 100 }), -0.04, 'Arial Black goes up');
  assert.equal(capShift({ ascent: 80, descent: 20, cap: 60, size: 100 }), 0);
  assert.equal(capShift({ ascent: 10, descent: 90, cap: 70, size: 100 }), 0.25, 'a broken font moves no further than this');
  assert.equal(capShift({ ascent: undefined, descent: undefined, cap: 70, size: 100 }), 0, 'no metrics, no move');
});
