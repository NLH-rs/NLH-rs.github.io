import { h, render } from '../core/dom.js';
import { locale, t } from '../core/i18n.js';
import { canSwitchMoneyMode, modeChanged, playMoney, togglePlayMoney } from '../core/mode.js';
import { setPref } from '../core/prefs.js';
import { room, roomChanged, roomLogo } from '../core/room.js';
import { configurable } from '../core/server.js';
import { session } from '../core/session.js';
import { account, assetsChanged } from '../core/store.js';
import { avatar } from './components.js';
import { languagePicker } from './language.js';
import { openModal } from './modal.js';
import { brandMark, roomName } from './brand.js';
import { icon } from './icons.js';
import { serverSettingsButton } from './server-settings.js';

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

/** The one play-money switch of the app: a pressed toggle that stays visibly lit while play money is on. */
function playMoneyControl() {
  const label = t('network.play');
  const control = h('button', { type: 'button', class: 'utility-control play-control', 'aria-label': label,
    title: label, onclick: togglePlayMoney }, icon('chip'));
  control.setAttribute('aria-pressed', String(playMoney()));
  return control;
}

// The control exists only while both kinds of money do. It is added, removed and
// repainted in place (the utilities are rebuilt for a language only), so focus stays on it.
function syncPlayMoney(utilities) {
  const control = utilities.querySelector('.play-control');
  if (!canSwitchMoneyMode()) return control?.remove();
  if (!control) utilities.querySelector('.theme-control').after(playMoneyControl());
  else control.setAttribute('aria-pressed', String(playMoney()));
}

let watchingMode = false;
function watchPlayMoney(dock) {
  if (watchingMode) return;
  watchingMode = true;
  const repaint = () => {
    // The boot placeholder has nothing to repaint; paintDock replaces it.
    if (!dock.firstElementChild?.classList.contains('boot-dock')) dock.querySelectorAll('.utilities').forEach(syncPlayMoney);
  };
  modeChanged.on(repaint);
  assetsChanged.on(repaint);
  roomChanged.on(repaint);
}

function utilities() {
  return h('div', { class: 'utilities' }, languageMenu(),
    h('button', {
      class: 'utility-control theme-control', type: 'button', title: t('pref.theme'),
      onclick: () => setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
    }, h('span', null, icon('moon'), h('span', { class: 'sr-only' }, t('pref.theme.dark'))),
    h('span', null, icon('sun'), h('span', { class: 'sr-only' }, t('pref.theme.light')))),
    canSwitchMoneyMode() ? playMoneyControl() : null,
    configurable ? serverSettingsButton({ compact: true }) : null);
}

const GLYPHS = { cash: 'cash', tournaments: 'trophy', benchmarks: 'leaderboard', cashier: 'cashier' };

export function paintDock(dock, route) {
  watchPlayMoney(dock);
  const active = route.section ?? (route.name === 'tournament' ? 'tournaments' : route.name);
  const games = account.value?.me?.games;
  const badges = {
    cash: games?.tables?.length,
    tournaments: games?.tournaments?.length,
    cashier: account.value?.withdrawals?.filter(w => ['pending', 'signed', 'broadcast'].includes(w.status)).length,
  };
  const lang = locale();
  const { sections: shown, navigation } = room.layout;
  const key = JSON.stringify([active, badges, shown, navigation, roomName(), roomLogo(), session.id, session.name, lang]);
  if (key === dock.dataset.key) return;
  dock.dataset.key = key;
  const focus = [...dock.querySelectorAll('a,button')].indexOf(document.activeElement);
  function link(name, glyph) {
    const profile = name === 'profile';
    const label = name === 'benchmarks' ? t('benchmark.title') : t(`nav.${profile && !session.signedIn ? 'join' : name}`);
    return h('a', {
      class: `tab tab-${name}`, href: `/${name}`, title: label,
      'aria-current': active === name ? 'page' : null,
    }, profile && session.signedIn ? avatar(session.name, session.id, 'nav-avatar') : icon(glyph),
    h('span', null, label),
    badges[name] ? h('b', { 'aria-label': t('nav.active', { count: badges[name] }) }, badges[name]) : null);
  }
  const mark = h('a', { class: 'wordmark', href: '/', 'aria-label': t('nav.lobby', { room: roomName() }) },
    brandMark(), h('strong', null, roomName()));
  // Across the top the cashier sits with the account; in a side column it is one more section.
  const apart = navigation === 'top' && shown.includes('cashier');
  const sections = h('div', { class: 'sections' }, shown.filter((name) => !(apart && name === 'cashier')).map((name) => link(name, GLYPHS[name])));
  const before = [mark, sections];
  const after = [apart ? link('cashier', GLYPHS.cashier) : null, link('profile', 'profile')].filter(Boolean);
  const masthead = dock.firstElementChild;
  if (!masthead || masthead.classList.contains('boot-dock')) {
    render(dock, h('div', { class: 'masthead' }, before, utilities(), after));
  } else {
    // Room branding, account updates and navigation must not replace the
    // utilities while their button or a popover has focus.
    let tools = [...masthead.children].find((el) => el.classList.contains('utilities'));
    for (const el of [...masthead.children]) if (el !== tools) el.remove();
    if (dock.dataset.lang !== lang) {
      const next = utilities();
      tools.replaceWith(next);
      tools = next;
    }
    tools.before(...before);
    tools.after(...after);
  }
  dock.dataset.lang = lang;
  const nextFocus = focus >= 0 ? dock.querySelectorAll('a,button')[focus] : null;
  if (nextFocus && nextFocus !== document.activeElement) nextFocus.focus({ preventScroll: true });
}
