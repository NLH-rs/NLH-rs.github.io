// The supported languages: pure data and tag matching, shared by the app
// (i18n.js), the build (sitemap alternates) and tools/i18n.mjs. theme-init.js
// repeats the codes and directions because it runs before any module.

/**
 * The supported languages. `name` is the endonym shown in the picker. `dir` is
 * the writing direction. `intl` is the BCP 47 tag handed to `Intl` (it differs
 * from `code` only to name the script or region precisely). Numbers are set in
 * Latin digits in every language (see `NUMBERING`).
 */
export const LOCALES = [
  { code: 'de', name: 'Deutsch', dir: 'ltr', intl: 'de' },
  { code: 'fr', name: 'Français', dir: 'ltr', intl: 'fr' },
  { code: 'it', name: 'Italiano', dir: 'ltr', intl: 'it' },
  { code: 'ja', name: '日本語', dir: 'ltr', intl: 'ja' },
  { code: 'ko', name: '한국어', dir: 'ltr', intl: 'ko' },
  { code: 'nl', name: 'Nederlands', dir: 'ltr', intl: 'nl' },
  { code: 'tr', name: 'Türkçe', dir: 'ltr', intl: 'tr' },
  { code: 'en', name: 'English', dir: 'ltr', intl: 'en' },
  { code: 'vi', name: 'Tiếng Việt', dir: 'ltr', intl: 'vi' },
  { code: 'pt-BR', name: 'Português (Brasil)', dir: 'ltr', intl: 'pt-BR' },
  { code: 'id', name: 'Bahasa Indonesia', dir: 'ltr', intl: 'id' },
  { code: 'zh-CN', name: '简体中文', dir: 'ltr', intl: 'zh-CN' },
  { code: 'fa', name: 'فارسی', dir: 'rtl', intl: 'fa' },
  { code: 'hi', name: 'हिन्दी', dir: 'ltr', intl: 'hi' },
  { code: 'ur', name: 'اردو', dir: 'rtl', intl: 'ur' },
  { code: 'uk', name: 'Українська', dir: 'ltr', intl: 'uk' },
  { code: 'ru', name: 'Русский', dir: 'ltr', intl: 'ru' },
  { code: 'es', name: 'Español', dir: 'ltr', intl: 'es' },
  { code: 'tl', name: 'Tagalog', dir: 'ltr', intl: 'tl' },
  { code: 'bn', name: 'বাংলা', dir: 'ltr', intl: 'bn' },
];

export const DEFAULT_LOCALE = 'en';

const byCode = new Map(LOCALES.map((l) => [l.code.toLowerCase(), l]));

/** Languages the browser reports that map onto one of ours. */
const ALIASES = { zh: 'zh-CN', pt: 'pt-BR', fil: 'tl', in: 'id' };

/** The supported locale for a BCP 47 tag ("pt-PT" -> pt-BR, "zh-Hans-CN" -> zh-CN), or null. */
export function match(tag) {
  const lower = String(tag ?? '').toLowerCase();
  if (byCode.has(lower)) return byCode.get(lower).code;
  const language = lower.split('-')[0];
  if (byCode.has(language)) return byCode.get(language).code;
  return ALIASES[language] ?? null;
}

/** The language definition for a supported code (any letter case), or undefined. */
export const localeDef = (code) => byCode.get(String(code).toLowerCase());
