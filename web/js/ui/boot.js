// Before the room/assets request returns, use the same parts and grid
// tracks as the mounted screens. Do not start any account or game feeds.
import { h } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { invitedBy } from '../core/invitations.js';
import { playMoney } from '../core/mode.js';
import { session } from '../core/session.js';
import { authorizeSkeleton } from '../screens/authorize.js';
import { benchmarksSkeleton } from '../screens/benchmarks.js';
import { cashierSkeleton } from '../screens/cashier.js';
import { tileSkeleton } from '../screens/lobby.js';
import { loadingPlayer } from '../screens/player.js';
import { settingsPage } from '../screens/settings.js';
import { about, identitySkeleton } from '../screens/profile.js';
import { tournamentSkeleton } from '../screens/tournament.js';
import { roomDescription, roomName, roomTagline } from './brand.js';
import { agentGuestCard } from './agents.js';
import { sk, skRow, stageSkeleton, totalsSkeleton } from './components.js';
import { icon } from './icons.js';
import { joinSkeleton } from './join.js';

const block = (name, ...children) => h('div', { class: name }, children);
const tabs = (n = 3) => block('sk-tabs', Array.from({ length: n }, () => sk('line')));
// The cashier's guest card: its title and the sign-up form.
const guest = () => block('card', h('h2', null, icon('cashier'), h('span', null, t('cashier.guestTitle')), sk('circle', 'sk-info')), joinSkeleton());

function welcomeSkeleton() {
  // Reuse the welcome and join grids. Inert copy reserves the localized line
  // breaks and optional description without announcing them as real content.
  return h('section', { class: 'welcome sk-welcome', 'aria-hidden': 'true' },
    block('welcome-art', sk('circle', 'brand-mark'),
      h('h1', { class: 'sk' }, t('profile.welcome', { room: roomName() })),
      roomDescription() ? h('p', { class: 'sk' }, roomDescription()) : null),
    block('join', block('join-form',
      invitedBy ? sk('btn') : null,
      block('field', block('join-caption', sk('line', 'w-30'), sk('circle')), sk('btn', 'lg')),
      sk('btn'), sk('btn'))));
}

function skeletonFor(route) {
  const wrap = (name, ...children) => h('div', { class: name, 'aria-busy': 'true', 'aria-label': t(route.name === 'lobby' ? 'boot.lobby' : 'common.loading'), role: 'status' }, children);
  switch (route.name) {
    case 'lobby':
      return wrap('catalog',
        block(`poster poster-${route.section}`, block('poster-type', h('p', null, roomTagline()),
          h('h1', null, t(route.section === 'cash' ? 'title.cashGames' : 'title.tournaments')), block('totals', totalsSkeleton(route.section === 'cash' ? 3 : 2)))),
        block('catalog-tools', sk('btn', 'search'), sk('btn', 'format-picker'), sk('btn'), sk('btn', 'view-switch')),
        block('network-strip', block('sk-row', Array.from({ length: 5 }, () => sk('pill')))),
        block('tickets', Array.from({ length: 8 }, tileSkeleton)));
    case 'benchmarks':
      return benchmarksSkeleton();
    case 'tournament': {
      const { header, action, tabs, payouts } = tournamentSkeleton();
      return wrap('page tourney-page', block('tourney-hero', header), block('tourney-cta', action),
        block('tourney-tabs', tabs), block('tourney-body', payouts));
    }
    case 'cashier': {
      const play = playMoney();
      return wrap('page cashier', block('cashier-head', h('h1', null, t('title.cashier')), block(`cashier-tabs${play ? ' is-play' : ''}`, tabs(play ? 1 : 4))),
        block('cashier-body', session.signedIn ? cashierSkeleton(route.tab, route.params.get('asset')) : guest()));
    }
    case 'player':
      return wrap('page player-page', loadingPlayer(route.id === session.id));
    case 'profile': {
      // The guest's agent card and the room's links need no data: the loaded page's own, inert.
      const fixed = (el) => el && Object.assign(el, { inert: true });
      const [links] = about();
      return wrap('page profile', session.signedIn && identitySkeleton(),
        session.signedIn ? block('card workspace', skRow(), sk('box'), sk('btn')) : welcomeSkeleton(),
        session.signedIn ? null : fixed(agentGuestCard()),
        fixed(links),
        block('profile-foot', session.signedIn && sk('btn', 'profile-signout')));
    }
    case 'settings':
      // Nothing here waits for the room but its own look: the loaded page itself, inert.
      return wrap('page settings', Object.assign(settingsPage(), { inert: true }));
    case 'hand':
      return wrap('replay-screen loading',
        block('tbar rbar', sk('circle'), block('tbar-title rbar-title', sk('line'), sk('line')), sk('circle')),
        block('rmain', block('rstage-col', block('stage', stageSkeleton(t('replay.opening')))),
          block('rside', block('pane-bar', sk('line', 'w-50')),
            block('rlog-box', Array.from({ length: 6 }, () => block('sk-row', sk('line', 'rlog-n'), sk('line', 'w-60')))))),
        block('rcontrols', block('rnotes', block('rcaption', sk('line'))), block('rscrub-row', sk('line'), sk('line', 'w-20')),
          block('rbuttons', sk('circle'), sk('circle'), sk('circle', 'lg'), sk('circle'), sk('circle'))));
    case 'table':
    case 'tournament-table':
      return wrap('table-screen', block('stage', stageSkeleton(t('boot.table'))),
        block('tbar tbar-float', sk('circle'), sk('circle')),
        block('actions', block('act-head', sk('line', 'w-40'), sk('line', 'w-20')),
          block('act-body', block('act-row', sk('btn', 'act-sk'), sk('btn', 'act-sk'), sk('btn', 'act-sk')))));
    case 'authorize':
      return block('page auth-page', authorizeSkeleton());
    default:
      return wrap('page', block('card', sk('line', 'lg w-60'), sk('line', 'w-80'), sk('btn')));
  }
}

/** The placeholder in the host element of the mounted screen, so both are laid out by the same rules (height, footer room). */
export const bootSkeleton = (route) => h('div', { class: `screen-host boot-skeleton screen-${route.name}` }, skeletonFor(route));
