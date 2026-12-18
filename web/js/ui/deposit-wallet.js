// Pay a deposit from a browser wallet in one tap: the button opens the wallet at once
// with a known amount. There is no amount step and no collapsed panel.
//
//   walletPayButton({ asset, amount, address, compact, detail, signal, onPhase, onAvailable })
//
//   asset      the token to pay (an entry of the asset catalog)
//   amount     chips to pay (what a game needs); when unknown (0) the payment is
//              the smallest one the room accepts, one chip, and the wallet shows it
//   address    the room's deposit address on that asset's chain
//   compact    an icon-only button for use beside an address (the status is spoken and
//              shown as its tooltip); the default is a labelled button with a status line
//   detail     a short text after the label (a token symbol, when a network offers several)
//   signal     ends wallet discovery, listeners and any payment in flight
//   onPhase    called with the payment phase (idle, connecting, ..., confirmed, error)
//   onAvailable called with whether any browser wallet is present
//
// It returns `{ element, setTarget({ asset, amount, address }), flow, destroy() }`. The element is
// hidden while no wallet exists; with several wallets there is one button per wallet.
// `depositWallet` builds the Deposit modal's block: one such button per token on a network.

import { createWalletFlow, watchWallets } from '../core/deposit-wallet.js';
import { h, render, s } from '../core/dom.js';
import { t } from '../core/i18n.js';
import { setButton } from './button.js';

const STATUS = {
  connecting: 'cashier.walletConnecting',
  switching: 'cashier.walletSwitching',
  signing: 'cashier.walletSigning',
  submitted: 'cashier.walletSubmitted',
  confirmed: 'cashier.walletConfirmed',
};
const ERRORS = {
  rejected: 'cashier.walletRejected',
  pending: 'cashier.walletPending',
  reverted: 'cashier.walletReverted',
  failed: 'cashier.walletFailed',
};

/** The picture a wallet announced (already restricted to data: images), else a generic wallet. */
function walletMark(wallet) {
  if (wallet.icon) return h('img', { class: 'wallet-mark', src: wallet.icon, alt: '', width: 20, height: 20, decoding: 'async', referrerpolicy: 'no-referrer' });
  return s('svg', { class: 'wallet-mark wallet-glyph', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    s('path', { d: 'M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3' }),
    s('path', { d: 'M4 7.5V17a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1V9a1 1 0 0 0-1-1H6.5A2.5 2.5 0 0 1 4 5.5' }),
    s('path', { d: 'M16 13.5h.01' }));
}

export function walletPayButton({ asset = null, amount = 0, address = null, compact = false, detail = null, signal, onPhase, onAvailable } = {}) {
  const own = signal ? null : new AbortController();
  const lifetime = signal ?? own.signal;
  let target = { asset, amount, address };
  let wallets = [];
  let selected = 0;
  let buttons = [];
  const status = h('p', { class: compact ? 'wallet-pay-status sr-only' : 'wallet-pay-status', role: 'status' });
  const cancel = compact ? null : h('button', { type: 'button', class: 'btn btn-secondary btn-sm', hidden: true, onclick: () => flow.reset(t('cashier.walletCancelled')) }, t('common.cancel'));
  const choices = h('div', { class: 'wallet-pay-buttons' });
  const element = h('div', { class: `wallet-pay${compact ? ' is-compact' : ''}`, hidden: true }, choices, compact ? status : h('div', { class: 'wallet-pay-feedback' }, status, cancel));
  const flow = createWalletFlow({ onChange: (state) => {
    paintFlow(state);
    onPhase?.(state.status);
  } });
  let listening = null;

  function paintFlow({ status: phase, reason, notice } = flow.state) {
    const text = phase === 'error' ? t(ERRORS[reason] ?? ERRORS.failed) : STATUS[phase] ? t(STATUS[phase]) : notice ?? '';
    status.textContent = text;
    // A changed wallet account or network is a notice, not an error.
    status.dataset.state = phase === 'idle' && text ? 'notice' : phase;
    element.dataset.state = phase;
    element.setAttribute('aria-busy', String(flow.busy));
    if (cancel) cancel.hidden = !flow.busy;
    for (const el of buttons) {
      if (compact) {
        setButton(el, { label: flow.busy ? t('common.cancel') : label(el.wallet) });
        el.dataset.tip = text || el.getAttribute('aria-label');
      }
      // Busy: a compact button cancels, a labelled one waits for its Cancel.
      el.disabled = compact ? !flow.busy && !payable() : flow.busy || !payable();
    }
  }

  const payable = () => Boolean(target.asset && target.address && wallets.length);
  const label = (wallet) => (wallets.length > 1 && wallet.name ? `${t('cashier.walletOpen')}: ${wallet.name}` : t('cashier.walletOpen'));

  // Unknown amounts pay the smallest unit; a known one is rounded up to whole chips.
  const chips = () => (target.amount > 0 ? Math.ceil(target.amount) : 1);

  async function pay(wallet) {
    // A compact button has no Cancel beside it: pressing it again abandons a stuck prompt.
    if (flow.busy) {
      if (compact) flow.reset(t('cashier.walletCancelled'));
      return;
    }
    if (lifetime.aborted || !payable()) return;
    await flow.start(wallet.provider, target.asset, target.address, chips());
  }

  function listen(provider) {
    if (listening?.provider === provider) return;
    listening?.stop();
    listening = null;
    if (typeof provider?.on !== 'function') return;
    // Account and network changes invalidate the payment; our own network switch does not.
    const changed = () => {
      if (flow.state.status !== 'switching' && flow.state.status !== 'connecting') flow.reset(flow.state.status === 'idle' ? undefined : t('cashier.walletChanged'));
    };
    provider.on('accountsChanged', changed);
    provider.on('chainChanged', changed);
    listening = { provider, stop() {
      const off = provider.removeListener ?? provider.off;
      off?.call(provider, 'accountsChanged', changed);
      off?.call(provider, 'chainChanged', changed);
    } };
  }

  function paintWallets() {
    const many = wallets.length > 1;
    buttons = wallets.map((wallet) => {
      const name = label(wallet);
      const el = compact
        ? h('button', { type: 'button', class: 'btn btn-secondary btn-icon', 'aria-label': name, 'data-tip': name, onclick: () => pay(wallet) }, walletMark(wallet))
        : h('button', { type: 'button', class: 'btn btn-primary wallet-pay-button', onclick: () => pay(wallet) },
          walletMark(wallet), h('span', { class: 'btn-label' }, t('cashier.walletOpen')),
          many && wallet.name ? h('small', null, wallet.name) : null, detail ? h('b', { class: 'btn-detail' }, detail) : null);
      el.wallet = wallet;
      return el;
    });
    render(choices, buttons);
    element.hidden = !wallets.length;
    onAvailable?.(wallets.length > 0);
    listen(wallets[selected]?.provider);
    paintFlow();
  }

  watchWallets((next) => {
    selected = 0;
    wallets = next;
    paintWallets();
  }, lifetime);
  lifetime.addEventListener('abort', () => {
    listening?.stop();
    flow.reset();
  }, { once: true });

  return {
    element,
    flow,
    setTarget(next) {
      target = { ...target, ...next };
      paintFlow();
    },
    destroy() { own?.abort(); },
  };
}

/** The Deposit modal's block: a pay button for each token of the chosen network. */
export function depositWallet(needed, signal, { onPhase } = {}) {
  const element = h('div', { class: 'deposit-wallet', hidden: true });
  let address = null;
  let instances = [];
  let network = null;

  function setNetwork(assets) {
    network?.abort();
    network = new AbortController();
    signal.addEventListener('abort', () => network.abort(), { once: true, signal: network.signal });
    const available = new Set();
    element.hidden = true;
    instances = assets.map((asset) => walletPayButton({
      asset, amount: needed, address, detail: assets.length > 1 ? asset.symbol : null, signal: network.signal, onPhase,
      onAvailable(on) {
        on ? available.add(asset) : available.delete(asset);
        element.hidden = !available.size;
      },
    }));
    render(element, instances.map((instance) => instance.element));
  }

  return {
    element,
    setNetwork,
    setAddress(next) {
      address = next;
      for (const instance of instances) instance.setTarget({ address });
    },
  };
}
