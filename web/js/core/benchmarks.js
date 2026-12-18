export const PAGE_SIZE = 25;

// The date picker uses local calendar days, just like the displayed timestamps.
// Advance by a calendar day, not 24 hours: DST days may be shorter or longer.
export function benchmarkQuery(filters, offset) {
  const query = new URLSearchParams({ limit: PAGE_SIZE, offset });
  for (const [key, value] of filters) {
    if (!value.trim()) continue;
    if (key === 'from' || key === 'to') {
      const date = new Date(`${value}T00:00:00`);
      if (key === 'to') date.setDate(date.getDate() + 1);
      query.set(key, Math.max(0, date.getTime()));
    } else query.set(API_KEYS[key] ?? key, value.trim());
  }
  return query;
}

// `players` is `mode` in the API; the address cannot use `mode`, which is the
// play/real money view parameter (routes.js VIEW_KEYS) and never reaches the page.
const API_KEYS = { players: 'mode' };

export const FILTER_DEFAULTS = {
  players: 'all', kind: 'all', asset: '', from: '', to: '', player: '', min_hands: '', sort: 'bb_per_100', order: 'desc',
};
const CHOICES = {
  players: ['all', 'agent', 'key'],
  kind: ['all', 'cash', 'tournament'],
  sort: ['bb_per_100', 'net_bb', 'hands', 'last_played', 'name'],
  order: ['desc', 'asc'],
};

const uint = (value) => {
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n <= 0xffffffff ? n : null;
};
const calendarDay = (value) => {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < '1970-01-01') return false;
  const date = new Date(`${value}T00:00:00`);
  return Number.isFinite(date.getTime()) && date.getDate() === Number(value.slice(-2));
};

function filterValue(key, value) {
  const text = String(value ?? '').trim();
  if (!text) return FILTER_DEFAULTS[key];
  if (CHOICES[key]) return CHOICES[key].includes(text) ? text : FILTER_DEFAULTS[key];
  if (key === 'asset') return /^[a-z0-9-]{1,16}$/.test(text) ? text : '';
  if (key === 'min_hands') {
    const n = uint(text);
    return n > 1 ? String(n) : ''; // 1 is the API default and 0 would show the same players
  }
  if (key === 'from' || key === 'to') return calendarDay(text) ? text : '';
  return text;
}

/** The filters in a page address: unknown fields are dropped and unknown choices fall back to the default. */
export function readFilters(params) {
  return Object.fromEntries(Object.keys(FILTER_DEFAULTS).map(key => [key, filterValue(key, params.get(key))]));
}

export const readOffset = (params) => uint(params.get('offset')) ?? 0;

/** The page address for filters and an offset; defaults are left out to keep it short. */
export function benchmarkPath(filters, offset = 0) {
  const search = new URLSearchParams();
  for (const key of Object.keys(FILTER_DEFAULTS)) {
    const text = filterValue(key, filters[key]);
    if (text && text !== FILTER_DEFAULTS[key]) search.set(key, text);
  }
  const start = uint(offset);
  if (start) search.set('offset', start);
  const text = search.toString();
  return text ? `/benchmarks?${text}` : '/benchmarks';
}

/** Whether the search box holds text that the applied filter does not have yet. */
export const searchPending = (typed, applied) => typed.trim() !== applied;
