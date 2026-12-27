import { h, ltr } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { invitationSearch, routePath } from '../core/router.js';
import { API_ORIGIN, changeServer, configurable, defaultServer, selection } from '../core/server.js';
import { serverOrigin } from '../core/server-url.js';
import { ENGINE_NAME, brandMark } from './brand.js';
import { button } from './button.js';
import { cardTitle, field } from './components.js';
import { icon } from './icons.js';
import { welcomeScene } from './welcome-scene.js';

function serverForm({ value = API_ORIGIN ?? '', invalid = selection.invalid } = {}) {
  const control = h('input', {
    class: 'input', type: 'text', inputmode: 'url', dir: 'ltr', spellcheck: 'false',
    autocomplete: 'off', autocapitalize: 'none', enterkeyhint: 'go', value, required: true,
  });
  const { el, msg } = field({ label: t('server.address'), control, hint: t('server.hint') });
  if (invalid) msg.error(t('server.invalid'));
  control.addEventListener('input', () => { if (msg.text) msg.clear(); });
  return h('form', { class: 'server-form', novalidate: true, onsubmit(event) {
    event.preventDefault();
    const origin = serverOrigin(control.value);
    if (!origin) {
      msg.error(t('server.invalid'));
      control.focus();
      return;
    }
    let path = '/';
    if ((!API_ORIGIN && !selection.invalid) || origin === API_ORIGIN) {
      const current = routePath();
      if (/^\/(?![/\\])/.test(current)) {
        path = current;
        if (!path.includes('?')) path += invitationSearch(location);
      }
    }
    changeServer(origin, path);
  } },
  el,
  button({ type: 'submit', label: t('server.connect'), variant: 'primary', size: 'lg', block: true }));
}

function resetServer() {
  if (!API_ORIGIN && !selection.invalid) return null;
  return h('div', { class: 'server-reset' },
    button({ label: t(defaultServer ? 'server.useDefault' : 'server.reset'), variant: 'ghost',
      icon: 'refresh', collapse: false, onclick: () => changeServer(null) }),
    defaultServer ? h('p', { class: 'server-origin' }, ltr(defaultServer)) : null);
}

function roomAddress() {
  return h('div', { class: 'server-current' },
    h('span', null, t('server.current')), h('strong', { class: 'server-origin' }, ltr(API_ORIGIN)));
}

const HOSTING_GUIDE = 'https://nlh-rs.github.io/NLH/guide/getting-started';

/**
 * The first thing a visitor without a room sees: the table in play and the one
 * question that matters, over the whole window. `stop()` ends the scene.
 */
export function welcomeScreen({ language, draft } = {}) {
  const scene = welcomeScene();
  const el = h('div', { class: 'welcome-screen' },
    scene.el,
    h('header', { class: 'welcome-bar' }, h('span', { class: 'welcome-brand' }, brandMark(), h('strong', null, ENGINE_NAME)), language),
    h('section', { class: 'welcome-copy', 'aria-labelledby': 'welcome-title' },
      h('h1', { id: 'welcome-title' }, t('welcome.title')),
      h('p', { class: 'welcome-lead' }, t('welcome.lead')),
      serverForm(draft),
      selection.invalid ? resetServer() : null,
      h('p', { class: 'welcome-host' }, t('welcome.noRoom'), ' ',
        h('a', { href: HOSTING_GUIDE, target: '_blank', rel: 'external noopener noreferrer' }, t('welcome.host')))));
  return { el, stop: scene.stop };
}

export function serverConnectionError({ retry }) {
  return h('div', { class: 'page server-page' },
    h('section', { class: 'server-card', 'aria-labelledby': 'server-error-title' },
      h('div', { class: 'server-error-copy', role: 'alert' },
        h('div', { class: 'server-card-head' }, icon('wifi_off')),
        h('h1', { id: 'server-error-title' }, t('server.unavailable')),
        h('p', { class: 'server-intro' }, t('server.recovery'))),
      configurable ? null : roomAddress(),
      button({ label: t('common.tryAgain'), icon: 'refresh', variant: configurable ? 'secondary' : 'primary', size: 'lg', block: true, collapse: false, onclick: retry }),
      configurable ? [serverForm(), resetServer()] : null));
}

/** The room in use and the way to another one, or nothing when the room is fixed (a preset or the hosting origin). */
export function serverSettings() {
  if (!configurable) return null;
  return h('section', { class: 'card server-settings' }, cardTitle('server', t('server.title')), roomAddress(), serverForm(), resetServer());
}
