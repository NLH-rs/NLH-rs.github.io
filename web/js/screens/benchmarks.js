import { fetchBenchmarks } from '../core/api.js';
import { benchmarkPath, benchmarkQuery, FILTER_DEFAULTS, PAGE_SIZE, readFilters, readOffset, searchPending } from '../core/benchmarks.js';
import { h, keyed, render } from '../core/dom.js';
import { assetLabel, fmtDateTime, fmtInt, fmtNumber } from '../core/format.js';
import { t } from '../core/i18n.js';
import { go, href, replaceRoute, routePath, shareRoute } from '../core/router.js';
import { allAssets, assetsChanged } from '../core/store.js';
import { inMode, modeChanged, playMoney } from '../core/mode.js';
import { roomTagline } from '../ui/brand.js';
import { button, iconButton } from '../ui/button.js';
import { avatar, chips, emptyState, errorText, sk, tokenMark, totalsSkeleton } from '../ui/components.js';
import { icon } from '../ui/icons.js';
import { rankPlayback } from '../ui/rank-playback.js';
import { openShare, shareExports } from '../ui/share.js';

const signed = n => fmtNumber(n, { maximumFractionDigits: 2, signDisplay: 'exceptZero' });
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// A model's benchmark ID identifies its alias, never a profile. Older rooms
// don't send the optional owner ID, so their model rows stay unlinked.
const profilePath = (player, models) => {
  const id = models ? player.player_id : player.id;
  return id ? href('player', id) : null;
};

// One row, loaded or not. The placeholder uses the same markup and classes, so
// the page keeps its shape when the players arrive.
function rankRow(rank, p, { models = false, agent = false } = {}) {
  const metric = (label, value) => h('span', { class: 'rank-metric' }, h('small', null, label), value);
  const bone = (width = '') => sk('line', `rank-bone ${width}`);
  const profile = p && profilePath(p, models);
  const owner = profile && models ? t('benchmark.ownerStats') : null;
  const body = [
    h('span', { class: 'rank-player' }, h('b', null, fmtInt(rank)), p ? avatar(p.name, p.id, '', { agent }) : sk('circle', 'rank-avatar'),
      p ? h('bdi', { title: models ? p.id : null }, p.name) : bone('w-60'),
      owner ? h('span', { class: 'rank-owner' }, icon('profile'), h('span', { class: 'sr-only' }, owner)) : null),
    metric('BB/100', p ? h('strong', { dir: 'ltr' }, signed(p.bb_per_100)) : bone('w-50')),
    metric(t('benchmark.hands'), p ? h('span', null, fmtInt(p.hands)) : bone('w-50')),
    metric(t('benchmark.net'), p ? h('bdi', { dir: 'ltr' }, signed(p.net_bb)) : bone('w-50')),
    metric(t('benchmark.last'), p ? h('span', null, fmtDateTime(p.last_played)) : bone('w-80')),
  ];
  const row = profile
    ? h('a', { class: 'rank-row', href: profile, title: owner }, body)
    : h('div', { class: 'rank-row', 'aria-hidden': p ? null : 'true' }, body);
  return h('li', null, row);
}

/** Chips shown by the placeholder of the asset strip: all assets and a few typical ones. */
const ASSET_BONES = 4;

const sortItems = (models = false) => [{ key: 'bb_per_100', label: 'BB/100', icon: 'bolt' }, { key: 'net_bb', label: t('benchmark.net'), icon: 'chip' },
  { key: 'hands', label: t('benchmark.hands'), icon: 'hash' }, { key: 'last_played', label: t('benchmark.last'), icon: 'clock' },
  { key: 'name', label: models ? t('benchmark.modelAlias') : t('common.player'), icon: models ? 'key' : 'profile' }];

const poster = (totals, modeTag = null) => h('header', { class: 'poster poster-leaderboard' },
  h('div', { class: 'poster-type' }, h('p', null, roomTagline(), modeTag), h('h1', null, t('benchmark.title')), totals));

/**
 * The page before the room is known: the poster, the three filter rows and the
 * placeholder rows, in the classes and tracks of the mounted screen.
 */
export function benchmarksSkeleton() {
  const strip = count => h('div', { class: 'network-strip' }, h('div', { class: 'sk-row' }, Array.from({ length: count }, () => sk('pill'))));
  const field = name => h('div', { class: `rank-field rank-field-${name} rank-field-sk` }, sk('line', 'w-30'), sk('line', 'w-60 rank-value-sk'));
  const pick = (name, count) => sk('btn', `format-picker rank-picker-${count} rank-pick-${name}`);
  return h('div', { class: 'catalog benchmarks', role: 'status', 'aria-busy': 'true', 'aria-label': t('benchmark.loading') },
    poster(h('div', { class: 'totals' }, totalsSkeleton())),
    h('div', { class: 'rank-filters' },
      h('div', { class: 'catalog-tools rank-tools' }, sk('btn', 'search'), pick('players', 3), pick('kind', 3), pick('order', 2)),
      h('div', { class: 'rank-strips' },
        // Only one play asset is typical; larger catalogues are painted after boot.
        playMoney() ? null : strip(ASSET_BONES),
        strip(sortItems().length)),
      h('div', { class: 'catalog-tools rank-dates' }, field('from'), field('to'), field('min_hands'), sk('btn', 'view-switch'))),
    h('section', { class: 'rank-results' }, placeholder(0)));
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

function spotlight(players, offset, mode) {
  const models = mode === 'key';
  const max = Math.max(1, ...players.map(p => Math.abs(p.bb_per_100)));
  return rankPlayback({
    players, offset,
    paintRank(p, rank) {
      const profile = profilePath(p, models);
      const sign = p.bb_per_100 < 0 ? 'negative' : 'positive';
      return [
        h('div', { class: 'rank-spotlight-player' },
          avatar(p.name, p.id, '', { agent: models || mode === 'agent' }),
          h('div', { class: 'rank-spotlight-name' },
            h('bdi', { class: 'muted small', dir: 'ltr' }, `#${rank}`),
            profile ? h('a', { href: profile, title: models ? t('benchmark.ownerStats') : null }, h('bdi', null, p.name)) : h('bdi', null, p.name))),
        h('div', { class: 'rank-spotlight-score' }, h('strong', { dir: 'ltr' }, signed(p.bb_per_100)), ' BB/100'),
        h('div', { class: 'rank-spotlight-bar', 'aria-hidden': 'true' },
          h('span', { class: sign, vars: { score: `${Math.abs(p.bb_per_100) / max * 50}%` } })),
        h('bdi', { class: 'muted small', dir: 'ltr' }, `±${fmtNumber(max, { maximumFractionDigits: 2 })} BB/100`),
      ];
    },
  });
}

function results({ players, total }, offset, path, mode, visual) {
  const models = mode === 'key';
  if (!total) return h('div', { class: 'rank-sheet' }, emptyState({ iconName: 'trophy', title: models ? t('benchmark.emptyModels') : t('benchmark.empty') }));
  return h('div', { class: 'rank-sheet' },
    visual?.el,
    h('ol', { class: 'rank-list', start: offset + 1 }, players.map((p, i) => rankRow(offset + i + 1, p, { models, agent: models || mode === 'agent' }))),
    pager(offset, total, path, players.length));
}

export function mountBenchmarks(host, { params }) {
  let offset, filters;
  const models = () => filters.players === 'key';
  const path = (start = 0) => benchmarkPath(filters, start);
  function scopeAsset() {
    if (!filters.asset || !allAssets().length || inMode(filters.asset)) return;
    filters.asset = '';
    offset = 0;
  }
  const read = next => {
    offset = readOffset(next);
    filters = readFilters(next);
    scopeAsset();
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
    const el = h('div', { class: `format-picker rank-picker-${items.length} rank-pick-${name}`, role: 'radiogroup', 'aria-label': label },
      items.map(item => h('label', null,
        h('input', { type: 'radio', name: `rank-${name}`, value: item.key, 'data-tip': item.tip ?? item.label, 'aria-label': item.label, checked: filters[name] === item.key,
          onchange() { choose({ [name]: item.key }); } }),
        icon(item.icon))));
    picks.push(() => el.querySelectorAll('input').forEach(input => { input.checked = input.value === filters[name]; }));
    return el;
  };
  // Icon-only strips: each button's name is its tooltip and accessible label.
  const sortStrip = () => {
    const el = h('div', { class: 'network-strip' });
    syncs.push(() => {
      const items = sortItems(models());
      keyed(el, String(models()), () => chips({ items, value: filters.sort, label: t('benchmark.sort'),
        className: 'chips-icons', onChange: sort => choose({ sort }) }));
      el.querySelectorAll('.chip').forEach((chip, i) => chip.setAttribute('aria-checked', String(items[i].key === filters.sort)));
    });
    return el;
  };
  // A captioned box: the caption stays visible once a value is set, unlike a placeholder.
  const field = (name, label, props) => {
    const input = h('input', { name, id: `rank-${name}`, class: 'input', value: filters[name], ...props });
    syncs.push(() => { input.value = filters[name]; });
    const unit = props.type === 'date' ? h('bdi', { dir: 'ltr' }, '(UTC)') : null;
    return h('label', { class: `rank-field rank-field-${name}`, for: `rank-${name}` }, h('span', null, label, unit ? ' ' : null, unit), input);
  };
  const assetStrip = h('div', { class: 'network-strip' });
  const modeTag = h('span', { class: 'mode-tag' }, t('network.play'));
  function paintMoney() {
    modeTag.hidden = !playMoney();
    const assets = allAssets().filter(a => inMode(a.id));
    const only = !filters.asset && playMoney() && assets.length === 1;
    const items = only ? [{ key: '', label: assetLabel(assets[0]), mark: tokenMark(assets[0]) }]
      : [{ key: '', label: t('benchmark.assets'), icon: 'grid' },
        ...assets.map(a => ({ key: a.id, label: assetLabel(a), mark: tokenMark(a) }))];
    assetStrip.hidden = !items[1] && !only;
    const key = JSON.stringify(items.map(({ key, label }) => [key, label]));
    keyed(assetStrip, key, () => chips({ items, value: filters.asset, label: t('benchmark.assets'),
      className: 'chips-icons', onChange: value => choose({ asset: value }) }));
    assetStrip.querySelectorAll('.chip').forEach((chip, i) => chip.setAttribute('aria-checked', String(items[i].key === filters.asset)));
  }

  const search = h('input', { name: 'player', class: 'search-input', type: 'search', dir: 'auto', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
  // Only text that is typed but not applied yet offers the button. It submits the form like Enter does.
  const searchGo = iconButton({ icon: 'arrow_right', label: t('common.search'), size: 'sm', type: 'submit', class: 'search-go', hidden: true });
  const searchBox = h('div', { class: 'search rank-search' }, icon('search'), search, searchGo);
  function paintSearch() {
    const pending = searchPending(search.value, filters.player);
    searchGo.hidden = !pending;
    searchBox.classList.toggle('is-pending', pending);
  }
  // Clearing the field (also with the browser's own clear button) applies the empty filter at once.
  search.addEventListener('input', () => {
    if (!search.value && filters.player) choose({});
    paintSearch();
  });
  syncs.push(() => {
    const label = models() ? t('benchmark.modelSearch') : t('benchmark.player');
    search.setAttribute('aria-label', label);
    search.setAttribute('placeholder', label);
    search.value = filters.player;
    paintSearch();
  });

  const form = h('form', { class: 'rank-filters' },
    h('div', { class: 'catalog-tools rank-tools' },
      searchBox,
      picker('players', t('benchmark.mode'), [
        { key: 'all', label: t('benchmark.all'), icon: 'users' },
        { key: 'agent', label: t('benchmark.agent'), icon: 'agent', tip: `${t('benchmark.agent')}: ${t('benchmark.agentInfo')}` },
        { key: 'key', label: t('benchmark.models'), icon: 'key', tip: `${t('benchmark.models')}: ${t('benchmark.modelsInfo')}` },
      ]),
      picker('kind', t('benchmark.games'), [{ key: 'all', label: t('benchmark.games'), icon: 'layers' }, { key: 'cash', label: t('nav.cash'), icon: 'cash' }, { key: 'tournament', label: t('nav.tournaments'), icon: 'trophy' }]),
      picker('order', t('benchmark.order'), [{ key: 'desc', label: `${t('benchmark.order')}: ${t('benchmark.desc')}`, icon: 'down_arrow' }, { key: 'asc', label: `${t('benchmark.order')}: ${t('benchmark.asc')}`, icon: 'up_arrow' }])),
    h('div', { class: 'rank-strips' },
      assetStrip,
      sortStrip()),
    h('div', { class: 'catalog-tools rank-dates' },
      field('from', t('benchmark.from'), { type: 'date', min: '1970-01-01' }),
      field('to', t('benchmark.to'), { type: 'date', min: '1970-01-01' }),
      field('min_hands', t('benchmark.min'), { type: 'number', min: 1, max: 0xffffffff, inputmode: 'numeric', placeholder: FILTER_DEFAULTS.min_hands }),
      button({ label: t('benchmark.reset'), icon: 'refresh', iconOnly: true, variant: 'ghost', class: 'view-switch', onclick: () => open('/benchmarks') })));
  function typed() {
    const data = new FormData(form);
    return Object.fromEntries(['player', 'from', 'to', 'min_hands'].map(name => [name, data.get(name) ?? '']));
  }

  const total = h('div', { class: 'totals', role: 'status' }, totalsSkeleton());
  const shareButton = button({
    label: t('benchmark.share'), icon: 'share', collapse: false, size: 'sm',
    disabled: true, 'aria-haspopup': 'dialog', onclick: share,
  });
  let shareDialog = null;
  let sharedQuery = null;
  let visual = null;
  function share() {
    if (!sharedQuery || shareDialog) return;
    visual?.pause();
    const current = path(offset);
    const separator = current.includes('?') ? '&' : '?';
    shareDialog = openShare({
      title: t('benchmark.share'), subtitle: t('benchmark.shareFilters'),
      url: shareRoute(`${current}${separator}mode=${playMoney() ? 'play' : 'real'}`),
      exports: shareExports('/benchmarks', sharedQuery, ['png', 'svg']),
      opener: shareButton, onClose: () => { shareDialog = null; },
    });
  }
  function resetOutput() {
    visual?.pause();
    visual = null;
    shareDialog?.close();
    sharedQuery = null;
    shareButton.disabled = true;
  }
  const output = h('section', { class: 'rank-results' });
  render(host, h('div', { class: 'catalog benchmarks' }, poster(total, modeTag), form,
    h('div', { class: 'rank-actions' }, shareButton), output));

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
  // The form has several fields and no standing submit button, so the browser would not submit on Enter.
  form.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.target.tagName !== 'INPUT') return;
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
    // `mode` in the API selects the ranking, not money.
    return benchmarkQuery(new URLSearchParams({ ...filters, money: playMoney() ? 'play' : 'real' }), offset);
  }
  async function load(query = queryFor()) {
    const mine = ++latest;
    lastQuery = query.toString();
    let exportedQuery = query;
    resetOutput();
    render(total, totalsSkeleton());
    if (!output.querySelector('.is-loading')) show(placeholder(offset));
    try {
      const data = await fetchBenchmarks(query).catch(error => {
        // Older servers reject `money`. An exact asset is the only safe
        // fallback: don't fetch mixed rankings or merge paginated results.
        if (!active || mine !== latest || error.code !== 'invalid_query') throw error;
        const assets = allAssets().filter(a => inMode(a.id));
        const asset = query.get('asset') || (assets.length === 1 ? assets[0].id : null);
        if (!asset || !inMode(asset)) throw error;
        const compatible = new URLSearchParams(query);
        compatible.delete('money');
        compatible.set('asset', asset);
        exportedQuery = compatible;
        return fetchBenchmarks(compatible);
      });
      if (!active || mine !== latest) return;
      if (offset && !data.players.length) {
        offset = 0;
        replaceRoute(path());
        load();
      } else {
        render(total, h('span', { class: 'metric' }, h('small', null, models() ? t('benchmark.models') : t('tournament.players')), h('b', null, fmtInt(data.total))));
        sharedQuery = exportedQuery;
        shareButton.disabled = false;
        visual = data.players.length ? spotlight(data.players, offset, filters.players) : null;
        show(results(data, offset, path, filters.players, visual));
      }
    } catch (error) {
      if (!active || mine !== latest) return;
      render(output, h('div', { class: 'rank-sheet' }, h('p', { role: 'status' }, errorText(error)), button({ label: t('common.tryAgain'), icon: 'refresh', onclick: () => load() })));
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
      resetOutput();
      fading?.remove();
      render(total);
      render(output);
    }
  }
  function moneyChanged() {
    scopeAsset();
    replaceRoute(path(offset));
    paintMoney();
    const query = queryFor();
    if (!lastQuery || query.toString() === lastQuery) return;
    load(query);
  }
  // Switching the money mode drops an asset of the other mode and the page offset.
  // A link to another mode follows with `update`, which reads its own filters.
  function modeSwitched(_play, route) {
    if (route) return; // Navigation will read the destination's filters and offset.
    offset = 0;
    moneyChanged();
  }
  refresh();
  const offMode = modeChanged.on(modeSwitched);
  const offAssets = assetsChanged.on(moneyChanged);
  return {
    update(next) {
      read(next.params);
      refresh();
      return true;
    },
    destroy() { active = false; resetOutput(); offMode(); offAssets(); },
  };
}
