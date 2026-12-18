// sitemap.xml for the public routes, with every language as its own entry and
// `xhtml:link` alternates (see js/core/meta.js for the same addresses at run
// time). English is the bare address and `x-default`; other languages add `?lang=`.
import { DEFAULT_LOCALE, LOCALES } from '../js/core/locales.js';
import { PUBLIC_PATHS } from '../js/core/routes.js';

const escape = (text) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** `site` is the public site URL with a trailing slash; paths are logical (`/tournaments`). */
export function renderSitemap(site, paths = PUBLIC_PATHS, locales = LOCALES) {
  const address = (path, code) => {
    const url = new URL(path.slice(1), site);
    if (code !== DEFAULT_LOCALE) url.searchParams.set('lang', code);
    return url.href;
  };
  const entries = paths.flatMap((path) => {
    const links = [...locales.map(({ code }) => ({ hreflang: code, href: address(path, code) })), { hreflang: 'x-default', href: address(path, DEFAULT_LOCALE) }]
      .map(({ hreflang, href }) => `    <xhtml:link rel="alternate" hreflang="${escape(hreflang)}" href="${escape(href)}"/>`).join('\n');
    return locales.map(({ code }) => `  <url>\n    <loc>${escape(address(path, code))}</loc>\n${links}\n  </url>`);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${entries.join('\n')}\n</urlset>\n`;
}
