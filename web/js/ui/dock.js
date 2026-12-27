import { h, render } from '../core/dom.js';
import { locale, t } from '../core/i18n.js';
import { canSwitchMoneyMode, modeChanged, playMoney, togglePlayMoney } from '../core/mode.js';
import { room, roomChanged, roomLogo } from '../core/room.js';
import { session } from '../core/session.js';
import { account, assetsChanged } from '../core/store.js';
import { avatar } from './components.js';
import { brandMark, roomName } from './brand.js';
import { icon } from './icons.js';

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
  if (!control) utilities.querySelector('.settings-control').before(playMoneyControl());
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
  const label = t('settings.title');
  return h('div', { class: 'utilities' },
    canSwitchMoneyMode() ? playMoneyControl() : null,
    h('a', { class: 'utility-control settings-control', href: '/settings', 'aria-label': label, title: label }, icon('settings')));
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
  const settings = dock.querySelector('.settings-control');
  if (active === 'settings') settings.setAttribute('aria-current', 'page');
  else settings.removeAttribute('aria-current');
  const nextFocus = focus >= 0 ? dock.querySelectorAll('a,button')[focus] : null;
  if (nextFocus && nextFocus !== document.activeElement) nextFocus.focus({ preventScroll: true });
}
