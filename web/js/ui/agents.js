// The profile's "AI agent" tab and the agent keys of the Keys dialog. The tab
// is one compact block: a heading, the message to hand to an agent and a Copy
// button. The message always holds a working agent key: every account has a
// default key that the server derives from the account key, so it can be shown
// again at any time, and resetting it (revoking it) gives a new one at once.
//
// An agent key plays for this account (seats, actions, tournaments, notes,
// history) but cannot withdraw, change the payout address, rotate the account
// key or manage agent keys. The owner watches the same account in the browser,
// so they see their hole cards while the agent plays them; seats played with
// an agent key show an "AI" badge to everyone.

import * as api from '../core/api.js';
import { h, render } from '../core/dom.js';
import { fmtDateTime } from '../core/format.js';
import { t } from '../core/i18n.js';
import { invitedBy } from '../core/invitations.js';
import { promptBox } from './play-prompt.js';
import { button, iconButton } from './button.js';
import { busy, cardTitle, confirmButton, copyButton, emptyState, errorText, field, sk, skeleton, toast, toggle } from './components.js';
import { icon } from './icons.js';

/** The card's heading, named for `aria-labelledby`. */
const agentsTitle = (...args) => Object.assign(cardTitle(...args), { id: 'agents-title' });

/**
 * Profile card for a visitor without a player: the message to hand to an
 * agent, which creates the player itself and shows its owner the account key
 * (to sign in here and rotate it).
 */
export function agentGuestCard() {
  return h(
    'section',
    { class: 'card agents', 'aria-labelledby': 'agents-title' },
    agentsTitle('agent', t('agents.guest.title'), t('agents.guest.info')),
    promptBox({ invitation: invitedBy }),
  );
}

/**
 * `el` is the tab's card and `keys` the key manager shown in the Keys dialog. They share
 * one state, so mount them once and re-insert the same elements.
 */
export function agentsCard() {
  const el = h('section', { class: 'card agents', 'aria-labelledby': 'agents-title' });
  const manager = h('section', { class: 'keys-section', 'aria-labelledby': 'agent-keys-title' });
  let keys = null; // null while loading, else the list
  let max = 0; // most keys the owner may create (the default key is extra)
  let fallback = null; // the default key { id, token }
  let loadError = '';
  let revealed = null; // { id, name, token } right after creation
  let editor = null;
  let generation = 0;

  async function load() {
    const request = ++generation;
    try {
      // The default key is provisioned by asking for it, so ask first.
      const current = await api.get('/v1/me/agent-keys/default');
      if (request !== generation) return;
      if (fallback?.token !== current.token) editor = null;
      fallback = current;
      const reply = await api.get('/v1/me/agent-keys');
      if (request !== generation) return;
      keys = reply.keys ?? [];
      max = reply.max ?? 0;
      loadError = '';
    } catch (error) {
      if (request !== generation) return;
      keys = keys ?? [];
      loadError = errorText(error);
    }
    paint();
  }

  // Rotating the account key also invalidates the derived agent credential.
  // Remove the old message immediately, but retain any one-time independent key.
  function refreshDefault() {
    fallback = editor = keys = null;
    paint();
    return load();
  }

  // The prompt lists the assets of the active mode: rebuild it with a new goal
  // currency when the player switches between real and play money.
  function refreshPrompt() {
    editor = null;
    paint();
  }

  function createForm(full) {
    const name = h('input', { class: 'input', type: 'text', maxlength: '40', placeholder: t('agents.keyNamePlaceholder'), 'aria-label': t('agents.keyName'), autocomplete: 'off', spellcheck: 'false', disabled: full });
    const { el: nameField, msg } = field({ control: name, hint: full ? t('agents.keysFull', { count: max }) : '' });
    const create = button({ type: 'submit', label: t('agents.create'), icon: 'plus', variant: 'primary', collapse: true, disabled: full });
    const form = h('form', { class: 'agent-new', novalidate: true }, nameField, create);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      busy(create, async () => {
        try {
          revealed = await api.post('/v1/me/agent-keys', { name: name.value.trim() || 'agent' });
        } catch (error) {
          msg.error(errorText(error));
          return;
        }
        await load();
        manager.querySelector('.key-copy')?.focus({ preventScroll: true });
      });
    });
    return form;
  }

  /** Loads the keys again after a failure, with the placeholders back meanwhile. */
  const retryButton = () =>
    button({ label: t('common.tryAgain'), icon: 'refresh', variant: 'primary', collapse: false, onclick: () => ((keys = null), paint(), load()) });

  function prompt() {
    if (keys === null) {
      return skeleton(t('agents.loadingMessage'), [sk('btn'), sk('box'), sk('line', 'w-50')], 'agent-prompt');
    }
    if (!fallback) return h('div', { class: 'agent-prompt' }, emptyState({ iconName: 'warning', title: t('agents.loadKeyFailed'), text: loadError, action: retryButton() }));
    editor ??= promptBox({ token: fallback.token });
    return editor;
  }

  function paint() {
    const full = Boolean(max && keys && keys.filter((k) => !k.default).length >= max);
    render(el, agentsTitle('agent', t('agents.private'), t('agents.info')), prompt());
    render(manager,
      h('h3', { id: 'agent-keys-title' }, icon('agent'), h('span', null, t('agents.keys')), keys?.length ? h('small', { class: 'muted' }, String(keys.length)) : null),
      h('p', { class: 'muted' }, t('agents.keysInfo')),
      revealedKey(), keyList(), keys && !loadError ? createForm(full) : null);
  }

  /** The dialog closed: drop the one-time secret and any half-edited form. */
  function closeKeys() {
    revealed = null;
    paint();
  }

  /** A key just created: its secret is shown this once. */
  function revealedKey() {
    if (!revealed) return null;
    return h('div', { class: 'agent-revealed', role: 'status' },
      h('p', null, h('strong', null, revealed.name), ' ', t('agents.shownOnce')),
      h('code', { class: 'key-value', dir: 'ltr', tabindex: '0' }, revealed.token),
      copyButton(revealed.token, t('profile.key.copyNew'), { class: 'key-copy', variant: 'primary', block: true, collapse: false }));
  }

  function keyEditor(k, edit) {
    const text = (value) => h('input', { class: 'input', type: 'text', value, maxlength: '40', required: true, autocomplete: 'off', spellcheck: 'false' });
    const name = text(k.name);
    const alias = text(k.benchmark_label ?? '');
    const nameField = field({ label: t('agents.privateKeyName'), control: name });
    const aliasField = field({ label: t('agents.benchmarkLabel'), control: alias });
    const profileInput = typeof k.benchmark_profile === 'boolean'
      ? h('input', { type: 'checkbox', name: 'benchmark_profile', checked: Boolean(k.benchmark_label && k.benchmark_profile) })
      : null;
    const profile = profileInput ? h('label', { class: 'ak-profile-opt-in' }, profileInput, t('agents.linkBenchmarkProfile')) : null;
    function showPublication(checked) {
      aliasField.el.hidden = alias.disabled = !checked;
      if (profile) {
        profile.hidden = profileInput.disabled = !checked;
        if (!checked) profileInput.checked = false;
      }
    }
    const publication = toggle({
      label: t('agents.publishBenchmark'),
      checked: Boolean(k.benchmark_label),
      hint: t('agents.publishBenchmarkHelp'),
      onChange: showPublication,
    });
    showPublication(Boolean(k.benchmark_label));
    const save = button({ type: 'submit', label: t('agents.saveKey'), variant: 'primary', collapse: false });
    const cancel = button({ label: t('common.cancel'), variant: 'secondary', collapse: false, onclick: () => {
      name.value = k.name;
      alias.value = k.benchmark_label ?? '';
      publication.querySelector('input').checked = Boolean(k.benchmark_label);
      if (profileInput) profileInput.checked = Boolean(k.benchmark_label && k.benchmark_profile);
      showPublication(Boolean(k.benchmark_label));
      nameField.msg.clear();
      form.hidden = true;
      edit.setAttribute('aria-expanded', 'false');
      edit.focus();
    } });
    const controls = h('fieldset', { class: 'ak-edit-controls' }, nameField.el, publication, aliasField.el, profile, h('div', { class: 'ak-actions' }, save, cancel));
    const form = h('form', { class: 'ak-edit', id: `edit-key-${k.id}`, hidden: true }, controls);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      busy(save, async () => {
        const body = { name: name.value.trim(), benchmark_label: alias.disabled ? null : alias.value.trim() };
        if (profileInput) {
          const linked = Boolean(body.benchmark_label && profileInput.checked);
          if (linked !== k.benchmark_profile) body.benchmark_profile = linked;
        }
        controls.disabled = true;
        try {
          const updated = await api.patch(`/v1/me/agent-keys/${encodeURIComponent(k.id)}`, body);
          if (revealed?.id === updated.id) revealed.name = updated.name;
          keys = keys?.map((key) => key.id === updated.id ? updated : key) ?? null;
          if (!manager.contains(form)) return;
          paint();
          manager.querySelector(`[aria-controls="edit-key-${k.id}"]`)?.focus();
        } catch (error) {
          nameField.msg.error(errorText(error));
        } finally {
          controls.disabled = false;
        }
      });
    });
    edit.addEventListener('click', () => {
      if (form.hidden) {
        form.hidden = false;
        edit.setAttribute('aria-expanded', 'true');
        name.focus();
      } else {
        cancel.click();
      }
    });
    return form;
  }

  /** The apps that play as a key after a sign-in in the browser; each can be cut off alone. */
  function connectedApps(k) {
    if (!k.apps.length) return null;
    return h('ul', { class: 'ak-apps', role: 'list', 'aria-label': t('agents.connectedApps') }, k.apps.map((app) =>
      h('li', null,
        h('span', { class: 'ak-main' }, h('bdi', null, app.name), h('small', { class: 'muted' }, t('agents.connectedSince', { date: fmtDateTime(app.created_at) }))),
        confirmButton({
          label: t('agents.disconnect'),
          confirmLabel: t('agents.disconnectConfirm'),
          variant: 'ghost',
          size: 'sm',
          icon: 'close',
          onConfirm: (b) =>
            busy(b, async () => {
              await api.del(`/v1/me/agent-keys/${encodeURIComponent(k.id)}/apps/${encodeURIComponent(app.id)}`);
              await load();
            }),
        }))));
  }

  function keyList() {
    if (keys === null) {
      const name = h('span', { class: 'ak-main' }, sk('line', 'w-40'), sk('line', 'w-70'));
      return skeleton(t('agents.loadingKeys'), h('ul', { class: 'agent-keys', 'aria-hidden': 'true' }, h('li', null, name, sk('btn', 'sk-reset'))));
    }
    if (loadError) return emptyState({ iconName: 'warning', title: t('agents.loadKeysFailed'), text: loadError, action: retryButton() });
    if (!keys.length) return h('p', { class: 'muted small' }, t('agents.none'));
    return h(
      'ul',
      { class: 'agent-keys', role: 'list' },
      keys.map((k) => {
        const edit = iconButton({ label: t('agents.editKey'), icon: 'edit', size: 'sm', 'aria-expanded': 'false', 'aria-controls': `edit-key-${k.id}` });
        const revoke = confirmButton({
          // The default key is never gone: revoking it issues a new one for the message.
          label: t(k.default ? 'agents.reset' : 'agents.revoke'),
          confirmLabel: t(k.default ? 'agents.resetConfirm' : 'agents.revokeConfirm'),
          variant: 'danger',
          size: 'sm',
          icon: k.default ? 'refresh' : 'trash',
          onConfirm: (b) =>
            busy(b, async () => {
              await api.del(`/v1/me/agent-keys/${encodeURIComponent(k.id)}`);
              if (revealed?.id === k.id) revealed = null;
              if (k.default) await refreshDefault();
              else await load();
              if (k.default) toast(t('agents.wasReset'), { kind: 'success' });
            }),
        });
        return h(
          'li',
          null,
          h('span', { class: 'ak-main' },
            h('strong', null, k.name, k.default ? h('span', { class: 'pill ak-default' }, t('agents.inMessage')) : null),
            k.benchmark_label ? h('small', { class: 'muted' }, t('agents.publicAlias', { name: k.benchmark_label })) : null,
            h('small', { class: 'muted' }, k.last_used_at ? t('agents.lastUsed', { date: fmtDateTime(k.last_used_at) }) : t('agents.neverUsed', { date: fmtDateTime(k.created_at) }))),
          h('div', { class: 'ak-actions' }, revoke, edit),
          keyEditor(k, edit),
          connectedApps(k),
        );
      }),
    );
  }

  paint();
  load();
  return { el, keys: manager, closeKeys, refreshDefault, refreshPrompt };
}
