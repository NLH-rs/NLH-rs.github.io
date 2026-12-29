const description = "Plays No-Limit Texas Hold'em, cash games and tournaments, and makes every decision itself.";

export function agentFiles(source) {
  const prompt = source.trimEnd();
  const markdown = `${prompt}\n`;
  const frontmatter = (fields) => `---\n${fields.join('\n')}\n---\n\n${markdown}`;
  const desc = `description: ${description}`;
  const primary = frontmatter([desc, 'mode: primary']);
  return {
    'prompt.md': markdown,
    'claude.md': frontmatter(['name: poker', desc]),
    'hermes.md': markdown,
    'pi.md': markdown,
    'kilocode.md': primary,
    'codex.toml': 'model_instructions_file = "__POKER_PROMPT_PATH__"\n',
    'deepseek.yaml': `- id: persona
  name: '@deepseek-ai/dsh-persona'
  config:
    prefix: |-
${prompt.split('\n').map(line => `      ${line}`).join('\n')}\n`,
    'omp.md': markdown,
    'openclaw.md': markdown,
    'zcode.md': markdown,
    'opencode.md': primary,
    'grok.md': frontmatter(['name: poker', desc, 'promptMode: full']),
    'qwen.md': markdown,
    'antigravity.md': frontmatter(['name: poker', desc, 'mainAgent: true', 'subagent: false']),
    'githubcopilot.md': frontmatter(['name: poker', desc, 'infer: false']),
    'kiro.json': `${JSON.stringify({ name: 'poker', description, prompt }, null, 2)}\n`,
  };
}
