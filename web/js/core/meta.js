// The document's title, description, canonical link and language alternates, per route. Built
// with DOM APIs only. Screens call `setMeta` once they know what they show
// (a table's name or a player's name). app.js sets the route's default first.

import { absolute } from './router.js';
import { DEFAULT_LOCALE, LOCALES, locale, t } from './i18n.js';
import { room } from './room.js';
import { roomCopy } from './room-copy.js';
import { hashRouting } from './server.js';

let current = { title: null, description: null, path: null, image: null, noindex: false };
const defaultImages = new WeakMap();

function tag(selector, create) {
  let el = document.head.querySelector(selector);
  if (!el) {
    el = create();
    document.head.append(el);
  }
  return el;
}

/** The page in a language: English is the bare address, every other language is `?lang=`. */
const languagePath = (path, code) => (code === DEFAULT_LOCALE ? path : `${path}?lang=${encodeURIComponent(code)}`);

/**
 * One alternate per language, and `x-default` (the bare address). Fragments are
 * not crawled, so hash routing has no distinct pages to point to. The mode is
 * never part of a canonical or alternate address.
 */
function paintAlternates(path) {
  for (const link of document.head.querySelectorAll('link[rel="alternate"][hreflang]')) link.remove();
  if (!path || hashRouting) return;
  const alternates = [...LOCALES.map(({ code }) => [code, languagePath(path, code)]), ['x-default', path]];
  document.head.append(...alternates.map(([hreflang, target]) => Object.assign(document.createElement('link'), { rel: 'alternate', hreflang, href: absolute(target) })));
}

function paint() {
  const { title, description, path, image, noindex } = current;
  const name = roomCopy(locale(), 'name', room.name);
  const tagline = roomCopy(locale(), 'tagline', room.tagline);
  document.title = title ? `${title} | ${name}` : tagline ? `${name} | ${tagline}` : name;
  tag('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' })).setAttribute('content', description || roomCopy(locale(), 'description', room.description) || t('meta.default'));
  for (const field of ['title', 'description']) {
    const value = field === 'title' ? document.title : document.querySelector('meta[name="description"]').content;
    for (const meta of document.querySelectorAll(`meta[property="og:${field}"],meta[name="twitter:${field}"]`)) meta.content = value;
  }
  for (const meta of document.querySelectorAll('meta[property="og:image"],meta[name="twitter:image"]')) {
    if (!defaultImages.has(meta)) defaultImages.set(meta, meta.content);
    meta.content = image ?? defaultImages.get(meta);
  }
  const canonical = tag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }));
  if (path) canonical.setAttribute('href', absolute(languagePath(path, locale())));
  else canonical.removeAttribute('href');
  paintAlternates(path && !noindex ? path : null);
  const robots = document.head.querySelector('meta[name="robots"]');
  if (noindex) tag('meta[name="robots"]', () => Object.assign(document.createElement('meta'), { name: 'robots' })).setAttribute('content', 'noindex');
  else robots?.remove();
}

/** Accepts a canonical path without a query. `noindex` marks private or missing pages. */
export function setMeta({ title = null, description = null, path = null, image = null, noindex = false } = {}) {
  current = { title, description, path, image, noindex };
  paint();
}

/** Repaints with the current values (the room's name changed). */
export const refreshMeta = paint;
