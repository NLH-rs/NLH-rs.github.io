import { h, ltr } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { invitationSearch, routePath } from '../core/router.js';
import { API_ORIGIN, changeServer, defaultServer, selection } from '../core/server.js';
import { serverOrigin } from '../core/server-url.js';
import { button } from './button.js';
import { field } from './components.js';
import { icon } from './icons.js';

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

export function serverSetup({ language, draft } = {}) {
  return h('div', { class: 'page server-page' },
    h('section', { class: 'server-card', 'aria-labelledby': 'server-setup-title' },
      h('header', { class: 'server-card-head' }, icon('server'), language),
      h('h1', { id: 'server-setup-title' }, t('server.title')),
      h('p', { class: 'server-intro' }, t('server.setup')),
      serverForm(draft), resetServer()));
}

export function serverConnectionError({ retry, dockless }) {
  return h('div', { class: 'page server-page' },
    h('section', { class: 'server-card', 'aria-labelledby': 'server-error-title' },
      h('div', { class: 'server-error-copy', role: 'alert' },
        h('div', { class: 'server-card-head' }, icon('wifi_off')),
        h('h1', { id: 'server-error-title' }, t('server.unavailable')),
        h('p', { class: 'server-intro' }, t('server.recovery'))),
      roomAddress(),
      h('div', { class: 'server-actions' },
        button({ label: t('common.tryAgain'), icon: 'refresh', variant: 'primary', onclick: retry }),
        dockless ? serverSettingsButton() : null)));
}

export function serverSettingsButton({ compact = false } = {}) {
  const label = t('server.title');
  function onclick(event) {
    const opener = event.currentTarget;
    const dialog = h('dialog', { class: 'server-dialog', 'aria-labelledby': 'server-dialog-title' },
      h('header', null,
        h('h2', { id: 'server-dialog-title', tabindex: '-1', autofocus: true }, icon('server'), label),
        button({ label: t('common.cancel'), variant: 'ghost', collapse: false, onclick: () => dialog.close() })),
      h('div', { class: 'server-dialog-body' }, roomAddress(), serverForm(), resetServer()));
    dialog.addEventListener('close', () => {
      dialog.remove();
      if (opener.isConnected && opener.getClientRects().length) opener.focus({ preventScroll: true });
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
  }
  return compact
    ? h('button', { type: 'button', class: 'utility-control server-control', 'aria-label': label,
      title: label, 'aria-haspopup': 'dialog', onclick }, icon('server'))
    : button({ label, icon: 'server', collapse: false, 'aria-haspopup': 'dialog', onclick });
}
