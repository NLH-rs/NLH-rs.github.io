// Calls the player to a game that has just started (see core/game-call.js for
// when that is): a sound, then the table opens, unless the player is busy.
// Busy means at another table (multi-tabling), in a dialog or typing; the
// preference "Open my table when a game starts" off counts as busy too. A busy
// player gets a toast with an "Open table" button instead and is never moved.

import { callAction, gameCalls } from '../core/game-call.js';
import { t } from '../core/i18n.js';
import { prefs } from '../core/prefs.js';
import { go, href, parse, routePath } from '../core/router.js';
import { account, tableFeed } from '../core/store.js';
import { toast } from './components.js';
import { gameStarts } from './feedback.js';

const TABLE_ROUTES = new Set(['table', 'tournament-table']);
const TOAST_MS = 15_000;

/** Whether the player is in the middle of something a page change would interrupt. */
function busy() {
  if (document.querySelector('dialog[open]')) return true;
  const el = document.activeElement;
  return Boolean(el && (el.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && !['button', 'checkbox', 'radio', 'range'].includes(el.type))));
}

/** Starts listening. Call once at start-up, after the account sync. */
export function startGameCalls() {
  const calls = gameCalls();
  const followed = new Map(); // cash table id -> release
  let lastOpen = 0;

  function answer(target, message, tournament = false) {
    const route = parse();
    const action = callAction({
      target,
      current: routePath().split('?')[0],
      atTable: TABLE_ROUTES.has(route.name),
      busy: busy(),
      autoOpen: prefs.autoOpen,
      lastOpen,
    });
    if (action === 'quiet') {
      if (document.hidden) gameStarts(tournament);
      return;
    }
    gameStarts(tournament);
    if (action === 'open') {
      lastOpen = Date.now();
      go(target);
      toast(message, { kind: 'success' });
    } else {
      toast(message, { kind: 'info', timeout: TOAST_MS, action: { label: t('gameCall.open'), onClick: () => go(target) } });
    }
  }

  function sync(data) {
    const games = data?.me?.games;
    if (!games) {
      calls.reset();
      for (const release of followed.values()) release();
      followed.clear();
      return;
    }
    for (const tn of calls.tournaments(games.tournaments ?? [])) {
      answer(href('tournament', tn.id, 'table', tn.table), t('gameCall.tournament', { name: tn.name }), true);
    }
    const seated = (games.tables ?? []).filter((tb) => !tb.leaving);
    calls.tables(seated.map((tb) => tb.id));
    for (const [id, release] of followed) {
      if (seated.some((tb) => tb.id === id)) continue;
      release();
      followed.delete(id);
    }
    for (const tb of seated) {
      if (followed.has(tb.id)) continue;
      followed.set(tb.id, tableFeed(tb.id).use((view) => {
        if (view?.table && calls.table(tb.id, view.table.hand_live)) answer(href('table', tb.id), t('gameCall.cash', { name: tb.name }));
      }));
    }
  }

  account.changed.on(sync);
  sync(account.value);
}
