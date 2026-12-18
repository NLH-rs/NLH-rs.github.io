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
