// The language picker (Settings, and the welcome screen before there are any): one radio chip per language,
// named in its own language (and script) so a visitor can find theirs
// whatever the page currently says. Choosing one switches at once
// (`setLocale`); the shell then rebuilds the screen, so the picker is built
// again with the new language selected (`data-focus-key` keeps keyboard focus
// on it).

import { h } from '../core/dom.js';
import { LOCALES, locale, setLocale, t } from '../core/i18n.js';
import { toast } from './components.js';
import { icon } from './icons.js';
import { openModal } from './modal.js';
import { groupIndex } from './navigation.js';

// Representative countries for the artwork, not part of the locale's identity.
// Use the locale's region when specified, otherwise a country associated with the language.
const flagCountry = {
  de: 'de', fr: 'fr', it: 'it', ja: 'jp', ko: 'kr', nl: 'nl', tr: 'tr', en: 'gb',
  vi: 'vn', 'pt-BR': 'br', id: 'id', 'zh-CN': 'cn', fa: 'ir', hi: 'in', ur: 'pk',
  uk: 'ua', ru: 'ru', es: 'es', tl: 'ph', bn: 'bd',
};

function languageFlag(code) {
  const country = flagCountry[code];
  return country ? h('img', {
    class: 'lang-flag', src: new URL(`../../art/flags/${country}.svg`, import.meta.url).href,
    alt: '', 'aria-hidden': 'true', width: 20, height: 15,
  }) : null;
}

export function languagePicker() {
  const current = locale();
  const root = h('div', { class: 'lang-grid', role: 'radiogroup', 'aria-label': t('pref.language') });
  const buttons = LOCALES.map((def) =>
    h(
      'button',
      {
        type: 'button',
        role: 'radio',
        class: 'chip lang-chip',
        // Each name is its own language and direction: it reads (and is read aloud) correctly in any page.
        lang: def.code,
        dir: def.dir,
        'aria-checked': String(def.code === current),
        tabindex: def.code === current ? '0' : '-1',
        dataset: { focusKey: `lang-${def.code}` },
        onclick: () => choose(def.code),
      },
      languageFlag(def.code),
      h('span', { class: 'chip-label' }, def.name),
    ),
  );
  root.append(...buttons);

  async function choose(code) {
    if (code === locale()) return;
    // The shell rebuilds the screen on success, and this picker with it.
    if ((await setLocale(code)) !== code) toast(t('pref.languageFailed'), { kind: 'error' });
  }

  // Arrow keys move through the group (one tab stop), like any radio group.
  root.addEventListener('keydown', (event) => {
    const next = groupIndex(event, buttons.indexOf(document.activeElement), buttons.length, { vertical: true });
    if (next === null) return;
    for (const [i, button] of buttons.entries()) button.tabIndex = i === next ? 0 : -1;
    buttons[next].focus();
  });
  return root;
}

/** The picker behind a globe, for the welcome screen: no settings are in reach there. */
export function languageMenu() {
  function open(event) {
    const picker = languagePicker();
    // Choosing a language rebuilds the screen: the modal has done its job by then.
    picker.addEventListener('click', (click) => {
      if (click.target.closest('button')) modal.close();
    });
    const modal = openModal({ icon: 'globe', title: t('pref.language'), body: picker, className: 'language-modal', opener: event.currentTarget });
    picker.querySelector('[aria-checked="true"]')?.focus({ preventScroll: true });
  }
  return h('button', { type: 'button', class: 'utility-control locale-control', 'aria-haspopup': 'dialog',
    'aria-label': t('pref.language'), title: t('pref.language'), onclick: open },
  h('span', { class: 'locale-code' }, locale().split('-')[0].toUpperCase()), icon('globe'));
}
