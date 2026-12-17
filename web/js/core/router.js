// Logical routes on the History API, carried in the path on a server-hosted
// site or in the hash on a static host/WebView with no path rewrites.
//
//   /                           cash games (also /cash)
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
//   /profile                    account and settings
//   /authorize?request=<id>     an AI agent asks to connect (OAuth consent)
//   anything else               the "not found" screen (also for an <id>
//                               that is not a UUID: no such game can exist)

import { Emitter } from './emitter.js';
import { API_ORIGIN, configurable, hashRouting, internalRoute, serverFor } from './server.js';

export const routeChanged = new Emitter();

/** Private pages: not for search engines. */
const PRIVATE = new Set(['cashier', 'profile', 'authorize', 'admin']);

/** Tables, tournaments and hands are named by UUIDs; anything else cannot exist. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isId = (part) => UUID.test(part ?? '');

// Keep the original bare query (?123) rather than serializing it as ?123=.
const serverPart = part => new URLSearchParams(part).has('server');
const withoutServer = (search = '') => {
  const parts = search.slice(1).split('&').filter(part => part && !serverPart(part));
  return parts.length ? `?${parts.join('&')}` : '';
};

export function routeLocation(page = location, hash = hashRouting, stripServer = configurable) {
  const outer = stripServer ? withoutServer(page.search) : (page.search ?? '');
  if (!hash) return { pathname: page.pathname, search: outer };
  if (!page.hash?.startsWith('#/')) return { pathname: '/', search: outer };
  const [path, ...query] = page.hash.slice(1).split('?');
  return { pathname: path, search: query.length ? `?${query.join('?')}` : '' };
}

export const routePath = () => {
  const { pathname, search } = routeLocation();
  return pathname + search;
};

export function invitationSearch(page, hash = hashRouting, stripServer = configurable) {
  const route = routeLocation(page, hash, stripServer);
  return route.search || (hash ? withoutServer(page.search) : '');
}

/** Parses a location into a route. `canonical` is its logical path without a query. */
export function parse(page = location, hash = hashRouting, stripServer = configurable) {
  const { pathname, search } = routeLocation(page, hash, stripServer);
  const parts = pathname.split('/').filter(Boolean).map(safeDecode);
  const params = new URLSearchParams(search);
  const [head = 'cash', a, b, c, ...rest] = parts;
  const base = { params, path: pathname };
  const lobby = (section, game = null) => ({ ...base, name: 'lobby', section, game, canonical: section === 'tournaments' ? '/tournaments' : game ? href('cash', game) : '/' });
  const one = (name, id) => ({ ...base, name, id, canonical: href(name, id) });
  const notFound = { ...base, name: 'notfound', canonical: null };
  if (rest.length) return notFound;
  switch (head) {
    case 'benchmarks':
    case 'privacy':
    case 'terms':
      return a === undefined ? { ...base, name: head, canonical: href(head) } : notFound;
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
      return a === undefined ? { ...base, name: 'profile', canonical: null } : notFound;
    case 'admin':
      return a === undefined ? { ...base, name: 'admin', canonical: null } : notFound;
    case 'authorize':
      return a === undefined ? { ...base, name: 'authorize', canonical: null } : notFound;
    default:
      return notFound;
  }
}

export const isPrivate = (route) => PRIVATE.has(route.name);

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

/** Set actual anchor destinations, including copy, open in new tab, and long press. */
const logical = path => /^\/(?![/\\])/.test(path);
export function linkHref(path) {
  if (!configurable || !globalThis.location || !logical(path)) return path;
  const url = new URL(path, 'https://client.invalid');
  if (url.origin !== 'https://client.invalid' || parse(url, false, false).name === 'notfound') return path;
  return absolute(path);
}

// Custom-scheme WebViews can report an opaque ("null") origin.
const sameSite = (url) => url.protocol === location.protocol && url.host === location.host;

let navigated = false;
let lastURL = globalThis.location?.href;

/** Normalize equivalent screen state without navigation or disturbing a room override. */
export function replaceRoute(path) {
  const target = new URL(location.href);
  if (hashRouting) target.hash = path;
  else {
    const next = new URL(path, target);
    const server = configurable ? target.search.slice(1).split('&').filter(serverPart) : [];
    target.pathname = next.pathname;
    target.search = [next.search.slice(1), ...server].filter(Boolean).join('&');
  }
  if (target.href === location.href) return;
  history.replaceState(history.state, '', target.pathname + target.search + target.hash);
  lastURL = target.href;
}

/** True once the visitor has moved inside the app (the first paint is not a navigation). */
export const hasNavigated = () => navigated;

/** Moves to `path` (with an optional query) without reloading the page. */
/** `scroll: false` keeps the reader's place when a screen updates itself in place (filters). */
export function go(path, { replace = false, scroll = true } = {}) {
  const target = new URL(logical(path) ? absolute(path) : path, location.href);
  navigate(target, { replace, scroll });
}

function navigate(target, { replace = false, scroll = true } = {}) {
  if (!sameSite(target) || (configurable && serverFor(target).origin !== API_ORIGIN)) {
    location.assign(target.href);
    return;
  }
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
