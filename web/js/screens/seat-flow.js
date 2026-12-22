import * as api from '../core/api.js';
import { runningGames } from '../core/catalog.js';
import { h, keyed, ltr, render } from '../core/dom.js';
import { assetLabel, fmtCompact, fmtInt, isOnchain, money, tokenAmount } from '../core/format.js';
import { t } from '../core/i18n.js';
import { inMode, oneCurrency } from '../core/mode.js';
import { go, href } from '../core/router.js';
import { session, sessionChanged } from '../core/session.js';
import { account, assetById, refreshAccount, tableFeed } from '../core/store.js';
import { button } from '../ui/button.js';
import { amountControl, busy, sk, tokenMark } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { inviteButton } from '../ui/invite.js';
import { depositPanel, depositPanelSkeleton } from '../ui/deposit-panel.js';
import { joinPanel, joinSkeleton } from '../ui/join.js';
import { infoTip, tip } from '../ui/tooltip.js';
import { openSpectators } from './spectators.js';

const formatLabel = (seats) => (seats === 2 ? t('lobby.headsUp') : t('lobby.seatsMax', { seats }));

// ----- my games strip ------------------------------------------------------------------

export function mineStrip() {
  const { tables, tournaments } = runningGames(account.value?.me?.games, inMode);
  if (!tables.length && !tournaments.length) return null;
  // A game of the other money mode is still a seat: keep it reachable, say which mode it is in.
  const modeNote = (game) => (game.other ? h('em', { class: 'mine-mode' }, t(assetById(game.asset)?.kind === 'play' ? 'network.play' : 'network.real')) : null);
  return h(
    'nav',
    { class: 'mine', 'aria-label': t('lobby.playingNow') },
    tip(h('span', { class: 'mine-label', tabindex: '0', role: 'img', 'aria-label': t('lobby.playingNow') }, icon('bolt')), t('lobby.playingNow')),
    h(
      'div',
      { class: 'mine-row' },
      tables.map((tn) =>
        h('a', { class: `mine-chip${tn.other ? ' other' : ''}`, href: href('table', tn.id) }, tokenMark(assetById(tn.asset)), h('span', null, h('strong', null, tn.name), h('small', null, t(tn.leaving ? 'lobby.leaving' : 'lobby.seat', { seat: tn.seat + 1 }), modeNote(tn))), icon('chevron')),
      ),
      tournaments.map((tn) =>
        h(
          'a',
          { class: `mine-chip${tn.other ? ' other' : ''}`, href: tn.table === null || tn.table === undefined ? href('tournament', tn.id) : href('tournament', tn.id, 'table', tn.table) },
          icon('trophy'),
          h('span', null, h('strong', null, tn.name), h('small', null, tn.phase === 'running' ? t('tournament.tableNumber', { table: tn.table + 1 }) : t('tournament.registered'), modeNote(tn))),
          icon('chevron'),
        ),
      ),
    ),
  );
}

// ----- game detail ------------------------------------------------------------------------
// Keep the facts, buy-in (or sign-up) and actions in one scrollable pane.

// ----- loading -----------------------------------------------------------------------------
// The skeletons are built from the loaded pane's own classes, so facts, body and action row take the same room.

const gameBodySkeleton = () => h('div', { class: 'detail-section', role: 'status', 'aria-busy': 'true', 'aria-label': t('lobby.loadingBalance') },
  h('div', { class: 'section-row' }, h('h3', null, sk('line')), h('span', { class: 'detail-balance' }, sk('line'))),
  h('div', { class: 'amount-control' },
    h('div', { class: 'ac-presets' }, Array.from({ length: 3 }, () => sk('btn', 'sm'))),
    h('div', { class: 'ac-row' }, sk('circle'), sk('line', 'lg'), sk('circle')),
    h('div', { class: 'ac-readout' }, sk('btn', 'sm w-30'), sk('line', 'w-40'))));

// What the pane will most likely hold, known before the game is: a visitor without an account gets the
// sign-up form, an account with nothing in it the deposit panel, anyone else the buy-in.
const detailBodySkeleton = (variant) => variant === 'join' ? joinSkeleton({ title: true })
  : variant === 'short' ? h('div', { class: 'detail-short', role: 'status', 'aria-busy': 'true', 'aria-label': t('lobby.loadingBalance') },
    h('div', { class: 'detail-short-notice' }, h('div', { class: 'detail-notice' }, sk('circle', 'sk-notice-icon'),
      h('div', { class: 'detail-notice-text' }, h('strong', null, sk('line', 'w-40')), h('p', null, sk('line', 'w-80'))))),
    depositPanelSkeleton())
    : gameBodySkeleton();

export function detailVariant() {
  if (!session.signedIn) return 'join';
  return account.value && !account.hasFunds() ? 'short' : 'buy';
}

/** The pane of a game that is still being looked up. */
export function gameDetailSkeleton(variant = detailVariant()) {
  const fact = () => h('div', { class: 'fact' }, h('dt', null, sk('line', 'w-50')), h('dd', null, sk('line', 'w-70')));
  return h('div', { class: 'detail' },
    h('dl', { class: 'facts', 'aria-hidden': 'true' }, fact(), fact()),
    h('div', { class: 'detail-body' }, detailBodySkeleton(variant)),
    h('div', { class: 'detail-action', 'aria-hidden': 'true' }, variant === 'join' ? sk('btn', 'lg') : [sk('btn', 'lg detail-sk-main'), sk('btn', 'lg detail-sk-side')]));
}

/** The facts and actions of a game. `head` is what the modal around it shows in its header. */
export function gameDetail(g) {
  const asset = assetById(g.asset);
  const occupancy = h('span', { class: 'occupancy' });
  const pane = h('div', { class: 'detail' });
  const body = h('div', { class: 'detail-body' });
  const action = h('div', { class: 'detail-action' });
  let control = null;
  let bounds = '';
  let deposit = null;
  let shortNotice = null;

  /** Fill the body once per `key`; a deposit panel of the previous body goes with it. */
  const setBody = (key, build) => keyed(body, key, () => {
    deposit?.destroy();
    deposit = null;
    shortNotice = null;
    return build();
  });

  const factsEl = h('dl', { class: 'facts' });
  function paintFacts() {
    const onchain = isOnchain(asset);
    const bb = (chips) => Math.round(chips / g.big_blind);
    const tables = t('lobby.tablesCount', { count: g.tables });
    const range = (low, high, separator) => {
      const amount = chips => onchain ? tokenAmount(chips, asset) : fmtCompact(chips);
      return ltr(`${amount(low)} ${separator} ${amount(high)}`);
    };
    const facts = [
      [t('tournament.blinds'), range(g.small_blind, g.big_blind, '/'), t('lobby.fact.blindsChips', { small: fmtInt(g.small_blind), big: fmtInt(g.big_blind) })],
      [t('tournament.buyIn'), range(g.min_buy_in, g.max_buy_in, '–'), t('lobby.fact.buyInWhy', { min: fmtInt(g.min_buy_in), max: fmtInt(g.max_buy_in), minBb: fmtInt(bb(g.min_buy_in)), maxBb: fmtInt(bb(g.max_buy_in)) })],
    ];
    render(occupancy, icon('users'), t('tournament.players'), ' ', fmtInt(g.players));
    occupancy.dataset.tip = g.free_seats ? t('lobby.fact.openSeatsAt', { count: g.free_seats, tables }) : t('lobby.fact.allFull', { tables });
    render(factsEl, facts.map(([k, v, why]) => h('div', { class: 'fact' }, h('dt', null, k, infoTip({ text: why, label: t('common.about', { topic: k }) })), h('dd', null, v))));
  }
  paintFacts();

  render(pane, factsEl, body, action);
  const head = {
    icon: tokenMark(asset, 'lg'),
    title: (oneCurrency() && g.preset) || assetLabel(asset),
    subtitle: [h('span', null, formatLabel(g.seats)), occupancy],
    actions: inviteButton(href('cash', g.id)),
  };

  let spectators;
  // Anyone may pick a table from this exact game, signed in or not.
  function watchButton({ block = false } = {}) {
    // Beside a main action it is just its icon (the pane is narrow); alone it has its words.
    const watch = button({ label: t('lobby.watch'), icon: 'eye', size: 'lg', block, iconOnly: !block, class: 'detail-watch' });
    watch.setAttribute('aria-haspopup', 'dialog');
    watch.addEventListener('click', () => {
      spectators ??= openSpectators('cash', { scope: g.id, opener: watch, onClose: () => { spectators = null; } });
    });
    return watch;
  }

  // The notice says what is wrong in words: the title, then the sentence that explains it.
  const noticeBlock = (iconName, title, info) => h('div', { class: 'detail-notice' }, icon(iconName), h('div', { class: 'detail-notice-text' }, h('strong', null, title), h('p', null, info)));

  function paintAction() {
    if (!session.signedIn) {
      control = null;
      setBody('join', () => joinPanel({ title: t('lobby.joinTitle'), intro: t('lobby.joinInfo'), onReady: () => paintAction() }));
      render(action, watchButton({ block: true }));
      return;
    }
    if (!account.value) {
      control = null;
      setBody('loading', () => gameBodySkeleton());
      render(action, sk('btn', 'lg detail-sk-main'), watchButton());
      return;
    }
    // One seat per game: a player already at one of its tables is sent there.
    const mine = account.value.me.games?.tables?.find((tn) => tn.game === g.id);
    if (mine) {
      control = null;
      setBody(`seated:${mine.id}:${mine.leaving}`, () => noticeBlock('seat', t('lobby.playing', { table: mine.name }), t(mine.leaving ? 'lobby.playingLeaving' : 'lobby.playingInfo')));
      render(action, button({ label: t('lobby.goTable'), icon: 'seat', variant: 'primary', size: 'lg', href: href('table', mine.id), class: 'detail-main' }), watchButton());
      return;
    }
    const balance = account.balance(g.asset);
    const min = g.min_buy_in;
    const max = Math.min(g.max_buy_in, balance);
    if (max < min) {
      control = null;
      // The page keeps its deposit panel while the balance moves; only the sentence is redrawn.
      setBody(`short:${g.asset}`, () => {
        shortNotice = h('div', { class: 'detail-short-notice' });
        deposit = isOnchain(asset) ? depositPanel({ asset, required: g.min_buy_in }) : null;
        return h('div', { class: 'detail-short' }, shortNotice, deposit?.el);
      });
      render(shortNotice, noticeBlock('info', t('lobby.short'), t('lobby.shortInfo', { min: money(g.min_buy_in, asset, { mode: 'coin' }), balance: money(balance, asset, { mode: 'coin' }) })));
      render(action, button({ label: t('lobby.takeSeat'), icon: 'seat', variant: 'primary', size: 'lg', disabled: true, class: 'detail-main' }), watchButton());
      return;
    }
    const usual = g.big_blind * 100;
    const presets = [
      { label: t('lobby.presetMin'), value: min },
      ...(usual > min && usual < max ? [{ label: '100 BB', value: usual }] : []),
      { label: t('lobby.presetMax'), value: max },
    ];
    const nextBounds = `${min}:${max}:${usual}`;
    if (setBody('buy', () => {
      control = amountControl({ min, max, value: Math.min(max, Math.max(min, usual)), asset, presets, label: t('tournament.buyIn') });
      return h('div', { class: 'detail-section' }, h('div', { class: 'section-row' }, h('h3', null, t('tournament.buyIn')), h('span', { class: 'muted detail-balance' })), control.el);
    })) {
      const sit = button({ label: t('lobby.takeSeat'), icon: 'seat', variant: 'primary', size: 'lg', class: 'detail-main' });
      sit.addEventListener('click', () =>
        busy(sit, async () => {
          try {
            const view = await api.post('/v1/tables/seat', { game: g.id, buy_in: control.value });
            tableFeed(view.id).offer(view);
            refreshAccount();
            go(href('table', view.id));
          } catch (error) {
            // Seated here from another tab or device: the account update shows the way to that table.
            if (error.code === 'already_seated') refreshAccount();
            throw error;
          }
        }),
      );
      render(action, sit, watchButton());
    } else if (bounds !== nextBounds) control.setBounds(min, max, presets);
    bounds = nextBounds;
    body.querySelector('.detail-balance').textContent = t('tournament.balance', { amount: money(balance, asset, { mode: 'coin' }) });
  }

  paintAction();
  const offAccount = account.changed.on(paintAction);
  const offSession = sessionChanged.on(paintAction);
  return {
    el: pane,
    head,
    update(next) {
      const limitsChanged = next.min_buy_in !== g.min_buy_in || next.max_buy_in !== g.max_buy_in || next.big_blind !== g.big_blind;
      g = next;
      paintFacts();
      if (limitsChanged) paintAction();
    },
    destroy() {
      spectators?.close();
      deposit?.destroy();
      offAccount();
      offSession();
    },
  };
}
