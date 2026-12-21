import assert from 'node:assert/strict';
import test from 'node:test';
import { agentClients, playPrompt, promptAddresses, promptDefaults, setupPrompt } from '../js/core/agent-prompt.js';
import { LOCALES } from '../js/core/locales.js';
import { payoutChange, validDestination } from '../js/core/payout.js';
import { agentFiles } from '../tools/agent-files.mjs';

import en from '../locales/en.js';
const translate = dictionary => (key, values) => dictionary[key].replace(/\{(\w+)\}/g, (_, name) => values[name]);
const t = translate(en);

test('installation prompts include /goal and link to generated files for every locale and client', async () => {
  const source = 'Example "prompt"\n\nOne more line.\n';
  const files = agentFiles(source);
  assert.equal(Object.keys(files).length, 17);
  assert.equal(files['prompt.md'], files['poker.md']);
  assert.equal(JSON.parse(files['kiro.json']).prompt, source.trimEnd());
  assert.equal(files['deepseek.yaml'].split('\n').slice(4, -1).map(line => line.slice(6)).join('\n'), source.trimEnd());
  for (const { code } of LOCALES) {
    const { default: dictionary } = await import(`../locales/${code}.js`);
    for (const client of agentClients) {
      const prompt = setupPrompt(translate(dictionary), 'https://web.test/site/', client);
      const [, id] = client;
      assert.equal(prompt.split('`/goal`').length - 1, 1, `${code}/${id}: expected one /goal instruction`);
      if (id === 'codex') assert.ok(prompt.includes('`codex --profile poker`'), `${code}/${id}`);
      const urls = prompt.match(/https:\/\/web\.test\/site\/\w+\.(?:md|toml|yaml|json)/g);
      assert.ok(urls?.length, code);
      for (const url of urls) {
        assert.ok(Object.hasOwn(files, url.split('/').at(-1)), `${code}: ${url}`);
        assert.ok(prompt.includes(`\`${url}\``), `${code}: ${url} should be enclosed in backticks`);
      }
      assert.doesNotMatch(prompt, /\{|\bundefined\b/);
    }
  }
});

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
  const addresses = promptAddresses('https://api.test');
  for (const { code } of LOCALES) {
    const { default: dictionary } = await import(`../locales/${code}.js`);
    const localized = translate(dictionary);
    const play = playPrompt(localized, addresses);
    const goal = playPrompt(localized, addresses, { limit: '1000 PLAY' });
    assert.doesNotMatch(play, /^\/goal /, code);
    assert.match(goal, /^\/goal .*±1000 PLAY/, code);
    for (const prompt of [play, goal]) {
      assert.ok(prompt.includes('`curl https://api.test/skill.md`'), code);
      assert.ok(prompt.includes('`https://api.test/mcp`'), code);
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
