import { filterCatalog, prizePool, rankCatalog, ticketList } from '../core/catalog.js';
import { fetchGame } from '../core/api.js';
import { h, keyed, ltr, render } from '../core/dom.js';
import { assetLabel, fmtInt, isOnchain, money, networkLabel, networkName, networkOf, tokenAmount, tokenAmountPlain, usdAmounts } from '../core/format.js';
import { t } from '../core/i18n.js';
import { setMeta } from '../core/meta.js';
import { inMode, modeChanged, playMoney } from '../core/mode.js';
import { go, href } from '../core/router.js';
import { sessionChanged } from '../core/session.js';
import { account, allAssets, assetById, assetsChanged, loadAssets, lobbyFeed } from '../core/store.js';
import { room } from '../core/room.js';
import { roomTagline } from '../ui/brand.js';
import { button, iconButton } from '../ui/button.js';
import { chainOfNetwork } from '../ui/chains.js';
import { chips, emptyState, phasePill, searchField, sk, tokenMark, totalsSkeleton } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { openModal } from '../ui/modal.js';
import { gameDetail, gameDetailSkeleton, mineStrip } from './seat-flow.js';
import { openSpectators, watchLabel } from './spectators.js';

const sections = {
  cash: ['lobby.format.any', 'lobby.format.hu', 'lobby.format.short', 'lobby.format.full'],
  tournaments: ['tournament.all', 'phase.registering', 'phase.running', 'phase.finished'],
};
const choices = {
  cash: { query: '', type: 0, sort: 'players' },
  tournaments: { query: '', type: 1, sort: 'players' },
};
/** The visitor's choice of list or grid; until then the room's. */
let viewChoice = null;
const compact = () => viewChoice ?? room.layout.catalog === 'list';

function group(item, cash) {
  if (cash) return item.seats === 2 ? 1 : item.seats <= 6 ? 2 : 3;
  return item.phase === 'registering' ? 1 : item.phase === 'running' ? 2 : 3;
}

function formatPicker(section, filter, paint) {
  const cash = section === 'cash';
  const icons = cash ? ['size_any', 'size_hu', 'size_36', 'size_full'] : ['layers', 'user_plus', 'play', 'trophy'];
  const labels = cash ? ['', fmtInt(2), `${fmtInt(3)}–${fmtInt(6)}`, `${fmtInt(7)}+`] : [];
  return h('div', { class: 'format-picker', role: 'radiogroup', 'aria-label': t(cash ? 'lobby.tableSize' : 'lobby.status') },
    sections[section].map((name, index) => h('label', null,
      h('input', {
        type: 'radio', name: 'catalog-format', value: index, 'data-tip': t(name), 'aria-label': t(name), checked: filter.type === index,
        onchange() { filter.type = index; paint(); },
      }),
      icon(icons[index]), labels[index] ? h('b', { 'aria-hidden': 'true', dir: 'ltr' }, labels[index]) : null)));
}

function sortPicker(filter, paint) {
  const players = t('tournament.players'), buyIn = t('tournament.buyIn');
  function choice(value, name, label) {
    return h('label', null,
      h('input', {
        type: 'radio', name: 'catalog-sort', value, checked: filter.sort === value,
        'aria-label': label, 'data-tip': label,
        onchange() { filter.sort = value; paint(); },
      }), icon(name), icon(value === 'players' ? 'down_arrow' : 'up_arrow'));
  }
  return h('div', { class: 'format-picker sort-picker', role: 'radiogroup', 'aria-label': `${players} / ${buyIn}` },
    choice('players', 'users', `${players} ↓`), choice('price', 'cash', `${buyIn} ↑`));
}

// The asset in the ticket header supplies the unit for both figures.
const stat = (name, value) => h('span', { class: 'metric' },
  h('small', null, t(name)), h('b', null, value));
const format = n => n === 2 ? t('lobby.headsUp') : t('lobby.seatsMax', { seats: n });
const amount = (value, asset) => tokenAmount(value, asset) ?? fmtInt(value);

// A priced token shows dollars, the easiest unit to compare; the token amount is the tooltip.
// Play money and unpriced tokens show their own amount.
function stake(name, asset, values, separator = '', breakdown = '') {
  const tokens = values.map(value => amount(value, asset)).join(separator);
  const dollars = usdAmounts(values, asset);
  const priced = Boolean(dollars);
  const metric = stat(name, ltr(priced ? dollars.join(separator) : tokens));
  const detail = [breakdown, priced && `${tokens} ${asset.symbol}`].filter(Boolean).join(' · ');
  if (detail) {
    metric.dataset.tip = detail;
    metric.append(h('span', { class: 'sr-only' }, detail));
  }
  return metric;
}

function tournamentBuyIn({ entry_fee, fee = 0 }, asset) {
  const breakdown = fee ? t('tournament.feeBreakdown', {
    entry: money(entry_fee, asset, { mode: 'coin' }), fee: money(fee, asset, { mode: 'coin' }),
  }) : '';
  return stake('tournament.buyIn', asset, [BigInt(entry_fee) + BigInt(fee)], '', breakdown);
}

function ticket(item, cash) {
  const asset = assetById(item.asset);
  const target = href(cash ? 'cash' : 'tournament', item.id);
  const custom = !cash && !item.lobby;
  // With one currency its symbol tells no two games apart: the game's own name does.
  const own = custom || allAssets().filter(({ id }) => inMode(id)).length === 1;
  const name = own ? (cash ? item.preset : item.name) ?? asset?.symbol ?? item.asset : asset?.symbol ?? item.asset;
  const counts = cash ? [item.players, item.seats * item.tables] : item.phase === 'running' ?
    [item.alive, item.entrants] : [item.entrants, item.max_entrants];
  const players = counts.map(n => fmtInt(n)).join(' / ');
  const availability = cash ? `${t('lobby.openSeats')}: ${fmtInt(item.free_seats)}` : '';
  const countsHint = cash ? `${t('lobby.tablesLabel')}: ${fmtInt(item.tables)} · ${availability}` : null;
  const occupied = counts[1] ? Math.min(1, counts[0] / counts[1]) : 0;
  const occupancy = h('span', { class: 'occupancy', 'data-tip': countsHint, vars: { occupied: `${100 * occupied}%` } }, icon('users'),
    h('span', { class: 'sr-only' }, t('tournament.players')), ltr(players),
    countsHint ? h('span', { class: 'sr-only' }, countsHint) : null);
  return h('a', { class: 'ticket', href: target, 'aria-haspopup': cash ? 'dialog' : null },
    h('span', { class: 'ticket-head' }, tokenMark(asset),
      h('span', { class: 'asset-copy' },
        h('strong', { title: cash ? name : item.name }, name),
        h('small', null, own ? assetLabel(asset) : networkLabel(asset))),
      h('span', { class: 'ticket-status' },
        cash ? h('span', { class: 'format', 'data-size': group(item, true) }, format(item.seats)) : phasePill(item.phase),
        occupancy)),
    cash ? stake('tournament.buyIn', asset, [item.min_buy_in, item.max_buy_in], ' – ') : tournamentBuyIn(item, asset),
    cash ? stake('tournament.blinds', asset, [item.small_blind, item.big_blind], ' / ') :
      stake('tournament.prizePool', asset, [prizePool(item)]));
}

export function tileSkeleton() {
  const value = () => h('span', { class: 'metric' }, h('small', null, sk('line')), h('b', null, sk('line', 'w-80')));
  return h('div', { class: 'ticket placeholder', 'aria-hidden': 'true' },
    h('span', { class: 'ticket-head' }, sk('circle'),
      h('span', { class: 'asset-copy' }, h('strong', null, sk('line', 'w-60')), h('small', null, sk('line', 'w-80'))),
      h('span', { class: 'ticket-status' }, sk('pill'), h('span', { class: 'occupancy' }, sk('line')))), value(), value());
}

// Keep the catalog mounted under a deep-linked seat sheet. A slow lookup
// must not replace a newer selection or recreate a live buy-in control.
function seatSheet(root) {
  const body = h('div', { class: 'seat-sheet-body' });
  const toasts = document.getElementById('toasts');
  let selected, detail, requested, opener, modal;
  // The placeholder follows what is known about the visitor while the game is still being looked up.
  let waiting = false;
  const paintWaiting = () => { if (waiting) render(body, gameDetailSkeleton()); };
  const offWaiting = [account.changed.on(paintWaiting), sessionChanged.on(paintWaiting)];
  const back = () => go('/cash');
  function reset() {
    detail?.destroy();
    detail = requested = selected = null;
    waiting = false;
    if (modal) {
      // Toasts live in the modal while it is open, or they would be inert behind it.
      if (toasts.parentElement === modal.el) document.body.append(toasts);
      const open = modal;
      modal = null;
      open.close();
    }
  }
  function show(game) {
    if (detail) return detail.update(game);
    waiting = false;
    detail = gameDetail(game);
    render(body, detail.el);
    modal.update(detail.head);
    const asset = assetById(game.asset);
    const small = amount(game.small_blind, asset);
    const big = money(game.big_blind, asset, { mode: 'coin' });
    setMeta({
      title: game.preset ?? `${small}/${big}`,
      path: href('cash', game.id),
      description: t('lobby.description', { game: game.preset ?? game.asset, format: format(game.seats),
        small, big, count: game.players }),
    });
  }
  async function lookup(id) {
    const request = requested = fetchGame(id);
    try {
      const game = await request;
      if (request === requested && !detail) show(game);
    } catch (error) {
      if (request !== requested || detail) return;
      waiting = false;
      render(body, h('p', { role: 'alert' }, t(error.status === 404 ? 'lobby.gameGone' : 'lobby.gameFailed')),
        error.status === 404 ? null : button({ label: t('common.tryAgain'), icon: 'refresh', onclick: () => lookup(id) }));
    }
  }
  return {
    update(id, games) {
      if (id !== selected) {
        reset();
        if (!id) {
          // Restore focus after the shared shell focuses the route.
          queueMicrotask(() => [...root.querySelectorAll('.ticket')].find(a => a.getAttribute('href') === opener)?.focus({ preventScroll: true }));
          return;
        }
        selected = id;
        opener = href('cash', id);
        waiting = true;
        paintWaiting();
        const opened = openModal({ icon: sk('circle', 'lg'), title: t('lobby.details'), className: 'seat-sheet', body, opener: null,
          // Closing the sheet leaves the game's route; the route change then drops the modal.
          onClose: (why) => {
            if (modal !== opened) return;
            modal = null;
            if (toasts.parentElement === opened.el) document.body.append(toasts);
            if (why === 'dismiss') back();
          } });
        modal = opened;
        modal.el.append(toasts);
      }
      if (!id) return;
      const listed = games?.find(item => item.id === id);
      if (listed) show(listed);
      else if (!requested && !detail) lookup(id);
    },
    destroy() {
      offWaiting.forEach(off => off());
      reset();
    },
  };
}

export function mountLobby(root, route) {
  const section = route.section;
  const cash = section === 'cash';
  const filter = choices[section];
  let selected = route.game, data, network = 'all', spectators;
  const mine = h('div', { class: 'mine-slot' });
  const stats = h('div', { class: 'totals' });
  const modeTag = h('span', { class: 'mode-tag', hidden: true });
  const watch = iconButton({ label: watchLabel(section), icon: 'eye', class: 'watch-switch',
    'aria-haspopup': 'dialog', onclick: () => {
      spectators ??= openSpectators(section, { money: playMoney() ? 'play' : 'real',
        opener: watch, onClose: () => { spectators = null; } });
    } });
  const poster = h('header', { class: `poster poster-${section}` },
    h('div', { class: 'poster-type' }, h('p', null, roomTagline(), modeTag),
      h('h1', null, t(cash ? 'title.cashGames' : 'title.tournaments')), stats));
  const grid = h('div', { class: 'tickets' });
  const reconcile = ticketList(grid, item => ticket(item, cash));
  const tools = h('div', { class: 'catalog-tools' });
  const networks = h('div', { class: 'network-strip' });
  const board = h('div', { class: 'catalog' }, poster, mine, tools, networks, grid);
  render(root, board);
  const sheet = seatSheet(root);

  function paintTools() {
    const search = searchField({
      placeholder: t('common.search'),
      label: t(cash ? 'lobby.searchCash' : 'lobby.searchTourneys'), value: filter.query,
      onInput(q) { filter.query = q; paint(); },
    });
    const sort = sortPicker(filter, paint);
    const type = formatPicker(section, filter, paint);
    const view = iconButton({
      icon: compact() ? 'grid' : 'list', label: t(compact() ? 'lobby.viewGrid' : 'lobby.viewList'),
      class: 'view-switch', onclick() {
        viewChoice = !compact();
        paintTools();
        grid.classList.toggle('compact', compact());
        tools.querySelector('.view-switch').focus();
      },
    });
    render(tools, h('div', { class: 'lobby-search-tools' }, search, watch), type, sort, view);
  }
  function clear() {
    network = 'all';
    filter.query = '';
    filter.type = 0;
    paintTools();
    paint();
  }
  function paint() {
    grid.classList.toggle('compact', compact());
    grid.setAttribute('aria-busy', String(!data));
    if (!data) {
      render(stats, totalsSkeleton(cash ? 3 : 2));
      render(networks, playMoney() ? null : h('div', { class: 'sk-row' }, Array.from({ length: 5 }, () => sk('pill'))));
      render(grid, Array.from({ length: 8 }, tileSkeleton));
      return;
    }
    const items = (cash ? data.games : data.tournaments).filter(item => inMode(item.asset));
    const chain = item => networkOf(assetById(item.asset));
    const searchText = item => {
      const asset = assetById(item.asset);
      const name = cash ? `${item.preset ?? ''} ${amount(item.small_blind, asset)}/${amount(item.big_blind, asset)}` : item.name;
      return `${name} ${assetLabel(asset)}`;
    };
    const facetOptions = {
      category: item => group(item, cash),
      selectedCategory: filter.type,
      query: filter.query,
      searchText,
      network: chain,
    };
    let catalog = filterCatalog(items, { ...facetOptions, selectedNetwork: network });
    if (!catalog.counts.has(network)) {
      network = 'all';
      catalog = filterCatalog(items, { ...facetOptions, selectedNetwork: network });
    }
    const { counts, total } = catalog;
    const nets = [...counts.keys()].sort();
    const active = networks.querySelector('[aria-checked="true"]');
    const restore = networks.contains(document.activeElement);
    const left = active?.parentElement.scrollLeft;
    // A single network offers no choice. Its asset is already on each ticket.
    if (keyed(networks, JSON.stringify([network, ...counts]), () => nets.length < 2 ? null : chips({
      value: network, label: t('common.network'), className: 'chips-icons-narrow',
      items: [{ key: 'all', chain: 'all', label: t('network.all'), count: total },
        ...nets.map(key => ({ key, chain: chainOfNetwork(allAssets(), key), label: networkName(key), count: counts.get(key) }))],
      onChange(key) { network = key; paint(); },
    }))) {
      const current = networks.querySelector('[aria-checked="true"]');
      if (current && left) current.parentElement.scrollLeft = left;
      if (restore) current?.focus({ preventScroll: true });
    }
    const quoted = items.every(item => assetById(item.asset)?.usd_price > 0);
    const price = item => {
      const value = cash ? item.min_buy_in : BigInt(item.entry_fee) + BigInt(item.fee ?? 0);
      const asset = assetById(item.asset);
      return Number(tokenAmountPlain(value, asset) ?? value) * (quoted ? asset.usd_price : 1);
    };
    const players = item => cash ? item.players : item.entrants;
    const visible = rankCatalog(catalog.items, filter.sort, players, price);
    const sum = fn => fmtInt(visible.reduce((total, item) => total + fn(item), 0));
    // One cash card is a group of tables with identical conditions.
    const totals = [fmtInt(visible.length), sum(players), cash ? sum(item => item.free_seats) : null];
    keyed(stats, JSON.stringify(totals), () => [stat(cash ? 'title.cashGames' : 'title.tournaments', totals[0]),
      stat(cash ? 'lobby.playersNow' : 'tournament.registered', totals[1]), cash ? stat('lobby.openSeats', totals[2]) : null]);
    reconcile(visible, ({ revision, ...item }) => JSON.stringify([item, assetById(item.asset)]));
    if (visible.length) delete grid.dataset.key;
    else keyed(grid, String(Boolean(items.length)), () =>
      emptyState({ iconName: cash ? 'cash' : 'trophy', title: t(cash ? 'lobby.noGames' : 'lobby.noTourneys'),
        text: t(items.length ? 'lobby.noMatches' : cash ? 'lobby.noCashInMode' : 'lobby.noTournamentsInMode'),
        action: items.length ? button({ label: t('lobby.clearFilters'), icon: 'close', collapse: false, onclick: clear }) : null }));
  }
  function paintMine() { keyed(mine, JSON.stringify([playMoney(), account.value?.me?.games ?? null]), mineStrip); }
  // Restarts the short crossfade that hides the swap of one mode's rows for the other's.
  function fade(el) {
    el.classList.remove('swap');
    void el.offsetWidth;
    el.classList.add('swap');
  }
  const modeStatus = h('p', { class: 'sr-only', role: 'status' });
  board.append(modeStatus);
  function paintMode() {
    const play = playMoney();
    poster.dataset.mode = play ? 'play' : 'real';
    modeTag.hidden = !play;
    modeTag.textContent = play ? t('network.play') : '';
  }
  // The feed already includes both modes. Refilter the same snapshot for the
  // tickets and hero instead of racing the live feed with a redundant poll.
  function switchMode() {
    network = 'all';
    paintMode();
    paintMine();
    fade(grid);
    paint();
    modeStatus.textContent = t(playMoney() ? 'lobby.mode.play' : 'lobby.mode.real');
    if (!playMoney()) loadAssets().catch(() => {});
  }
  paintMine();
  paintTools();
  paintMode();
  paint();
  const offAccount = account.changed.on(paintMine);
  const offMode = modeChanged.on(switchMode);
  const offAssets = assetsChanged.on(() => {
    paintMine();
    paint();
  });
  // Missing quotes can also mean the oracle is still warming up.
  let refreshing = false;
  const refresh = setInterval(async () => {
    if (refreshing || document.hidden || playMoney() || !allAssets().some(isOnchain)) return;
    refreshing = true;
    try { await loadAssets(); }
    catch { /* Keep the current catalog; retry on the next tick. */ }
    finally { refreshing = false; }
  }, 60_000);
  const offFeed = lobbyFeed().use(value => {
    if (!value) return;
    data = value;
    paint();
    sheet.update(selected, data.games);
  });
  sheet.update(selected, data?.games);
  return {
    update(next) {
      if (next.section !== section) return false;
      // The shell resets #screen on navigation. Opening or closing a seat
      // sheet should leave the underlying catalog at the selected ticket.
      if (next.game !== selected) {
        spectators?.close();
        const screen = root.closest('#screen');
        const top = screen.scrollTop;
        queueMicrotask(() => { if (root.isConnected) screen.scrollTop = top; });
      }
      selected = next.game;
      sheet.update(selected, data?.games);
      return true;
    },
    destroy() { clearInterval(refresh); offFeed(); offAccount(); offAssets(); offMode(); spectators?.close(); sheet.destroy(); },
  };
}
