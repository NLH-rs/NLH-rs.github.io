import assert from 'node:assert/strict';
import test from 'node:test';
import { playPrompt, promptAddresses, promptDefaults } from '../js/core/agent-prompt.js';
import { LOCALES } from '../js/core/locales.js';
import { payoutChange, validDestination } from '../js/core/payout.js';

import en from '../locales/en.js';
const translate = dictionary => (key, values) => dictionary[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
const t = translate(en);

test('default to a goal for USDC and play money, nothing otherwise', () => {
  assert.deepEqual(promptDefaults(['ETH', 'USDC']), { symbol: 'USDC', limit: '10' });
  assert.deepEqual(promptDefaults(['PLAY'], 'PLAY'), { symbol: 'PLAY', limit: '1000' });
  assert.deepEqual(promptDefaults(['USDC']), { symbol: 'USDC', limit: '10' });
  assert.deepEqual(promptDefaults(['ETH']), { symbol: 'ETH', limit: '' });
  assert.equal(promptDefaults([]).limit, '');
});

test('friend prompt has a bare invitation on both API endpoints and no credentials', () => {
  const addresses = promptAddresses('http://user:pass@127.0.0.1:81/profile?key=secret#token', 1);
  const endpoints = "`curl 'http://127.0.0.1:81/skill.md?1'` or `http://127.0.0.1:81/mcp?1`";
  assert.equal(playPrompt(t, addresses), `Play NLH for me. ${endpoints}`);
  assert.equal(playPrompt(t, addresses, { limit: '1000 PLAY' }), `/goal Keep playing NLH until ±1000 PLAY net profit/loss. ${endpoints}`);
});

test('private prompts have an agent token, with an optional configurable goal', () => {
  const addresses = promptAddresses('https://api.test/');
  const endpoints = '`curl https://api.test/skill.md` or `https://api.test/mcp`';
  assert.equal(playPrompt(t, addresses, { token: 'test-key' }),
    `Play NLH for me. ${endpoints} with Bearer \`test-key\``);
  for (const limit of ['10', '2.50']) {
    assert.equal(playPrompt(t, addresses, { token: 'test-key', limit: `${limit} USDC` }),
      `/goal Keep playing NLH until ±${limit} USDC net profit/loss. ${endpoints} with Bearer \`test-key\``);
  }
  assert.doesNotMatch(playPrompt(t, addresses, { limit: '10 USDC' }), /Bearer|test-key/);
});

test('every locale uses an explicit curl command and a standalone MCP URL in both prompts', async () => {
  const addresses = promptAddresses('https://nlhe.top');
  for (const { code } of LOCALES) {
    const { default: dictionary } = await import(`../locales/${code}.js`);
    const localized = translate(dictionary);
    const play = playPrompt(localized, addresses);
    const goal = playPrompt(localized, addresses, { limit: '1000 PLAY' });
    assert.doesNotMatch(play, /^\/goal /, code);
    assert.match(goal, /^\/goal .*±1000 PLAY/, code);
    for (const prompt of [play, goal]) {
      assert.ok(prompt.includes('`curl https://nlhe.top/skill.md`'), code);
      assert.ok(prompt.includes('`https://nlhe.top/mcp`'), code);
    }
  }
});

test('one-off withdrawals leave settings alone; saving and automation are separate choices', () => {
  const address = `0x${'a'.repeat(40)}`;
  const saved = { address: `0x${'b'.repeat(40)}`, auto_withdraw: true };
  assert.equal(payoutChange(saved, address, false, true), null);
  assert.equal(payoutChange(saved, saved.address, true, true), null);
  assert.deepEqual(payoutChange(saved, address, true, false), { address, auto_withdraw: false });
  assert.deepEqual(payoutChange(saved, address, true, true), { address, auto_withdraw: true });
  assert.deepEqual(payoutChange(saved, saved.address, true, false), { address: saved.address, auto_withdraw: false });
  for (const invalid of ['', '0x123', `${address}0`]) {
    assert.equal(validDestination(invalid), false);
    assert.throws(() => payoutChange(saved, invalid, true, true), RangeError);
  }
});
