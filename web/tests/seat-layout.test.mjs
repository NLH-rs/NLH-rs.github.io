import assert from 'node:assert/strict';
import test from 'node:test';
import { BET_WIDTH, feltPath, layoutTable, seatOrder, seatTile } from '../js/poker/geometry.js';

for (const table of ['racetrack', 'oval', 'octagon']) {

test(`every physical seat can be the sole hero without changing clockwise order (${table})`, () => {
  for (let count = 2; count <= 9; count += 1) {
    const seats = Array.from({ length: count }, (_, i) => i);
    for (const viewer of seats) {
      const { order, hero } = seatOrder(seats, (seat) => seat === viewer);
      const layout = layoutTable(382, 640, count, { table, hero, corners: 52 });
      assert.deepEqual(order, seats.map((i) => (i + viewer) % count));
      assert.deepEqual(order.filter((_, slot) => layout.seats[slot].hero), [viewer]);
    }
  }
});

test(`sparse seating and observers keep the board and felt in the same place (${table})`, () => {
  const seats = [1, 4, 6, 8];
  const observer = seatOrder(seats, (seat) => seat === 7);
  const seated = seatOrder(seats, (seat) => seat === 6);
  assert.deepEqual(observer, { order: seats, hero: false });
  assert.deepEqual(seated, { order: [6, 8, 1, 4], hero: true });
  for (const [width, height] of [[312, 456], [430, 320], [1232, 700]]) {
    const watching = layoutTable(width, height, seats.length, { table, hero: observer.hero, corners: 52 });
    const playing = layoutTable(width, height, seats.length, { table, hero: seated.hero, corners: 52 });
    assert.deepEqual(watching.board, playing.board);
    assert.deepEqual(watching.felt, playing.felt);
    assert.ok(watching.seats.every((seat) => !seat.hero && seat.w === watching.seatW));
    assert.ok(playing.seats[0].w > watching.seats[0].w);
  }
});

const intersects = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

test(`reserved hero box stays clear of the board, other seats and stage edges (${table})`, () => {
  for (const [width, height] of [[312, 456], [382, 732], [430, 320], [550, 365], [1232, 708]]) {
    for (let count = 2; count <= 9; count += 1) {
      const { seats: [hero, ...others], board } = layoutTable(width, height, count, { table, hero: true, corners: 52 });
      assert.ok(hero.y + hero.h / 2 <= height && hero.y - hero.h / 2 >= 0);
      assert.ok(hero.x + hero.w / 2 <= width && hero.x - hero.w / 2 >= 0);
      assert.ok(!intersects(hero, { ...board, w: board.width, h: board.height }));
      assert.ok(others.every((seat) => !intersects(hero, seat)));
      const dealer = { ...hero.button, w: 22, h: 22 };
      assert.ok([hero, ...others, { ...board, w: board.width, h: board.height }, { ...hero.bet, w: 80, h: 26 }].every((box) => !intersects(box, dealer)));
    }
  }
});

const VIEWPORTS = [[312, 456], [320, 568], [360, 640], [382, 732], [414, 896], [430, 320], [568, 320], [550, 365], [768, 1024], [1024, 768], [1232, 708], [1920, 1000]];
const box = ({ x, y, w, h }) => ({ x, y, w, h });
// Strictly overlapping by more than rounding noise.
const clash = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w - 0.01 && Math.abs(a.y - b.y) * 2 < a.h + b.h - 0.01;

test(`full tables keep distinct wager, camera, board and dealer slots across aspect ratios (${table})`, () => {
  const stages = [[350, 200], [340, 200], [1350, 200], [200, 1300], [460, 126], [192, 335]];
  for (let i = 0; i < 42; i++) stages.push([190 + i * 13, 150 + (i * 71) % 410]);
  for (const [w, h] of stages) {
    for (const corners of [0, 52]) {
      for (let count = 2; count <= 10; count++) {
        const { seats, board } = layoutTable(w, h, count, { table, corners });
        const boxes = [
          ...seats.map(box),
          ...seats.map((s) => ({ x: s.bet.x, y: s.bet.y - (s.lane ? 0 : 4), w: s.betW, h: s.lane ?? (s.betW === BET_WIDTH ? 30 : 24) })),
          { x: board.x, y: board.y - 13, w: Math.max(board.width, board.compact ? 86 : 100), h: board.height + 26 },
        ];
        if (corners) for (const x of [26, w - 26]) boxes.push({ x, y: 26, w: 52, h: 52 });
        const check = (a, others) => {
          const where = `${w}x${h}, seats=${count}, corners=${corners}, ${JSON.stringify(a)}`;
          assert.ok(a.w > 0 && a.h > 0 && a.x >= a.w / 2 && a.x + a.w / 2 <= w + .01 && a.y >= a.h / 2 && a.y + a.h / 2 <= h + .01, where);
          const hit = others.find((b) => clash(a, b));
          assert.ok(!hit, `${where} intersects ${JSON.stringify(hit)}`);
        };
        boxes.forEach((a, i) => check(a, boxes.slice(i + 1)));
        for (const { button } of seats) check({ ...button, w: button.size ?? 22, h: button.size ?? 22 }, boxes);
      }
    }
  }
});

test(`winning cards and plate rings have room at each edge of the clipped stage (${table})`, () => {
  for (const [width, height] of VIEWPORTS) {
    for (let count = 2; count <= 10; count += 1) {
      for (const hero of [true, false]) {
        const { seats } = layoutTable(width, height, count, { table, hero, corners: 52 });
        for (const { x, y, w, h } of seats) {
          const label = `${width}x${height} seats=${count} hero=${hero} at ${x},${y}`;
          assert.ok(x - w / 2 >= 5 && width - (x + w / 2) >= 5, `${label}: card rings`);
          assert.ok(y - h / 2 >= 5 + h * 0.06, `${label}: lifted card and ring`);
          assert.ok(height - (y + h / 2) >= 4, `${label}: winner plate ring`);
        }
      }
    }
  }
});

test(`video tiles never overlap each other, the board, the corner controls or the stage edge (${table})`, () => {
  for (const [width, height] of VIEWPORTS) {
    for (let count = 2; count <= 10; count += 1) {
      for (const hero of [true, false]) {
        const corners = 52;
        const layout = layoutTable(width, height, count, { table, hero, corners });
        const tiles = layout.seats.map((seat, k) => ({ k, seat, tile: seatTile(seat) }));
        const where = `${width}x${height} seats=${count} hero=${hero}`;
        const board = { x: layout.board.x, y: layout.board.y - 13, w: layout.board.width, h: layout.board.height + 26 };
        const controls = [{ x: corners / 2, y: corners / 2, w: corners, h: corners }, { x: width - corners / 2, y: corners / 2, w: corners, h: corners }];
        for (const { k, seat, tile } of tiles) {
          const label = `${where} seat ${k}`;
          // Same aspect everywhere, a strip for the name below the picture, all within the seat's reserved box.
          assert.ok(Math.abs(tile.w / tile.h - 4 / 3) < 0.01 || seat.hero, `${label}: aspect`);
          assert.ok(tile.x - tile.w / 2 >= seat.x - seat.w / 2 - 0.01 && tile.x + tile.w / 2 <= seat.x + seat.w / 2 + 0.01, `${label}: inside seat (x)`);
          assert.ok(tile.y - tile.h / 2 >= seat.y - seat.h / 2 - 0.01 && tile.y + tile.h / 2 <= seat.y + seat.h / 2 + 0.01, `${label}: inside seat (y)`);
          assert.ok(tile.x - tile.w / 2 >= -0.01 && tile.x + tile.w / 2 <= width + 0.01, `${label}: stage (x)`);
          assert.ok(tile.y - tile.h / 2 >= -0.01 && tile.y + tile.h / 2 <= height + 0.01, `${label}: stage (y)`);
          assert.ok(!clash(tile, board), `${label}: board`);
          if (k > 0) assert.ok(controls.every((c) => !clash(tile, c)), `${label}: corner controls`);
          for (const other of tiles) if (other.k > k) assert.ok(!clash(tile, other.tile), `${label}: seat ${other.k}`);
        }
        // Whoever has a camera on, the hero's cards box stays clear too (the hero camera is inside the plate).
        const [first, ...rest] = layout.seats;
        assert.ok(rest.every((seat) => !clash(box(first), seat)), `${where}: hero box`);
      }
    }
  }
});

test(`video tiles scale with the seat and keep one aspect ratio (${table})`, () => {
  const small = seatTile(layoutTable(312, 456, 9, { table, corners: 52 }).seats[1]);
  const large = seatTile(layoutTable(1920, 1000, 9, { table, corners: 52 }).seats[1]);
  assert.ok(large.w > small.w);
  assert.ok(Math.abs(small.w / small.h - large.w / large.h) < 0.01);
});

test(`short replay stages keep reserved cameras and hero cards clear of the board and pot (${table})`, () => {
  for (const [width, height] of [[560, 156], [480, 170], [540, 200], [380, 235]]) {
    for (const corners of [0, 52]) {
      for (let count = 2; count <= 9; count += 1) {
        const { seats, board } = layoutTable(width, height, count, { table, corners });
        const center = { x: board.x, y: board.y - 13, w: board.width, h: board.height + 26 };
        assert.ok(seats.every((seat) => !clash(seatTile(seat), center)), `${width}x${height}, ${count}, corners=${corners}`);
      }
    }
  }
});

test(`wagers including their chip overhang are placed outside cameras, hero cards and the board (${table})`, () => {
  for (const [width, height] of VIEWPORTS) {
    for (let count = 2; count <= 10; count += 1) {
      const { seats, board } = layoutTable(width, height, count, { table, corners: 52 });
      const community = { x: board.x, y: board.y, w: board.width, h: board.height };
      const pot = { x: board.x, y: board.y - board.height / 2 - 13, w: board.compact ? 86 : Math.max(100, Math.min(board.width, 152)), h: 26 };
      for (const seat of seats) {
        const wager = { ...seat.bet, y: seat.bet.y - 4, w: seat.betW, h: seat.betW === BET_WIDTH ? 30 : 24 };
        const where = `${width}x${height}, ${count}, seat at ${seat.x},${seat.y}`;
        assert.ok([...seats, community, pot].every((item) => !clash(wager, item)), where);
        assert.ok(wager.x - wager.w / 2 >= 0 && wager.x + wager.w / 2 <= width, where);
        assert.ok(wager.y - wager.h / 2 >= 0 && wager.y + wager.h / 2 <= height, where);
      }
    }
  }
});

}

test('an outline is drawn through the points its seats follow', () => {
  const points = (path) => path.slice(1, -1).split('L').map((pair) => pair.split(' ').map(Number));
  const octagon = points(feltPath(500, 300, 400, 200, { cut: 0.5 }));
  assert.deepEqual(octagon, [[900, 400], [800, 500], [200, 500], [100, 400], [100, 200], [200, 100], [800, 100], [900, 200]],
    'corners are cut at 45 degrees on a table of any proportion');
  assert.equal(points(feltPath(500, 300, 400, 200, { n: 2.3 })).length, 96);
  const { felt } = layoutTable(1232, 708, 6, { table: 'octagon', corners: 52 });
  assert.ok(felt.shape.cut);
  assert.deepEqual(layoutTable(1232, 708, 6, { table: 'triangle' }), layoutTable(1232, 708, 6));
});
