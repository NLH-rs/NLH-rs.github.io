import { h, render } from '../core/dom.js';
import { locale, t } from '../core/i18n.js';
import { setPref } from '../core/prefs.js';
import { roomLogo } from '../core/room.js';
import { configurable } from '../core/server.js';
import { session } from '../core/session.js';
import { account } from '../core/store.js';
import { avatar } from './components.js';
import { languagePicker } from './language.js';
import { brandMark, roomName } from './brand.js';
import { icon } from './icons.js';
import { serverSettingsButton } from './server-settings.js';

export function languageMenu() {
  const picker = languagePicker();
  const menu = h('div', { id: 'languages', popover: 'auto', class: 'language-menu',
    ontoggle: () => {
      if (menu.matches(':popover-open')) picker.querySelector('[aria-checked="true"]').focus();
    },
  }, picker);
  picker.addEventListener('click', event => {
    if (event.target.closest('button')) menu.hidePopover();
  });
  return [h('button', { type: 'button', class: 'utility-control locale-control', popovertarget: menu.id,
    'aria-label': t('pref.language'), title: t('pref.language') },
    locale().split('-')[0].toUpperCase(), icon('chevron')), menu];
}

function utilities() {
  return h('div', { class: 'utilities' }, languageMenu(),
    h('button', {
      class: 'utility-control theme-control', type: 'button', title: t('pref.theme'),
      onclick: () => setPref('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'),
    }, h('span', null, icon('moon'), h('span', { class: 'sr-only' }, t('pref.theme.dark'))),
    h('span', null, icon('sun'), h('span', { class: 'sr-only' }, t('pref.theme.light')))),
    configurable ? serverSettingsButton({ compact: true }) : null);
}

export function paintDock(dock, route) {
  const active = route.section ?? (route.name === 'tournament' ? 'tournaments' : route.name);
  const games = account.value?.me?.games;
  const badges = {
    cash: games?.tables?.length,
    tournaments: games?.tournaments?.length,
    cashier: account.value?.withdrawals?.filter(w => ['pending', 'signed', 'broadcast'].includes(w.status)).length,
  };
  const lang = locale();
  const key = JSON.stringify([active, badges, roomName(), roomLogo(), session.id, session.name, lang]);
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
  const sections = h('div', { class: 'sections' }, link('cash', 'cash'), link('tournaments', 'trophy'), link('benchmarks', 'leaderboard'));
  const cashier = link('cashier', 'cashier');
  const profile = link('profile', 'profile');
  const masthead = dock.firstElementChild;
  if (!masthead || masthead.classList.contains('boot-dock')) {
    render(dock, h('div', { class: 'masthead' }, mark, sections, utilities(), cashier, profile));
  } else {
    // Room branding, account updates and navigation must not replace the
    // utilities while their button or a popover has focus.
    const [oldMark, oldSections, oldUtilities, oldCashier, oldProfile] = masthead.children;
    oldMark.replaceWith(mark);
    oldSections.replaceWith(sections);
    if (dock.dataset.lang !== lang) oldUtilities.replaceWith(utilities());
    oldCashier.replaceWith(cashier);
    oldProfile.replaceWith(profile);
  }
  dock.dataset.lang = lang;
  const nextFocus = focus >= 0 ? dock.querySelectorAll('a,button')[focus] : null;
  if (nextFocus && nextFocus !== document.activeElement) nextFocus.focus({ preventScroll: true });
}
