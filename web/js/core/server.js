import * as build from '../../config.js';
import { selectServer, serverOrigin } from './server-url.js';

const { PUBLIC_CLIENT_URL, SERVER_PRESET, WEB_MODE, ROOM_STORAGE_ORIGIN } = build;
const SELECTION_KEY = 'nlh.server';
/** The client is served apart from its room, so the address may carry a `server` parameter. */
export const crossOrigin = WEB_MODE !== 'hosted';
export const hashRouting = WEB_MODE === 'standalone';
/** The room built into this client, if any. */
export const defaultServer = crossOrigin ? serverOrigin(SERVER_PRESET) : null;
/** A preset room is the only room: no URL, saved choice or control selects another. */
export const locked = defaultServer !== null;
/** The visitor may choose the room: not hosted, and no preset. The one flag for room-server UI. */
export const configurable = crossOrigin && !locked;

function savedServer() {
  try {
    return localStorage.getItem(SELECTION_KEY);
  } catch { return null; }
}

export const serverFor = (page) => selectServer({ mode: WEB_MODE, page, saved: configurable ? savedServer() : null, preset: defaultServer });
export const selection = serverFor(globalThis.location);
// Fixed for the lifetime of this document. A room switch creates a new
// document, with new session, caches, live connections and in-flight work.
export const API_ORIGIN = selection.origin;

// The room can move to the existing client's origin without dropping its
// accounts or preferences. This is a build-time alias for the same room only.
const storageOrigin = !crossOrigin && ROOM_STORAGE_ORIGIN && API_ORIGIN === new URL(PUBLIC_CLIENT_URL).origin
  ? ROOM_STORAGE_ORIGIN : API_ORIGIN;

export function roomKey(key) {
  if (!storageOrigin) return null;
  return `nlh.room@${encodeURIComponent(storageOrigin)}.${key}`;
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

/** An internal link. It names the room only when the visitor can choose one, so navigation never switches it. */
export function internalRoute(entry, path) {
  return clientURL(entry, path, configurable ? API_ORIGIN : null);
}

/** An absolute link to share. It names the room only when the visitor chose it. */
export function publicRoute(path) {
  if (!crossOrigin) return new URL(path, location.href).href;
  const room = configurable ? API_ORIGIN : null;
  if (!/^https?:$/.test(location.protocol) || location.hostname === 'tauri.localhost') {
    return hashURL(PUBLIC_CLIENT_URL, path, room).href;
  }
  return clientURL(location.href, path, room).href;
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
