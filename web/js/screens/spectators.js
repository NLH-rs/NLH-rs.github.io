import { get } from '../core/api.js';
import { h, ltr, render } from '../core/dom.js';
import { assetLabel, fmtInt, tokenAmount } from '../core/format.js';
import { t } from '../core/i18n.js';
import { href } from '../core/router.js';
import { assetById } from '../core/store.js';
import { button } from '../ui/button.js';
import { emptyState, searchField, sk, tokenMark } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { openModal } from '../ui/modal.js';

export const watchLabel = section => t(section === 'cash' ? 'lobby.watchCash' : 'lobby.watchTournaments');

function row(item, cash) {
  const asset = assetById(item.asset);
  const title = cash ? item.name : `${item.name} · ${t('tournament.tableNumber', { table: item.id + 1 })}`;
  const blind = n => tokenAmount(n, asset) ?? fmtInt(n);
  const details = cash
    ? [asset ? assetLabel(asset) : item.asset, ltr(`${blind(item.small_blind)} / ${blind(item.big_blind)}`),
        t('lobby.tableOccupancy', { occupied: fmtInt(item.occupied), seats: fmtInt(item.seats) })]
    : [asset ? assetLabel(asset) : item.asset, t('tournament.tableLine', { count: item.players, hand: fmtInt(item.hand_number) })];
  return h('li', null, h('a', {
    class: 'spectator-row', href: cash ? href('table', item.id) : href('tournament', item.tournament, 'table', item.id),
  }, tokenMark(asset),
  h('span', { class: 'spectator-copy' }, h('strong', null, h('bdi', null, title)),
    h('small', null, details.flatMap((detail, index) => index ? [' · ', detail] : [detail])),
    item.matched_players?.length ? h('small', null,
      item.matched_players.flatMap((name, index) => [index ? ', ' : null, h('bdi', null, name)])) : null),
  h('span', { class: 'spectator-state' }, t(item.hand_live ? 'lobby.handLive' : 'lobby.betweenHands')),
  icon('eye')));
}

function placeholder() {
  return h('li', null, h('div', { class: 'spectator-row' },
    sk('circle'), h('span', { class: 'spectator-copy' },
      h('strong', { class: 'sk-text' }, sk('line', 'w-60')),
      h('small', { class: 'sk-text' }, sk('line', 'w-80'))),
    h('span', { class: 'spectator-state sk-text' }, sk('line', 'w-30')), sk('box')));
}

// A separate, anonymous and paged browser: the capped play lobby feed is
// neither a source of discovery results nor a dependency for opening it.
export function spectatorBrowser(section, { scope, money } = {}) {
  const cash = section === 'cash';
  const list = h('ul', { class: 'spectator-results', role: 'list', 'aria-label': watchLabel(section) });
  const loading = h('ul', { class: 'spectator-results spectator-loading', 'aria-hidden': 'true' });
  const status = h('p', { class: 'spectator-status sr-only', role: 'status' });
  const messages = h('div', { class: 'spectator-message' });
  const more = button({ label: t('lobby.moreTables'), icon: 'down_arrow', collapse: false, onclick: () => load(next) });
  let query = '', next = null, pending, timer, destroyed = false;
  let count = 0;

  function paintLoading(after = null) {
    list.setAttribute('aria-busy', 'true');
    status.classList.add('sr-only');
    status.textContent = t('common.loading');
    const rows = after ? 1 : 3;
    if (loading.children.length !== rows) render(loading, Array.from({ length: rows }, placeholder));
  }

  function reset() {
    pending?.abort();
    pending = null;
    clearTimeout(timer);
    next = null;
    count = 0;
    render(list);
    render(messages);
    paintLoading();
    more.hidden = true;
  }

  const search = searchField({
    placeholder: t('common.search'),
    label: t(cash ? 'lobby.searchCashTables' : 'lobby.searchTournamentTables'),
    onInput(value) {
      if (query === value) return;
      query = value;
      reset();
      timer = setTimeout(() => load(), 200);
    },
  });
  search.querySelector('input').maxLength = 100;
  const refresh = button({ label: t('lobby.refreshTables'), icon: 'refresh', iconOnly: true,
    onclick() { reset(); load(); } });
  const el = h('div', { class: 'spectator-browser' },
    h('div', { class: 'spectator-tools' }, search, refresh), list, loading, status, messages, more);

  async function load(after = null) {
    if (destroyed || pending) return;
    const controller = pending = new AbortController();
    const params = new URLSearchParams({ limit: '20' });
    for (const [key, value] of Object.entries({ q: query, money, scope, after })) {
      if (value) params.set(key, value);
    }
    more.hidden = !after;
    more.setAttribute('aria-disabled', 'true');
    paintLoading(after);
    render(messages);
    try {
      const result = await get(`/v1/${cash ? 'tables' : 'tournaments'}/discover?${params}`, {
        auth: false, signal: controller.signal,
      });
      if (pending !== controller) return;
      render(loading);
      const rows = result.items.map(item => row(item, cash));
      const focusMore = document.activeElement === more;
      list.append(...rows);
      count += rows.length;
      next = result.next;
      more.hidden = !next;
      if (focusMore) (rows[0]?.querySelector('a') ?? search.querySelector('input')).focus({ preventScroll: true });
      if (!count) render(messages, emptyState({ iconName: 'eye', title: t('lobby.noWatchTables'),
        text: query ? t('lobby.noMatches') : null }));
      status.classList.add('sr-only');
      status.textContent = t('lobby.tablesCount', { count });
    } catch (error) {
      if (pending !== controller) return;
      render(loading);
      const unavailable = error.code === 'invalid_path' || [404, 405].includes(error.status);
      status.classList.remove('sr-only');
      status.textContent = t(unavailable ? 'lobby.watchUnavailable' : 'lobby.watchFailed');
      more.hidden = true;
      if (!unavailable) render(messages, button({ label: t('common.tryAgain'), icon: 'refresh', onclick: () => load(after) }));
    } finally {
      if (pending === controller) {
        pending = null;
        list.setAttribute('aria-busy', 'false');
        more.removeAttribute('aria-disabled');
      }
    }
  }

  load();
  return {
    el,
    destroy() {
      destroyed = true;
      clearTimeout(timer);
      pending?.abort();
      pending = null;
    },
  };
}

export function openSpectators(section, { scope, money, opener, onClose } = {}) {
  const browser = spectatorBrowser(section, { scope, money });
  const modal = openModal({ icon: 'eye', title: watchLabel(section), body: browser.el, opener,
    className: 'spectator-modal', onClose() { browser.destroy(); onClose?.(); } });
  return { close() { browser.destroy(); modal.close(); } };
}
