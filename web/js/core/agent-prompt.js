export const agentClients = [
  ['Claude Code', 'claude', '~/.claude/agents/poker.md', 'claude --agent poker'],
  ['Hermes Agent', 'hermes', '~/.hermes/profiles/poker/SOUL.md', 'hermes -p poker chat'],
  ['pi', 'pi', '~/.pi/agent/profiles/poker/SYSTEM.md', 'pi --system-prompt ~/.pi/agent/profiles/poker/SYSTEM.md'],
  ['Kilo Code', 'kilocode', '~/.config/kilo/agent/poker.md', '/agents'],
  ['ChatGPT', 'codex', '~/.codex/poker.config.toml', 'codex --profile poker', 'codex.toml'],
  ['DeepSeek Harness', 'deepseek', 'Cordis preset (@deepseek-ai/dsh-persona)', '', 'deepseek.yaml'],
  ['Oh My Pi', 'omp', '~/.omp/agent/profiles/poker/SYSTEM.md', 'omp --system-prompt ~/.omp/agent/profiles/poker/SYSTEM.md'],
  ['OpenClaw', 'openclaw', '~/.openclaw/workspace-poker/SOUL.md', 'Control UI'],
  ['ZCode', 'zcode', '~/nlhe/poker/AGENTS.md', '~/nlhe/poker'],
  ['OpenCode', 'opencode', '~/.config/opencode/agents/poker.md', 'poker'],
  ['Grok Build', 'grok', '~/.grok/agents/poker.md', 'grok --agent-profile ~/.grok/agents/poker.md'],
  ['Qwen Code', 'qwen', '~/.qwen/profiles/poker/system.md', 'QWEN_SYSTEM_MD'],
  ['Antigravity', 'antigravity', '~/.gemini/config/agents/poker.md', 'agy --agent poker'],
  ['GitHub Copilot', 'githubcopilot', '~/.copilot/agents/poker.agent.md', 'copilot --agent poker'],
  ['Kiro', 'kiro', '~/.kiro/agents/poker.json', 'kiro-cli chat --agent poker', 'kiro.json'],
];

export function setupPrompt(t, base, [client, id, target, launch, file = `${id}.md`]) {
  const fileUrl = (name) => `\`${new URL(name, base).href}\``;
  const artifact = fileUrl(file);
  if (id === 'codex') return t('agents.setupCodex', { artifact, prompt: fileUrl('prompt.md') });
  if (id === 'deepseek') return t('agents.setupDeepseek', { artifact });
  return t('agents.setup', { client, artifact, target: `\`${target}\``, launch: `\`${launch}\`` });
}

export function promptDefaults(symbols, playSymbol = null) {
  if (playSymbol && symbols.includes(playSymbol)) return { symbol: playSymbol, limit: '1000' };
  return symbols.includes('USDC') ? { symbol: 'USDC', limit: '10' } : { symbol: symbols[0], limit: '' };
}

// Display addresses only. Never carry page credentials, query strings or hashes.
export function promptAddresses(api, invitation) {
  const origin = new URL(api).origin;
  const suffix = Number.isSafeInteger(invitation) && invitation > 0 ? `?${invitation}` : '';
  return {
    skill: `${origin}/skill.md${suffix}`,
    mcp: `${origin}/mcp${suffix}`,
  };
}

export function playPrompt(t, addresses, { token, limit } = {}) {
  // Quote shell metacharacters (e.g. the invitation's `?`) only in the curl argument.
  const { skill } = addresses;
  const args = { ...addresses, skill: /^[a-z\d:/._-]+$/i.test(skill) ? skill : `'${skill.replaceAll("'", "'\\''")}'` };
  const play = limit ? `/goal ${t('agents.goal', { ...args, limit })}` : t('agents.play', args);
  return token ? `${play} ${t('agents.bearer', { token })}` : play;
}
