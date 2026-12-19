// Deposit pieces shared by the Deposit modal (screens/cashier.js) and the inline panel that
// game pages show when the balance is short.
//
//   depositChains(info, assetId)   the chains of the room's deposit-address answer a deposit
//                                  may use (none when the address is unusable)
//   depositCopy(address, options)  a copy control (and its feedback) for the address
//   depositMain({ address, asset, chain, pulse, extra, side })
//                                  the compact QR block every deposit view shows
//   depositMainSkeleton()          its boxes while the address loads
//   depositPanel({ asset, required })
//       QR code, token and network, the amount still missing, the address with a copy button
//       and the browser-wallet button; a pulsing dot beside the token says the room is waiting.
//       Returns `{ el, destroy() }`. `required` is the balance (in chips)
//       the page needs; the missing amount follows the live balance.

import * as api from '../core/api.js';
import { h, render } from '../core/dom.js';
import { assetLabel, isOnchain, tokenAmount } from '../core/format.js';
import { t } from '../core/i18n.js';
import { validDestination } from '../core/payout.js';
import { account, assetById } from '../core/store.js';
import { button, iconButton, setButton } from './button.js';
import { chainLogo } from './chains.js';
import { emptyState, errorText, sk, tokenMark } from './components.js';
import { depositStatus } from './deposit-status.js';
import { walletPayButton } from './deposit-wallet.js';
import { qrSvg } from './qr.js';

/** Characters of the address kept visible at its end when the middle is cut. */
const ADDRESS_TAIL = 6;
/** How long a copied address keeps its check mark. */
const COPIED_MS = 1800;

/**
 * The chains of a `/v1/deposit-address` answer that accept deposits, each with its usable
 * assets. A game needs one particular token (`assetId`) on one network: never substitute
 * another chain when that token is not accepted. Empty when the address is not a usable one.
 */
export function depositChains(info, assetId = null) {
  if (typeof info.address !== 'string' || !validDestination(info.address) || /^0x0+$/.test(info.address)) return [];
  const wanted = assetById(assetId);
  return info.chains.map((chain) => ({
    ...chain,
    assets: chain.assets.map(assetById).filter((asset) => isOnchain(asset) && asset.chain_id === chain.chain_id),
  })).filter(({ assets }) => (assetId ? assets.includes(wanted) : assets.length));
}

/**
 * Copy control for an address. Feedback must live inside the dialog or panel: a page toast is
 * inert behind a dialog. `compact` is an icon button beside the address (returned as
 * `[row, feedback, confirmation]`); otherwise a labelled button (`[button, feedback]`).
 * `display` is what the row shows when the address is cut for space (full text by default).
 */
export function depositCopy(address, { compact = false, display = address } = {}) {
  const label = t('cashier.copyAddress');
  const feedback = h('div', { class: 'deposit-feedback', role: 'status' });
  const confirmation = compact && h('span', { class: 'sr-only', role: 'status' });
  const copy = compact
    ? iconButton({ label, icon: 'copy', class: 'copy' })
    : button({ label, icon: 'copy', variant: 'primary', size: 'lg', block: true, class: 'copy', 'aria-live': 'polite' });
  let reset;
  copy.addEventListener('click', async () => {
    if (copy.getAttribute('aria-busy') === 'true') return;
    clearTimeout(reset);
    copy.setAttribute('aria-busy', 'true');
    feedback.textContent = '';
    if (confirmation) confirmation.textContent = '';
    try {
      await navigator.clipboard.writeText(address);
      setButton(copy, { icon: 'check', label: t('common.copied') });
      if (confirmation) confirmation.textContent = t('common.copied');
      reset = setTimeout(() => setButton(copy, { icon: 'copy', label }), COPIED_MS);
    } catch {
      setButton(copy, { icon: 'copy', label });
      feedback.textContent = t('common.copyBlocked');
    } finally {
      copy.setAttribute('aria-busy', 'false');
    }
  });
  if (!compact) return [copy, feedback];
  return [
    h('div', { class: 'deposit-address-row' },
      h('code', { class: 'address', tabindex: '0', dir: 'ltr' }, display), copy),
    feedback, confirmation,
  ];
}

/** The address with its middle cut by the available width, never its start or its last characters. */
const addressText = (address) => [
  h('span', { class: 'dp-address-head' }, address.slice(0, -ADDRESS_TAIL)),
  h('span', { class: 'dp-address-tail' }, address.slice(-ADDRESS_TAIL)),
];

/** The deposit block's boxes while the address loads: the same grid as the loaded block. */
export const depositMainSkeleton = () => h('div', { class: 'dp-main', role: 'status', 'aria-busy': 'true', 'aria-label': t('cashier.loadingDeposit') },
  sk('square', 'dp-qr'),
  h('div', { class: 'dp-info' },
    h('div', { class: 'dp-what' }, sk('circle', 'dp-token'), sk('line', 'lg w-60')),
    h('div', { class: 'dp-line' }, sk('btn', 'dp-skeleton-line'))));

/**
 * The compact deposit block: the QR code beside the token and network (`pulse`, the
 * waiting dot, and `extra`, such as the missing amount, follow them), then the address
 * with its copy button and `side` (a compact browser-wallet button), then copy feedback.
 * The cashier page shows the full address and places its own primary copy action below.
 */
export function depositMain({ address, asset, chain, pulse = null, extra = null, side = null, fullAddress = false }) {
  const [row, ...notes] = fullAddress
    ? [h('code', { class: 'address', tabindex: '0', dir: 'ltr' }, address)]
    : depositCopy(address, { compact: true, display: addressText(address) });
  return h('div', { class: 'dp-main' },
    h('div', { class: 'qr-frame dp-qr' }, qrSvg(address, t('cashier.qr', { chain: chain.name }))),
    h('div', { class: 'dp-info' },
      h('div', { class: 'dp-what' },
        tokenMark(asset, 'dp-token', { badge: false }),
        h('strong', { class: 'dp-symbol' }, h('bdi', null, asset.symbol)),
        h('span', { class: 'dp-chain' }, chainLogo(chain.chain_id), h('bdi', null, chain.name)),
        pulse, extra),
      h('div', { class: 'dp-line' }, row, side),
      notes));
}

/** The inline panel before its address has loaded: the loaded panel's own boxes. */
export const depositPanelSkeleton = () => h('section', { class: 'dp', 'aria-hidden': 'true' },
  h('div', { class: 'dp-slot' }, depositMainSkeleton()));

export function depositPanel({ asset, required }) {
  const lifetime = new AbortController();
  const slot = h('div', { class: 'dp-slot' });
  const status = depositStatus({ asset, needed: required });
  const el = h('section', { class: 'dp', 'aria-label': t('cashier.depositAsset', { asset: assetLabel(asset) }) }, slot, status.el);
  let alive = true;
  let wallet = null;
  let minimum = null;

  const missing = () => Math.max(0, required - account.balance(asset.id));

  /** What is still missing, in the token (empty once the balance is enough). */
  function paintMinimum() {
    if (!minimum) return;
    const chips = missing();
    minimum.hidden = chips === 0;
    render(minimum, chips ? t('cashier.depositMin', { amount: `${tokenAmount(chips, asset)} ${asset.symbol}` }) : null);
    wallet?.setTarget({ amount: chips });
  }

  function paint(info) {
    const [chain] = depositChains(info, asset.id);
    if (!chain) {
      render(slot, emptyState({ iconName: 'info', title: t('cashier.depositUnavailable') }));
      return;
    }
    const { address } = info;
    wallet = walletPayButton({ asset, amount: missing(), address, compact: true, signal: lifetime.signal, onPhase: (phase) => status.setPhase(phase) });
    status.setGuidance(`${t('cashier.sendAsset', { asset: asset.symbol, chain: chain.name })} ${t('cashier.depositInfo', { chain: chain.name })}`);
    minimum = h('span', { class: 'dp-min' });
    render(slot, depositMain({ address, asset, chain, pulse: status.pulse, extra: minimum, side: wallet.element }));
    paintMinimum();
  }

  async function load() {
    render(slot, depositMainSkeleton());
    try {
      const info = await api.get('/v1/deposit-address');
      if (alive) paint(info);
    } catch (error) {
      if (alive) render(slot, emptyState({ iconName: 'info', title: t('cashier.depositUnavailable'), text: errorText(error), action: button({ label: t('common.tryAgain'), icon: 'refresh', variant: 'primary', collapse: false, onclick: load }) }));
    }
  }

  const off = account.changed.on(paintMinimum);
  load();
  return {
    el,
    destroy() {
      alive = false;
      lifetime.abort();
      status.destroy();
      off();
    },
  };
}
