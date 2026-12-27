// Route facts shared by the app (router.js) and the build (sitemap.xml).

/** Private pages: not for search engines. */
export const PRIVATE_ROUTES = new Set(['cashier', 'profile', 'settings', 'authorize', 'admin']);

/** Pages every visitor can open and search engines should list, as logical paths. */
export const PUBLIC_PATHS = ['/', '/tournaments', '/benchmarks', '/privacy', '/terms'];

/** Address parameters that carry shareable view state, not route data. */
export const VIEW_KEYS = ['lang', 'mode'];
