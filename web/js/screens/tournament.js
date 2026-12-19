// One tournament: status, registration, structure, payouts, players and
// tables. Registration happens in place. A registered player is taken to
// their table the moment the tournament starts.

import { projectedField } from '../core/catalog.js';
import * as api from '../core/api.js';
import { h, keyed, ltr, render } from '../core/dom.js';
import { assetLabel, fmtClock, fmtInt, fmtPercent, fmtSpan, isOnchain, money } from '../core/format.js';
import { hasMessage, t } from '../core/i18n.js';
import { go, href } from '../core/router.js';
import { session, sessionChanged } from '../core/session.js';
import { account, assetById, refreshAccount, tournamentFeed } from '../core/store.js';
import { tournamentSoundCues } from '../poker/table-sounds.js';
import { handList } from '../ui/hands.js';
import { setMeta } from '../core/meta.js';
import { groupIndex } from '../ui/navigation.js';
import { button } from '../ui/button.js';
import { avatar, busy, confirmButton, emptyState, everySecond, phasePill, sk, skeleton, tokenMark, VirtualList } from '../ui/components.js';
import { tableSound, warmTableSounds } from '../ui/feedback.js';
import { icon } from '../ui/icons.js';
import { inviteButton } from '../ui/invite.js';
import { depositPanel, depositPanelSkeleton } from '../ui/deposit-panel.js';
import { joinPanel } from '../ui/join.js';
import { openModal } from '../ui/modal.js';
import { infoTip } from '../ui/tooltip.js';
import { spectatorBrowser } from './spectators.js';

/** Back to the tournament lobby: an icon button, the same on every tournament page. */
const backLink = () => button({ label: t('tournament.all'), icon: 'back', iconOnly: true, variant: 'ghost', href: '/tournaments', class: 'page-back' });

const sections = [
  ['overview', 'structure', 'layers'],
  ['payouts', 'payouts', 'trophy'],
  ['players', 'players', 'users'],
  ['tables', 'tablesTab', 'felt'],
  ['hands', 'handsTab', 'history'],
];

const sheetHead = (iconName, title, ...meta) => h('header', { class: 'tourney-sheet-head' },
  h('h2', null, icon(iconName), title), meta);

const levelPath = rows => h('ol', { class: 'blind-path', role: 'list', 'aria-label': t('tournament.levels') }, rows);

/**
 * The hero's boxes, built from the classes of the loaded hero so both take the same space.
 * An account that holds nothing will most likely be shown the deposit panel under the card.
 */
export function tournamentSkeleton() {
  const short = session.signedIn && account.value && !account.hasFunds();
  const stat = (className = '') => h('div', { class: `stat ${className}`.trim() },
    h('small', null, sk('line', 'w-50')), h('span', { class: 'stat-value' }, sk('line', 'w-70')));
  return {
    header: skeleton(t('tournament.loading'), [
      h('div', { class: 'th-top' }, sk('btn'), sk('circle'),
        h('div', { class: 'th-title' }, h('h1', null, sk('line', 'w-60')), h('div', { class: 'th-sub' }, sk('pill'), sk('line', 'w-30'))),
        sk('btn')),
      h('div', { class: 'th-stats' }, stat('stat-key'), stat(), stat()),
    ], 'sk-tourney'),
    action: h('div', { class: `cta-card${short ? ' warn' : ''}` }, sk('circle'),
      h('div', { class: 'cta-text' }, h('strong', null, sk('line', 'w-40')), h('small', null, sk('line', 'w-70'))),
      short ? depositPanelSkeleton() : h('div', { class: 'cta-actions' }, sk('btn'))),
    tabs: h('div', { class: 'sk-tabs tourney-tab-rail', 'aria-hidden': 'true' },
      Array.from({ length: 3 }, () => h('div', null, sk('box'), sk('line')))),
    payouts: h('div', { class: 'tourney-sheet tourney-payouts sk-payouts', 'aria-hidden': 'true' },
      h('header', { class: 'tourney-sheet-head' }, h('div', null, sk('box'), sk('line')), sk('line')),
      h('div', { class: 'payout-summary' },
        h('div', null, h('h3', null, sk('line', 'w-40')), h('p', null, sk('line', 'w-80'), sk('line', 'w-50 sk-wrap'), sk('line', 'w-30 sk-wrap-more'))),
        h('strong', null, sk('line', 'w-20'))),
      h('ol', { class: 'payouts' }, Array.from({ length: 3 }, () => h('li', { class: 'payout' },
        h('span', { class: 'tourney-rank' }, sk('line')), sk('line', 'w-50'), sk('line', 'w-60'))))),
  };
}

// Only settled standings include prizes (including ties on inactivity).
// Until then mirror split_prizes: renormalize the available places and
// award any chips left over after integer division to first place.
function payoutPlan(data) {
  const tn = data.tournament;
  const c = tn.config;
  if (tn.phase === 'cancelled') return { pool: 0, rows: [], note: t('tournament.refunded') };
  if (tn.phase === 'finished') {
    return {
      pool: tn.prize_pool,
      rows: tn.standings.filter((s) => s.prize > 0),
      note: t(tn.finished_inactive ? 'tournament.inactiveEnded' : 'tournament.actualPayouts'),
    };
  }
  const registering = tn.phase === 'registering';
  const count = registering ? projectedField(c, tn.entrants.length, data.lobby) : tn.entrants.length;
  const pool = registering ? BigInt(c.entry_fee) * BigInt(count) : BigInt(tn.prize_pool);
  const shares = c.payouts_bps.slice(0, count);
  const total = shares.reduce((sum, n) => sum + n, 0);
  // Standings are best-first. A large field can have thousands of busts
  // below the last paying place; none can change this projection.
  const placed = new Map(tn.standings.slice(0, shares.length).map((s) => [s.place, s.player]));
  const rows = shares.map((bps, i) => ({
    place: i + 1,
    player: placed.get(i + 1),
    prize: pool * BigInt(bps) / BigInt(total),
    share: bps / total,
  }));
  if (rows.length) rows[0].prize += pool - rows.reduce((sum, row) => sum + row.prize, 0n);
  return {
    pool,
    rows: rows.filter((row) => row.prize > 0n),
    note: registering ? t('tournament.projectedPayouts', { entrants: fmtInt(count) }) : t('tournament.payoutRule'),
  };
}

function sameField(previous, tn, names) {
  if (!previous || previous.viewer !== session.id || previous.entrants.length !== tn.entrants.length
    || previous.standings.length !== tn.standings.length) return false;
  return tn.entrants.every((e, i) => {
    const old = previous.entrants[i];
    return e.player === old.player && e.place === old.place && e.stack === old.stack && e.table === old.table
      && names[e.player] === previous.names[e.player];
  }) && tn.standings.every((s, i) => {
    const old = previous.standings[i];
    return s.player === old.player && s.place === old.place && s.prize === old.prize;
  });
}

export function mountTournament(root, route) {
  const id = route.id;
  const feed = tournamentFeed(id);
  let data = null;
  let payouts = null;
  let tab = 'payouts';
  let wasRunning = null;
  let inviteNumber = null;
  let hands = null;
  let playersList = null;
  let playerField;
  let tableBrowser;
  let deposit = null;
  let shortText = null;

  const hero = h('section', { class: 'tourney-hero' });
  const cta = h('div', { class: 'tourney-cta', tabindex: '-1' });
  const tabsEl = h('div', { class: 'tourney-tabs' });
  const body = h('div', { class: 'tourney-body' });
  const page = h('div', { class: 'page tourney-page' }, hero, cta, tabsEl, body);
  render(root, page);

  const tabList = h('div', { class: 'segmented tourney-tab-rail', role: 'tablist', 'aria-label': t('tournament.sections') });
  const views = sections.map(([key, label, iconName]) => {
    const panelId = `tourney-panel-${key}`;
    const tabId = `tourney-tab-${key}`;
    const badge = key === 'players' || key === 'tables' ? h('span', { class: 'seg-badge' }) : null;
    const control = h('button', { type: 'button', role: 'tab', id: tabId, 'aria-controls': panelId,
      'aria-selected': 'false', tabindex: '-1', hidden: true, onclick: () => selectTab(key) },
    icon(iconName), h('span', { class: 'tourney-tab-label' }, t(`tournament.${label}`)), badge);
    const panel = h('div', { id: panelId, role: 'tabpanel', 'aria-labelledby': tabId, tabindex: '0', hidden: true });
    tabList.append(control);
    return { key, control, badge, panel };
  });
  tabList.addEventListener('keydown', event => {
    const available = views.filter(({ control }) => !control.hidden);
    const index = available.findIndex(({ key }) => key === tab);
    const target = groupIndex(event, index, available.length, { rtl: getComputedStyle(tabList).direction === 'rtl' });
    if (target === null) return;
    const next = available[target];
    selectTab(next.key);
    next.control.focus();
  });

  function selectTab(key) {
    if (!data || tab === key) return;
    tab = key;
    paintTabs();
    paintBody();
  }

  function me() {
    return data?.tournament.entrants.find((e) => e.player === session.id) ?? null;
  }

  function paintHero() {
    const tn = data.tournament;
    const asset = assetById(data.asset);
    const c = tn.config;
    const level = tn.blind_level;
    const fill = c.max_entrants ? tn.entrants.length / c.max_entrants : 0;
    const pool = payouts.pool;
    const running = tn.phase === 'running';
    inviteNumber = account.value?.me?.invite_number;
    const signature = [data.name, data.asset, tn.phase, tn.entrants.length, tn.alive, level, tn.next_level_at,
      tn.inactivity_timeout_secs, tn.finished_inactive, tn.tables.length, String(pool), payouts.rows.length, inviteNumber];
    // Header row, then the three figures: the prize pool leads, then the field or the blinds, then the stacks.
    keyed(hero, JSON.stringify(signature), () => [
      h('div', { class: 'th-top' },
        backLink(),
        tokenMark(asset),
        h('div', { class: 'th-title' }, h('h1', { title: data.name }, data.name), h('div', { class: 'th-sub' }, phasePill(tn.phase), h('span', null, assetLabel(asset)))),
        inactivityTip(tn),
        inviteButton(href('tournament', data.id))),
      h('div', { class: 'th-stats' },
        stat(t('tournament.prizePool'), money(pool, asset, { mode: 'coin' }), tn.phase === 'registering' || tn.phase === 'cancelled' ? payouts.note : t('tournament.placesPaid', { count: payouts.rows.length }), null, 'stat-key'),
        running
          ? stat(t('tournament.blinds'), level ? `${fmtInt(level.small_blind)}/${fmtInt(level.big_blind)}` : '-', tn.next_level_at ? t('tournament.blindsRise', { span: fmtSpan(c.level_secs) }) : t('tournament.finalLevel'), tn.next_level_at ? h('span', { class: 'th-next', dataset: { at: String(tn.next_level_at) } }, icon('clock'), h('b')) : null)
          : stat(t('tournament.players'), `${fmtInt(tn.entrants.length)} / ${fmtInt(c.max_entrants)}`, tn.phase === 'registering' ? (c.min_entrants < c.max_entrants && !data.lobby ? t('tournament.startsAt', { count: c.min_entrants }) : t('tournament.startsFull')) : t('tournament.left', { count: tn.alive }), null, '',
            tn.phase === 'registering' ? h('div', { class: 'bar', role: 'progressbar', 'aria-label': t('tournament.registeredBar'), 'aria-valuemin': '0', 'aria-valuemax': String(c.max_entrants), 'aria-valuenow': String(tn.entrants.length), vars: { pct: `${Math.round(fill * 100)}%` } }) : null),
        running ? stat(t('tournament.playersLeft'), `${fmtInt(tn.alive)} / ${fmtInt(tn.entrants.length)}`, t('tournament.tables', { count: tn.tables.length })) : stat(t('tournament.stack'), fmtInt(c.starting_stack), t('tournament.stackInfo', { span: fmtSpan(c.level_secs) }))),
    ]);
    tickClock();
  }

  /** What happens when nobody acts, as an info tooltip beside the title (it was a sentence). */
  function inactivityTip(tn) {
    const text = tn.finished_inactive
      ? t('tournament.inactiveEnded')
      : tn.inactivity_timeout_secs && (tn.phase === 'registering' || tn.phase === 'running')
        ? t('tournament.inactiveRule', { span: fmtSpan(tn.inactivity_timeout_secs) })
        : null;
    return text ? infoTip({ text, label: t('tournament.inactiveLabel'), className: 'th-info' }) : null;
  }

  /** A figure: its label (with an info tip in place of a sentence) and its value; `bar` sits on its lower edge. */
  function stat(label, value, info, extra = null, className = '', bar = null) {
    return h('div', { class: `stat ${className}`.trim() }, h('small', null, label, extra, infoTip({ text: info, label: t('common.about', { topic: label }) })), h('span', { class: 'stat-value' }, h('strong', null, ltr(value))), bar);
  }

  function tickClock() {
    const el = hero.querySelector('.th-next');
    if (el?.dataset.at) el.lastElementChild.textContent = fmtClock((Number(el.dataset.at) - api.serverNow()) / 1000);
  }

  /** The one-row card under the hero: what the visitor can do now. */
  function ctaCard({ iconName, title, text = null, tone = null, info = null, below = null }, ...actions) {
    return h(
      'div',
      { class: `cta-card${tone ? ` ${tone}` : ''}` },
      icon(iconName),
      h('div', { class: 'cta-text' }, h('strong', null, title, info ? infoTip({ text: info, label: title }) : null), text ? h('small', null, text) : null),
      actions.length ? h('div', { class: 'cta-actions' }, actions) : null,
      below,
    );
  }

  function openJoin() {
    // The modal lives outside the live CTA, so a phase change cannot discard the key reveal.
    const modal = openModal({ icon: 'trophy', title: t('tournament.joinTitle'), className: 'join-modal',
      body: joinPanel({ intro: t('tournament.joinInfo'), onReady: () => {
        if (!modal.el.isConnected) return;
        modal.close();
        // The session update replaces the opener with the registration controls.
        cta.focus({ preventScroll: true });
      } }) });
  }

  /** Fill the card slot once per `key`; the deposit panel of the card it replaces goes with it. */
  const setCta = (key, build) => keyed(cta, key, () => {
    deposit?.destroy();
    deposit = null;
    shortText = null;
    return build();
  });

  function paintCta() {
    const tn = data.tournament;
    const entrant = me();
    const asset = assetById(data.asset);
    const owner = data.owner && data.owner === session.id;
    if (tn.phase === 'registering') {
      const cost = tn.config.entry_fee + tn.config.fee;
      // What it costs to play is said in words next to the button, not only on the button.
      const costLine = `${t('tournament.buyIn')}: ${money(cost, asset, { mode: 'coin', compact: true })}`;
      const feeInfo = tn.config.fee ? t('tournament.feeBreakdown', { entry: money(tn.config.entry_fee, asset, { mode: 'coin' }), fee: money(tn.config.fee, asset, { mode: 'coin' }) }) : t('tournament.buyInAll');
      if (!session.signedIn) {
        setCta('join', () => ctaCard({ iconName: 'seat', title: t('tournament.seatsOpen'), text: costLine, info: feeInfo },
              button({ label: t('tournament.joinTitle'), icon: 'user_plus', variant: 'primary', 'aria-haspopup': 'dialog', onclick: openJoin })));
        return;
      }
      const balance = account.balance(data.asset);
      const short = !entrant && balance < cost;
      const balanceLine = `${costLine} · ${t('tournament.balance', { amount: money(balance, asset, { mode: 'coin', compact: true }) })}`;
      if (short && isOnchain(asset)) {
        // The deposit address is on the page itself. It stays put while the balance moves; only the sentence changes.
        setCta('short', () => {
          deposit = depositPanel({ asset, required: cost });
          const card = ctaCard({ iconName: 'seat', title: t('tournament.seatsOpen'), text: balanceLine, tone: 'warn', below: deposit.el });
          shortText = card.querySelector('small');
          return card;
        });
        shortText.textContent = balanceLine;
        return;
      }
      const key = `reg:${Boolean(entrant)}:${balance}:${owner}:${tn.entrants.length}`;
      setCta(key, () => {
        if (entrant) {
          const leave = confirmButton({
            label: t('tournament.unregister'),
            confirmLabel: t('tournament.unregisterConfirm'),
            icon: 'close',
            variant: 'ghost',
            onConfirm: (b) =>
              busy(b, async () => {
                feed.offer(await api.post(`/v1/tournaments/${id}/unregister`));
                refreshAccount();
              }),
          });
          const start = owner && tn.entrants.length >= tn.config.min_entrants ? button({ label: t('tournament.startNow'), icon: 'bolt', variant: 'primary', collapse: false, onclick: (e) => busy(e.currentTarget, async () => feed.offer(await api.post(`/v1/tournaments/${id}/start`))) }) : null;
          return ctaCard({ iconName: 'check', title: t('tournament.youRegistered'), tone: 'ok', info: t('tournament.registeredInfo') }, leave, start);
        }
        const register = button({ label: t('tournament.register'), icon: 'trophy', variant: 'primary', collapse: false, disabled: short, detail: money(cost, asset, { mode: 'coin', compact: true }) });
        register.addEventListener('click', () =>
          busy(register, async () => {
            feed.offer(await api.post(`/v1/tournaments/${id}/register`));
            refreshAccount();
          }),
        );
        return ctaCard(
          { iconName: 'seat', title: t('tournament.seatsOpen'), text: balanceLine, tone: short ? 'warn' : null, info: short ? t('tournament.shortInfo', { cost: money(cost, asset, { mode: 'coin' }), balance: money(balance, asset, { mode: 'coin' }) }) : feeInfo },
          register,
        );
      });
      return;
    }
    if (tn.phase === 'running' && entrant && entrant.place === null && tn.your_table !== null) {
      setCta(`play:${tn.your_table}`, () => ctaCard({ iconName: 'seat', title: t('tournament.youAtTable', { table: tn.your_table + 1 }), text: t('tournament.stackIs', { amount: fmtInt(entrant.stack) }), tone: 'ok' }, button({ label: t('tournament.myTable'), icon: 'arrow_right', variant: 'primary', collapse: false, href: href('tournament', id, 'table', tn.your_table) })));
      return;
    }
    if (entrant?.place) {
      const standing = tn.standings.find((s) => s.player === session.id);
      const title = t(tn.finished_inactive && entrant.place === 1 ? 'tournament.sharedFirst' : 'tournament.finished', { place: entrant.place });
      setCta(`out:${title}:${standing?.prize}`, () => ctaCard({ iconName: 'trophy', title, text: standing?.prize ? t('tournament.prize', { amount: money(standing.prize, asset, { mode: 'coin', compact: true }) }) : t('tournament.luck') }));
      return;
    }
    // Someone watching: the same card, so the page does not change height when the tournament loads.
    if (tn.phase === 'running') {
      setCta('watch', () => ctaCard({ iconName: 'eye', title: t('phase.running'), text: t('tournament.left', { count: tn.alive }) },
        button({ label: t('lobby.watch'), icon: 'eye', variant: 'primary', collapse: false, onclick: () => selectTab('tables') })));
    } else if (tn.phase === 'cancelled') {
      setCta('cancelled', () => ctaCard({ iconName: 'close', title: t('phase.cancelled'), text: t('tournament.refunded') }));
    } else {
      setCta('finished', () => ctaCard({ iconName: 'trophy', title: t('phase.finished'), text: t('tournament.placesPaid', { count: payouts.rows.length }) }));
    }
  }

  function paintTabs() {
    const tn = data.tournament;
    const available = key => key === 'tables' ? tn.phase === 'running'
      : key === 'hands' ? tn.phase === 'running' || tn.phase === 'finished' : true;
    if (!available('tables') && tableBrowser) {
      tableBrowser.destroy();
      tableBrowser = null;
    }
    const active = root.ownerDocument.activeElement;
    const restoreFocus = !available(tab) && (tabsEl.contains(active) || body.contains(active));
    if (!available(tab)) tab = 'payouts';
    if (!tabsEl.contains(tabList)) {
      render(tabsEl, tabList);
      render(body, views.map(({ panel }) => panel));
    }
    for (const { key, control, panel, badge } of views) {
      const selected = key === tab;
      control.hidden = !available(key);
      control.setAttribute('aria-selected', String(selected));
      control.tabIndex = selected ? 0 : -1;
      panel.hidden = !selected;
      if (badge) {
        const count = fmtInt(key === 'players' ? tn.entrants.length : tn.tables.length);
        if (badge.textContent !== count) badge.textContent = count;
      }
      if (restoreFocus && selected) control.focus({ preventScroll: true });
    }
  }

  function paintBody() {
    const tn = data.tournament;
    const asset = assetById(data.asset);
    const c = tn.config;
    const { panel } = views.find(({ key }) => key === tab);
    if (tab === 'overview') {
      // A hand changes the feed revision but not the blind schedule.
      const current = tn.blind_level?.level ?? 0;
      const changed = keyed(panel, JSON.stringify([c.level_secs, c.starting_stack, c.blinds]), () => {
        const peak = c.blinds.reduce((max, [, big]) => Math.max(max, Number(big)), 1);
        return h('section', { class: 'tourney-sheet tourney-structure' },
          sheetHead('layers', t('tournament.levels'), h('span', { class: 'tourney-sheet-count' }, fmtInt(c.blinds.length))),
          h('div', { class: 'structure-facts' },
            h('span', null, icon('clock'), t('tournament.levelInfo', { span: fmtSpan(c.level_secs) })),
            h('span', null, t('tournament.stackIs', { amount: fmtInt(c.starting_stack) }))),
          levelPath(c.blinds.map(([sb, bb], i) =>
            h('li', { class: 'blind-step' },
              h('span', { class: 'tourney-rank' }, h('span', { class: 'sr-only' }, t('tournament.level'), ' '), fmtInt(i + 1)),
              h('strong', null, ltr(`${fmtInt(sb)} / ${fmtInt(bb)}`)),
              h('span', { class: 'blind-meter', 'aria-hidden': 'true', vars: { size: `${100 * Math.sqrt(bb / peak)}%` } }, h('span'))))));
      });
      if (changed || panel.dataset.level !== String(current)) {
        panel.dataset.level = String(current);
        panel.querySelectorAll('.blind-step').forEach((step, i) => {
          step.classList.toggle('past', i + 1 < current);
          if (i + 1 === current) step.setAttribute('aria-current', 'step');
          else step.removeAttribute('aria-current');
        });
      }
    } else if (tab === 'payouts') {
      const rows = payouts.rows;
      const pool = money(payouts.pool, asset, { mode: 'coin' });
      const key = rows.map(({ place, prize, player, share }) => [place, String(prize), player, data.names[player], share]);
      keyed(panel, JSON.stringify([tn.phase, pool, payouts.note, key]), () => h('section', { class: 'tourney-sheet tourney-payouts' },
        sheetHead('trophy', t('tournament.payouts'), h('span', { class: 'tourney-sheet-count' }, t('tournament.placesPaid', { count: rows.length }))),
        rows.length ? [
          h('div', { class: 'payout-summary' },
            h('div', null, h('h3', null, t('tournament.prizePool')), h('p', null, payouts.note)),
            h('strong', null, ltr(pool))),
          h('ol', { class: 'payouts', role: 'list', 'aria-label': t('tournament.payouts') },
            rows.map(({ place, prize, player, share }) => h('li', { class: `payout place-${place}` },
              h('span', { class: 'tourney-rank' }, ltr(`#${fmtInt(place)}`)),
              h('div', { class: 'po-details' },
                player ? h('a', { href: href('player', player) }, h('bdi', null, data.names[player] ?? t('common.player'))) : null,
                share != null ? h('span', { class: 'po-share' }, h('span', null, fmtPercent(share)),
                  h('span', { class: 'po-meter', 'aria-hidden': 'true', vars: { size: `${share * 100}%` } })) : null),
              h('strong', null, ltr(money(prize, asset, { mode: 'coin' })))))),
        ] : emptyState({ iconName: 'trophy', title: t('tournament.noPayouts'), text: tn.phase === 'cancelled' ? payouts.note : t('tournament.zeroPool') })));
    } else if (tab === 'players') {
      paintPlayers(panel, tn);
    } else if (tab === 'hands') {
      // Kept across updates: a push must not reload the list the visitor is reading.
      hands ??= handList({ tournament: id, empty: t('tournament.noHands') });
      if (!panel.contains(hands.el)) render(panel, hands.el);
    } else {
      tableBrowser ??= spectatorBrowser('tournaments', { scope: id });
      if (!panel.contains(tableBrowser.el)) render(panel, tableBrowser.el);
    }
  }

  // Only localize and build DOM for rows inside the virtual window.
  function playerRow(row, index) {
    const name = playerField.names[row.player] ?? t('common.player');
    const status = row.place
      ? (row.prize ? t('tournament.won', { amount: money(row.prize, playerField.asset, { mode: 'coin' }) }) : t('tournament.eliminated'))
      : row.table != null ? t('tournament.tableNumber', { table: row.table + 1 }) : t('tournament.registered');
    return h('div', { class: `player-row${row.player === playerField.viewer ? ' me' : ''}${row.place ? ' out' : ''}` },
      h('span', { class: 'tourney-rank' }, ltr(row.place ? `#${fmtInt(row.place)}` : fmtInt(index + 1))),
      avatar(name, row.player),
      h('a', { class: 'pr-name', href: href('player', row.player), dataset: { player: row.player } },
        h('strong', null, h('bdi', null, name)), h('small', null, status)),
      row.place ? null : h('span', { class: 'pr-stack' }, h('span', { class: 'sr-only' }, t('tournament.stack'), ' '), ltr(fmtInt(row.stack))));
  }

  function paintPlayers(panel, tn) {
    if (!playersList) {
      playersList = new VirtualList({
        rowHeight: 56,
        className: 'players-list',
        label: t('tournament.players'),
        page: true,
        renderRow: playerRow,
      });
      render(panel, h('section', { class: 'tourney-sheet tourney-players' },
        sheetHead('users', t('tournament.players'), h('span', { class: 'tourney-sheet-count' }, h('bdi', { dir: 'ltr', 'data-field-count': '' }))),
        h('div', { class: 'player-columns', 'aria-hidden': 'true' }, h('span', null, t('tournament.players')), h('span', null, t('tournament.stack'))),
        playersList.el, emptyState({ iconName: 'users', title: t('tournament.nobody') })));
    }
    const count = panel.querySelector('[data-field-count]');
    const field = `${fmtInt(tn.entrants.length)} / ${fmtInt(tn.config.max_entrants)}`;
    if (count.textContent !== field) count.textContent = field;
    if (sameField(playerField, tn, data.names)) return;
    playerField = { entrants: tn.entrants, standings: tn.standings, names: data.names, viewer: session.id, asset: assetById(data.asset) };
    const alive = tn.entrants.filter(e => e.place === null).sort((a, b) => b.stack - a.stack);
    const rows = alive.concat(tn.standings);
    playersList.el.hidden = !rows.length;
    panel.querySelector('.player-columns').hidden = !rows.length;
    panel.querySelector('.empty').hidden = !!rows.length;
    const focused = root.ownerDocument.activeElement;
    const player = playersList.el.contains(focused) ? focused.dataset.player : null;
    playersList.setItems(rows);
    if (player) {
      const link = [...playersList.el.querySelectorAll('[data-player]')].find(el => el.dataset.player === player);
      (link ?? panel).focus({ preventScroll: true });
    }
  }

  const releases = [
    warmTableSounds(),
    feed.use((value) => {
      if (!value) {
        data = null;
        render(page, emptyState({ iconName: 'trophy', title: t('tournament.closed'), action: button({ label: t('tournament.all'), icon: 'back', variant: 'primary', collapse: false, href: '/tournaments' }) }));
        return;
      }
      // Back from a "closed" message (a 404 that passed): put the page back together.
      if (!page.contains(body)) render(page, hero, cta, tabsEl, body);
      if (!document.hidden) for (const cue of tournamentSoundCues(data?.tournament, value.tournament, session.id)) tableSound(cue);
      data = value;
      payouts = payoutPlan(data);
      const tn = data.tournament;
      const entrant = me();
      // Take a registered player to the table the moment the game starts.
      if (wasRunning === false && tn.phase === 'running' && entrant && entrant.place === null && tn.your_table !== null) {
        go(href('tournament', id, 'table', tn.your_table));
        return;
      }
      wasRunning = tn.phase === 'running';
      paintHero();
      setMeta({ title: data.name, description: t(hasMessage(`tournament.description.${tn.phase}`) ? `tournament.description.${tn.phase}` : 'tournament.description.running', { name: data.name, entrants: tn.entrants.length, max: tn.config.max_entrants }), path: `/tournament/${encodeURIComponent(id)}` });
      paintCta();
      paintTabs();
      paintBody();
    }),
    account.changed.on(value => {
      if (!data) {
        // What the account holds decides which card the placeholder keeps room for.
        if (page.contains(body)) render(cta, tournamentSkeleton().action);
        return;
      }
      if (inviteNumber !== value?.me?.invite_number) paintHero();
      paintCta();
    }),
    sessionChanged.on(() => {
      if (!data) return;
      paintCta();
      if (tab === 'players') paintBody();
    }),
    everySecond(tickClock),
  ];
  if (!data && page.contains(body)) {
    const loading = tournamentSkeleton();
    render(hero, loading.header);
    render(cta, loading.action);
    render(tabsEl, loading.tabs);
    render(body, loading.payouts);
  }

  return {
    destroy() {
      tableBrowser?.destroy();
      hands?.destroy();
      deposit?.destroy();
      playersList?.destroy();
      for (const release of releases) release();
    },
  };
}
