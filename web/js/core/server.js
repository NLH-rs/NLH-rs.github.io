import { PUBLIC_CLIENT_URL, SERVER_PRESET, WEB_MODE } from '../../config.js';
import { selectServer, serverOrigin } from './server-url.js';

const SELECTION_KEY = 'nlh.server';
export const configurable = WEB_MODE !== 'hosted';
export const hashRouting = WEB_MODE === 'standalone';
export const defaultServer = configurable ? serverOrigin(SERVER_PRESET) : null;

function savedServer() {
  try {
    return localStorage.getItem(SELECTION_KEY);
  } catch { return null; }
}

export const serverFor = (page) => selectServer({ mode: WEB_MODE, page, saved: savedServer(), preset: defaultServer });
export const selection = serverFor(globalThis.location);
// Fixed for the lifetime of this document. A room switch creates a new
// document, with new session, caches, live connections and in-flight work.
export const API_ORIGIN = selection.origin;

export function roomKey(key) {
  if (!API_ORIGIN) return null;
  return `nlh.room@${encodeURIComponent(API_ORIGIN)}.${key}`;
}

/** A real entry URL with an outer server parameter and an inner route. */
export function hashURL(entry, path, server) {
  const url = new URL(entry);
  url.search = '';
  if (server) url.searchParams.set('server', server);
  url.hash = path;
  return url;
}

export function clientURL(entry, path, server, hash = hashRouting) {
  if (hash) return hashURL(entry, path, server);
  const url = new URL(path, entry);
  if (server) url.search += `${url.search ? '&' : '?'}server=${encodeURIComponent(server)}`;
  return url;
}

/** Internal links can omit the preset only if a bare URL still selects it. */
export function internalRoute(entry, path) {
  const implicitPreset = API_ORIGIN === defaultServer && serverFor(undefined).origin === API_ORIGIN;
  return clientURL(entry, path, configurable && !implicitPreset ? API_ORIGIN : null);
}

export function publicRoute(path) {
  if (!configurable) return new URL(path, location.href).href;
  if (!/^https?:$/.test(location.protocol) || location.hostname === 'tauri.localhost') {
    return hashURL(PUBLIC_CLIENT_URL, path, API_ORIGIN).href;
  }
  return clientURL(location.href, path, API_ORIGIN).href;
}

/** Save a deliberate choice, or clear it to fall back to the build preset. */
export function changeServer(origin, path = '/') {
  if (!configurable) return;
  try {
    if (origin) localStorage.setItem(SELECTION_KEY, origin);
    else localStorage.removeItem(SELECTION_KEY);
  } catch { /* The new document can still use the explicit URL. */ }
  const target = clientURL(location.href, path, origin);
  if (target.pathname === location.pathname && target.search === location.search) {
    history.replaceState(null, '', target.pathname + target.search + target.hash);
    location.reload();
  } else location.replace(target.href);
}
