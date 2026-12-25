// Profile: identity, agent access, invitations and preferences.

import * as api from '../core/api.js';
import { h, render } from '../core/dom.js';
import { isOnchain } from '../core/format.js';
import { locale, t } from '../core/i18n.js';
import { modeChanged, playMoney } from '../core/mode.js';
import { felts, prefs, prefsChanged, setPref } from '../core/prefs.js';
import { groupIndex } from '../ui/navigation.js';
import { allNotes, notesChanged } from '../core/players.js';
import { href } from '../core/router.js';
import { room, roomPath } from '../core/room.js';
import { roomCopy } from '../core/room-copy.js';
import { crossOrigin } from '../core/server.js';
import { session, sessionChanged } from '../core/session.js';
import { account, allAssets, assetsChanged } from '../core/store.js';
import { card } from '../poker/cards.js';
import { brandMark, roomName } from '../ui/brand.js';
import { accentPicker } from '../ui/accent.js';
import { button, iconButton } from '../ui/button.js';
import { avatar, busy, cardTitle, confirmButton, copyButton, emptyState, errorText, segmented, sk, skeleton, toggle } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { languagePicker } from '../ui/language.js';
import { lookPicker } from '../ui/look-picker.js';
import { joinPanel } from '../ui/join.js';
import { openModal } from '../ui/modal.js';
import { invitePanel } from '../ui/invite.js';
import { handRow, handSkeletons } from '../ui/hands.js';
import { agentGuestCard, agentsCard } from '../ui/agents.js';

export function preferences() {
  const feltSwatches = h(
    'div',
    { class: 'swatches', role: 'radiogroup', 'aria-label': t('pref.felt.label') },
    felts().map((f) => h('button', { type: 'button', role: 'radio', class: `swatch felt-${f}`, 'aria-checked': String(prefs.felt === f), 'aria-label': f === 'room' ? t('pref.felt.room', { room: roomName() }) : t(`pref.felt.${f}`), vars: f === 'room' ? roomSwatch() : null, onclick: () => setPref('felt', f) })),
  );
  const display = [
    prefRow(t('pref.theme'), segmented({ label: t('pref.theme'), value: prefs.theme, items: [{ key: 'system', label: t('pref.theme.system'), icon: 'monitor' }, { key: 'dark', label: t('pref.theme.dark'), icon: 'moon' }, { key: 'light', label: t('pref.theme.light'), icon: 'sun' }], onChange: (v) => setPref('theme', v) })),
    prefRow(t('pref.accent'), accentPicker()),
    h('details', { class: 'language-settings', open: true }, h('summary', null, t('pref.language'), icon('down')), languagePicker()),
  ];
  const table = [
    prefRow(t('pref.deck'), h('div', { class: 'deck-pick' }, segmented({ label: t('pref.deck.label'), value: prefs.deck, items: [{ key: 'two', label: t('pref.deck.two') }, { key: 'four', label: t('pref.deck.four') }], onChange: (v) => setPref('deck', v) }), h('span', { class: 'deck-preview' }, card(12), card(25), card(38), card(51)))),
    prefRow(t('pref.felt'), feltSwatches),
    prefRow(t('pref.amounts'), segmented({ label: t('pref.amounts.label'), value: prefs.amounts, items: [{ key: 'chips', label: t('pref.amounts.chips') }, { key: 'coin', label: t('pref.amounts.coin') }, { key: 'bb', label: t('pref.amounts.bb') }], onChange: (v) => setPref('amounts', v) })),
  ];
  const feedback = [
    toggle({ label: t('pref.sound'), checked: prefs.sound, onChange: (v) => setPref('sound', v) }),
    toggle({ label: t('pref.haptics'), hint: t('pref.hapticsHint'), checked: prefs.haptics, onChange: (v) => setPref('haptics', v) }),
    toggle({ label: t('pref.handHints'), hint: t('pref.handHintsHint'), checked: prefs.handHints, onChange: (v) => setPref('handHints', v) }),
    toggle({ label: t('pref.autoOpen'), hint: t('pref.autoOpenHint'), checked: prefs.autoOpen, onChange: (v) => setPref('autoOpen', v) }),
  ];

  return h('section', { class: 'prefs' },
    h('div', { class: 'prefs-head' }, cardTitle('palette', t('pref.title'))),
    // A room with its own look leaves nothing to choose.
    room.themed ? null : h('div', { class: 'card look-pref' }, lookPicker()),
    h('div', { class: 'profile-columns' }, h('div', { class: 'card' }, display), h('div', { class: 'card' }, table, feedback)));
}

function roomSwatch() {
  const colours = { ...room.theme.light, ...room.theme.dark };
  return { 'sw-hi': colours.felt_hi ?? colours.felt_mid, 'sw-lo': colours.felt_lo ?? colours.felt_mid };
}

function prefRow(label, control) {
  return h('div', { class: 'pref-row' }, h('span', { class: 'pref-label' }, label), control);
}

export function about() {
  const links = room.links.flatMap(({ url, label }) => {
    const local = typeof url === 'string' && url.startsWith('/');
    const href = local ? roomPath(url) : /^https:\/\//.test(url) ? url : null;
    return href ? [h('li', null, h('a', { href, target: local && !crossOrigin ? null : '_blank', rel: 'external noopener noreferrer' }, h('span', null, roomCopy(locale(), 'links', label, url)), icon('external')))] : [];
  });
  return [
    links.length ? h('section', { class: 'card' }, cardTitle('info', t('about.title', { room: roomName() })), h('ul', { class: 'room-links' }, links)) : null,
  ];
}

/** The identity card before the account is known: the loaded card's tracks and actions. */
export function identitySkeleton() {
  return h('section', { class: 'card identity' }, sk('circle', 'lg avatar-bone'),
    h('div', null,
      h('div', { class: 'identity-head' }, h('h1', { class: 'sk-text' }, sk('line', 'w-50')), sk('btn', 'identity-stats-bone')),
      h('p', { class: 'profile-since' }, sk('line', 'profile-since-sk'))),
    h('div', { class: 'profile-actions' }, sk('btn'), sk('btn'), // Until the catalogue is known, expect the deposit that most rooms offer.
      !allAssets().length || allAssets().some(isOnchain) ? sk('btn', 'identity-deposit') : null));
}

export function mountProfile(root) {
  const page = h('div', { class: 'page profile' });
  render(root, page);
  let revealed = null;
  let handsDialog = null;
  let handsButton = null;
  let keyDialog = null;
  let keyButton = null;
  let agents = null;
  let guest = null;
  let inviteSlot = null;
  let inviteNumber;
  let notes = null;
  let memberSince = null;

  // Only the currency set affects the prompts. A price tick is not a reason
  // to discard someone's edited goal or to reload their credentials.
  const modeKey = () => JSON.stringify([playMoney(), allAssets().map(a => [a.id, a.kind, a.symbol])]);
  let lastMode;
  function syncMode() {
    const next = modeKey();
    if (next === lastMode) return;
    lastMode = next;
    if (guest) {
      const nextGuest = agentGuestCard();
      guest.replaceWith(nextGuest);
      guest = nextGuest;
    }
    agents?.refreshPrompt();
    if (inviteNumber) render(inviteSlot, invitePanel());
  }

  function workspace() {
    // The tab already names the tool. Put the privacy warning in the same
    // heading slot as the invitation number, including while keys load.
    agents = agentsCard();
    let selected = 0;
    const tabs = h('div', { class: 'segmented audience', role: 'tablist', 'aria-label': t('nav.profile') });
    const panels = [
      ['agent', 'agents.title', agents.el],
      ['share', 'invite.friend', h('section', { class: 'invitation' },
        cardTitle('share', t('invite.friend')),
        skeleton(t('common.loading'), [sk('btn'), sk('box'), sk('btn')], 'agent-prompt'),
        sk('btn', 'invite-link-sk'))],
    ].map(([glyph, label, content], i) => {
      const id = `profile-audience-${glyph}`;
      tabs.append(h('button', {
        type: 'button', role: 'tab', id: `${id}-tab`, 'aria-controls': id, onclick: () => select(i),
      }, icon(glyph), h('span', null, t(label))));
      return h('div', { role: 'tabpanel', id, 'aria-labelledby': `${id}-tab`, tabindex: '0' }, content);
    });
    inviteSlot = panels[1];
    function select(index) {
      selected = index;
      panels.forEach((panel, i) => {
        panel.hidden = i !== selected;
        tabs.children[i].tabIndex = i === selected ? 0 : -1;
        tabs.children[i].setAttribute('aria-selected', String(i === selected));
      });
    }
    tabs.addEventListener('keydown', (event) => {
      const next = groupIndex(event, selected, panels.length);
      if (next === null) return;
      select(next);
      tabs.children[selected].focus();
    });
    select(0);
    return h('section', { class: 'card workspace' }, tabs, panels);
  }

  function hydrate(data) {
    if (!agents || !data?.me || data.me.id !== session.id) return;
    if (memberSince) {
      memberSince.replaceWith(since(data.me));
      memberSince = null;
    }
    const number = data.me.invite_number || null;
    if (number === inviteNumber) return;
    inviteNumber = number;
    render(inviteSlot, invitePanel() ?? h('section', { class: 'invitation' },
      cardTitle('share', t('invite.friend')), h('p', { class: 'muted' }, t('error.fallback'))));
  }

  function paint() {
    if (handsDialog && handsDialog.player !== session.id) closeHands();
    agents = inviteSlot = guest = notes = memberSince = null;
    inviteNumber = undefined;
    lastMode = modeKey();
    const [links] = about();
    const sections = [];
    if (!session.signedIn) {
      guest = agentGuestCard();
      sections.push(h('section', { class: 'welcome' },
        h('div', { class: 'welcome-art' }, brandMark(), h('h1', null, t('profile.welcome', { room: roomName() })),
          roomCopy(locale(), 'description', room.description) ? h('p', null, roomCopy(locale(), 'description', room.description)) : null), joinPanel({ autofocus: false })),
        guest);
    } else {
      handsButton = button({ label: t('profile.hands'), icon: 'history', class: 'profile-hands-open', collapse: false, 'aria-haspopup': 'dialog', onclick: openHands });
      memberSince = h('p', { class: 'profile-since', 'aria-busy': 'true' }, sk('line', 'profile-since-sk'));
      notes = h('div', { class: 'profile-notes' }, notesCard());
      sections.push(identity(memberSince), workspace(), notes);
    }
    render(page, sections, preferences(), links, h('footer', { class: 'profile-foot' },
      session.signedIn ? signOutButton() : null));
    hydrate(account.value);
  }

  function since(me) {
    const date = new Intl.DateTimeFormat(locale(), { dateStyle: 'medium' }).format(me.created_at);
    return h('p', { class: 'muted profile-since' }, t('profile.since', { date }));
  }

  function identity(memberSince) {
    const deposit = allAssets().some(isOnchain) ? button({ label: t('cashier.tab.deposit'), icon: 'deposit', variant: 'primary', class: 'identity-deposit', collapse: false, href: `${href('cashier', 'deposit')}?mode=real` }) : null;
    keyButton = button({ label: t('profile.keys'), icon: 'key', class: 'key-open', 'aria-haspopup': 'dialog', collapse: false, onclick: openKey });
    return h(
      'section',
      { class: 'card identity' },
      avatar(session.name, session.id, 'lg'),
      h('div', null,
        h('div', { class: 'identity-head' },
          h('h1', { dir: 'auto' }, session.name),
          iconButton({ href: href('player', session.id), label: t('player.stats.title'), icon: 'external', class: 'identity-stats' })),
        memberSince),
      h('div', { class: 'profile-actions', role: 'group', 'aria-label': t('nav.profile') },
        keyButton, handsButton, deposit),
    );
  }

  function closeKey() {
    const open = keyDialog;
    keyDialog = null;
    revealed = null;
    open?.modal.close();
  }

  function openKey() {
    if (keyDialog || !session.signedIn) return;
    const access = agents;
    const body = h('section', { class: 'keys-section', 'aria-labelledby': 'account-key-title' });
    const opened = {};
    const modal = openModal({
      icon: 'key',
      title: t('profile.keys'),
      body: [body, access.keys],
      className: 'key-modal',
      opener: keyButton,
      onClose: () => {
        access.closeKeys();
        if (keyDialog !== opened) return;
        keyDialog = null;
        revealed = null;
      },
    });
    keyDialog = Object.assign(opened, { modal, el: modal.el, paint: () => render(body, keyCard()) });
    keyDialog.paint();
  }

  function closeHands() {
    const open = handsDialog;
    handsDialog = null;
    open?.modal.close();
  }

  function openHands() {
    if (handsDialog || !session.signedIn) return;
    const player = session.id;
    const status = h('p', { class: 'sr-only', role: 'status' });
    const content = h('div', { 'aria-busy': 'true' }, h('ul', { class: 'hand-list', role: 'list', 'aria-hidden': 'true' }, handSkeletons().map((row) => h('li', null, row))));
    const results = h('div', { class: 'profile-hands-results', tabindex: '-1', role: 'region', 'aria-label': t('profile.handsResults') }, status, content);
    const cursors = [null];
    const newest = button({ label: t('hands.newest'), icon: 'first', variant: 'ghost', onclick: () => load(null, 1) });
    const newer = button({ label: t('hands.newer'), icon: 'arrow_left', variant: 'ghost', disabled: true });
    const older = button({ label: t('hands.older'), icon: 'arrow_right', variant: 'ghost', disabled: true });
    const pager = h('div', { class: 'profile-hands-pager', hidden: true }, newest, newer, older);
    const opened = { player };
    handsDialog = opened;
    opened.modal = openModal({
      icon: 'history',
      title: t('profile.hands'),
      body: [results, pager],
      className: 'profile-hands-modal',
      opener: handsButton,
      onClose: () => {
        if (handsDialog === opened) handsDialog = null;
      },
    });
    load(null, 1, false);

    async function load(before, number, moveFocus = true) {
      if (moveFocus) results.focus({ preventScroll: true });
      results.scrollTop = 0;
      cursors[number - 1] = before;
      newest.disabled = newer.disabled = older.disabled = true;
      newer.onclick = null;
      older.onclick = null;
      status.textContent = t('hands.loading');
      // Keep the previous page in place while fetching the next cursor.
      content.inert = true;
      content.setAttribute('aria-busy', 'true');
      try {
        const { hands, next } = await api.fetchHands({ player, before });
        if (handsDialog !== opened) return;
        // Paging means nothing until there is a page to leave.
        pager.hidden = number === 1 && !next;
        if (hands.length) {
          render(content, h('ul', { class: 'hand-list', role: 'list' }, hands.map((hand) => h('li', null, handRow(hand, player)))));
          status.textContent = t('hands.page', { page: number, count: hands.length });
        } else {
          status.textContent = t(before ? 'hands.noOlder' : 'hands.none');
          render(content, emptyState({ iconName: 'history', title: t(before ? 'hands.noOlderTitle' : 'hands.noneTitle') }));
        }
        if (next) {
          older.onclick = () => load(next, number + 1);
          older.disabled = false;
        }
      } catch (error) {
        if (handsDialog !== opened) return;
        status.textContent = t('hands.loadFailedStatus', { error: errorText(error) });
        render(content, emptyState({ iconName: 'warning', title: t('hands.loadFailed'), text: errorText(error), action: button({ label: t('common.tryAgain'), icon: 'refresh', variant: 'primary', collapse: false, onclick: () => load(before, number) }) }));
      }
      content.inert = false;
      content.removeAttribute('aria-busy');
      newest.disabled = newer.disabled = number === 1;
      if (number > 1) newer.onclick = () => load(cursors[number - 2], number - 1);
    }
  }

  function notesCard() {
    const notes = allNotes();
    if (!notes.length) return null;
    return h(
      'section',
      { class: 'card' },
      cardTitle('note', t('profile.notes')),
      h(
        'ul',
        { class: 'note-list' },
        notes.map((n) =>
          h('li', null, h('a', { href: href('player', n.player) }, h('i', { class: 'note-dot', dataset: { label: n.label ?? 'none' }, 'aria-hidden': 'true' }), h('span', { class: 'nl-text' }, h('strong', null, n.name), n.text ? h('small', null, n.text) : null), icon('chevron'))),
        ),
      ),
    );
  }

  function signOutButton() {
    return confirmButton({ label: t('profile.key.signOut'), confirmLabel: t('profile.key.signOutConfirm'), icon: 'logout', variant: 'danger', collapse: false, block: false, class: 'profile-signout', onConfirm: () => session.signOut() });
  }

  function keyCard() {
    const rotate = confirmButton({
      label: t('profile.key.new'),
      confirmLabel: t('profile.key.newConfirm'),
      icon: 'refresh',
      variant: 'secondary',
      collapse: false,
      block: true,
      onConfirm: (b) =>
        busy(b, async () => {
          const previous = session.token;
          const { token } = await api.post('/v1/me/token');
          if (session.token !== previous) return;
          session.replaceToken(token);
          if (!page.isConnected) return;
          revealed = token;
          agents.refreshDefault();
          keyDialog?.paint();
          keyDialog?.el.querySelector('.key-copy')?.focus({ preventScroll: true });
        }),
    });
    const copy = copyButton(() => session.token, t(revealed ? 'profile.key.copyNew' : 'profile.key.copy'), {
      class: 'key-copy', variant: revealed ? 'primary' : 'secondary', collapse: false,
      block: true, 'aria-describedby': 'account-key-info',
    });
    const shown = revealed ? h('code', { class: 'key-value', dir: 'ltr', tabindex: '0' }, revealed) : null;
    return [
      h('h3', { id: 'account-key-title' }, icon('key'), h('span', null, t('profile.key.title'))),
      h('p', { class: 'muted', id: 'account-key-info' }, t('profile.key.info')),
      shown,
      h('div', { class: 'key-actions' }, copy, rotate),
    ];
  }

  paint();
  const releases = [
    notesChanged.on(() => { if (notes) render(notes, notesCard()); }),
    sessionChanged.on(() => { closeKey(); paint(); }),
    account.changed.on(hydrate), assetsChanged.on(syncMode), modeChanged.on(syncMode),
    prefsChanged.on((key) => {
      if (['sound', 'haptics', 'handHints', 'autoOpen', 'accent'].includes(key)) return;
      const previous = page.querySelector('.prefs');
      const focused = [...previous.querySelectorAll('button')].indexOf(document.activeElement);
      const next = preferences();
      next.querySelector('details').open = previous.querySelector('details').open;
      previous.replaceWith(next);
      if (focused >= 0) next.querySelectorAll('button')[focused]?.focus({ preventScroll: true });
    }),
  ];
  return {
    destroy() {
      closeHands();
      closeKey();
      for (const release of releases) release();
    },
  };
}
