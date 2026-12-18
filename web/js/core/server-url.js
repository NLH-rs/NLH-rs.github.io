/** An API origin, not a URL with credentials, a path or a query. HTTP is
 * allowed for local development, subject to the browser/WebView's policy. */
export function serverOrigin(value) {
  let input = typeof value === 'string' ? value.trim() : '';
  // Hostnames are an HTTPS shorthand, never an implicit HTTP downgrade.
  if (/^(?:localhost|[a-z0-9.-]+\.[a-z0-9-]+|\[[0-9a-f:.]+\])(?::\d+)?\/?$/i.test(input)) {
    input = `https://${input}`;
  }
  if (!/^https?:\/\/[^/?#\\@\s]+\/?$/i.test(input)) return null;
  try {
    const url = new URL(input);
    if (!/^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])$/i.test(url.hostname)) return null;
    const local = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])$/.test(url.hostname);
    return url.protocol === 'https:' || local ? url.origin : null;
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
