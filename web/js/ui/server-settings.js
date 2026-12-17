import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { invitationSearch, routePath } from '../core/router.js';
import { API_ORIGIN, changeServer, selection } from '../core/server.js';
import { serverOrigin } from '../core/server-url.js';
import { button } from './button.js';
import { field } from './components.js';

export function serverSettings({ initial = false, cancel = null } = {}) {
  const control = h('input', {
    class: 'input', type: 'text', inputmode: 'url', dir: 'ltr', spellcheck: 'false',
    autocomplete: 'off', autocapitalize: 'none', placeholder: 'https://poker.example.com',
    value: API_ORIGIN ?? '', required: true,
  });
  const { el, msg } = field({ label: t('server.address'), control, hint: t('server.hint') });
  if (selection.invalid) msg.error(t('server.invalid'));
  return h('form', { class: 'server-form', novalidate: true, onsubmit(event) {
    event.preventDefault();
    const origin = serverOrigin(control.value);
    if (!origin) {
      msg.error(t('server.invalid'));
      control.focus();
      return;
    }
    let path = '/';
    if (initial && !selection.invalid) {
      path = routePath();
      if (!path.includes('?')) path += invitationSearch(location);
    }
    changeServer(origin, path);
  } },
  el,
  h('div', { class: 'server-actions' },
    button({ type: 'submit', label: t('server.connect'), variant: 'primary', collapse: false }),
    !initial || selection.invalid ? button({ label: t('server.reset'), collapse: false, onclick: () => changeServer(null) }) : null,
    cancel ? button({ label: t('common.cancel'), variant: 'ghost', collapse: false, onclick: cancel }) : null));
}

export function serverSettingsButton() {
  return button({ label: t('server.title'), icon: 'link', collapse: false, 'aria-haspopup': 'dialog', onclick() {
    const dialog = h('dialog', { class: 'server-dialog', 'aria-labelledby': 'server-dialog-title' },
      h('h2', { id: 'server-dialog-title' }, t('server.title')), serverSettings({ cancel: () => dialog.close() }));
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
  } });
}
