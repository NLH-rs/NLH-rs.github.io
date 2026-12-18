import assert from 'node:assert/strict';
import test from 'node:test';
import { BLACK, WHITE, contrast, parseHex, readableOn } from '../js/core/contrast.js';

test('parseHex reads #rgb and #rrggbb and nothing else', () => {
  assert.deepEqual(parseHex('#000'), [0, 0, 0]);
  assert.deepEqual(parseHex('#fFf'), [255, 255, 255]);
  assert.deepEqual(parseHex('#ffcb42'), [255, 203, 66]);
  for (const bad of ['ffcb42', '#ffcb4', '#ffcb42ff', 'rgb(0 0 0)', 'red', '', null, undefined, 7]) assert.equal(parseHex(bad), null, String(bad));
});

test('contrast follows WCAG 2: 21 for black on white, 1 for equal colours', () => {
  assert.equal(contrast('#000000', '#ffffff'), 21);
  assert.equal(contrast('#ffffff', '#000000'), 21);
  assert.equal(contrast('#336699', '#336699'), 1);
  assert.equal(contrast('#336699', 'blue'), null);
  // Known reference value: #777 on white is 4.48:1.
  assert.ok(Math.abs(contrast('#777777', '#ffffff') - 4.48) < 0.01);
});

test('readableOn picks black on light colours and white on dark ones', () => {
  assert.equal(readableOn('#ffffff'), BLACK);
  assert.equal(readableOn('#ffcb42'), BLACK, 'the default yellow');
  assert.equal(readableOn('#ffff00'), BLACK, 'saturated yellow');
  assert.equal(readableOn('#000000'), WHITE);
  assert.equal(readableOn('#000080'), WHITE, 'dark blue');
  assert.equal(readableOn('#0000ff'), WHITE);
  assert.equal(readableOn('#fff'), BLACK, 'short form');
  assert.equal(readableOn('not a colour'), null);
});

test('the chosen text always reaches 4.5:1 on any colour of the sRGB cube', () => {
  const steps = [0, 51, 102, 153, 204, 255];
  for (const r of steps) for (const g of steps) for (const b of steps) {
    const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
    assert.ok(contrast(hex, readableOn(hex)) >= 4.5, hex);
  }
});
