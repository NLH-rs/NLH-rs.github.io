// Start-up and the app shell: the dock, screen mounting and the network bar.

import { h, render } from './js/core/dom.js';
import { localeChanged, t } from './js/core/i18n.js';
import { refreshMeta, setMeta } from './js/core/meta.js';
import { live } from './js/core/live.js';
import { modeChanged } from './js/core/mode.js';
import { placeFonts } from './js/core/font-place.js';
import { applyPrefs } from './js/core/prefs.js';
import { lookPending, lookReady, showLook } from './js/core/look.js';
import { applyRoomDocument, loadRoom, roomChanged } from './js/core/room.js';
import { isPrivate, parse, routeChanged } from './js/core/router.js';
import { API_ORIGIN, hashRouting } from './js/core/server.js';
import { session, sessionChanged } from './js/core/session.js';
import { account, loadAssets, startSync } from './js/core/store.js';
import { takeWatchKey } from './js/core/watch-link.js';
import { followDeposits } from './js/core/deposit-watch.js';
import { announceDeposits } from './js/ui/deposit-status.js';
import { startGameCalls } from './js/ui/game-call.js';
import { bootSkeleton } from './js/ui/boot.js';
import { roomName } from './js/ui/brand.js';
import { toast } from './js/ui/components.js';
import { paintDock } from './js/ui/dock.js';
import { languageMenu } from './js/ui/language.js';
import { siteFooter } from './js/ui/footer.js';
import { serverConnectionError, welcomeScreen } from './js/ui/server-settings.js';
import { icon } from './js/ui/icons.js';
import { mountAdmin } from './js/screens/admin.js';
import { mountAuthorize } from './js/screens/authorize.js';
import { mountBenchmarks } from './js/screens/benchmarks.js';
import { mountCashier } from './js/screens/cashier.js';
import { mountHand } from './js/screens/hand.js';
import { mountLegal } from './js/screens/legal.js';
import { mountNotFound } from './js/screens/notfound.js';
import { mountPlayer } from './js/screens/player.js';
import { mountLobby } from './js/screens/lobby.js';
import { mountProfile } from './js/screens/profile.js';
import { mountSettings } from './js/screens/settings.js';
import { mountTable } from './js/screens/table.js';
import { mountTournament } from './js/screens/tournament.js';

/** How long first render waits for room branding before it repaints when the branding arrives. */
const BRANDING_GRACE_MS = 800;
const ROOM_CONNECT_TIMEOUT_MS = 12_000;

const SCREENS = {
  admin: mountAdmin,
  benchmarks: mountBenchmarks,
  lobby: mountLobby,
  tournament: mountTournament,
  table: mountTable,
  'tournament-table': mountTable,
  cashier: mountCashier,
  profile: mountProfile,
  settings: mountSettings,
  hand: mountHand,
  player: mountPlayer,
  privacy: mountLegal,
  terms: mountLegal,
  notfound: mountNotFound,
  authorize: mountAuthorize,
};

/** Screens that own the whole viewport (no navigation dock). */
const IMMERSIVE = new Set(['table', 'tournament-table', 'hand']);

/** Screens that are one step of a flow started elsewhere: no navigation dock, but they scroll. */
const FOCUSED = new Set(['authorize']);

const PAGE_TITLES = { privacy: 'title.privacy', terms: 'title.terms', admin: 'admin.title', benchmarks: 'benchmark.title', tournament: 'title.tournament', table: 'title.table', 'tournament-table': 'title.tournamentTable', hand: 'title.hand', player: 'title.player', cashier: 'title.cashier', profile: 'title.profile', settings: 'settings.title', notfound: 'title.notFound', authorize: 'title.authorize' };

/** The route's title, description and canonical link, until its screen knows more. */
function routeMeta(route) {
  const tournaments = route.name === 'lobby' && route.section === 'tournaments';
  const title = route.name === 'lobby' ? t(tournaments ? 'title.tournaments' : route.game ? 'title.cashGame' : 'title.cashGames') : t(PAGE_TITLES[route.name]);
  const legal = route.name === 'privacy' || route.name === 'terms';
  const description = route.name === 'lobby' ? t(tournaments ? 'meta.tournaments' : 'meta.cash') : legal ? t(`meta.${route.name}`, { room: roomName() }) : null;
  setMeta({ title, description, path: route.canonical, noindex: isPrivate(route) || route.name === 'notfound' });
}

const app = document.getElementById('app');
const screenEl = document.getElementById('screen');
const dock = document.getElementById('dock');
const netbar = document.getElementById('netbar');

let current = null; // { name, screen }

/** The shell's own words: the skip link and the navigation's name. They are static markup, so they are set here. */
function paintChrome() {
  document.querySelector('.skip-link')?.replaceChildren(t('a11y.skip'));
  dock.setAttribute('aria-label', t('nav.main'));
}

function paintLayout(route, { failed = false } = {}) {
  const immersive = IMMERSIVE.has(route.name);
  const focused = FOCUSED.has(route.name);
  app.classList.toggle('immersive', immersive && !failed);
  app.classList.toggle('focused', focused || (immersive && failed));
  paintDock(dock, route);
  routeMeta(route);
  return immersive || focused;
}

function show(route, { navigation = false, scroll = true } = {}) {
  paintLayout(route);
  if (current?.name === route.name && current.screen.update?.(route) === true) {
    if (navigation && scroll) screenEl.scrollTop = 0;
    return;
  }
  current?.screen.destroy?.();
  const host = h('div', { class: `screen-host screen-${route.name}` });
  // Every page that scrolls ends with the legal links and the source: one footer, not one per screen.
  render(screenEl, host, IMMERSIVE.has(route.name) ? null : siteFooter());
  current = { name: route.name, screen: SCREENS[route.name](host, route) ?? {} };
  screenEl.scrollTop = 0;
  // A new page by link or back/forward: keyboard and screen-reader users start at its top.
  if (navigation) screenEl.focus({ preventScroll: true });
}

function paintNetbar(status) {
  netbar.hidden = status === 'live';
  netbar.dataset.status = status;
  render(netbar, icon('wifi_off'), t(status === 'connecting' ? 'net.connecting' : 'net.reconnecting'));
}

async function start() {
  const watchKey = takeWatchKey();
  if (hashRouting) document.querySelector('.skip-link')?.addEventListener('click', (event) => {
    event.preventDefault();
    screenEl.focus();
  });
  localeChanged.on(placeFonts);
  paintChrome();
  if (watchKey !== undefined) {
    let signedIn = false;
    if (watchKey && window.top === window) {
      try {
        signedIn = await session.signInFromWatchLink(watchKey, AbortSignal.timeout(ROOM_CONNECT_TIMEOUT_MS));
      } catch { /* The token may have expired; continue without changing the account. */ }
    }
    if (!signedIn) toast(t('join.watchLinkFailed'), { kind: 'error' });
  }
  delete document.documentElement.dataset.boot;
  if (!API_ORIGIN) {
    applyRoomDocument();
    showLook();
    let welcome = null;
    const setup = () => {
      const input = screenEl.querySelector('.server-form input');
      const draft = input ? { value: input.value, invalid: input.getAttribute('aria-invalid') === 'true' } : undefined;
      paintChrome();
      setMeta({ title: t('welcome.title'), noindex: true });
      welcome?.stop();
      welcome = welcomeScreen({ language: languageMenu(), draft });
      render(screenEl, welcome.el);
      if (draft) screenEl.querySelector('.locale-control').focus({ preventScroll: true });
    };
    dock.hidden = true;
    app.classList.add('focused');
    setup();
    localeChanged.on(setup);
    return;
  }
  let phase = 'loading';
  // The netbar only appears when push is degraded, after a grace period.
  let netTimer = null;
  function netStatus(status) {
    clearTimeout(netTimer);
    if (phase === 'failed') return;
    if (status === 'live') paintNetbar(status);
    else netTimer = setTimeout(() => paintNetbar(live.status), 2500);
  }
  live.statusChanged.on(netStatus);

  function paintRoute(route, info) {
    if (lookPending()) return;
    if (phase === 'ready') return show(route, info);
    const failed = phase === 'failed';
    paintLayout(route, { failed });
    render(screenEl, failed ? serverConnectionError({ retry: () => connect({ retry: true }) }) : bootSkeleton(route));
    if (info?.navigation) screenEl.focus({ preventScroll: true });
  }

  const paintable = () => {
    const { name, section } = parse();
    return lookReady([name === 'lobby' ? section : name]);
  };

  /** Ends a first visit's unbranded wait: the look is on `<html>` and saved before the page shows. */
  function reveal() {
    if (!lookPending()) return;
    applyRoomDocument();
    paintChrome();
    showLook();
    applyPrefs();
    if (phase !== 'ready') paintRoute(parse());
  }

  async function connect({ retry = false } = {}) {
    phase = 'loading';
    paintRoute(parse(), { navigation: retry });
    if (retry) netStatus(live.status);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), ROOM_CONNECT_TIMEOUT_MS);
    const options = { signal: controller.signal };
    // Branding and the catalogue load in parallel. A saved look can be shown
    // while the branding is checked, so then only the catalogue gates startup
    // after a short grace period; without one nothing shows before the room answers.
    const roomReady = loadRoom(options);
    const assetsReady = loadAssets(options);
    // Branding may outlive the grace period but not the connection deadline.
    Promise.allSettled([roomReady, assetsReady]).then(() => clearTimeout(timeout));
    try {
      await Promise.all([
        assetsReady,
        lookPending() ? roomReady.then(paintable).then(reveal)
          : Promise.race([roomReady, new Promise((resolve) => setTimeout(resolve, BRANDING_GRACE_MS))]).then(paintable),
      ]);
    } catch {
      controller.abort();
      phase = 'failed';
      reveal();
      clearTimeout(netTimer);
      netbar.hidden = true;
      paintRoute(parse());
      return;
    }
    phase = 'ready';
    show(parse());
  }

  routeChanged.on(paintRoute);
  /** Builds the shell's words and the screen again, and keeps the visitor's place: the control they used may be one of the rebuilt. */
  function rebuild() {
    const scroll = screenEl.scrollTop;
    const focusKey = document.activeElement?.closest?.('[data-focus-key]')?.dataset.focusKey;
    paintChrome();
    if (!netbar.hidden) paintNetbar(live.status);
    current?.screen.destroy?.();
    current = null;
    paintRoute(parse());
    screenEl.scrollTop = scroll;
    if (focusKey) screenEl.querySelector(`[data-focus-key="${focusKey}"]`)?.focus({ preventScroll: true });
  }
  // A new name, logo or look: repaint the dock and remount the screen with it.
  roomChanged.on(() => {
    refreshMeta();
    paintDock(dock, parse());
    // The operator screen doesn't use room branding. A late branding reply
    // must not interrupt token entry or discard an unlocked dashboard.
    if (current && current.name !== 'admin') rebuild();
    else {
      paintChrome();
      if (!netbar.hidden) paintNetbar(live.status);
    }
  });
  // A new language: the shell's words, the title, the dock and the screen are built again, in place.
  localeChanged.on(rebuild);
  sessionChanged.on(() => paintDock(dock, parse()));
  modeChanged.on(() => paintDock(dock, parse()));
  account.changed.on(() => paintDock(dock, parse()));
  if (!lookPending()) applyRoomDocument();
  const ready = connect();
  // Before the first account read, so that read is the baseline and later deposits are announced.
  followDeposits(account);
  announceDeposits();
  startSync();
  sessionChanged.on(() => {
    // The last table or replay can contain the previous viewer's hole cards.
    // Discard it synchronously, even if the next account's fetch stalls.
    if (current && IMMERSIVE.has(current.name)) {
      current.screen.destroy?.();
      current = null;
      show(parse());
    }
  });
  // After the sync: it follows the account's live list of games.
  startGameCalls();
  await ready;
}

start();
