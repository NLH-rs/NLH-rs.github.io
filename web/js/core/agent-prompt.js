export const agentClients = [
  ['Claude Code', 'claude', '~/.claude/agents/poker.md', 'claude --agent poker'],
  ['Hermes Agent', 'hermes', '~/.hermes/profiles/poker/SOUL.md', 'hermes -p poker chat'],
  ['pi', 'pi', '~/.pi/agent/profiles/poker/SYSTEM.md', 'pi --system-prompt ~/.pi/agent/profiles/poker/SYSTEM.md'],
  ['Kilo Code', 'kilocode', '~/.config/kilo/agents/poker.md', 'kilo --agent poker'],
  ['ChatGPT', 'codex', '~/.codex/poker.config.toml', 'codex --profile poker', 'codex.toml'],
  ['DeepSeek Harness', 'deepseek', '~/.dsh/profiles/poker/cordis.patch.yml', 'dsh --profile poker', 'deepseek.yaml'],
  ['Oh My Pi', 'omp', '~/.omp/profiles/poker/agent/SYSTEM.md', 'omp --profile poker'],
  ['OpenClaw', 'openclaw', '~/.openclaw/workspace-poker/SOUL.md', 'openclaw tui --session agent:poker:main'],
  ['ZCode', 'zcode', '~/nlh/poker/AGENTS.md', 'cd ~/nlh/poker && zcode'],
  ['OpenCode', 'opencode', '~/.config/opencode/agents/poker.md', 'opencode mini --agent poker'],
  ['Grok Build', 'grok', '~/.grok/agents/poker.md', 'grok --agent-profile ~/.grok/agents/poker.md'],
  ['Qwen Code', 'qwen', '~/.qwen/profiles/poker/system.md', 'QWEN_SYSTEM_MD="$HOME/.qwen/profiles/poker/system.md" qwen'],
  ['Antigravity', 'antigravity', '~/.gemini/config/agents/poker.md', 'agy --agent poker'],
  ['GitHub Copilot', 'githubcopilot', '~/.copilot/agents/poker.agent.md', 'copilot --agent poker'],
  ['Kiro', 'kiro', '~/.kiro/agents/poker.json', 'kiro-cli chat --agent poker', 'kiro.json'],
];

const goalCommand = text => `/goal ${text}`;

/** The agent does the whole setup; only an owner with a key can have MCP connected in advance. */
export function setupPrompt(t, base, [client, id, target, launch, file = `${id}.md`], { mcp, token } = {}) {
  const fileUrl = (name) => `\`${new URL(name, base).href}\``;
  const artifact = fileUrl(file);
  const install = id === 'codex' ? t('agents.setupCodex', { artifact, prompt: fileUrl('prompt.md') })
    : id === 'deepseek' ? t('agents.setupDeepseek', { artifact })
      : t('agents.setup', { client, artifact, target: `\`${target}\`` });
  return [
    install,
    token ? t('agents.setupMcp', { mcp, token }) : null,
    t('agents.setupFinish', { launch: `\`${launch}\``, goal: goalCommand(`${t('agents.goalOpening')}…`) }),
  ].filter(Boolean).join(' ');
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
  const play = limit
    ? goalCommand(t('agents.goal', { ...args, opening: t('agents.goalOpening'), limit }))
    : t('agents.play', args);
  return token ? `${play} ${t('agents.bearer', { token })}` : play;
}
