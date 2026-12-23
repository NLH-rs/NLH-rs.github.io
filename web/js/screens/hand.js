// The hand replay: a felt that plays a finished hand back one event at a time
// (the deal, each blind and action, the runout, each street, the result) with play/pause,
// stepping, a scrubber, speeds and the keyboard, and a log beside it.
//
// The felt is the table's own (ui/stage.js, ui/seat.js), so a replay looks
// like the table did. Hole cards appear only as the server returned them:
// your own, those tabled at showdown or an all-in runout, and everyone's once
// the hand is public.

import * as api from '../core/api.js';
import { h, render, vars } from '../core/dom.js';
import { fmtInt, fmtRelative, fmtWhen, money } from '../core/format.js';
import { setMeta } from '../core/meta.js';
import { notesChanged } from '../core/players.js';
import { activeAccent, prefs, prefsChanged, previewAppearance, setPref } from '../core/prefs.js';
import { invitationLink, REFERRAL } from '../core/invitations.js';
import { hasNavigated, href, linkHref, shareRoute } from '../core/router.js';
import { API_ORIGIN } from '../core/server.js';
import { session } from '../core/session.js';
import { account, assetById } from '../core/store.js';
import { card, cardSlot, cardText } from '../poker/cards.js';
import { seatOrder } from '../poker/geometry.js';
import { boardMark, buildResult, describePhase, handFull, holeMark, runSequence, schedule as pace, stateAt } from '../poker/showdown.js';
import { direction, listFormat, locale, t } from '../core/i18n.js';
import { buildReplay, holeCards, replayFlips } from '../poker/replay.js';
import { replayResultCues, replaySoundCues } from '../poker/replay-sounds.js';
import { copyButton, emptyState, errorText, fail, resetCopy, sk, stageSkeleton, toggle as toggleSwitch } from '../ui/components.js';
import { iconButton } from '../ui/button.js';
import { tableSound, warmTableSounds } from '../ui/feedback.js';
import { icon } from '../ui/icons.js';
import { reduced } from '../ui/motion.js';
import { playerPanel } from '../ui/playerpanel.js';
import { playerSeat, seatStackUnit } from '../ui/seat.js';
import { openShare, shareExports } from '../ui/share.js';
import { betChips, chipStack, createStage, dealerButton, payoutChips } from '../ui/stage.js';

const SPEEDS = [1, 2, 4];
const SHARE_LAYOUTS = [
  ['landscape', 'replay.shareLandscape'],
  ['portrait', 'replay.sharePortrait'],
];
// What a recorded action leaves on the seat: a tag kind (its text is `table.tag.<kind>`).
const TAGS = { small_blind: 'sb', big_blind: 'bb', ante: 'ante', fold: 'fold', check: 'check', call: 'call', bet: 'bet', raise: 'raise', all_in: 'allin' };
const streetName = (street) => t(`replay.street.${street}`);
/** How long a step stays on screen at 1x, in ms. */
const DWELL = { deal: 1500, action: 1300, runout: 1400, street: 1400 };

function nameControl(control, label) {
  control.setAttribute('aria-label', label);
  control.dataset.tip = label;
}

function replayKey(className, symbol, label, onclick, shortcut) {
  const key = h('button', { type: 'button', class: className, onclick }, symbol ? icon(symbol) : null);
  nameControl(key, label);
  if (shortcut) key.setAttribute('aria-keyshortcuts', shortcut);
  return key;
}

/** The hand's result for the showdown: its pots (main first), and the hands that showed. */
function showdownOf(hand) {
  const shown = new Map();
  for (const s of hand.seats) if (s.hand) shown.set(s.seat, { hand: s.hand, best: s.best ?? null });
  return buildResult({ showdown: hand.seats.some((s) => s.shown), shown, pots: hand.pots ?? [] });
}

export function mountHand(root, route) {
  const wide = window.matchMedia('(min-width: 1000px) and (min-height: 560px)');
  const restoreAppearance = previewAppearance(route.params);
  const forward = direction() === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
  const backward = direction() === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
  let hand = null;
  let replay = null;
  let index = 0;
  let shownIndex = -1;
  let shownBoard = 0;
  let playing = false;
  let dealStarted = false;
  let speed = 1;
  let timer = 0;
  let revealTimer = 0;
  let request = 0;
  let shareDialog = null;
  let shareInvitation = true;
  let shareLayout = route.params.get('layout') === 'portrait' ? 'portrait' : 'landscape';
  let logOpen = null; // Follow the viewport until the viewer explicitly opens or closes the log.
  let side = 'log'; // 'log' | the player id shown in the pane
  let playerView = null;
  let result = null; // the showdown from the hand's pots (poker/showdown.js)
  let showdown = null; // its sequence on the result step: { index, phase, stop }
  const stopWarmingSounds = warmTableSounds();

  const backLink = h('a', { class: 'icon-btn rbar-back', 'aria-label': t('replay.back') }, icon('back'));
  const title = h('div', { class: 'tbar-title rbar-title' }, sk('line'));
  const soundButton = replayKey('icon-btn rbar-sound', null, t('table.sound'), () => setPref('sound', !prefs.sound));
  const shareButton = replayKey('icon-btn', 'share', t('replay.share'), share);
  shareButton.disabled = true;
  shareButton.setAttribute('aria-haspopup', 'dialog');
  const bar = h('header', { class: 'tbar rbar' }, backLink, title, soundButton, shareButton);
  const stageView = createStage({ scene: () => buildScene(), label: t('replay.label') });
  const caption = h('p', { class: 'rcaption', role: 'status', 'aria-live': 'polite' });
  // Who showed what and who won which pot, in whole sentences, as the result step plays.
  const resultNote = h('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const reveal = h('p', { class: 'rreveal', hidden: true });
  const main = h('div', { class: 'rstage-col' }, stageView.el, resultNote);
  const side_ = h('aside', { class: 'rside', id: 'replay-log', 'aria-label': t('replay.log') });
  const body = h('div', { class: 'rmain' }, main, side_);
  const scrub = h('input', { type: 'range', class: 'rscrub ac-range', min: '0', max: '0', step: '1', value: '0', 'aria-label': t('replay.scrub'),
    oninput: () => { if (replay) { stop(); seek(Number(scrub.value)); } } });
  const count = h('span', { class: 'rcount' });
  const play = replayKey('rplay', 'play', t('replay.play'), toggle, 'Space');
  const speedButton = replayKey('rspeed', null, t('replay.speed', { speed }), cycleSpeed);
  speedButton.textContent = `${speed}x`;
  const logToggle = replayKey('rbtn rlog-toggle', 'list', t('replay.showLog'), () => paneOpen() ? closePane() : showLog());
  logToggle.setAttribute('aria-controls', side_.id);
  logToggle.setAttribute('aria-expanded', 'false');
  const controls = h(
    'footer',
    { class: 'rcontrols', 'aria-label': t('replay.controls') },
    h('div', { class: 'rnotes' }, caption, reveal),
    h('div', { class: 'rscrub-row' }, scrub, count),
    h(
      'div',
      { class: 'rbuttons' },
      logToggle,
      replayKey('rbtn rfirst', 'first', t('replay.first'), () => seek(0), 'Home'),
      replayKey('rbtn', 'back', t('replay.previous'), () => seek(index - 1), backward),
      play,
      replayKey('rbtn', 'chevron', t('replay.next'), stepForward, forward),
      replayKey('rbtn rlast', 'last', t('replay.last'), () => seek(Infinity), 'End'),
      speedButton,
    ),
  );
  controls.inert = true;
  const screen = h('div', { class: 'replay-screen' }, bar, body, controls);
  paintSound();
  render(root, screen);
  render(stageView.center, stageSkeleton(t('replay.opening')));
  screen.classList.add('loading');
  render(title, sk('line'), sk('line'));
  render(caption, sk('line'));
  const rows = ['w-60', 'w-40', 'w-70', 'w-50', 'w-60', 'w-40'].map((width) =>
    h('div', { class: 'sk-row' }, sk('line', 'rlog-n'), sk('line', width)));
  render(side_, h('div', { class: 'pane-bar' }, sk('line', 'w-40')),
    h('div', { class: 'rlog-box' }, h('div', { class: 'rlog-street' }, sk('line', 'w-30')), rows));

  // ----- words -----

  const asset = () => assetById(hand?.asset);
  const fmt = (chips) => money(chips, asset(), { mode: prefs.amounts, bigBlind: hand?.big_blind ?? 0 });
  const fmtShort = (chips) => money(chips, asset(), { mode: prefs.amounts, bigBlind: hand?.big_blind ?? 0, compact: true });
  const replayName = (seat) => seat?.agent_alias || seat?.name || t('common.player');
  const nameOf = (seat) => replayName(replay.seats.find((s) => s.seat === seat));
  const me = () => session.id;

  /** Who won what at the result, one line per pot winner (and uncalled chips back), from the server's pots. */
  function resultLines(frame) {
    const lines = [];
    result.steps.forEach((step, i) => {
      for (const w of step.winners) {
        lines.push({ seat: w.seat, text: t(result.steps.length > 1 && result.showdown ? (i === 0 ? 'replay.winsMain' : 'replay.winsSide') : 'replay.wins', { name: nameOf(w.seat), amount: fmt(w.amount), pot: i }), made: handFull(w.hand, w.best) });
      }
    });
    const given = Object.entries(frame.result.returns).map(([seat, amount]) => ({ seat: Number(seat), text: t('replay.returned', { amount: fmt(amount), name: nameOf(Number(seat)) }), made: '' }));
    return [...lines, ...given];
  }

  function describeFrame(frame) {
    if (frame.kind === 'deal') return t('replay.deal', { blinds: `${fmt(hand.small_blind)}/${fmt(hand.big_blind)}` });
    if (frame.kind === 'runout') return t('table.tag.allin');
    if (frame.kind === 'street') return t('replay.streetCards', { street: streetName(frame.street), cards: frame.board.slice(-(frame.street === 'flop' ? 3 : 1)).map(cardText).join(' ') });
    if (frame.kind === 'result') return t('replay.complete', { pot: fmt(hand.pot) });
    const a = frame.action;
    const who = nameOf(a.seat);
    switch (a.type) {
      case 'small_blind':
        return t('replay.action.small_blind', { name: who, amount: fmt(a.amount) });
      case 'big_blind':
        return t('replay.action.big_blind', { name: who, amount: fmt(a.amount) });
      case 'ante':
        return t('replay.action.ante', { name: who, amount: fmt(a.amount) });
      case 'fold':
        return t('replay.action.fold', { name: who });
      case 'check':
        return t('replay.action.check', { name: who });
      case 'call':
        return t('replay.action.call', { name: who, amount: fmt(a.amount) });
      case 'bet':
        return t('replay.action.bet', { name: who, amount: fmt(a.to) });
      case 'raise':
        return t('replay.action.raise', { name: who, amount: fmt(a.to) });
      default:
        return t('replay.action.all_in', { name: who, amount: fmt(a.to) });
    }
  }

  // ----- the felt -----

  const markClass = (mark) => (mark ? ` is-${mark}` : '');

  /** The result step plays the showdown (poker/showdown.js) from its start, whenever it is reached. */
  function syncShowdown(frame, audibleFrom) {
    if (showdown?.index === frame.index) return;
    showdown?.stop();
    showdown = null;
    resultNote.textContent = '';
    if (frame.kind !== 'result' || !result?.steps.length) return;
    const run = { index: frame.index, phase: 0, ready: false, stop: () => {} };
    showdown = run;
    const say = (phase) => {
      resultNote.textContent = describePhase(result, phase, {
        who: (seat) => ({ name: nameOf(seat), you: replay.seats.find((x) => x.seat === seat)?.player === me() }),
        best: (seat) => hand.seats.find((x) => x.seat === seat)?.best,
        amount: (chips) => money(chips, asset(), { mode: prefs.amounts === 'bb' ? 'chips' : prefs.amounts }),
      });
    };
    run.stop = runSequence(pace(result), 0, (phase) => {
      run.phase = phase;
      if (audibleFrom && !document.hidden) {
        playCues(replayResultCues(hand, audibleFrom, frame, result, phase, me()));
      }
      if (!run.ready) return;
      stageView.paint();
      say(phase);
    });
    run.ready = true;
    say(run.phase);
  }

  function buildScene() {
    if (!replay) return null;
    const frame = replay.frames[index];
    const viewer = me();
    const { order, hero } = seatOrder(replay.seats, (seat) => seat.player === viewer);
    const finished = frame.kind === 'result' ? frame.result : null;
    const state = finished && result ? stateAt(result, showdown?.index === frame.index ? showdown.phase : result.steps.length) : null;
    // Only cards dealt after the last painted frame animate in.
    const board = Array.from({ length: 5 }, (_, i) => (frame.board[i] === undefined ? cardSlot() : card(frame.board[i], `${i >= shownBoard ? 'board-card' : 'board-card still'}${markClass(state && boardMark(state, frame.board[i]))}`)));
    return {
      count: order.length,
      hero,
      board,
      pot: (state ? state.remaining : frame.pot) ? h('span', { class: 'pot' }, chipStack(state ? state.remaining : frame.pot), h('small', null, t('table.pot')), fmtShort(state ? state.remaining : frame.pot)) : null,
      seat: (k, spot) => {
        const entry = order[k];
        const st = frame.seats[entry.seat];
        const { hero } = spot;
        const cards = holeCards(hand, entry, frame, viewer);
        const faceUp = Boolean(cards && cards[0] !== null);
        // Older hand records do not include a controller. Never infer it
        // from a player's name, or from how that account plays today.
        const agent = Boolean(entry.agent ?? entry.agent_only);
        const shown = state?.seats.get(entry.seat) ?? null;
        let tag = TAGS[st.last] ?? null;
        if (st.allIn && !st.folded) tag = 'allin';
        if (finished) tag = st.folded ? 'fold' : null;
        return playerSeat({
          spot,
          id: entry.player,
          name: replayName(entry),
          stack: fmtShort(st.stack),
          stackTitle: t('amount.chips', { count: st.stack }),
          stackUnit: seatStackUnit(prefs.amounts, asset(), hand.big_blind),
          label: listFormat({ style: 'narrow', type: 'unit' }).format([hero ? t('table.seat.you', { name: replayName(entry) }) : replayName(entry), t('amount.chips', { count: st.stack }), tag ? t(`table.tag.${tag}`) : null].filter(Boolean)),
          acting: frame.actor === entry.seat && frame.kind === 'action' && !st.folded,
          folded: st.folded,
          winner: shown?.kind === 'now' ? 'now' : shown?.kind === 'won',
          marks: (cards ?? []).map((c) => (state && c !== null ? holeMark(state, entry.seat, c) : '')),
          showdown: faceUp && !hero,
          cards,
          tag,
          agent,
          onOpen: () => openPlayer(entry.player, entry.name, agent),
        });
      },
      chips: (k, spot) => {
        const entry = order[k];
        const st = frame.seats[entry.seat];
        return [
          st.bet > 0 ? betChips(spot, fmtShort(st.bet), st.bet) : payoutChips(spot, state?.seats.get(entry.seat), fmtShort),
          hand.button === entry.seat ? dealerButton(spot) : null,
        ];
      },
    };
  }

  // ----- the log -----

  const logList = h('ol', { class: 'rlog' });

  function paintLog() {
    const items = [];
    let street = null;
    for (const frame of replay.frames) {
      if (frame.kind !== 'result' && frame.street !== street) {
        street = frame.street;
        items.push(h('li', { class: 'rlog-street', 'aria-hidden': 'true' }, streetName(street)));
      }
      let content;
      if (frame.kind === 'result') {
        items.push(h('li', { class: 'rlog-street', 'aria-hidden': 'true' }, t('replay.result')));
        content = resultLines(frame).map((l) => h('span', { class: 'rlog-win' }, l.text, l.made ? h('em', null, l.made) : null));
      } else content = describeFrame(frame);
      items.push(
        h(
          'li',
          { class: `rlog-item kind-${frame.kind}`, dataset: { step: String(frame.index) } },
          h('button', { type: 'button', onclick: () => seek(frame.index) }, h('span', { class: 'rlog-n' }, String(frame.index + 1)), h('span', { class: 'rlog-text' }, content)),
        ),
      );
    }
    render(logList, items);
    markLog();
  }

  function markLog() {
    for (const li of logList.querySelectorAll('.rlog-item')) {
      const current = Number(li.dataset.step) === index;
      li.classList.toggle('current', current);
      li.classList.toggle('done', Number(li.dataset.step) < index);
      if (current) li.firstChild.setAttribute('aria-current', 'step');
      else li.firstChild.removeAttribute('aria-current');
      if (current) {
        const box = side_.querySelector('.rlog-box');
        if (box && side === 'log') box.scrollTop = Math.max(0, li.offsetTop - box.clientHeight / 2 + li.offsetHeight / 2);
      }
    }
  }

  const paneOpen = () => Boolean(playerView || (logOpen ?? wide.matches));

  function paintPane() {
    const open = paneOpen();
    side_.classList.toggle('open', open);
    logToggle.setAttribute('aria-expanded', String(open));
    nameControl(logToggle, open ? t(side === 'log' ? 'replay.hideLog' : 'replay.close') : t('replay.showLog'));
    logToggle.classList.toggle('active', open);
    if (!replay) return;
    if (!open) return render(side_);
    if (side === 'log') {
      render(side_, h('div', { class: 'pane-bar' }, h('strong', null, t('replay.log')), h('span', { class: 'muted small' }, t('replay.steps', { count: replay.frames.length })), h('button', { type: 'button', class: 'icon-btn log-close', 'aria-label': t('replay.closeLog'), onclick: closePane }, icon('close'))), h('div', { class: 'rlog-box' }, logList));
      markLog();
    }
  }

  function openPlayer(id, name, agent) {
    if (side === id) return closePane();
    playerView?.destroy();
    playerView = playerPanel({ id, name, agent });
    side = id;
    render(
      side_,
      h('div', { class: 'pane-bar' }, h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onclick: showLog }, icon('back'), t('replay.logShort')), h('strong', null, name), h('button', { type: 'button', class: 'icon-btn pane-close', 'aria-label': t('replay.close'), onclick: closePane }, icon('close'))),
      h('div', { class: 'pane-body' }, playerView.el),
    );
    paintPane();
  }

  function setLogOpen(open) {
    const restoreFocus = side_.contains(document.activeElement);
    playerView?.destroy();
    playerView = null;
    side = 'log';
    logOpen = open;
    paintPane();
    if (restoreFocus) (open ? side_.querySelector('.log-close') : logToggle).focus({ preventScroll: true });
  }
  const showLog = () => setLogOpen(true);
  const closePane = () => setLogOpen(false);

  // ----- stepping -----

  function paintStep(audibleFrom = null) {
    const frame = replay.frames[index];
    syncShowdown(frame, audibleFrom);
    stageView.paint();
    shownBoard = frame.board.length;
    shownIndex = index;
    caption.textContent = describeFrame(frame);
    caption.title = caption.textContent;
    count.textContent = t('replay.count', { step: index + 1, total: replay.frames.length });
    scrub.value = String(index);
    scrub.setAttribute('aria-valuetext', t('replay.stepOf', { step: index + 1, total: replay.frames.length, text: caption.textContent }));
    vars(scrub, { pct: `${replay.frames.length > 1 ? (index / (replay.frames.length - 1)) * 100 : 100}%` });
    markLog();
    paintPlay();
  }

  function paintPlay() {
    const atEnd = index >= replay.frames.length - 1;
    play.replaceChildren(icon(playing ? 'pause' : 'play'));
    nameControl(play, playing ? t('replay.pause') : atEnd ? t('replay.playAgain') : t('replay.play'));
    screen.classList.toggle('playing', playing);
  }

  function paintSound() {
    soundButton.setAttribute('aria-pressed', String(prefs.sound));
    soundButton.replaceChildren(icon(prefs.sound ? 'sound' : 'mute'));
  }

  function playCues(cues) {
    if (!document.hidden) for (const cue of cues) tableSound(cue);
  }

  function stepForward() {
    seek(index + 1, true);
  }

  function seek(to, sound = false) {
    if (!replay) return;
    const next = Math.max(0, Math.min(replay.frames.length - 1, to));
    if (next === shownIndex) return;
    const before = sound && !document.hidden ? replay.frames[shownIndex] : null;
    // Jumping around is not a playback of the cards that were dealt before.
    if (next !== shownIndex + 1) shownBoard = Math.min(shownBoard, replay.frames[next].board.length);
    index = next;
    if (index === 0) dealStarted = false;
    if (index >= replay.frames.length - 1) stop();
    paintStep(before);
    if (before) playCues(replaySoundCues(hand, before, replay.frames[index], me()));
    if (playing) schedule();
  }

  function schedule() {
    clearTimeout(timer);
    const frame = replay.frames[index];
    let dwell = DWELL[frame.kind] / speed;
    if (frame.kind === 'runout' && !reduced()) {
      const flips = replayFlips(hand, replay.frames[index - 1], frame, me());
      // The stage staggers each hand by 160 ms, with a 110 ms gap
      // between its cards and a 340 ms flip. Finish even at 4x.
      if (flips) dwell = Math.max(dwell, (flips - 1) * 160 + 450);
    }
    timer = setTimeout(stepForward, dwell);
  }

  function stop() {
    playing = false;
    clearTimeout(timer);
    paintPlay();
  }

  function toggle() {
    if (!replay) return;
    if (playing) return stop();
    if (index >= replay.frames.length - 1) {
      shownBoard = 0;
      index = 0;
      dealStarted = false;
      paintStep();
    }
    if (index === 0 && !dealStarted) {
      dealStarted = true;
      playCues(replaySoundCues(hand, null, replay.frames[0], me()));
    }
    playing = true;
    paintPlay();
    schedule();
  }

  function cycleSpeed() {
    speed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length];
    speedButton.textContent = `${speed}x`;
    nameControl(speedButton, t('replay.speed', { speed }));
    if (playing) schedule();
  }

  function onKey(event) {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || !replay || shareDialog) return;
    const target = event.target;
    if (target.closest?.('dialog')) return;
    const typing = target.closest?.('input:not([type="range"]), textarea, [contenteditable]');
    if (typing) return;
    if (event.key === 'Escape' && paneOpen()) {
      event.preventDefault();
      closePane();
      return;
    }
    const onControl = target.closest?.('button, a');
    const onRange = target === scrub;
    if (event.key === ' ' && !onControl) {
      event.preventDefault();
      toggle();
    } else if (event.key === forward && !onRange) {
      event.preventDefault();
      stepForward();
    } else if (event.key === backward && !onRange) {
      event.preventDefault();
      seek(index - 1);
    } else if (event.key === 'Home' && !onRange) {
      event.preventDefault();
      seek(0);
    } else if (event.key === 'End' && !onRange) {
      event.preventDefault();
      seek(Infinity);
    }
  }

  // ----- data -----

  function paintReveal() {
    clearTimeout(revealTimer);
    const note = hand.reveal === 'all' ? t('replay.allRevealed') : revealNote();
    reveal.hidden = !note;
    if (reveal.textContent !== note) reveal.textContent = note;
    const remaining = hand.reveal_at - api.serverNow();
    if (hand.reveal === 'all' || !(remaining > 0)) return;
    // Update the relative label at its displayed precision. Allow one second
    // for the Date header's granularity before fetching newly public cards.
    const interval = remaining >= 120_000 ? 60_000 : 1000;
    revealTimer = remaining > interval
      ? setTimeout(paintReveal, interval)
      : setTimeout(() => { paintReveal(); load(); }, remaining + 1000);
  }

  function revealNote() {
    if (hand.reveal_at === null || hand.reveal_at === undefined) return t('replay.hidden');
    if (hand.reveal_at <= api.serverNow()) return t('replay.public');
    return t('replay.revealedIn', { when: fmtRelative(hand.reveal_at, api.serverNow()) });
  }

  function paintHeader() {
    const stakes = `${fmt(hand.small_blind)}/${fmt(hand.big_blind)}`;
    const where = hand.tournament ? t('replay.tourneyTable', { number: hand.table_number + 1 }) : t('replay.stakes', { stakes });
    render(title, h('strong', null, t('hands.number', { number: fmtInt(hand.hand_number) })), h('span', null, t('replay.where', { where, when: fmtWhen(hand.ended_at) })));
    const to = hand.tournament ? href('tournament', hand.tournament) : href('table', hand.table);
    backLink.setAttribute('href', linkHref(to));
    nameControl(backLink, hasNavigated() ? t('replay.back') : hand.tournament ? t('table.backToTournament') : t('replay.backToTable'));
  }

  backLink.addEventListener('click', (event) => {
    if (!hasNavigated() || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    history.back();
  });

  function share() {
    if (!replay || shareDialog) return;
    stop();
    const path = href('hand', route.id);
    const invitation = account.value?.me?.invite_number;
    function query() {
      const query = visualQuery(index);
      if (invitation && shareInvitation) query.set(REFERRAL, invitation);
      return query;
    }
    function links() {
      return {
        layout: shareLayout,
        url: shareRoute(`${path}?${query()}`),
        // The room renders exports as a public viewer, never from the signed-in hand data.
        exports: shareExports(path, query(), ['png', 'svg', 'json']),
      };
    }
    // The room does not render video: its command line does, from this same address.
    function videoCommand() {
      const url = new URL(path, API_ORIGIN);
      url.search = query();
      url.searchParams.set('lang', locale());
      return `npx pokeroom hand "${url}" -o hand-${hand.hand_number}.mp4`;
    }
    const video = API_ORIGIN ? copyButton(videoCommand, t('replay.videoCommand'), { variant: 'secondary', size: 'sm', collapse: false }) : null;
    function changed() {
      shareDialog.updateLinks(links());
      if (video) resetCopy(video);
    }
    const last = replay.frames.length - 1;
    const previous = iconButton({ icon: 'back', label: t('replay.previous'), variant: 'secondary', 'aria-keyshortcuts': backward, onclick: () => step(index - 1) });
    const next = iconButton({ icon: 'chevron', label: t('replay.next'), variant: 'secondary', 'aria-keyshortcuts': forward, onclick: () => step(index + 1) });
    const place = h('b', { class: 'share-step-count' });
    const event = h('span', { class: 'share-step-event' });
    const pager = h('div', { class: 'share-steps', role: 'group', 'aria-label': t('replay.scrub') },
      previous, h('p', { role: 'status' }, place, event), next);
    function paintPager() {
      place.textContent = t('replay.count', { step: index + 1, total: last + 1 });
      event.textContent = event.title = describeFrame(replay.frames[index]);
      // Not `disabled`: at either end the button keeps the keyboard focus.
      previous.setAttribute('aria-disabled', String(index === 0));
      next.setAttribute('aria-disabled', String(index === last));
    }
    // The replay behind the dialog moves too, so closing it stays on the step that was shared.
    function step(to) {
      if (to < 0 || to > last) return;
      seek(to);
      paintPager();
      shareDialog.update({ subtitle: shareSubtitle() });
      changed();
    }
    const shareSubtitle = () => t('replay.sharePublic', { step: fmtInt(index + 1) });
    paintPager();
    const layouts = h('fieldset', { class: 'replay-share-layout' },
      h('legend', { class: 'sr-only' }, t('replay.shareLayout')),
      SHARE_LAYOUTS.map(([layout, label]) => h('label', null,
        h('input', { type: 'radio', name: 'replay-share-layout', value: layout, checked: layout === shareLayout,
          onchange: (event) => {
            if (!event.currentTarget.checked) return;
            shareLayout = layout;
            changed();
            paintMeta();
          } }),
        h('span', { class: 'share-shape', 'data-layout': layout, 'aria-hidden': 'true' }),
        t(label))));
    shareDialog = openShare({
      title: t('replay.share'), subtitle: shareSubtitle(),
      options: [pager, layouts, invitation ? toggleSwitch({
        label: t('replay.shareInvitation', { link: `\u2066${new URL(invitationLink('/', invitation)).host}?${invitation}\u2069` }),
        hint: t('replay.shareInvitationHint'), checked: shareInvitation,
        onChange: (on) => { shareInvitation = on; changed(); },
      }) : null],
      actions: video, ...links(),
      opener: shareButton, onClose: () => { shareDialog = null; },
    });
    shareDialog.el.addEventListener('keydown', (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      // The arrows already move the layout choice and the link's caret.
      if (event.target.closest('input:not([type="checkbox"])')) return;
      if (event.key !== forward && event.key !== backward) return;
      event.preventDefault();
      step(index + (event.key === forward ? 1 : -1));
    });
  }

  function winnersSummary() {
    const winners = listFormat().format((hand.winners ?? []).map((w) => t('replay.won', { name: w.name, amount: fmt(w.amount) })));
    return winners ? t('replay.sentence', { text: winners }) : '';
  }

  function visualQuery(step) {
    const { theme, felt, deck } = document.documentElement.dataset;
    const query = new URLSearchParams({ step, theme, felt, deck, layout: shareLayout });
    const accent = activeAccent();
    if (accent) query.set('accent', accent);
    return query;
  }

  function linkedStep() {
    const wanted = Number(route.params.get('step'));
    return Number.isInteger(wanted) && wanted > 0 ? Math.min(wanted, replay.frames.length - 1) : 0;
  }

  function paintMeta() {
    const path = route.canonical;
    const [image] = shareExports(path, visualQuery(linkedStep()), ['png']);
    setMeta({
      title: t('replay.title', { number: hand.hand_number }),
      description: t(hand.tournament ? 'replay.descriptionTourney' : 'replay.descriptionCash', { number: hand.hand_number, blinds: `${hand.small_blind}/${hand.big_blind}`, winners: winnersSummary() }).trim(),
      path, image: image?.href,
    });
  }

  async function load() {
    const pending = ++request;
    try {
      const next = await api.fetchHand(route.id);
      if (pending !== request) return;
      const first = hand === null;
      hand = next;
      replay = buildReplay(hand);
      showdown?.stop();
      showdown = null;
      result = showdownOf(hand);
      index = first ? linkedStep() : Math.min(index, replay.frames.length - 1);
      screen.classList.remove('loading', 'failed');
      controls.inert = false;
      shareButton.disabled = false;
      scrub.max = String(replay.frames.length - 1);
      paintHeader();
      paintReveal();
      paintLog();
      paintPane();
      shownBoard = replay.frames[index].board.length;
      paintStep();
      paintMeta();
    } catch (error) {
      if (pending !== request) return;
      if (hand) return fail(error);
      screen.classList.remove('loading');
      screen.classList.add('failed');
      const notFound = error.status === 404;
      render(
        body,
        emptyState({
          iconName: 'cards',
          title: notFound ? t('replay.notFound') : t('replay.failed'),
          text: notFound ? t('replay.notFoundText') : errorText(error),
          action: notFound ? h('a', { class: 'btn btn-primary', href: '/' }, t('common.backToLobby')) : h('button', { type: 'button', class: 'btn btn-primary', onclick: () => ((screen.classList.remove('failed'), render(body, main, side_), screen.classList.add('loading')), load()) }, t('common.tryAgain')),
        }),
      );
      setMeta({ title: notFound ? t('replay.notFound') : t('replay.hand'), noindex: true });
    }
  }

  const releases = [
    prefsChanged.on((key) => {
      if (replay && ['theme', 'felt', 'deck', 'accent'].includes(key)) paintMeta();
      if (key === 'sound') paintSound();
      else if (replay && key === 'amounts') {
        paintHeader();
        paintLog();
        paintStep();
      } else if (replay && (key === 'deck' || key === 'handHints')) paintStep();
    }),
    notesChanged.on(() => replay && stageView.paint()),
  ];
  const onWide = () => paintPane();
  wide.addEventListener('change', onWide);
  document.addEventListener('keydown', onKey);
  load();

  return {
    destroy() {
      request++;
      shareDialog?.close();
      clearTimeout(timer);
      clearTimeout(revealTimer);
      showdown?.stop();
      stopWarmingSounds();
      stageView.destroy();
      playerView?.destroy();
      for (const release of releases) release();
      restoreAppearance();
      wide.removeEventListener('change', onWide);
      document.removeEventListener('keydown', onKey);
    },
  };
}
