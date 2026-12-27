// Logical routes on the History API, carried in the path on a server-hosted
// site or in the hash on a static host/WebView with no path rewrites.
//
//   /                           the room's home: cash games unless `[room.layout]` says otherwise
//   /cash                       cash games
//   /cash/<game>                one cash game (quick seat); <game> is GameInfo.id
//   /tournaments                tournaments
//   /tournament/<id>            one tournament
//   /tournament/<id>/table/<n>  a tournament table
//   /table/<id>                 a cash table
//   /hand/<id>                  a hand replay
//   /player/<id>                a player
//   /benchmarks                 player leaderboard
//   /cashier[/<tab>]            balances, deposit, withdraw, history
//   /admin                      read-only operator dashboard
//   /profile                    account, keys and invitations
//   /settings                   everything the visitor may set, and the room server
//   /authorize?request=<id>     an AI agent asks to connect (OAuth consent)
//   anything else               the "not found" screen (also for an <id>
//                               that is not a UUID: no such game can exist)
//
// View state. `lang` and `mode` ("play" or "real") are shareable view state,
// not route data: they ride in the route's query (so the same in hash, path
// and hosted routing), `route.view` holds them and `route.params` does not.
// The address is the source of truth on arrival; after that the owners (i18n.js,
// mode.js) register what the view currently is, and the router writes it into
// every address it builds for navigation, `syncView` and `shareRoute`.

import { Emitter } from './emitter.js';
import { PRIVATE_ROUTES, VIEW_KEYS } from './routes.js';
import { API_ORIGIN, configurable, crossOrigin, hashRouting, internalRoute, locked, publicRoute, serverFor } from './server.js';

export const routeChanged = new Emitter();

/** Tables, tournaments and hands are named by UUIDs; anything else cannot exist. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (part) => UUID.test(part ?? '');

// Keep the original bare query (?123) rather than serializing it as ?123=.
const dropParams = (search = '', keys) => {
  const parts = search.slice(1).split('&').filter(part => part && ![...new URLSearchParams(part).keys()].some(key => keys.includes(key)));
  return parts.length ? `?${parts.join('&')}` : '';
};
const withoutServer = search => dropParams(search, ['server']);

export function routeLocation(page = location, hash = hashRouting, stripServer = crossOrigin) {
  const outer = stripServer ? withoutServer(page.search) : (page.search ?? '');
  if (!hash) return { pathname: page.pathname, search: outer };
  if (!page.hash?.startsWith('#/')) return { pathname: '/', search: outer };
  const [path, ...query] = page.hash.slice(1).split('?');
  return { pathname: path, search: query.length ? `?${query.join('?')}` : '' };
}

/** The current logical path with its route query: no room and no view state. */
export const routePath = () => {
  const { pathname, search } = routeLocation();
  return pathname + dropParams(search, VIEW_KEYS);
};

export function invitationSearch(page, hash = hashRouting, stripServer = crossOrigin) {
  const route = routeLocation(page, hash, stripServer);
  const search = dropParams(route.search, VIEW_KEYS);
  return search || (hash ? withoutServer(page.search) : '');
}

let home = 'cash';
/** The section behind `/` (`room.layout.home`). It is set from the room, which this module does not know. */
export function setHome(section) { home = section; }

/** Parses a location into a route. `canonical` is its logical path without a query. */
export function parse(page = location, hash = hashRouting, stripServer = crossOrigin) {
  const { pathname, search } = routeLocation(page, hash, stripServer);
  const parts = pathname.split('/').filter(Boolean).map(safeDecode);
  const params = new URLSearchParams(dropParams(search, VIEW_KEYS));
  const all = new URLSearchParams(search);
  const view = new URLSearchParams(VIEW_KEYS.filter(key => all.has(key)).map(key => [key, all.get(key)]));
  const [head = home, a, b, c, ...rest] = parts;
  const root = (path) => (path === `/${home}` ? '/' : path);
  const base = { params, view, path: pathname };
  const lobby = (section, game = null) => ({ ...base, name: 'lobby', section, game, canonical: root(section === 'tournaments' ? '/tournaments' : game ? href('cash', game) : '/cash') });
  const one = (name, id) => ({ ...base, name, id, canonical: href(name, id) });
  const notFound = { ...base, name: 'notfound', canonical: null };
  if (rest.length) return notFound;
  switch (head) {
    case 'benchmarks':
    case 'privacy':
    case 'terms':
      return a === undefined ? { ...base, name: head, canonical: root(href(head)) } : notFound;
    case 'cash':
      return b === undefined ? lobby('cash', a ?? null) : notFound;
    case 'tournaments':
      return a === undefined ? lobby('tournaments') : notFound;
    case 'tournament':
      if (!isId(a)) return notFound;
      if (b === undefined) return one('tournament', a);
      if (b === 'table' && /^\d{1,6}$/.test(c ?? '')) return { ...base, name: 'tournament-table', id: a, table: Number(c), canonical: href('tournament', a, 'table', c) };
      return notFound;
    case 'table':
    case 'hand':
      return isId(a) && b === undefined ? one(head, a) : notFound;
    case 'player':
      // A player is found by id or by name.
      return a !== undefined && b === undefined ? one(head, a) : notFound;
    case 'cashier':
      return c === undefined && b === undefined ? { ...base, name: 'cashier', tab: a ?? 'balances', canonical: null } : notFound;
    case 'profile':
    case 'settings':
      return a === undefined ? { ...base, name: head, canonical: null } : notFound;
    case 'admin':
      return a === undefined ? { ...base, name: 'admin', canonical: null } : notFound;
    case 'authorize':
      return a === undefined ? { ...base, name: 'authorize', canonical: null } : notFound;
    default:
      return notFound;
  }
}

export const isPrivate = (route) => PRIVATE_ROUTES.has(route.name);

function safeDecode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

/** Builds a path: href('cash', id) -> '/cash/<id>'. */
export const href = (...parts) => `/${parts.filter((p) => p !== null && p !== undefined).map((p) => encodeURIComponent(p)).join('/')}`;

/** The absolute URL of a path on this site. */
export const absolute = (path) => internalRoute(location.href, path).href;

/** A logical path: one leading slash, not a protocol-relative `//host` or `/\host`. */
const logical = path => /^\/(?![/\\])/.test(path);
/**
 * The `href` an anchor should carry: the absolute URL when the client is served
 * apart from its room (so copy, open in new tab and long press work), else the path.
 */
export function linkHref(path) {
  if (!crossOrigin || !globalThis.location || !logical(path)) return path;
  const url = new URL(path, 'https://client.invalid');
  if (url.origin !== 'https://client.invalid' || parse(url, false, false).name === 'notfound') return path;
  return absolute(path);
}

// Custom-scheme WebViews can report an opaque ("null") origin.
const sameSite = (url) => url.protocol === location.protocol && url.host === location.host;

let navigated = false;
let lastURL = globalThis.location?.href;

// ----- view state ---------------------------------------------------------------

const views = new Map();

/**
 * Registers an owner of shareable view state. `address()` is what the view
 * explicitly is (null: nothing to say), written into the address bar and into
 * links followed inside the app. `share()` is what a link sent to someone
 * else should say. `routes` limits the parameter to the routes it matters on.
 * Values are plain strings; the owner validates what it reads back from
 * `route.view` or `viewParam`.
 */
export function registerViewParam(key, { address, share = address, routes = null }) {
  if (!VIEW_KEYS.includes(key)) throw new RangeError(`Unknown view parameter: ${key}`);
  views.set(key, { address, share, routes });
}

/** The value a parameter has in the address right now, or null. */
export const viewParam = key => (globalThis.location ? parse().view.get(key) : null);

/** Adds the registered view state to a logical path, unless the path already says it. */
function withView(path, source) {
  const url = new URL(path, 'https://client.invalid');
  const route = parse(url, false, false);
  if (route.name === 'notfound') return path;
  let search = url.search;
  for (const [key, entry] of views) {
    const value = entry[source]();
    if (!value || route.view.has(key) || (entry.routes && !entry.routes.includes(route.name))) continue;
    search += `${search ? '&' : '?'}${key}=${encodeURIComponent(value)}`;
  }
  return url.pathname + search + url.hash;
}

/** An absolute link to give to someone else: the room, if the visitor chose it, and the view. */
export const shareRoute = path => publicRoute(withView(path, 'share'));

/** Rewrites the address to match the view (a language or mode was just chosen). */
export function syncView() {
  if (globalThis.location && parse().name !== 'notfound') replaceRoute(routePath());
}

/** Normalize equivalent screen state without navigation or disturbing a room override. */
export function replaceRoute(path) {
  const target = internalRoute(location.href, withView(path, 'address'));
  if (!hashRouting) target.hash = location.hash;
  if (target.href === location.href) return;
  history.replaceState(history.state, '', target.pathname + target.search + target.hash);
  lastURL = target.href;
}

/** True once the visitor has moved inside the app (the first paint is not a navigation). */
export const hasNavigated = () => navigated;

/**
 * Moves to `path` (with an optional query) without reloading the page.
 * `scroll: false` keeps the reader's place when a screen updates itself in place (filters).
 */
export function go(path, { replace = false, scroll = true } = {}) {
  const target = new URL(logical(path) ? absolute(path) : path, location.href);
  navigate(target, { replace, scroll });
}

/** The same address with the view's state, for a link followed inside the app. */
function viewTarget(target) {
  if (hashRouting && !target.hash.startsWith('#/')) return target;
  const { pathname, search } = routeLocation(target);
  const path = pathname + search;
  const merged = withView(path, 'address');
  if (merged === path) return target;
  const next = internalRoute(target.href, merged);
  if (!hashRouting) next.hash = target.hash;
  return next;
}

function navigate(target, { replace = false, scroll = true } = {}) {
  if (!sameSite(target) || (configurable && serverFor(target).origin !== API_ORIGIN)) {
    location.assign(target.href);
    return;
  }
  target = viewTarget(target);
  if (target.href === location.href) return;
  navigated = true;
  const next = target.pathname + target.search + target.hash;
  if (replace) history.replaceState(null, '', next);
  else history.pushState(null, '', next);
  lastURL = target.href;
  routeChanged.emit(parse(), { navigation: true, scroll });
}

/** Whether a click on `link` is an ordinary same-page navigation the app handles itself. */
function ownsClick(event, link) {
  if (event.defaultPrevented || event.button !== 0) return false;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
  if (link.target && link.target !== '_self') return false;
  if (link.hasAttribute('download') || link.getAttribute('rel')?.split(/\s+/).includes('external')) return false;
  const url = new URL(link.href, location.href);
  if (!sameSite(url)) return false;
  if (configurable && serverFor(url).origin !== API_ORIGIN) return false;
  if (hashRouting && (url.pathname !== location.pathname || !url.hash.startsWith('#/'))) return false;
  // Other files of this site (a room's own pages) are the server's to serve.
  if (parse(url).name === 'notfound') return false;
  // A fragment on the current page (the skip link) is the browser's job.
  return hashRouting || !(url.hash && url.pathname === location.pathname && url.search === location.search);
}

globalThis.document?.addEventListener?.('click', (event) => {
  const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
  if (!link || !ownsClick(event, link)) return;
  event.preventDefault();
  navigate(new URL(link.href, location.href));
});

// The screens scroll inside their own panels, so the browser's scroll
// restoration has nothing to restore. Each screen starts at its top.
if (globalThis.history) history.scrollRestoration = 'manual';

function onHistory() {
  if (lastURL === location.href) return;
  lastURL = location.href;
  if (configurable && serverFor(location).origin !== API_ORIGIN) {
    location.reload();
    return;
  }
  navigated = true;
  routeChanged.emit(parse(), { navigation: true });
}

globalThis.window?.addEventListener?.('popstate', onHistory);
if (hashRouting) globalThis.window?.addEventListener?.('hashchange', onHistory);

// A locked client has one room. A stray `server` in the address bar names no
// other room and is not kept, so a copied address cannot carry it.
if (locked && globalThis.location && globalThis.history && new URLSearchParams(location.search).has('server')) {
  history.replaceState(history.state, '', location.pathname + withoutServer(location.search) + location.hash);
}
