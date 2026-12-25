// Table geometry. The felt fills the stage with one of three outlines: a
// racetrack or an oval (superellipses) or an octagon. Seat slots follow its
// rail clockwise from the bottom centre.
// Seat bounds leave room for the viewer's cards even when they are watching,
// so sitting down does not move the felt or the board.

const SAMPLES = 192;
// Paint beyond the seat box in table.css: the winning rings reach 5px
// outwards and a lifted card can rise by another 6% of the seat height.
const SEAT_EDGE = 6;
export const BET_WIDTH = 72;
const BET_HEIGHT = 30; // Pill plus the chips above it.
const DEALER_SIZE = 22;

/** Seat boxes (and so camera tiles) are 4:3, height over width. */
export const SEAT_RATIO = 0.75;

/** Outlines by name: `n` is the exponent of a superellipse, `cut` the share of the short radius an octagon's corners lose. */
const OUTLINES = {
  racetrack: { wide: { n: 3.8 }, tall: { n: 3.4 } },
  oval: { wide: { n: 2.3 }, tall: { n: 2.3 } },
  octagon: { wide: { cut: 0.5 }, tall: { cut: 0.5 } },
};
/** The outline of a table on a wide or a tall stage. */
export const outlineOf = (table, portrait) => (OUTLINES[table] ?? OUTLINES.racetrack)[portrait ? 'tall' : 'wide'];

/** The point of an outline with radii `a` and `b` in the direction of angle `t`, from its centre. */
function outlinePoint(t, a, b, { n, cut }) {
  const c = Math.cos(t);
  const s = Math.sin(t);
  if (n) return { x: a * Math.sign(c) * Math.abs(c) ** (2 / n), y: b * Math.sign(s) * Math.abs(s) ** (2 / n) };
  // Corners are cut at 45 degrees, so the cut takes a different share of each radius.
  const corner = cut * Math.min(a, b);
  const reach = Math.max(Math.abs(c), Math.abs(s), (Math.abs(c) * a + Math.abs(s) * b) / (a + b - corner));
  return { x: (a * c) / reach, y: (b * s) / reach };
}

function outline(cx, cy, a, b, shape) {
  const pts = [];
  for (let i = 0; i <= SAMPLES; i += 1) {
    // Start at the bottom centre (t = pi/2, y grows downwards) and walk
    // towards the left: clockwise on screen.
    const { x, y } = outlinePoint(Math.PI / 2 + (i / SAMPLES) * Math.PI * 2, a, b, shape);
    pts.push({ x: cx + x, y: cy + y });
  }
  const cum = [0];
  for (let i = 1; i < pts.length; i += 1) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  return { pts, cum, length: cum[cum.length - 1] };
}

function pointAt(path, distance) {
  const d = ((distance % path.length) + path.length) % path.length;
  let lo = 0;
  let hi = path.cum.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (path.cum[mid] < d) lo = mid + 1;
    else hi = mid;
  }
  const i = Math.max(1, lo);
  const span = path.cum[i] - path.cum[i - 1] || 1;
  const f = (d - path.cum[i - 1]) / span;
  return { x: path.pts[i - 1].x + (path.pts[i].x - path.pts[i - 1].x) * f, y: path.pts[i - 1].y + (path.pts[i].y - path.pts[i - 1].y) * f };
}

const pathOf = (points) => `${points.map(({ x, y }, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')}Z`;

/** SVG path data of an outline. */
export function feltPath(cx, cy, a, b, shape, steps = 96) {
  if (shape.cut) {
    const corner = shape.cut * Math.min(a, b);
    const ends = [[a, b - corner], [a - corner, b]];
    // Clockwise from the right: each quadrant mirrors the two ends of its cut.
    return pathOf([[1, 1, 0], [-1, 1, 1], [-1, -1, 0], [1, -1, 1]].flatMap(([sx, sy, flip]) =>
      (flip ? [ends[1], ends[0]] : ends).map(([x, y]) => ({ x: cx + sx * x, y: cy + sy * y }))));
  }
  return pathOf(Array.from({ length: steps }, (_, i) => {
    const { x, y } = outlinePoint((i / steps) * Math.PI * 2, a, b, shape);
    return { x: cx + x, y: cy + y };
  }));
}

const overlaps = (p, q, gap) =>
  Math.abs(p.x - q.x) * 2 < p.w + q.w + gap * 2 && Math.abs(p.y - q.y) * 2 < p.h + q.h + gap * 2;

const boundsOf = ({ x, y, w, h }) => ({ left: x - w / 2, right: x + w / 2, top: y - h / 2, bottom: y + h / 2 });

/**
 * The camera tile of a seat: the whole reserved box for other players, so it
 * can overlap nothing the layout kept clear (seats, board, corner controls)
 * and every tile has the same 4:3 shape and scales with the seat. `strip` is
 * the height at its bottom edge taken by the name and stack. The viewer's own
 * camera lives in the avatar of their plate, inside their (larger) box.
 */
export function seatTile(seat) {
  const strip = Math.max(24, Math.min(27, seat.h * 0.3));
  return { x: seat.x, y: seat.y, w: seat.w, h: seat.h, strip };
}

/** Keep clockwise order while bringing the viewer (if present) to screen slot zero. */
export function seatOrder(seats, isHero) {
  const start = seats.findIndex(isHero);
  return { order: start > 0 ? [...seats.slice(start), ...seats.slice(0, start)] : seats, hero: start >= 0 };
}

/** Place a box as close as possible to its preferred top left, without covering the blockers. */
export function placeHandLabel(label, bounds, blockers, gap = 3) {
  const minX = bounds.left + gap;
  const maxX = bounds.right - label.width - gap;
  const minY = bounds.top + gap;
  const maxY = bounds.bottom - label.height - gap;
  if (maxX < minX || maxY < minY) return null;

  // In top-left coordinates each obstacle excludes a rectangle enlarged by
  // the label's size. A closest free point is either at the preferred
  // coordinate (clamped to the stage) or on one of these rectangles' edges.
  const blocked = blockers.filter((r) => r.left - label.width - gap < maxX && r.right + gap > minX &&
      r.top - label.height - gap < maxY && r.bottom + gap > minY).map((r) => ({
    left: r.left - label.width - gap, right: r.right + gap,
    top: r.top - label.height - gap, bottom: r.bottom + gap,
  }));
  const x = Math.max(minX, Math.min(maxX, label.left));
  const y = Math.max(minY, Math.min(maxY, label.top));
  const xs = [x, minX, maxX, ...blocked.flatMap((r) => [r.left, r.right])];
  const ys = [y, minY, maxY, ...blocked.flatMap((r) => [r.top, r.bottom])];
  let best = null;
  let distance = Infinity;
  for (const yy of ys) {
    if (yy < minY || yy > maxY) continue;
    const row = blocked.filter((r) => yy > r.top && yy < r.bottom);
    for (const xx of xs) {
      if (xx < minX || xx > maxX) continue;
      const d = (xx - label.left) ** 2 + (yy - label.top) ** 2;
      if (d >= distance || row.some((r) => xx > r.left && xx < r.right)) continue;
      if (d === 0) return { x: xx, y: yy };
      best = { x: xx, y: yy };
      distance = d;
    }
  }
  return best;
}

/** Find the nearest free chip position to its inward anchor. Nothing here
 * depends on which cameras are on or which animation frame is on screen. */
function placeChips({ width, height, felt, seats, board }, reserved) {
  const stage = { left: 0, right: width, top: 0, bottom: height };
  const boardTop = board.y - board.height / 2;
  const half = Math.max(board.compact ? 43 : 50, board.width / 2);
  const keepClear = [
    ...seats.map(boundsOf), ...reserved.map(boundsOf),
    { left: board.x - half, right: board.x + half, top: boardTop - 26, bottom: board.y + board.height / 2 },
  ];
  const wagers = [];
  const homes = [];
  const compact = height < 350 && width < seats.length * 48;
  for (const seat of seats) {
    const dx = felt.cx - seat.x;
    const dy = felt.cy - seat.y;
    const dist = Math.hypot(dx, dy) || 1;
    const ux = dx / dist;
    const uy = dy / dist;
    const reach = Math.min(dist * .65, Math.min(seat.w / 2 / Math.abs(ux), seat.h / 2 / Math.abs(uy)) + 22);
    const home = { x: seat.x + ux * reach, y: seat.y + uy * reach };
    homes.push({ x: seat.x + ux * reach * .78 - uy * seat.w * .4, y: seat.y + uy * reach * .78 + ux * seat.w * .4 });
    // Search near the owner first; on a crowded stage, another hypothetical
    // wager is less important than keeping the board/seat readable.
    const near = {
      left: Math.max(0, seat.x - seat.w / 2 - BET_WIDTH), right: Math.min(width, seat.x + seat.w / 2 + BET_WIDTH),
      top: Math.max(0, seat.y - seat.h / 2 - 48), bottom: Math.min(height, seat.y + seat.h / 2 + 48),
    };
    const place = (w, h, blockers, gap = 4) => {
      const rect = { ...boundsOf({ ...home, y: home.y - 4, w, h }), width: w, height: h };
      const pos = placeHandLabel(rect, near, blockers, gap);
      return pos && { ...pos, w, h };
    };
    const blockers = [...keepClear, ...wagers];
    const pos = (compact ? null : place(BET_WIDTH, BET_HEIGHT, blockers)) ??
      place(56, 24, blockers) ?? place(56, 24, blockers, 1) ?? place(42, 24, blockers, 1);
    if (!pos) return false;
    seat.betW = pos.w;
    seat.bet = { x: pos.x + pos.w / 2, y: pos.y + pos.h / 2 + 4 };
    wagers.push({ left: pos.x, right: pos.x + pos.w, top: pos.y, bottom: pos.y + pos.h });
  }
  seats.forEach((seat, k) => {
    const size = DEALER_SIZE;
    const rect = { ...boundsOf({ ...homes[k], w: size, h: size }), width: size, height: size };
    const own = boundsOf({ ...seat.bet, w: 80, h: 26 });
    const blockers = [...keepClear, ...wagers];
    const pos = placeHandLabel(rect, stage, [...blockers, own]) ?? placeHandLabel(rect, stage, blockers, 1);
    if (pos) seat.button = { x: pos.x + size / 2, y: pos.y + size / 2 };
  });
  return seats.every((seat) => seat.button);
}

// When there isn't room for concentric rings, divide the rail into cells.
// Compare a centre aisle (wide), a crossbar (square) and two files (tall).
// A cell owns its wager and dealer marker even when neither is in play.
function railLayout(width, height, count, hero, corners, table) {
  const cx = width / 2;
  const cardW = Math.min(44, width / 7, height / (width > height * 3 ? 6 : 10));
  const boardW = cardW * 5.48;
  const boardH = cardW * 1.4;
  const aisle = Math.max(88, boardW) + 12;
  const crossbar = boardH + 32;
  const cols = Math.ceil(count / 2);
  const rows = Math.max(2, Math.ceil(count / 2));
  const options = [];
  for (const top of corners ? [0, corners] : [0]) {
    const inset = top ? 0 : corners;
    const span = width - 2 * inset;
    const free = height - top;
    const add = (type, dx, dy) => {
      const lane = Math.min(28, dy * .3);
      const size = Math.min(124, dx - Math.min(9, dx * .13), (dy - lane - Math.min(10, dy * .12)) / SEAT_RATIO);
      options.push({ type, size, lane, top, inset, free });
    };
    const across = Math.floor(count / 2);
    add('aisle', Math.min((span - aisle) / (2 * Math.ceil(across / 2)), (width - aisle) / (2 * Math.ceil(cols / 2))), free / 2);
    add('cross', Math.min(span / Math.floor(count / 2), width / cols), (free - crossbar) / 2);
    if (!inset) add('files', width / 2, (free - crossbar) / rows);
  }
  const best = options.reduce((a, b) => a.size >= b.size ? a : b);
  const { type, lane, top, inset, free } = best;
  const seatW = Math.max(1, best.size);
  const seatH = seatW * SEAT_RATIO;
  const upper = type === 'files' ? Math.floor(rows / 2) : 1;
  let cy = top + free / 2;
  const cells = [];
  function row(n, y, above) {
    const edge = above ? inset : 0;
    for (let i = 0; i < n; i++) {
      let x = edge + (width - 2 * edge) * (i + .5) / n;
      if (type === 'aisle') {
        const left = n === 1 ? !above : i < Math.ceil(n / 2);
        const side = Math.max(1, left ? Math.ceil(n / 2) : Math.floor(n / 2));
        const offset = (cx - aisle / 2 - edge) * ((left ? i : n - i - 1) + .5) / side;
        x = left ? edge + offset : width - edge - offset;
      }
      cells.push({ x, y: y + (above ? -1 : 1) * lane / 2, above });
    }
  }
  if (type === 'files') {
    // Keep the board on centre unless one bank needs the extra half row.
    const space = free - crossbar;
    const lower = rows - upper;
    const split = Math.min(space / 2, space - lower * (seatH + lane + Math.min(10, space / rows * .12)));
    for (let i = 0; i < rows; i++) {
      const above = i < upper;
      const remaining = count - cells.length;
      const y = above ? split * (i + .5) / upper : split + crossbar + (space - split) * (i - upper + .5) / lower;
      row(Math.min(2, remaining - (rows - i - 1)), top + y, above);
    }
    cy = top + split + crossbar / 2;
  } else {
    const dy = (free - (type === 'aisle' ? 0 : crossbar)) / 2;
    row(Math.floor(count / 2), top + dy / 2, true);
    row(cols, height - dy / 2, false);
  }
  // Start at the bottom, immediately to the left of the centre line.
  const angle = (p) => (Math.atan2(cx - p.x, p.y - cy) + 2 * Math.PI) % (2 * Math.PI);
  cells.sort((a, b) => angle(a) - angle(b));
  const seats = cells.map(({ x, y, above }, k) => {
    const own = hero && k === 0;
    const chipY = y + (above ? 1 : -1) * (seatH + lane) / 2;
    const marker = Math.max(1, Math.min(20, lane - 2, seatW * .28));
    const betW = Math.max(1, Math.min(56, seatW - marker - 3));
    return {
      x, y, w: seatW + (own ? 3 : 0), h: seatH, hero: own, lane,
      betW, bet: { x: x + (marker + 3) / 2, y: chipY },
      button: { x: x - (betW + 3) / 2, y: chipY, size: marker },
    };
  });
  const felt = { cx, cy: top + free / 2, a: cx - Math.min(38, width * .16), b: free / 2 - Math.min(38, free * .2), shape: outlineOf(table, false) };
  const board = { x: cx, y: cy + 13, width: boardW, height: boardH, cardW, compact: true };
  return { width, height, portrait: height > width, felt, board, seatW, seatH, seats, seatBounds: seats };
}

/**
 * Layout for `count` seats in a `width` x `height` stage. Returns the felt
 * (centre, radii, outline), reserved seat bounds, rendered seat boxes with
 * bet and dealer-button anchors, and the board's card width and centre.
 * `table` names the outline. Index 0 is the bottom seat. `corners` is the side of a square kept free of
 * seats in each top corner (controls float there): the felt's top edge comes
 * down only as far as the seats near the corners need, before seats shrink.
 */
export function layoutTable(width, height, count, { hero = true, corners = 0, table = 'racetrack' } = {}) {
  const rails = () => railLayout(width, height, count, hero, corners, table);
  if (height < 240 || width < 280 || width > height * 3 || height > width * 3) return rails();
  const portrait = height > width * 1.05;
  const shape = outlineOf(table, portrait);
  const cx = width / 2;
  const gap = 4;
  let seatW = Math.max(60, Math.min(144, Math.min(width, height) * (portrait ? (count > 6 ? 0.22 : 0.25) : 0.22)));
  const reserved = corners > 0 ? [{ x: corners / 2, y: corners / 2, w: corners, h: corners }, { x: width - corners / 2, y: corners / 2, w: corners, h: corners }] : [];
  let lift = 0;
  while (seatW >= 42) {
    const seatH = seatW * SEAT_RATIO;
    const heroW = seatW * 1.3;
    const heroH = seatH * 1.75;
    // Keep the seat and its showdown decoration inside the clipped stage.
    const a = width / 2 - heroW / 2 - SEAT_EDGE;
    const top = seatH / 2 + SEAT_EDGE + Math.ceil(seatH * 0.06) + lift;
    const bottom = heroH / 2 + SEAT_EDGE;
    const b = (height - top - bottom) / 2;
    const ccy = top + b;
    const path = outline(cx, ccy, a, b, shape);
    const seatBounds = [];
    for (let k = 0; k < count; k += 1) {
      const p = pointAt(path, (k * path.length) / count);
      seatBounds.push({ x: p.x, y: p.y, w: k === 0 ? heroW : seatW, h: k === 0 ? heroH : seatH });
    }
    let clash = false;
    for (let i = 0; i < seatBounds.length && !clash; i += 1) {
      for (let j = i + 1; j < seatBounds.length; j += 1) {
        if (overlaps(seatBounds[i], seatBounds[j], gap)) {
          clash = true;
          break;
        }
      }
    }
    const result = { width, height, portrait, felt: { cx, cy: ccy, a, b, shape }, seatW, seatH, seatBounds };
    // A seat under a corner control: bring the top of the rail down a little
    // (up to a corner's height), then shrink the seats like any other clash.
    const covered = seatBounds.some((seat, k) => k > 0 && reserved.some((box) => overlaps(seat, box, 0)));
    if (covered && lift < corners) {
      lift += 4;
      continue;
    }
    if (!clash && !covered) {
      result.board = placeBoard(result, reserved);
      if (result.board) {
        // Solve against the larger bottom box even for spectators. Neither
        // sitting down nor standing up can change which layout wins.
        result.seats = seatBounds.map((box, k) => ({ ...box, hero: hero && k === 0 }));
        if (placeChips(result, reserved)) {
          if (!hero) Object.assign(result.seats[0], { y: height - seatH / 2 - SEAT_EDGE, w: seatW, h: seatH });
          return result;
        }
      }
    }
    seatW *= 0.92;
  }
  return rails();
}

// The widest card size whose board (five cards, the pot above them) fits
// between the seats around the felt's centre.
function placeBoard({ felt, seatBounds }, reserved) {
  const innerW = felt.a * 2 * 0.86;
  const innerH = felt.b * 2;
  const blockers = seatBounds.map((s) => ({ left: s.x - s.w / 2 - 6, right: s.x + s.w / 2 + 6, top: s.y - s.h / 2 - 6, bottom: s.y + s.h / 2 + 6 }));
  const startW = Math.min(64, innerW / 5.6, innerH / 3.2);
  for (let cw = startW; cw >= 20; cw -= 1) {
    const boardW = cw * 5 + cw * 0.12 * 4;
    const boardH = cw * 1.4;
    for (const shift of [0, -0.06, 0.06, -0.12, 0.12, -0.18]) {
      const y = felt.cy + shift * felt.b * 2 - boardH * 0.1;
      const box = { left: felt.cx - boardW / 2, right: felt.cx + boardW / 2, top: y - boardH / 2 - 26, bottom: y + boardH / 2 };
      if (box.top < felt.cy - felt.b + 6 || box.bottom > felt.cy + felt.b - 6) continue;
      const hit = blockers.some((r) => r.right > box.left && r.left < box.right && r.bottom > box.top && r.top < box.bottom);
      if (!hit) return { cardW: cw, x: felt.cx, y, width: boardW, height: boardH };
    }
  }
  // A short replay or a phone held sideways can have only a thin strip
  // between the rows of seats. Try smaller cards and use the nearest free
  // space rather than putting a fallback board through a camera.
  // The pot may tuck toward the rail on a very shallow table, but the
  // actual cards stay inside the felt and both avoid the corner controls.
  const bounds = { left: felt.cx - innerW / 2, right: felt.cx + innerW / 2, top: Math.max(0, felt.cy - felt.b - 26), bottom: felt.cy + felt.b };
  const compactBlockers = [...blockers, ...reserved.map(boundsOf)];
  for (let cw = Math.min(20, innerW / 5.6); cw >= 14; cw -= 1) {
    const boardW = cw * 5.48;
    const boardH = cw * 1.4;
    const w = Math.max(boardW, 86);
    const h = boardH + 26;
    const pos = placeHandLabel({ left: felt.cx - w / 2, top: felt.cy - h / 2, width: w, height: h }, bounds, compactBlockers);
    if (pos) return { cardW: cw, x: pos.x + w / 2, y: pos.y + 26 + boardH / 2, width: boardW, height: boardH, compact: true };
  }
  return null;
}
