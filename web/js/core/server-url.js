/** Loopback and private IPv4 addresses (RFC 1918): networks where no public
 * certificate can exist, so a room there is reached over plain HTTP. */
const LOCAL_HOST = /^(?:localhost|127(?:\.\d{1,3}){3}|10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2}|\[::1\])$/i;
const HOST = /^(localhost|[a-z0-9.-]+\.[a-z0-9-]+|\[[0-9a-f:.]+\])(?::\d+)?\/?$/i;

/** An API origin, not a URL with credentials, a path or a query. A bare public
 * host means HTTPS, never an implicit downgrade; a bare local address means
 * HTTP. Either scheme may be written out, but HTTP only for a local address. */
export function serverOrigin(value) {
  let input = typeof value === 'string' ? value.trim() : '';
  const [, host] = input.match(HOST) ?? [];
  if (host) input = `${LOCAL_HOST.test(host) ? 'http' : 'https'}://${input}`;
  if (!/^https?:\/\/[^/?#\\@\s]+\/?$/i.test(input)) return null;
  try {
    const url = new URL(input);
    if (!/^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])$/i.test(url.hostname)) return null;
    return url.protocol === 'https:' || LOCAL_HOST.test(url.hostname) ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * The room for this document. A preset locks it: the address and the saved
 * choice are ignored. Otherwise the address wins, then the saved choice. An
 * explicit but invalid address must not silently connect to another room.
 */
export function selectServer({ mode, page, saved, preset }) {
  if (mode === 'hosted') {
    const origin = /^https?:$/.test(page?.protocol) ? page.origin : null;
    return { origin, invalid: false };
  }
  const fixed = serverOrigin(preset);
  if (fixed) return { origin: fixed, invalid: false };
  const overrides = new URLSearchParams(page?.search).getAll('server');
  if (overrides.length) {
    const origin = overrides.length === 1 ? serverOrigin(overrides[0]) : null;
    return { origin, invalid: !origin };
  }
  return { origin: serverOrigin(saved), invalid: false };
}
