// Inline sign-up and sign-in, shown wherever an action needs an account
// (taking a seat, registering, the cashier). The host owns the panel's
// lifetime, including when it sits inside a game dialog.

import { Proof } from '../core/altcha.js';
import { h, render } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { clearInvitation, invitedBy } from '../core/invitations.js';
import { session } from '../core/session.js';
import { button } from './button.js';
import { copyButton, errorText, messageSlot, sk } from './components.js';
import { icon } from './icons.js';
import { infoTip } from './tooltip.js';

// A screen or tray can repaint while signup is underway. Reuse its proof and
// let the replacement panel follow the same request instead of starting over.
const signupProof = new Proof();
let registration = null;

// Keep the real, wrapping instructions and vault in place while the key is
// being issued. Only the ready state contains a secret or interactive controls.
function keyPanel(heading, value, copy, check, next, pending = false) {
  return h('div', { class: 'key-reveal', 'aria-busy': pending ? 'true' : null },
    h('div', { class: 'key-head' }, icon('key'), heading),
    h('p', null, t('join.keyInfo')),
    h('div', { class: 'key-vault' }, value, copy),
    check, next);
}

function keySkeleton() {
  // Measure the same wrapping as the issued key (4 prefix + 43 base64url
  // characters) and the translated buttons without mounting active controls.
  const preview = (name, label, variant) => h('span', { class: 'key-preview', 'aria-hidden': 'true' },
    h('span', { class: `btn btn-${variant} btn-block` }, icon(name), h('span', { class: 'btn-label' }, label)),
    sk('btn'));
  return keyPanel(
    h('strong', { 'aria-hidden': 'true' }, t('join.creating')),
    h('div', { class: 'key-value key-preview', 'aria-hidden': 'true' },
      h('span', null, '0'.repeat(47)), h('span', { class: 'key-lines' }, sk('line'), sk('line', 'w-30'))),
    preview('copy', t('join.copyKey'), 'secondary'),
    h('div', { class: 'check', 'aria-hidden': 'true' }, sk('box'),
      h('span', { class: 'key-preview' }, h('span', null, t('join.stored')), sk('line'))),
    preview('arrow_right', t('join.continue'), 'primary'), true);
}

/**
 * The panel before it is wanted: the same form (heading when `title` is given, caption and name
 * field, the two buttons), so a view that waits for its data keeps the room the form will need.
 */
export function joinSkeleton({ title = false } = {}) {
  return h('div', { class: `join sk-join${title ? ' join-card' : ''}`, 'aria-hidden': 'true' },
    h('div', { class: 'join-form' },
      title ? h('div', { class: 'join-head' }, sk('box', 'join-sk-badge'), sk('line', 'lg'), sk('circle', 'sk-info')) : null,
      invitedBy ? sk('btn') : null,
      h('div', { class: 'field' }, h('div', { class: 'join-caption' }, sk('line', 'w-30'), title ? null : sk('circle')), sk('btn', 'lg')),
      sk('btn'), sk('btn')));
}

/**
 * `onReady()` runs once the account exists and its key was acknowledged.
 * `intro` says why an account is needed here; it sits behind an info icon
 * (beside the title, or beside the field when there is none), not in a
 * paragraph. `title` gives the panel its own heading and card (where nothing
 * around it names the step); without it the panel fills the card, tray or
 * welcome it is placed in.
 */
export function joinPanel({ title = null, intro = t('join.intro'), onReady = () => {}, autofocus = true } = {}) {
  const root = h('div', { class: `join${title ? ' join-card' : ''}` });
  let mode = 'new';
  const canRestoreFocus = () => root.isConnected && (root.contains(document.activeElement) || document.activeElement === document.body);

  function paintForm(focus = true) {
    const isNew = mode === 'new';
    const field = h('input', {
      type: isNew ? 'text' : 'password',
      class: 'input',
      // Limit names without truncating pasted account keys.
      maxlength: isNew ? '32' : null,
      autocomplete: isNew ? 'nickname' : 'current-password',
      dir: isNew ? null : 'ltr',
      autocapitalize: 'none',
      autocorrect: 'off',
      placeholder: isNew ? t('join.namePlaceholder') : 'nlh_...',
      'aria-label': isNew ? t('join.name') : t('join.key'),
      spellcheck: 'false',
      enterkeyhint: 'go',
    });
    const submitLabel = isNew ? t('join.create') : t('join.signIn');
    const submit = button({ type: 'submit', label: submitLabel, icon: isNew ? 'user_plus' : 'login', variant: 'primary', block: true });
    const info = infoTip({ text: isNew ? intro : t('join.signInInfo'), label: t(isNew ? 'join.aboutPlayer' : 'join.aboutKey') });
    const head = title ? h('div', { class: 'join-head' }, h('span', { class: 'join-badge', 'aria-hidden': 'true' }, icon(isNew ? 'seat' : 'key')), h('h3', null, isNew ? title : t('join.signInTitle')), info) : null;
    const msg = messageSlot({ control: field });
    field.id = `${msg.el.id}-input`;
    const status = isNew ? h('p', { class: 'sr-only', role: 'status' }) : null;
    let submitting = false;
    let skeleton;

    const showProblem = (message) => {
      if (message) msg.error(message);
      else msg.clear();
    };

    const switchMode = button({
      label: t(isNew ? 'join.useKey' : 'join.useName'),
      icon: isNew ? 'key' : 'user_plus',
      variant: 'ghost',
      size: 'sm',
      block: true,
      collapse: false,
      onclick: () => {
        if (submitting) return;
        mode = isNew ? 'key' : 'new';
        paintForm();
      },
    });

    const setSubmitting = (pending) => {
      submitting = pending;
      submit.disabled = pending;
      switchMode.disabled = pending;
      if (!isNew) return;
      if (pending) {
        skeleton = keySkeleton();
        const animate = root.isConnected && root.animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const from = animate && root.offsetHeight;
        form.replaceWith(skeleton);
        if (from) root.animate([
          { height: `${from}px`, overflow: 'clip' },
          { height: `${root.offsetHeight}px`, overflow: 'clip' },
        ], { duration: 180, easing: 'ease-out' });
        // Keep the live region mounted outside the busy panel across proof retries.
        queueMicrotask(() => {
          if (submitting) status.textContent = t('join.creating');
        });
      } else {
        status.textContent = '';
        skeleton.replaceWith(form);
      }
    };

    const form = h(
      'form',
      { class: 'join-form', novalidate: true },
      head,
      isNew && invitedBy ? button({
        label: t('invite.dismiss', { number: invitedBy }), icon: 'close', size: 'sm', variant: 'ghost', collapse: false,
        onclick: (event) => {
          if (submitting) return;
          clearInvitation();
          event.currentTarget.remove();
          showProblem(null);
          field.focus();
        },
      }) : null,
      h('div', { class: 'field' },
        h('div', { class: 'join-caption' }, h('label', { for: field.id }, t(isNew ? 'join.name' : 'join.key')), title ? null : info),
        field, msg.el),
      submit,
      switchMode,
    );

    async function complete(request) {
      showProblem(null);
      setSubmitting(true);
      try {
        const key = await request;
        if (isNew) paintKey(key, canRestoreFocus());
        else onReady();
      } catch (error) {
        setSubmitting(false);
        showProblem(errorText(error));
        if (canRestoreFocus()) field.focus();
      }
    }

    function followRegistration() {
      field.value = registration.name;
      void complete(registration.result);
    }

    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (submitting) return;
      if (session.pendingKey) {
        paintKey(session.pendingKey, canRestoreFocus());
        return;
      }
      if (isNew && registration) {
        followRegistration();
        return;
      }
      const value = field.value.trim();
      if (!value) {
        field.focus();
        return;
      }
      if (isNew) {
        const result = session.register(value, signupProof).finally(() => {
          registration = null;
        });
        registration = { name: value, result };
        void complete(result);
      } else if (!registration) void complete(session.signIn(value));
    });
    field.addEventListener('input', () => msg.text && showProblem(null));
    render(root, form, status);
    if (isNew && registration) followRegistration();
    else {
      // Prewarm in the background without showing progress until submission.
      if (isNew) signupProof.start();
      if (focus) queueMicrotask(() => {
        // The cash sheet deliberately focuses its back button on open. Keep
        // the game facts visible until the visitor chooses to type.
        if (submitting || (root.closest('.seat-sheet') && !canRestoreFocus())) return;
        field.focus({ preventScroll: true });
      });
    }
  }

  function paintKey(token, focus = false) {
    const heading = h('strong', { tabindex: '-1', role: 'heading', 'aria-level': '3' }, t('join.saveKey'));
    const ack = h('input', { type: 'checkbox' });
    const go = button({ label: t('join.continue'), icon: 'arrow_right', variant: 'primary', block: true, disabled: true, onclick: () => {
        session.announce();
        onReady();
      } });
    ack.addEventListener('change', () => {
      go.disabled = !ack.checked;
    });
    render(root, keyPanel(heading,
      h('code', { class: 'key-value', tabindex: '0', dir: 'ltr', translate: 'no' }, token),
      copyButton(token, t('join.copyKey'), { variant: 'secondary', collapse: false, block: true }),
      h('label', { class: 'check' }, ack, h('span', null, t('join.stored'))),
      go));
    if (focus) heading.focus();
  }

  // A repaint of the screen (or leaving and coming back) must not lose the
  // key of an account that was created but not acknowledged yet.
  if (session.pendingKey) paintKey(session.pendingKey);
  else paintForm(autofocus);
  return root;
}
