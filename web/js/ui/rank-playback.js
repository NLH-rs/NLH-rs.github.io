import { h, render, vars } from '../core/dom.js';
import { fmtInt } from '../core/format.js';
import { t } from '../core/i18n.js';
import { button, setButton } from './button.js';

const DWELL = 1900;

/** A spotlight in the current page's rank order. The rows below remain fully interactive. */
export function rankPlayback({ players, offset, paintRank }) {
  let index = 0;
  let timer;
  let playing = false;
  const last = players.length - 1;
  const heading = h('h2', null, t('benchmark.visual'));
  const view = h('div', { class: 'rank-spotlight-card', onfocusin: () => pause() });
  const position = h('bdi', { class: 'rank-spotlight-count' });
  const announce = h('span', { class: 'sr-only', role: 'status' });
  const slider = h('input', {
    class: 'ac-range', type: 'range', min: 0, max: last, step: 1, value: 0, disabled: !last,
    'aria-label': t('benchmark.visual'), oninput: () => seek(Number(slider.value), false),
  });
  const prev = button({ label: t('benchmark.prev'), icon: 'arrow_left', iconOnly: true, size: 'sm', onclick: () => seek(index - 1) });
  const next = button({ label: t('benchmark.next'), icon: 'arrow_right', iconOnly: true, size: 'sm', onclick: () => seek(index + 1) });
  const play = button({ label: t('replay.play'), icon: 'play', size: 'sm', collapse: false, disabled: !last, onclick: toggle });
  const el = h('section', { class: 'rank-spotlight', 'aria-label': t('benchmark.visual') },
    h('div', { class: 'rank-spotlight-head' }, heading, position), view, slider,
    h('div', { class: 'rank-spotlight-controls' }, prev, play, next), announce);
  paint();

  function paint() {
    const rank = fmtInt(offset + index + 1);
    position.textContent = t('replay.count', { step: fmtInt(index + 1), total: fmtInt(players.length) });
    slider.value = String(index);
    const description = `#${rank}: ${players[index].name}`;
    slider.setAttribute('aria-valuetext', description);
    vars(slider, { pct: `${last ? index / last * 100 : 100}%` });
    render(view, paintRank(players[index], rank));
    paintControls();
    return description;
  }

  function paintControls() {
    // Keep a focused step button focusable when it reaches an endpoint.
    prev.setAttribute('aria-disabled', String(index === 0));
    next.setAttribute('aria-disabled', String(index === last));
    setButton(play, {
      icon: playing ? 'pause' : 'play',
      label: playing ? t('replay.pause') : index === last && last ? t('replay.playAgain') : t('replay.play'),
    });
  }

  function seek(to, report = true) {
    if (to < 0 || to > last) return;
    pause(false);
    index = to;
    const description = paint();
    if (report) announce.textContent = description;
  }

  function schedule() {
    timer = setTimeout(() => {
      if (document.hidden) return pause();
      index++;
      if (index === last) pause(false);
      announce.textContent = paint();
      if (playing) schedule();
    }, DWELL);
  }

  function pause(repaint = true) {
    clearTimeout(timer);
    playing = false;
    if (repaint) paintControls();
  }

  function toggle() {
    if (playing) return pause();
    playing = true;
    if (index === last) {
      index = 0;
      announce.textContent = paint();
    } else paintControls();
    schedule();
  }

  return { el, pause };
}
