// Room copy is independent of API loading so it can also be used by i18n.
let translations = new Map();

export function setRoomCopy(locales) {
  translations = new Map(Object.entries(locales ?? {}).map(([tag, copy]) => [tag.toLowerCase(), copy]));
}

function variants(locale) {
  const tag = locale.toLowerCase();
  const base = tag.split('-')[0];
  return [translations.get(tag), tag === base ? null : translations.get(base)];
}

export function roomCopy(locale, field, fallback, key) {
  for (const copy of variants(locale)) {
    const values = copy?.[field];
    if (key !== undefined && (!values || !Object.hasOwn(values, key))) continue;
    const value = key === undefined ? values : values[key];
    if (typeof value === 'string') return value;
  }
  return fallback;
}
