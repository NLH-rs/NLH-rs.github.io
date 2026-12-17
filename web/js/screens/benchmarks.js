import { fetchBenchmarks } from '../core/api.js';
import { benchmarkPath, benchmarkQuery, PAGE_SIZE, readFilters, readOffset } from '../core/benchmarks.js';
import { h, keyed, render } from '../core/dom.js';
import { assetLabel, fmtDateTime, fmtInt, fmtNumber } from '../core/format.js';
import { t } from '../core/i18n.js';
import { go, href, replaceRoute, routePath } from '../core/router.js';
import { allAssets, assetsChanged } from '../core/store.js';
import { canSwitchMoneyMode, modeChanged, playMoney, setPlayMoney } from '../core/mode.js';
import { roomTagline } from '../ui/brand.js';
import { button } from '../ui/button.js';
import { avatar, chips, emptyState, errorText, sk, tokenMark, totalsSkeleton } from '../ui/components.js';
import { icon } from '../ui/icons.js';

const signed = n => fmtNumber(n, { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// One row, loaded or not. The placeholder uses the same markup and classes, so
// the page keeps its shape when the players arrive.
function rankRow(rank, p) {
  const metric = (label, value) => h('span', { class: 'rank-metric' }, h('small', null, label), value);
  const bone = (width = '') => sk('line', `rank-bone ${width}`);
  const body = [
    h('span', { class: 'rank-player' }, h('b', null, fmtInt(rank)), p ? avatar(p.name, p.id) : sk('circle', 'rank-avatar'),
      p ? h('bdi', null, p.name) : bone('w-60')),
    metric('BB/100', p ? h('strong', { dir: 'ltr' }, signed(p.bb_per_100)) : bone('w-50')),
    metric(t('benchmark.hands'), p ? h('span', null, fmtInt(p.hands)) : bone('w-50')),
    metric(t('benchmark.net'), p ? h('bdi', { dir: 'ltr' }, signed(p.net_bb)) : bone('w-50')),
    metric(t('benchmark.last'), p ? h('span', null, fmtDateTime(p.last_played)) : bone('w-80')),
  ];
  return h('li', null, p ? h('a', { class: 'rank-row', href: href('player', p.id) }, body) : h('div', { class: 'rank-row', 'aria-hidden': 'true' }, body));
}

function pager(offset, total, path, count) {
  const end = offset + count;
  return h('div', { class: 'rank-pages' },
    button({ icon: 'arrow_left', label: t('benchmark.prev'), href: total && offset ? path(Math.max(0, offset - PAGE_SIZE)) : null, disabled: !total || !offset }),
    total ? h('bdi', null, t('benchmark.range', { start: fmtInt(offset + 1), end: fmtInt(end), total: fmtInt(total) })) : sk('line', 'rank-range'),
    button({ icon: 'arrow_right', label: t('benchmark.next'), href: total && end < total ? path(end) : null, disabled: !total || end >= total }));
}

function placeholder(offset) {
  return h('div', { class: 'rank-sheet is-loading', role: 'status', 'aria-busy': 'true', 'aria-label': t('benchmark.loading') },
    h('ol', { class: 'rank-list', start: offset + 1 }, Array.from({ length: PAGE_SIZE }, (_, i) => rankRow(offset + i + 1, null))),
    pager(offset, 0, null, 0));
}

function results({ players, total }, offset, path) {
  if (!total) return h('div', { class: 'rank-sheet' }, emptyState({ iconName: 'trophy', title: t('benchmark.empty') }));
  return h('div', { class: 'rank-sheet' },
    h('ol', { class: 'rank-list', start: offset + 1 }, players.map((p, i) => rankRow(offset + i + 1, p))),
    pager(offset, total, path, players.length));
}

export function mountBenchmarks(host, { params }) {
  let offset, filters;
  const path = (start = 0) => benchmarkPath(filters, start);
  const read = next => {
    offset = readOffset(next);
    filters = readFilters(next);
    replaceRoute(path(offset));
  };
  read(params);
  // A filter change updates this screen in place (see `update`), so the page keeps its scroll position.
  const open = next => {
    if (next === routePath()) refresh();
    else go(next, { scroll: false });
  };
  // A chip applies at once and keeps whatever else is typed in the form.
  const choose = patch => {
    if (validate()) open(benchmarkPath({ ...filters, ...typed(), ...patch }));
    else picks.forEach(sync => sync());
  };
  // Every control repaints from `filters`, so the form follows the address without being rebuilt.
  const syncs = [];
  const picks = [];

  // The same icon pickers, mode switch and chip strips as Cash and Tournaments.
  const picker = (name, label, items) => {
    const el = h('div', { class: `format-picker rank-picker-${items.length}`, role: 'radiogroup', 'aria-label': label },
      items.map(item => h('label', null,
        h('input', { type: 'radio', name: `rank-${name}`, value: item.key, 'data-tip': item.tip ?? item.label, 'aria-label': item.label, checked: filters[name] === item.key,
          onchange() { choose({ [name]: item.key }); } }),
        icon(item.icon))));
    picks.push(() => el.querySelectorAll('input').forEach(input => { input.checked = input.value === filters[name]; }));
    return el;
  };
  // Icon-only strips: each button's name is its tooltip and accessible label.
  const strip = (name, label, items) => {
    const el = h('div', { class: 'network-strip' },
      chips({ items, value: filters[name], label, className: 'chips-icons', onChange: value => choose({ [name]: value }) }));
    syncs.push(() => el.querySelectorAll('.chip').forEach((chip, i) => chip.setAttribute('aria-checked', String(items[i].key === filters[name]))));
    return el;
  };
  // A captioned box: the caption stays visible once a value is set, unlike a placeholder.
  const field = (name, label, props) => {
    const input = h('input', { name, id: `rank-${name}`, class: 'input', value: filters[name], ...props });
    syncs.push(() => { input.value = filters[name]; });
    return h('label', { class: 'rank-field', for: `rank-${name}` }, h('span', null, label), input);
  };
  let switching = false;
  const practice = h('button', { type: 'button', class: 'practice', onclick() {
    switching = true;
    setPlayMoney(!playMoney());
    switching = false;
    open(benchmarkPath({ ...filters, asset: '' }));
  } }, h('i'), t('network.play'));
  const assetStrip = h('div', { class: 'network-strip' });
  const modeTag = h('span', { class: 'mode-tag' }, t('network.play'));
  const playAsset = () => playMoney() ? allAssets().find(a => a.kind === 'play') : null;
  function paintMoney() {
    practice.hidden = !canSwitchMoneyMode();
    practice.setAttribute('aria-pressed', String(playMoney()));
    modeTag.hidden = !playMoney();
    const assets = allAssets().filter(a => a.id === filters.asset || (a.kind === 'play') === playMoney());
    const fallback = playAsset();
    const items = [{ key: '', label: fallback ? assetLabel(fallback) : t('benchmark.assets'), icon: 'grid' },
      ...assets.map(a => ({ key: a.id, label: assetLabel(a), mark: tokenMark(a) }))];
    if (filters.asset && !assets.some(a => a.id === filters.asset)) {
      items.push({ key: filters.asset, label: filters.asset, icon: 'chip' });
    }
    assetStrip.hidden = items.length < 2 || (playMoney() && items.length === 2 && !filters.asset);
    const key = JSON.stringify(items.map(({ key, label }) => [key, label]));
    keyed(assetStrip, key, () => chips({ items, value: filters.asset, label: t('benchmark.assets'),
      className: 'chips-icons', onChange: value => choose({ asset: value }) }));
    assetStrip.querySelectorAll('.chip').forEach((chip, i) => chip.setAttribute('aria-checked', String(items[i].key === filters.asset)));
  }

  const search = h('input', { name: 'player', class: 'search-input', type: 'search', dir: 'auto', value: filters.player, placeholder: t('benchmark.player'), 'aria-label': t('benchmark.player'), autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  syncs.push(() => { search.value = filters.player; });

  const form = h('form', { class: 'rank-filters' },
    h('div', { class: 'catalog-tools rank-tools' },
      h('label', { class: 'search' }, icon('search'), search),
      picker('mode', t('common.player'), [{ key: 'all', label: t('benchmark.all'), icon: 'users' }, { key: 'agent', label: t('benchmark.agent'), icon: 'agent', tip: `${t('benchmark.agent')}: ${t('benchmark.agentInfo')}` }]),
      picker('kind', t('benchmark.games'), [{ key: 'all', label: t('benchmark.games'), icon: 'layers' }, { key: 'cash', label: t('nav.cash'), icon: 'cash' }, { key: 'tournament', label: t('nav.tournaments'), icon: 'trophy' }]),
      picker('order', t('benchmark.order'), [{ key: 'desc', label: `${t('benchmark.order')}: ${t('benchmark.desc')}`, icon: 'down_arrow' }, { key: 'asc', label: `${t('benchmark.order')}: ${t('benchmark.asc')}`, icon: 'up_arrow' }]),
      practice,
      button({ type: 'submit', label: t('benchmark.apply'), icon: 'check', iconOnly: true, variant: 'ghost', class: 'view-switch' })),
    h('div', { class: 'rank-strips' },
      assetStrip,
      strip('sort', t('benchmark.sort'), [{ key: 'bb_per_100', label: 'BB/100', icon: 'bolt' }, { key: 'net_bb', label: t('benchmark.net'), icon: 'chip' },
        { key: 'hands', label: t('benchmark.hands'), icon: 'hash' }, { key: 'last_played', label: t('benchmark.last'), icon: 'clock' }, { key: 'name', label: t('common.player'), icon: 'profile' }])),
    h('div', { class: 'catalog-tools rank-dates' },
      field('from', t('benchmark.from'), { type: 'date', min: '1970-01-01' }),
      field('to', t('benchmark.to'), { type: 'date', min: '1970-01-01' }),
      field('min_hands', t('benchmark.min'), { type: 'number', min: 1, max: 0xffffffff, inputmode: 'numeric', placeholder: '1' }),
      button({ label: t('benchmark.reset'), icon: 'refresh', iconOnly: true, variant: 'ghost', class: 'view-switch', onclick: () => open('/benchmarks') })));
  function typed() {
    const data = new FormData(form);
    return Object.fromEntries(['player', 'from', 'to', 'min_hands'].map(name => [name, data.get(name) ?? '']));
  }

  const total = h('div', { class: 'totals' }, totalsSkeleton());
  const output = h('section', { class: 'rank-results', 'aria-live': 'polite' });
  render(host, h('div', { class: 'catalog benchmarks' },
    h('header', { class: 'poster poster-leaderboard' },
      h('div', { class: 'poster-type' }, h('p', null, roomTagline(), modeTag), h('h1', null, t('benchmark.title')),
        total)),
    form, output));

  const { from, to } = form.elements;
  function validate() {
    to.setCustomValidity(from.value && to.value && to.value < from.value ? t('benchmark.dates') : '');
    return form.reportValidity();
  }
  form.addEventListener('input', () => to.setCustomValidity(''));
  form.addEventListener('submit', event => {
    event.preventDefault();
    choose({});
  });

  let active = true;
  let fading = null;
  // The new sheet is laid over the placeholder, which fades out: no jump, no flash.
  function show(next) {
    fading?.remove();
    const old = output.firstElementChild;
    if (!old || reducedMotion() || !old.classList.contains('is-loading') || !next.animate) return render(output, next);
    output.classList.add('is-swapping');
    output.append(next);
    next.classList.add('rank-in');
    old.classList.add('rank-out');
    fading = old;
    const done = () => {
      if (fading === old) fading = null;
      old.remove();
      next.classList.remove('rank-in');
      output.classList.remove('is-swapping');
    };
    old.addEventListener('animationend', done, { once: true });
    setTimeout(done, 400);
  }
  let latest = 0;
  let lastQuery;
  function queryFor() {
    // Explicit asset links are reproducible; otherwise the shared room
    // preference narrows the all-assets leaderboard to the first play asset.
    const asset = filters.asset || playAsset()?.id;
    return benchmarkQuery(new URLSearchParams({ ...filters, asset: asset ?? '' }), offset);
  }
  async function load(query = queryFor()) {
    const mine = ++latest;
    lastQuery = query.toString();
    render(total, totalsSkeleton());
    if (!output.querySelector('.is-loading')) show(placeholder(offset));
    try {
      const data = await fetchBenchmarks(query);
      if (!active || mine !== latest) return;
      if (offset && !data.players.length) {
        offset = 0;
        replaceRoute(path());
        load();
      } else {
        render(total, h('span', { class: 'metric' }, h('small', null, t('tournament.players')), h('b', null, fmtInt(data.total))));
        show(results(data, offset, path));
      }
    } catch (error) {
      if (!active || mine !== latest) return;
      render(output, h('div', { class: 'rank-sheet' }, errorText(error), button({ label: t('common.tryAgain'), icon: 'refresh', onclick: () => load() })));
    }
  }
  function refresh() {
    picks.forEach(sync => sync());
    syncs.forEach(sync => sync());
    paintMoney();
    if (validate()) load();
    else {
      ++latest;
      lastQuery = null;
      fading?.remove();
      render(total);
      render(output);
    }
  }
  function moneyChanged() {
    if (switching) return;
    paintMoney();
    const query = queryFor();
    if (!lastQuery || query.toString() === lastQuery) return;
    if (offset) {
      offset = 0;
      replaceRoute(path());
      load();
    } else load(query);
  }
  refresh();
  const offMode = modeChanged.on(moneyChanged);
  const offAssets = assetsChanged.on(moneyChanged);
  return {
    update(next) {
      read(next.params);
      refresh();
      return true;
    },
    destroy() { active = false; offMode(); offAssets(); },
  };
}
