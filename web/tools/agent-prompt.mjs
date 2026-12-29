#!/usr/bin/env node
// The system prompt of the agent `poker` is written once, in the server:
// agents/poker.md of NLH-rs/NLH. prompt.md is its text without the front matter;
// the build wraps it in the format of every client.
//
//   node web/tools/agent-prompt.mjs sync    rewrites prompt.md from the server's file
//   node web/tools/agent-prompt.mjs check   exits with 1 if the two differ
//
// The file is NLH_AGENT_FILE or that of a sibling NLH checkout. Without either
// `check` has nothing to compare; the Pages build always has one.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = process.env.NLH_AGENT_FILE ? resolve(process.env.NLH_AGENT_FILE)
  : fileURLToPath(new URL('../../../NLH/agents/poker.md', import.meta.url));
const target = new URL('../prompt.md', import.meta.url);
const command = process.argv[2];

if (!['sync', 'check'].includes(command)) throw new Error('Usage: agent-prompt.mjs sync|check');
if (!existsSync(source)) {
  if (command === 'sync' || process.env.NLH_AGENT_FILE) throw new Error(`No agent at ${source}`);
  console.log('agent prompt: no server checkout to compare with');
} else {
  const prompt = readFileSync(source, 'utf8').match(/^---\n[\s\S]*?\n---\n([\s\S]+)$/)?.[1];
  if (!prompt) throw new Error(`No front matter in ${source}`);
  if (command === 'sync') writeFileSync(target, prompt);
  else if (readFileSync(target, 'utf8') !== prompt) {
    console.error('prompt.md differs from the server; run: node web/tools/agent-prompt.mjs sync');
    process.exit(1);
  }
  console.log('agent prompt: current');
}
