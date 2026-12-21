// The cashier: balances, deposits, withdrawals and history across every
// network and token. Lists are virtual and follow the page's scroll, so a
// room with 1,000 tokens on 10 networks stays fast on a phone and nothing
// scrolls inside the page.

import * as api from '../core/api.js';
import { defaultDepositChips } from '../core/deposit-wallet.js';
import { h, keyed, render } from '../core/dom.js';
import { assetLabel, baseAmount, compareText, fmtInt, fmtWhen, isOnchain, networkLabel, networkName, networkOf, PLAY_NETWORK, shorten, tokenAmount, tokenAmountPlain } from '../core/format.js';
import { hasMessage, t } from '../core/i18n.js';
import { inMode, modeChanged, playMoney } from '../core/mode.js';
import { payoutChange, validDestination } from '../core/payout.js';
import { go, href, routeChanged } from '../core/router.js';
import { session, sessionChanged } from '../core/session.js';
import { account, allAssets, assetById, assetsChanged, refreshAccount } from '../core/store.js';
import { button, iconButton } from '../ui/button.js';
import { chainOfNetwork, explorerTxUrl } from '../ui/chains.js';
import { assetCombobox, busy, cardTitle, chips, confirmButton, emptyState, errorText, expandableSearch, messageSlot, notify, segmented, sk, skeleton, tokenAmountField, tokenMark, VirtualList } from '../ui/components.js';
import { depositChains, depositCopy, depositMain, depositMainSkeleton } from '../ui/deposit-panel.js';
import { depositStatus } from '../ui/deposit-status.js';
import { walletPayButton } from '../ui/deposit-wallet.js';
import { openModal } from '../ui/modal.js';
import { icon } from '../ui/icons.js';
import { joinPanel } from '../ui/join.js';
import { infoTip, tip } from '../ui/tooltip.js';

// Tab and status labels are message keys (`cashier.tab.<key>`, `cashier.status.<status>`), translated where drawn.
const TABS = [
  { key: 'balances', icon: 'cash' },
  { key: 'deposit', icon: 'deposit' },
  { key: 'withdraw', icon: 'withdraw' },
  { key: 'history', icon: 'history' },
];
const cashierTab = (key) => !playMoney() && TABS.some((tab) => tab.key === key) ? key : 'balances';
const OPEN = new Set(['pending', 'signed', 'broadcast']);
const BALANCE_ROW_HEIGHT = 64;
const statusText = (status) => (hasMessage(`cashier.status.${status}`) ? t(`cashier.status.${status}`) : status);
const view = { query: '', network: 'all', hideZero: false };

/**
 * What may be withdrawn now, in chips of the balance (fee included), and how many deposited
 * chips are still locked until they are played. A server that does not report it allows the balance.
 */
export function withdrawLimits(me, assetId) {
  const balance = me?.balances?.[assetId] ?? 0;
  const withdrawable = Math.min(balance, me?.withdrawable?.[assetId] ?? balance);
  return { balance, withdrawable, locked: Math.min(balance, me?.locked?.[assetId] ?? 0) };
}

/** The chips a deposit should bring to join a game (`?chips=`): a positive whole number, else 0. */
const neededChips = (value) => (/^\d+$/.test(value ?? '') && Number.isSafeInteger(Number(value)) ? Number(value) : 0);

export function mountCashier(root, route) {
  let cleanup = [];

  const tabs = h('div', { class: 'cashier-tabs' });
  const body = h('div', { class: 'cashier-body', id: 'cashier-panel', role: 'tabpanel', tabindex: '0' });
  const page = h('div', { class: 'page cashier' }, h('header', { class: 'cashier-head' }, h('h1', null, t('title.cashier')), tabs), body);
  render(root, page);

  function paintTabs() {
    const play = playMoney();
    const tab = cashierTab(route.tab);
    const items = play ? TABS.slice(0, 1) : TABS;
    const pending = play ? 0 : (account.value?.withdrawals ?? []).filter((w) => OPEN.has(w.status)).length;
    tabs.classList.toggle('is-play', play);
    const restoreFocus = tabs.contains(document.activeElement);
    const changed = keyed(tabs, `${play}:${tab}:${pending}`, () => {
      const nav = segmented({ label: t('cashier.sections'), value: tab, items: items.map((tb) => ({ ...tb, label: t(`cashier.tab.${tb.key}`), badge: tb.key === 'history' && pending ? String(pending) : undefined })), onChange: (key) => go(href('cashier', key)) });
      nav.querySelectorAll('[role="tab"]').forEach((el, i) => {
        el.id = `cashier-tab-${items[i].key}`;
        el.setAttribute('aria-controls', body.id);
      });
      return nav;
    });
    body.setAttribute('aria-labelledby', `cashier-tab-${tab}`);
    if (changed && restoreFocus) tabs.querySelector('[aria-selected="true"]').focus({ preventScroll: true });
  }

  function paintBody() {
    for (const c of cleanup) c();
    cleanup = [];
    const tab = cashierTab(route.tab);
    const wanted = route.params.get('asset');
    const needed = neededChips(route.params.get('chips'));
    body.dataset.tab = tab;
    if (!session.signedIn) {
      render(body, guestCard());
      return;
    }
    if (!account.value) {
      render(body, cashierSkeleton(tab, wanted, needed));
      cleanup.push(account.changed.on(() => account.value && paintBody()));
      return;
    }
    const painter = { balances: paintBalances, deposit: paintDeposit, withdraw: paintWithdraw, history: paintHistory }[tab];
    cleanup.push(painter(body, wanted, needed));
  }

  const offAccount = account.changed.on(paintTabs);
  const offMode = modeChanged.on((_, destination) => {
    if (destination) return; // The router will update or unmount this screen.
    paintTabs();
    // Loaded balances already update in place. Refresh account-loading
    // geometry or swap out a transfer panel that is no longer available.
    if (body.dataset.tab !== cashierTab(route.tab) || !account.value) paintBody();
  });
  const offSession = sessionChanged.on(() => {
    paintTabs();
    paintBody();
  });
  paintTabs();
  paintBody();

  return {
    update(next) {
      if (next.name !== 'cashier') return false;
      route = next;
      paintTabs();
      paintBody();
      return true;
    },
    destroy() {
      for (const c of cleanup) c();
      offAccount();
      offMode();
      offSession();
    },
  };
}

// ----- skeletons: the boxes of the tab they stand for ---------------------------------

function balancesToolsSkeleton() {
  const assets = allAssets();
  const multiNetwork = !assets.length || networksOf(assets.filter((a) => inMode(a.id))).length > 1;
  return h('div', { class: 'bal-tools' }, sk('btn', 'bt-search'),
    h('div', { class: 'bt-nets' }, multiNetwork && h('div', { class: 'chips' }, sk('pill'), sk('pill'), sk('pill'))),
    sk('btn', 'bt-toggle'));
}

// Both transfer pages use the same searchable, balance-aware token and network field.
const transferPicker = (assets, value, onPick, label) =>
  assetCombobox({ assets, value, onPick, label, balanceOf: (id) => account.balance(id) });
const pickerSkeleton = () => h('div', { class: 'cb-field' }, sk('circle'),
  h('div', { class: 'sk-stack' }, sk('line', 'w-30'), sk('line', 'w-20')), sk('box', 'sk-chevron'));

function depositSkeleton(wanted, modal = false) {
  return skeleton(t('cashier.loadingDeposit'), [
    !wanted && (modal ? h('div', { class: 'network-strip deposit-assets' }, h('div', { class: 'sk-row' }, sk('pill'), sk('pill'), sk('pill'), sk('pill'))) : pickerSkeleton()),
    h('div', { class: 'dp' }, depositMainSkeleton()),
    !modal && h('div', { class: 'transfer-summary' }, sk('line', 'w-40'), sk('line'), sk('line', 'w-70')),
    !modal && sk('btn', 'lg btn-block'),
  ], 'deposit-content');
}

// A card on the page; in the dialog the dialog is the surface (no second border).
const depositCard = (content, modal = false) => h('section', { class: modal ? 'deposit' : 'card transfer-sheet deposit' },
  !modal && cardTitle('deposit', t('cashier.tab.deposit')), h('div', { class: 'deposit-slot' }, content));
const withdrawFields = (amount, address) => h('div', { class: 'wd-fields' }, amount, address);
const fieldParts = (label, input, feedback = null) => [label, input, h('div', { class: 'wd-feedback' }, feedback)];
const withdrawField = (kind, ...parts) => h('div', { class: `wd-control wd-${kind}` }, fieldParts(...parts));
const ledger = (rows) => h('ul', { class: 'history' }, rows);

// Use the same grid, virtual row geometry and form slots as the loaded club sheets.
export function cashierSkeleton(tab, wanted, needed = 0) {
  tab = cashierTab(tab);
  if (tab === 'balances') {
    const stat = () => h('div', { class: 'stat' }, sk('line', 'lg w-70'), sk('line', 'xl w-40'));
    const assets = allAssets();
    const visible = assets.filter((a) => inMode(a.id));
    const count = assets.length ? Math.min(5, visible.length) : 5;
    const onchain = !playMoney() && (!assets.length || visible.some(isOnchain));
    return skeleton(t('cashier.loadingBalances'), [
      h('div', { class: 'bal-summary' }, stat(), stat()),
      balancesToolsSkeleton(),
      h('div', { class: `bal-list${count ? '' : ' is-empty'}`, vars: { 'balance-row-h': `${BALANCE_ROW_HEIGHT}px` } }, Array.from({ length: count }, () =>
        h('div', { class: 'bal-row' }, sk('circle', 'sk-token-mark'),
          h('span', { class: 'bal-name' }, sk('line', 'w-40'), sk('line', 'w-60')),
          h('span', { class: 'bal-amount' }, sk('line'), sk('line', 'w-70')),
          onchain && h('span', { class: 'bal-actions' }, sk('square'), sk('square'))))),
    ], 'bal-layout balances-loading');
  }
  if (tab === 'deposit') return depositCard(depositSkeleton(wanted));
  if (tab === 'withdraw') {
    return skeleton(t('cashier.loadingWithdraw'), [
      cardTitle('withdraw', t('cashier.tab.withdraw')),
      pickerSkeleton(),
      withdrawFields(
        withdrawField('amount', h('div', { class: 'wd-label' }, sk('line', 'w-30'), sk('line', 'w-40')),
          h('div', { class: 'wd-field' }, sk('btn', 'lg sk-token-input'), sk('btn', 'lg sk-max'))),
        withdrawField('address', h('div', { class: 'wd-label' }, sk('line', 'w-30')), sk('btn', 'lg'))),
      payoutOptions(h('div', null, sk('box'), sk('line', 'w-70')), h('div', null, sk('box'), sk('line', 'w-60')), sk('btn'), sk('btn')),
      h('div', { class: 'transfer-summary wd-summary' },
        h('div', { class: 'wd-line' }, sk('line', 'w-20'), sk('line', 'w-30')),
        h('div', { class: 'wd-line total' }, sk('line', 'w-40'), sk('line', 'w-20'))),
      sk('btn', 'lg btn-block'),
    ], 'card transfer-sheet withdraw');
  }
  return skeleton(t('cashier.loadingHistory'), [
    cardTitle('history', t('cashier.tab.history')),
    ledger(Array.from({ length: 5 }, () =>
      h('li', { class: 'tx' }, sk('circle', 'sk-tx-icon'),
        h('div', { class: 'tx-main' }, sk('line', 'w-30'), sk('line', 'w-70')),
        h('div', { class: 'tx-side' }, sk('pill'), sk('square'))))),
  ], 'card cashier-ledger');
}

// ----- balances -------------------------------------------------------------------

function networksOf(assets) {
  return [...new Set(assets.map(networkOf))].sort((a, b) => (a === PLAY_NETWORK) - (b === PLAY_NETWORK) || compareText(a, b));
}

function paintBalances(body) {
  let assets;
  const summary = h('div', { class: 'bal-summary' });
  const tools = h('div', { class: 'bal-tools' });
  const list = new VirtualList({
    rowHeight: BALANCE_ROW_HEIGHT,
    className: 'bal-list',
    label: t('cashier.balancesLabel'),
    page: true,
    renderRow: (asset) => {
      const chipsHeld = account.balance(asset.id);
      const onchain = isOnchain(asset);
      return h(
        'div',
        { class: `bal-row${chipsHeld ? '' : ' zero'}` },
        tokenMark(asset),
        h('span', { class: 'bal-name' }, h('strong', null, asset.symbol), h('small', null, networkLabel(asset))),
        tip(h('span', { class: 'bal-amount' }, h('strong', null, onchain ? tokenAmount(chipsHeld, asset) : fmtInt(chipsHeld)), h('small', null, onchain ? t('amount.chips', { count: chipsHeld }) : t('amount.playChips'))), t(onchain ? 'cashier.amountTip' : 'cashier.playTip')),
        onchain && h(
          'span',
          { class: 'bal-actions' },
          iconButton({ icon: 'deposit', label: t('cashier.depositAsset', { asset: assetLabel(asset) }), variant: 'secondary', size: 'sm', href: `${href('cashier', 'deposit')}?asset=${encodeURIComponent(asset.id)}` }),
          iconButton({ icon: 'withdraw', label: t('cashier.withdrawAsset', { asset: assetLabel(asset) }), variant: 'secondary', size: 'sm', href: `${href('cashier', 'withdraw')}?asset=${encodeURIComponent(asset.id)}` }),
        ),
      );
    },
    empty: () => h('div', { class: 'cb-empty' }, t('combo.empty')),
  });

  function rows() {
    return assets
      .filter((a) => (view.network === 'all' || networkOf(a) === view.network) && (!view.hideZero || account.balance(a.id) > 0) && (!view.query || `${a.symbol} ${a.id} ${networkOf(a)} ${networkLabel(a)} ${a.contract ?? ''}`.toLowerCase().includes(view.query)))
      .sort((a, b) => (account.balance(b.id) > 0) - (account.balance(a.id) > 0) || compareText(a.symbol, b.symbol) || compareText(networkOf(a), networkOf(b)));
  }

  // The search keeps its element (and focus) while the chips around it repaint.
  const search = expandableSearch({ placeholder: t('cashier.searchPlaceholder'), label: t('cashier.searchLabel'), value: view.query, onInput: (q) => ((view.query = q), list.setItems(rows())) });
  const nets = h('div', { class: 'bt-nets' });
  const hide = iconButton({
    icon: 'eye',
    label: t('cashier.hideEmpty'),
    variant: 'secondary',
    class: 'bt-toggle',
    'aria-pressed': String(view.hideZero),
    onclick: () => {
      view.hideZero = !view.hideZero;
      hide.setAttribute('aria-pressed', String(view.hideZero));
      list.setItems(rows());
    },
  });

  function paintTools() {
    const names = networksOf(assets);
    if (!names.includes(view.network)) view.network = 'all';
    render(nets, names.length > 1 ? chips({
      label: t('common.network'), className: 'chips-compact', value: view.network,
      items: [{ key: 'all', label: t('network.all'), chain: 'all' }, ...names.map((n) => ({ key: n, label: networkName(n), chain: chainOfNetwork(assets, n) }))],
      onChange(k) {
        const left = nets.firstChild.scrollLeft;
        view.network = k;
        paintTools();
        nets.firstChild.scrollLeft = left;
        nets.querySelector('[aria-checked="true"]').focus({ preventScroll: true });
        list.setItems(rows());
      },
    }) : null);
  }

  function paintSummary() {
    const held = assets.filter((a) => account.balance(a.id) > 0).length;
    const games = account.value?.me?.games;
    const inPlay = [...(games?.tables ?? []), ...(games?.tournaments ?? [])].filter((g) => inMode(g.asset)).length;
    render(
      summary,
      h('div', { class: 'stat' }, h('small', null, t('cashier.held'), infoTip({ text: t('cashier.heldInfo', { held: fmtInt(held), total: fmtInt(assets.length) }), label: t('common.about', { topic: t('cashier.held') }) })), h('strong', null, fmtInt(held))),
      h('div', { class: 'stat' }, h('small', null, t('cashier.inPlay'), infoTip({ text: t('cashier.inPlayInfo'), label: t('common.about', { topic: t('cashier.inPlay') }) })), h('strong', null, fmtInt(inPlay))),
    );
  }

  function paintAssets() {
    assets = allAssets().filter((a) => inMode(a.id));
    paintTools();
    paintSummary();
    list.setItems(rows());
  }

  render(tools, search.el, nets, hide);
  render(body, h('div', { class: 'bal-layout' }, summary, tools, list.el));
  paintAssets();
  const offAccount = account.changed.on(() => {
    paintSummary();
    list.setItems(rows());
  });
  const offAssets = assetsChanged.on(paintAssets);
  // Another mode lists other assets: start from an unfiltered list.
  const offMode = modeChanged.on(() => {
    view.network = 'all';
    search.input.value = view.query = '';
    search.close();
    paintAssets();
  });
  return () => {
    offAccount();
    offAssets();
    offMode();
    list.destroy();
  };
}

// ----- deposit ----------------------------------------------------------------------

function guestCard() {
  return h('div', { class: 'card' }, cardTitle('cashier', t('cashier.guestTitle'), t('cashier.guestInfo')), joinPanel({ intro: t('cashier.guestJoin') }));
}

/** Open a deposit without leaving the current game. Pass the shortfall in chips. */
export function openDeposit(assetId = null, chipsNeeded = 0) {
  const body = h('div', { class: 'cashier-body' });
  const modal = openModal({ icon: 'deposit', title: t('cashier.tab.deposit'), body, className: 'deposit-modal',
    onClose: () => {
      cleanup?.();
      offSession();
      offRoute();
    } });
  let cleanup = null;
  function show() {
    if (session.signedIn) cleanup = paintDeposit(body, assetId, neededChips(chipsNeeded), true, () => modal.close());
    else render(body, guestCard());
  }
  const offSession = sessionChanged.on(() => {
    if (cleanup) modal.close();
    else if (modal.el.open) show();
  });
  const offRoute = routeChanged.on(() => modal.close());
  show();
}

function paintDeposit(body, wanted, needed = 0, modal = false, onDone = null) {
  const onchain = allAssets().filter(isOnchain);
  const card = depositCard(null, modal);
  const slot = card.querySelector('.deposit-slot');
  const recent = modal ? null : h('div', { class: 'recent' });
  render(body, card, recent);
  if (!onchain.length) {
    renderContent(emptyState({ iconName: 'cash', title: t('cashier.playOnlyDeposit') }));
    return () => {};
  }
  const wantedAsset = assetById(wanted);
  const target = wantedAsset && needed > 0 ? needed : 0;
  let alive = true;
  const quoteScope = modal && !target ? new AbortController() : null;
  // Ends the browser-wallet button of the token shown (the dialog only; a page has none).
  let walletScope = null;
  let offPicker;
  const status = depositStatus({ asset: wantedAsset, needed: target, onDone });

  async function load() {
    render(slot, depositSkeleton(wanted, modal));
    try {
      const info = await api.get('/v1/deposit-address');
      if (alive) paint(info);
    } catch (error) {
      if (alive) renderContent(emptyState({ iconName: 'info', title: t('cashier.depositUnavailable'), text: errorText(error), action: button({ label: t('common.tryAgain'), icon: 'refresh', variant: 'primary', collapse: false, onclick: load }) }));
    }
  }

  function renderContent(...children) {
    render(slot, h('div', { class: 'deposit-content' }, children));
  }

  function paint(info) {
    // A game needs one particular token on one network. Never silently
    // substitute a different chain when that token isn't accepting deposits.
    const chains = depositChains(info, wanted);
    if (!chains.length) {
      renderContent(emptyState({ iconName: 'info', title: t('cashier.depositUnavailable') }));
      return;
    }
    const { address } = info;
    const choices = chains.flatMap((chain) => (wantedAsset ? [wantedAsset] : chain.assets).map((asset) => ({ asset, chain })));
    // Boot-time asset metadata can outlive its quote. Refresh from the room,
    // which omits stale quotes, without delaying QR or copy.
    const quotes = quoteScope && api.get('/v1/assets', { auth: false, signal: quoteScope.signal }).catch(() => null);
    const main = h('div', { class: 'dp' });
    const minimum = target ? h('span', { class: 'dp-min' }, t('cashier.depositMin', { amount: `${tokenAmount(target, wantedAsset)} ${wantedAsset.symbol}` })) : null;
    // The dialog keeps its compact strip; pages can search the full accepted
    // catalogue. Both selectors stay mounted when the QR and guidance change.
    const picker = modal && !wantedAsset && chips({
      items: choices.map(({ asset, chain }, key) => ({ key, mark: tokenMark(asset), label: assetLabel({ ...asset, chain: chain.name }) })),
      value: 0, label: t('combo.label'), className: 'chips-icons', onChange: select,
    });

    const summary = modal ? null : h('div', { class: 'transfer-summary', 'aria-live': 'polite' });
    let selector = picker && h('div', { class: 'network-strip deposit-assets' }, picker);
    if (!modal && !wantedAsset) {
      const assets = choices.map(({ asset, chain }) => ({ ...asset, chain: chain.name }));
      const combo = transferPicker(assets, assets[0].id, (picked) => select(assets.findIndex((a) => a.id === picked.id)));
      selector = combo.el;
      offPicker = account.changed.on(() => combo.setAssets(assets));
    }

    function select(index) {
      const { asset, chain } = choices[index];
      if (picker) picker.querySelectorAll('.chip').forEach((chip, i) => chip.setAttribute('aria-checked', String(i === index)));
      walletScope?.abort();
      status.setPhase(null);
      const instruction = t('cashier.sendAsset', { asset: asset.symbol, chain: chain.name });
      const details = t('cashier.depositInfo', { chain: chain.name });
      status.setGuidance(`${instruction} ${details}`);
      if (summary) render(summary, h('strong', null, instruction), h('p', null, details));
      const side = modal ? h('div', { class: 'dp-wallet-slot' }) : null;
      render(main, depositMain({ address, asset, chain, pulse: status.pulse, extra: minimum, side, fullAddress: !modal }));
      if (!side) return;
      walletScope = new AbortController();
      const { signal } = walletScope;
      function offerWallet(amount) {
        if (signal.aborted || !amount) return;
        const wallet = walletPayButton({ asset, amount, address, compact: true, signal, onPhase: (phase) => status.setPhase(phase) });
        render(side, wallet.element);
      }
      if (target) offerWallet(target);
      else quotes.then((assets) => {
        const quote = Array.isArray(assets) ? assets.find((a) => a?.id === asset.id) : null;
        offerWallet(defaultDepositChips(asset, quote));
      });
    }

    select(0);
    renderContent(selector, main, summary, !modal && depositCopy(address), status.el);
  }

  function paintRecent() {
    const deposits = (account.value?.deposits ?? []).slice(0, 8);
    keyed(recent, JSON.stringify(deposits.map((d) => d.transfer)), () =>
      deposits.length ? h('section', { class: 'card cashier-ledger' }, cardTitle('history', t('cashier.recent')), ledger(deposits.map(depositRow))) : null,
    );
  }

  load();
  function close() {
    alive = false;
    offPicker?.();
    quoteScope?.abort();
    walletScope?.abort();
    status.destroy();
  }
  if (modal) return close;
  paintRecent();
  const off = account.changed.on(paintRecent);
  return () => {
    close();
    off();
  };
}

// ----- withdraw ---------------------------------------------------------------------

function payoutOptions(remember, auto, save, clear) {
  return h('div', { class: 'payout-options' },
    h('div', { class: 'payout-checks' }, remember, auto),
    h('div', { class: 'payout-actions' }, save, clear));
}

function paintWithdraw(body, wanted) {
  const assets = allAssets().filter(isOnchain);
  if (!assets.length) {
    render(body, h('section', { class: 'card transfer-sheet withdraw' }, cardTitle('withdraw', t('cashier.tab.withdraw')),
      emptyState({ iconName: 'cash', title: t('cashier.playOnlyWithdraw') })));
    return () => {};
  }
  let asset = assets.find((a) => a.id === wanted) ?? assets.find((a) => account.balance(a.id) > 0) ?? assets[0];
  let chipsWanted = null;
  const form = h('form', { class: 'card transfer-sheet withdraw', novalidate: true });
  const pending = h('div', { class: 'pending' });
  render(body, form, pending);

  const picker = transferPicker(assets, asset.id, (a) => ((asset = a), paintForm()), t('cashier.tokenToWithdraw'));
  const amountSlot = h('div', { class: 'wd-control wd-amount' });
  const balanceLabel = h('span', { class: 'muted wd-balance' });
  const address = h('input', { id: 'wd-address', class: 'input mono', type: 'text', dir: 'ltr', placeholder: '0x...', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: account.value?.me?.payout_address ?? '' });
  const summary = h('div', { class: 'transfer-summary wd-summary' });
  const submit = button({ type: 'submit', label: t('cashier.tab.withdraw'), icon: 'withdraw', variant: 'primary', size: 'lg', block: true });
  let amountMsg;
  const addressMsg = messageSlot({ control: address });
  let saved = { address: address.value, auto_withdraw: Boolean(account.value.me?.auto_withdraw) };
  const remember = h('input', { type: 'checkbox', autocomplete: 'off' });
  const auto = h('input', { type: 'checkbox', autocomplete: 'off' });
  const save = button({ label: t('profile.payout.save'), icon: 'check', collapse: false, onclick: () => apply(false) });
  const forgetLabel = t('payout.forget');
  const confirmForget = t('payout.confirmForget');
  const clear = confirmButton({
    label: forgetLabel, confirmLabel: confirmForget, icon: 'trash', collapse: false, variant: 'danger', class: 'payout-clear',
    onConfirm: () => apply(false, true),
  });
  // Both labels count toward the button's height, even when a translation wraps.
  clear.append(h('span', { class: 'payout-caption-size', 'aria-hidden': 'true' }, forgetLabel),
    h('span', { class: 'payout-caption-size', 'aria-hidden': 'true' }, confirmForget));
  let pendingRequest = false;
  let consentAddress;
  function resetConsent() {
    consentAddress = address.value.trim();
    remember.checked = Boolean(saved.address && consentAddress === saved.address);
    remember.disabled = remember.checked; // Forgetting a saved address requires confirmation.
    auto.checked = remember.checked && saved.auto_withdraw;
    showOptions();
  }
  function showOptions() {
    auto.disabled = !remember.checked;
    if (!remember.checked) auto.checked = false;
    save.disabled = pendingRequest || !remember.checked || (address.value.trim() === saved.address && auto.checked === saved.auto_withdraw);
    clear.disabled = pendingRequest || !saved.address || address.value.trim() !== saved.address;
  }
  address.addEventListener('input', () => { addressMsg.clear(); resetConsent(); });
  remember.addEventListener('change', showOptions);
  auto.addEventListener('change', showOptions);
  resetConsent();

  function paintForm() {
    const field = tokenAmountField({ asset, onChange: (c) => ((chipsWanted = c), paintSummary()) });
    field.id = 'wd-amount';
    field.setAttribute('dir', 'ltr');
    amountMsg = messageSlot({ control: field });
    const maxChips = () => Math.min(asset.max_withdrawal ?? Infinity, Math.max(0, withdrawLimits(account.value?.me, asset.id).withdrawable - (asset.withdrawal_fee ?? 0)));
    render(amountSlot, fieldParts(
      h('div', { class: 'wd-label' }, h('label', { for: 'wd-amount' }, t('amount.inToken', { symbol: asset.symbol })), balanceLabel),
      h('div', { class: 'wd-field' }, field, button({ label: t('lobby.presetMax'), icon: 'bolt', variant: 'secondary', size: 'lg', collapse: false, onclick: () => { const max = maxChips(); field.value = tokenAmountPlain(max, asset); chipsWanted = max; paintSummary(); } })),
      amountMsg.el,
    ));
    chipsWanted = null;
    paintSummary();
  }

  function paintSummary() {
    const fee = asset.withdrawal_fee ?? 0;
    const min = asset.min_withdrawal ?? 1;
    const max = asset.max_withdrawal ?? Infinity;
    const { balance, withdrawable, locked } = withdrawLimits(account.value?.me, asset.id);
    balanceLabel.textContent = t('tournament.balance', { amount: `${tokenAmount(balance, asset)} ${asset.symbol}` });
    let problem = null;
    if (chipsWanted === null) problem = t('cashier.enterAmount');
    else if (chipsWanted < min) problem = t('cashier.minimum', { amount: `${tokenAmount(min, asset)} ${asset.symbol}` });
    else if (chipsWanted > max) problem = t('cashier.maximum', { amount: `${tokenAmount(max, asset)} ${asset.symbol}` });
    else if (chipsWanted + fee > balance) problem = t('cashier.notEnoughFee');
    else if (chipsWanted + fee > withdrawable) problem = t('cashier.lockedMax', { amount: `${tokenAmount(Math.max(0, withdrawable - fee), asset)} ${asset.symbol}` });
    submit.disabled = pendingRequest || Boolean(problem);
    render(
      summary,
      locked > 0 ? h('p', { class: 'wd-note muted' }, t('cashier.lockedNote', { amount: `${tokenAmount(locked, asset)} ${asset.symbol}` })) : null,
      h('div', { class: 'wd-line' }, h('span', null, t('cashier.fee'), infoTip({ text: t('cashier.feeInfo'), label: t('cashier.feeLabel') })), h('strong', null, `${tokenAmount(fee, asset)} ${asset.symbol}`)),
      h('div', { class: 'wd-line total' }, h('span', null, t('cashier.receive', { chain: asset.chain })), h('strong', null, chipsWanted && !problem ? `${tokenAmount(chipsWanted, asset)} ${asset.symbol}` : '-')),
    );
    if (problem && chipsWanted !== null) amountMsg.error(problem);
    else amountMsg.clear();
  }

  render(
    form,
    cardTitle('withdraw', t('cashier.tab.withdraw')),
    picker.el,
    withdrawFields(amountSlot, withdrawField('address',
      h('div', { class: 'wd-label' }, h('label', { for: 'wd-address' }, t('cashier.toAddress')), infoTip({ text: t('cashier.toAddressInfo'), label: t('cashier.toAddressLabel') })),
      address, addressMsg.el)),
    payoutOptions(
      h('div', null, h('label', null, remember, h('span', null, t('payout.remember'))), infoTip({ text: t('profile.payout.addressInfo'), label: t('profile.payout.address') })),
      h('div', null, h('label', null, auto, h('span', null, t('profile.payout.auto'))), infoTip({ text: t('profile.payout.autoHint'), label: t('profile.payout.auto') })),
      save, clear),
    summary,
    submit,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!submit.disabled) apply(true);
  });
  async function apply(withdraw, forget = false) {
    if (pendingRequest) return;
    const dest = address.value.trim();
    // Autofill can change the value without dispatching an input event.
    if (dest !== consentAddress) {
      resetConsent();
      address.focus();
      return;
    }
    if (!forget && !validDestination(dest)) {
      addressMsg.error(t('cashier.invalidAddress'));
      address.focus();
      return;
    }
    const change = forget ? { address: null, auto_withdraw: false } : payoutChange(saved, dest, remember.checked, auto.checked);
    const request = { asset: asset.id, chips: chipsWanted, address: dest };
    const owner = session.token;
    pendingRequest = true;
    form.inert = true;
    try {
      await busy(withdraw ? submit : forget ? clear : save, async () => {
        // A rejected withdrawal must not modify settings. Once accepted, never
        // offer a retry of the transfer if only the settings request fails.
        if (withdraw) {
          await api.post('/v1/withdrawals', request);
          if (session.token !== owner) return;
          notify(t('cashier.requested'));
        }
        try {
          if (change) {
            await api.put('/v1/me/payout', change);
            if (session.token !== owner) return;
            saved = change;
            if (forget) address.value = '';
            resetConsent();
            notify(t('profile.payout.saved'));
          }
        } finally {
          if (withdraw && session.token === owner && form.isConnected) go(href('cashier', 'history'));
          await refreshAccount();
        }
      });
    } finally {
      form.inert = pendingRequest = false;
      // busy() reenables the initiating button; restore the actual dirty state.
      showOptions();
      paintSummary();
    }
  }
  paintForm();

  function paintPending() {
    const open = (account.value?.withdrawals ?? []).filter((w) => OPEN.has(w.status));
    keyed(pending, JSON.stringify(open.map((w) => `${w.id}:${w.status}`)), () => (open.length ? h('section', { class: 'card cashier-ledger' }, cardTitle('clock', t('cashier.inProgress')), ledger(open.map(withdrawalRow))) : null));
  }
  paintPending();
  return account.changed.on(() => {
    paintPending();
    picker.setAssets(assets);
    paintSummary();
  });
}

// ----- history ------------------------------------------------------------------------

/** The explorer link of a transaction: an icon button, only when the chain's explorer is known. */
function explorerLink(chainId, hash) {
  const url = explorerTxUrl(allAssets(), chainId, hash);
  return url ? iconButton({ icon: 'external', label: t('cashier.explorer', { hash: shorten(hash) }), variant: 'ghost', size: 'sm', href: url, target: '_blank', rel: 'noopener noreferrer' }) : null;
}

function depositRow(d) {
  const asset = assetById(d.asset);
  const rejected = d.status === 'rejected';
  return h(
    'li',
    { class: 'tx in' },
    h('span', { class: 'tx-icon' }, icon('deposit')),
    h('span', { class: 'tx-main' }, h('strong', null, `${asset ? baseAmount(d.amount, asset) : d.amount} ${asset?.symbol ?? d.asset}`), h('small', null, `${networkLabel(asset)} | ${fmtWhen(d.created_at)}`)),
    h('span', { class: 'tx-side' }, h('span', { class: `pill pill-${rejected ? 'failed' : 'confirmed'}` }, rejected ? t('cashier.rejected') : `+${fmtInt(d.chips)}`), explorerLink(asset?.chain_id, d.tx)),
  );
}

/** Tells when a pending withdrawal will be sent, while the delay has not passed yet. */
export const waitingText = (w, now = Date.now()) => (w.status === 'pending' && w.available_at > now ? h('small', { class: 'wd-wait' }, t('cashier.sendsAt', { when: fmtWhen(w.available_at, now) })) : null);

function withdrawalRow(w) {
  const asset = assetById(w.asset);
  const cancel =
    w.status === 'pending'
      ? confirmButton({
          label: t('common.cancel'),
          confirmLabel: t('cashier.cancelConfirm'),
          icon: 'close',
          variant: 'ghost',
          size: 'sm',
          onConfirm: (b) =>
            busy(b, async () => {
              await api.del(`/v1/withdrawals/${w.id}`);
              notify(t('cashier.cancelled'));
              refreshAccount();
            }),
        })
      : null;
  return h(
    'li',
    { class: 'tx out' },
    h('span', { class: 'tx-icon' }, icon('withdraw')),
    h('span', { class: 'tx-main' }, h('strong', null, `${asset ? baseAmount(w.amount, asset) : w.amount} ${asset?.symbol ?? w.asset}`), h('small', null, `${networkLabel(asset)} | ${t('cashier.to', { address: shorten(w.address) })} | ${fmtWhen(w.created_at)}`), waitingText(w), w.error ? h('small', { class: 'field-error' }, w.error) : null),
    h('span', { class: 'tx-side' }, h('span', { class: `pill pill-${w.status}` }, statusText(w.status)), explorerLink(w.chain_id, w.tx_hash), cancel),
  );
}

function paintHistory(body) {
  const list = h('div');
  render(body, h('section', { class: 'card cashier-ledger' }, cardTitle('history', t('cashier.tab.history')), list));
  function paint() {
    const items = [...(account.value?.deposits ?? []).map((d) => ({ at: d.created_at, el: () => depositRow(d) })), ...(account.value?.withdrawals ?? []).map((w) => ({ at: w.created_at, el: () => withdrawalRow(w) }))].sort((a, b) => b.at - a.at);
    keyed(list, JSON.stringify([account.value?.deposits?.map((d) => d.transfer), account.value?.withdrawals?.map((w) => `${w.id}:${w.status}`)]), () =>
      items.length ? ledger(items.map((i) => i.el())) : emptyState({ iconName: 'history', title: t('cashier.noTransactions') }),
    );
  }
  paint();
  return account.changed.on(paint);
}
