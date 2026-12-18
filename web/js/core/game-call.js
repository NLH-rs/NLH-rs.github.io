// When does a game call its player? The account's live `games` list and the
// live views of its cash tables say when a game the player is in starts:
//
//   tournament  seen `registering`, then `running` with a table number
//   cash table  seen waiting (no hand dealt), then a hand dealt: the second
//               player has arrived
//
// Only starts that happen while the page is open count: a game that was
// already running when it was first seen does not call (the "My games" strip
// lists it). Each game calls once: a player who leaves the table for the lobby
// is never sent back, and a reload does not repeat it (the keys live in
// sessionStorage). A cash seat is forgotten once the player leaves the table,
// so sitting down there again later can call again.
//
//   const calls = gameCalls(storage)
//   calls.tournaments(list) -> the tournaments that just started
//   calls.table(id, handLive) -> whether that cash table just started
//   calls.tables(ids)       forgets the cash tables no longer in the list
//   calls.reset()           forgets the waiting tournaments and cash tables seen so far;
//                           the calls already made stay in sessionStorage (see gameCalls)

const STORE_KEY = 'nlh.gameCalls';
const MAX_KEYS = 200;

export function gameCalls(storage = globalThis.sessionStorage) {
  const read = () => {
    try {
      const keys = JSON.parse(storage?.getItem(STORE_KEY) ?? '[]');
      return new Set(Array.isArray(keys) ? keys.filter((k) => typeof k === 'string') : []);
    } catch {
      return new Set();
    }
  };
  const called = read();
  const save = () => {
    try {
      storage?.setItem(STORE_KEY, JSON.stringify([...called].slice(-MAX_KEYS)));
    } catch {
      // Private browsing may refuse storage: the calls are then per page.
    }
  };
  const call = (key) => {
    if (called.has(key)) return false;
    called.add(key);
    save();
    return true;
  };

  const waiting = new Set(); // tournaments seen registering
  const tables = new Map(); // cash table id -> hand live when last seen

  return {
    tournaments(list = []) {
      const started = [];
      for (const tn of list) {
        if (tn.phase === 'registering') waiting.add(tn.id);
        else if (tn.phase === 'running' && tn.table !== null && tn.table !== undefined && waiting.has(tn.id)) {
          waiting.delete(tn.id);
          if (call(`t:${tn.id}`)) started.push(tn);
        }
      }
      const listed = new Set(list.map((tn) => tn.id));
      for (const id of waiting) if (!listed.has(id)) waiting.delete(id);
      return started;
    },
    table(id, handLive) {
      const before = tables.get(id);
      tables.set(id, Boolean(handLive));
      return before === false && Boolean(handLive) && call(`c:${id}`);
    },
    tables(ids) {
      const seated = new Set(ids);
      for (const id of [...tables.keys()]) {
        if (seated.has(id)) continue;
        tables.delete(id);
        if (called.delete(`c:${id}`)) save();
      }
    },
    reset() {
      waiting.clear();
      tables.clear();
    },
  };
}

/**
 * How to answer a call: `'open'` the table, only `'notify'` (with an open
 * button), or `'quiet'` when the player is already looking at it. A player at
 * another table (multi-tabling), in a dialog or typing is never moved, nor is
 * one who switched the preference off; nor more than once within `burstMs`
 * when several games start together.
 */
export function callAction({ target, current, atTable, busy, autoOpen, lastOpen = 0, now = Date.now(), burstMs = 10_000 }) {
  if (target === current) return 'quiet';
  if (!autoOpen || atTable || busy || now - lastOpen < burstMs) return 'notify';
  return 'open';
}
