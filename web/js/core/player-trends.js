import { fetchBenchmarks } from './api.js';

const DAY = 86_400_000;
export const WEEKS = 6;

/** Non-overlapping seven-day UTC windows, oldest first, through today. */
export async function weeklyPlayerResults(player, money, now) {
  const end = (Math.floor(now / DAY) + 1) * DAY;
  return Promise.all(Array.from({ length: WEEKS }, (_, i) => {
    const to = end - (WEEKS - 1 - i) * 7 * DAY;
    const from = to - 7 * DAY;
    // This is the same normalized net result as the leaderboard, for one
    // exact account. Lifetime stats and gross pot payouts cannot supply it.
    const query = new URLSearchParams({ player, money, from, to, min_hands: 1, limit: 1 });
    return fetchBenchmarks(query).then(({ players }) => {
      const row = players.find(p => p.id === player);
      return { from, through: to - DAY, hands: row?.hands ?? 0, rate: row?.bb_per_100 ?? null };
    });
  }));
}
