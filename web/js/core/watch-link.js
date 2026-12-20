import { parse } from './router.js';
import { API_ORIGIN, crossOrigin } from './server.js';

const AGENT_KEY = /^nlh_agent_[A-Za-z0-9_-]{43}$/;
const GAMES = new Set(['table', 'tournament', 'tournament-table']);

/**
 * Consume an initial HTTPS game link. Undefined means no link; null means
 * rejected. Remove its fragment before any authentication or screen mount.
 */
export function takeWatchKey(page = location, navigation = history) {
  const params = new URLSearchParams(page.hash.slice(1));
  if (!params.has('agent_key')) return undefined;
  try {
    navigation.replaceState(navigation.state, '', page.pathname + page.search);
  } catch {
    return null;
  }
  // Never take credentials from a link into a separately configured API room.
  if (crossOrigin || page.protocol !== 'https:' || page.origin !== API_ORIGIN ||
      !GAMES.has(parse(page, false).name)) return null;
  const [key] = params.getAll('agent_key');
  return params.size === 1 && AGENT_KEY.test(key) ? key : null;
}
