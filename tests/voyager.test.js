import test from 'node:test';
import assert from 'node:assert/strict';

import { ACTIVE_LEVELS, COLLECTIONS, getCollection, getLevel, levelCount } from '../src/game/collections.js';
import { LEVELS as CLASSIC_LEVELS } from '../src/game/levels.js';
import { validateLevel } from '../src/game/validateLevel.js';
import { buildTable, closestSurfacePoint, findPocket } from '../src/geometry/table.js';
import { pointInPolygon } from '../src/geometry/polygon.js';
import { Ball } from '../src/physics/ball.js';
import { World } from '../src/physics/world.js';
import { predictShot } from '../src/physics/predict.js';
import { BALL_RADIUS, FIXED_DT, MAX_SHOT_SPEED } from '../src/core/constants.js';
import { VOYAGER_RACKS, rackFor } from '../src/game/racksVoyager.js';
import { triangleRack } from '../src/game/levels.js';

const R = BALL_RADIUS;
const BALL_DIAMETER = R * 2;

const tables = new Map();
for (const level of ACTIVE_LEVELS) tables.set(level.id, buildTable(level));

// The campaign is classic 1..10 followed by the voyager tables renumbered
// 11..20; voyager-specific expectations apply to the second block.
const VOYAGER_ACTIVE = ACTIVE_LEVELS.filter((level) => level.id > CLASSIC_LEVELS.length);
const voyagerId = (level) => level.id - CLASSIC_LEVELS.length;

function centroidOf(points) {
  let x = 0;
  let y = 0;
  for (const p of points) {
    x += p.x;
    y += p.y;
  }
  return { x: x / points.length, y: y / points.length };
}

function surfaceGap(table, point) {
  const hit = closestSurfacePoint(table, point.x, point.y, 500);
  return hit ? Math.sqrt(hit.distSq) : Infinity;
}

function clearLine(table, from, to, minGap) {
  const samples = 26;
  const limit = 0.8;
  for (let i = 1; i <= samples; i++) {
    const t = (i / samples) * limit;
    const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (surfaceGap(table, point) < minGap) return false;
  }
  return true;
}

/** Legal cue position with a clear straight line into the pocket. */
function findShotOrigin(table, pocket, centroid) {
  const baseAngle = Math.atan2(centroid.y - pocket.y, centroid.x - pocket.x);
  const distances = [3.4, 4.6, 6, 8, 10.5, 13].map((k) => pocket.r + k * R);
  const offsets = [];
  for (let i = 0; i < 40; i++) {
    offsets.push((i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 20));
  }

  for (const distance of distances) {
    for (const offset of offsets) {
      const angle = baseAngle + offset;
      const origin = {
        x: pocket.x + Math.cos(angle) * distance,
        y: pocket.y + Math.sin(angle) * distance,
      };
      if (!pointInPolygon(origin, table.outline)) continue;
      if (surfaceGap(table, origin) < R + 2) continue;
      if (!clearLine(table, origin, pocket, R + 0.5)) continue;
      return origin;
    }
  }
  return null;
}

function rotateOriginAround(table, pocket, origin, delta) {
  const dx = origin.x - pocket.x;
  const dy = origin.y - pocket.y;
  const cos = Math.cos(delta);
  const sin = Math.sin(delta);
  const point = {
    x: pocket.x + dx * cos - dy * sin,
    y: pocket.y + dx * sin + dy * cos,
  };
  if (!pointInPolygon(point, table.outline)) return null;
  if (surfaceGap(table, point) < R + 2) return null;
  if (!clearLine(table, point, pocket, R + 0.5)) return null;
  return point;
}

function shootAt(table, origin, targetX, targetY, speed) {
  const cue = new Ball({ x: origin.x, y: origin.y, isCue: true, color: '#fff' });
  const world = new World(table, [cue]);
  world.shoot(cue, targetX - origin.x, targetY - origin.y, speed);

  let leftTable = false;
  const steps = Math.ceil(9 / FIXED_DT);
  for (let i = 0; i < steps; i++) {
    world.simulate(FIXED_DT);
    if (cue.state === 'active' && !pointInPolygon(cue, table.outline)) leftTable = true;
    if (cue.state === 'sinking' && cue.sinkT >= 1) break;
  }
  return { cue, leftTable, world };
}

// --- Collection registry ---------------------------------------------------

test('the campaign combines both collections and keeps them in the registry', () => {
  const campaign = getCollection('campaign');
  const voyager = getCollection('voyager');
  const classic = getCollection('classic');
  assert.ok(campaign && voyager && classic, 'all collections must exist');
  assert.equal(campaign.enabled, true);
  assert.equal(voyager.enabled, false);
  assert.equal(classic.enabled, false);
  assert.equal(classic.levels.length, 10, 'the classic tables must not be deleted');
  assert.equal(voyager.levels.length, 10);
  assert.equal(campaign.levels.length, 20);
  assert.equal(levelCount(), 20);
  assert.deepEqual(ACTIVE_LEVELS, campaign.levels);
  assert.equal(ACTIVE_LEVELS[0].collection, 'campaign');
  assert.equal(ACTIVE_LEVELS[10].collection, 'campaign');
  assert.equal(getLevel(1).name, CLASSIC_LEVELS[0].name, 'classic tables keep their order');
  assert.equal(getLevel(11).name, voyager.levels[0].name, 'voyager tables follow the classic set');
  assert.equal(getLevel(21), null);
  assert.equal(COLLECTIONS.filter((c) => c.enabled).length, 1);
  assert.equal(CLASSIC_LEVELS.length, 10);
  assert.equal(VOYAGER_ACTIVE.length, 10);
});

test('all ten new tables have a different outline, not just different clutter', () => {
  const signatures = new Set();
  let nonRectangular = 0;
  for (const level of VOYAGER_ACTIVE) {
    const vertices = level.shape.vertices;
    assert.ok(vertices.length >= 3, `level ${level.id} has no outline`);
    const signature = vertices.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`).join(';');
    assert.ok(!signatures.has(signature), `level ${level.id} repeats another outline`);
    signatures.add(signature);

    // A plain rectangle (or a rotated one) has exactly four corners.
    if (level.shape.vertices.length > 4) nonRectangular += 1;
  }
  assert.equal(nonRectangular, 10, 'every new table should be more than a rectangle');
});

test('every new table is playable geometry with two jaws per pocket', () => {
  for (const level of ACTIVE_LEVELS) {
    const { errors } = validateLevel(level);
    assert.deepEqual(errors, [], `level ${level.id}: ${errors.join('; ')}`);
    const table = tables.get(level.id);
    assert.ok(table.pockets.length >= 6, `level ${level.id} needs at least six pockets`);
    for (const pocket of table.pockets) {
      assert.equal(pocket.mouth.length, 2, `level ${level.id} pocket ${pocket.id} has no jaws`);
      assert.ok(pocket.throatRadius < pocket.r && pocket.throatRadius > 0);
      // Capture radius and the visible mouth radius are the same number.
      assert.equal(findPocket(table, pocket.x, pocket.y)?.id, pocket.id);
    }
  }
});

test('new pockets are 1.5–1.8 ball diameters wide', () => {
  for (const level of VOYAGER_ACTIVE) {
    const table = tables.get(level.id);
    for (const pocket of table.pockets) {
      const diameter = pocket.r * 2;
      assert.ok(
        diameter >= BALL_DIAMETER * 1.5 - 0.2 && diameter <= BALL_DIAMETER * 1.8 + 0.2,
        `level ${level.id} pocket ${pocket.id}: diameter ${diameter.toFixed(1)} is outside 1.5–1.8 balls`,
      );
      const [a, b] = pocket.mouth;
      const width = Math.hypot(a.x - b.x, a.y - b.y);
      assert.ok(
        width >= BALL_DIAMETER * 1.5 - 1 && width <= BALL_DIAMETER * 1.8 + 1,
        `level ${level.id} pocket ${pocket.id}: mouth width ${width.toFixed(1)}`,
      );
    }
  }
});

// --- Starting layouts ------------------------------------------------------

/** Translation-invariant fingerprint: all pairwise distances, sorted. */
function layoutSignature(balls) {
  const distances = [];
  for (let i = 0; i < balls.length; i++) {
    for (let j = i + 1; j < balls.length; j++) {
      distances.push(Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y).toFixed(1));
    }
  }
  return distances.sort((a, b) => Number(a) - Number(b)).join(';');
}

test('каждый из десяти уровней имеет собственную расстановку шаров', () => {
  assert.equal(Object.keys(VOYAGER_RACKS).length, VOYAGER_ACTIVE.length);
  const signatures = new Map();
  const triangleSignature = layoutSignature(triangleRack(0, 0, 10));

  for (const level of VOYAGER_ACTIVE) {
    const rack = VOYAGER_RACKS[voyagerId(level)];
    assert.ok(Array.isArray(rack) && rack.length === 10, `level ${level.id}: expected 10 object balls`);
    assert.deepEqual(level.balls, rackFor(voyagerId(level)), `level ${level.id} does not use its authored rack`);
    assert.equal(new Set(rack.map((ball) => ball.number)).size, 10, `level ${level.id}: duplicate numbers`);

    const signature = layoutSignature(rack);
    assert.ok(!signatures.has(signature), `level ${level.id} repeats the layout of level ${signatures.get(signature)}`);
    signatures.set(signature, level.id);
    assert.notEqual(signature, triangleSignature, `level ${level.id} still uses a standard triangle`);
  }
  assert.equal(signatures.size, 10);
});

test('расстановки не являются стандартным треугольником и не сбиваются в одну точку', () => {
  for (const level of VOYAGER_ACTIVE) {
    const rack = VOYAGER_RACKS[voyagerId(level)];
    const xs = rack.map((ball) => ball.x);
    const ys = rack.map((ball) => ball.y);
    const width = Math.max(...xs) - Math.min(...xs);
    const height = Math.max(...ys) - Math.min(...ys);
    assert.ok(width > 150 && height > 150, `level ${level.id}: layout is too compact (${width.toFixed(0)}×${height.toFixed(0)})`);

    // A triangular rack has a distinctive 4-3-2-1 row structure: at least four
    // balls share a line along one axis. The authored layouts avoid it.
    const rows = new Map();
    for (const ball of rack) {
      const key = String(Math.round(ball.x / 15));
      rows.set(key, (rows.get(key) ?? 0) + 1);
    }
    assert.ok(Math.max(...rows.values()) <= 3, `level ${level.id}: looks like a rack row`);
  }
});

test('у каждого стола достаточно времени и достижимые пороги звёзд', () => {
  for (const level of ACTIVE_LEVELS) {
    const secondsPerBall = level.time / level.balls.length;
    assert.ok(secondsPerBall >= 11, `level ${level.id}: только ${secondsPerBall.toFixed(1)} с на шар`);
    const [three, two] = level.starThresholds;
    assert.ok(three < level.time && two < three, `level ${level.id}: пороги звёзд невыполнимы`);
  }
});

test('rackFor отдаёт копию, чтобы сессия не меняла конфигурацию', () => {
  const first = rackFor(1);
  first[0].x = -999;
  assert.notEqual(VOYAGER_RACKS[1][0].x, -999);
  assert.deepEqual(rackFor(1), VOYAGER_RACKS[1]);
  assert.deepEqual(rackFor(99), []);
});

// --- Pockets ---------------------------------------------------------------

for (const level of ACTIVE_LEVELS) {
  test(`level ${level.id} (${level.name}): every pocket swallows a straight shot`, () => {
    const table = tables.get(level.id);
    const centroid = centroidOf(table.outline);

    for (const pocket of table.pockets) {
      const origin = findShotOrigin(table, pocket, centroid);
      assert.ok(origin, `level ${level.id} pocket ${pocket.id}: no legal shooting position`);

      for (const speed of [420, 1400]) {
        const { cue, leftTable } = shootAt(table, origin, pocket.x, pocket.y, speed);
        assert.ok(!leftTable, `level ${level.id} pocket ${pocket.id}: ball escaped the table`);
        assert.equal(cue.state, 'pocketed', `level ${level.id} pocket ${pocket.id}: ball not captured at ${speed}`);
        assert.equal(cue.sinkPocket?.id, pocket.id, `level ${level.id} pocket ${pocket.id}: wrong pocket`);
      }
    }
  });

  test(`level ${level.id} (${level.name}): angled entries near the jaws still drop`, () => {
    const table = tables.get(level.id);
    const centroid = centroidOf(table.outline);

    for (const pocket of table.pockets) {
      const origin = findShotOrigin(table, pocket, centroid);
      if (!origin) continue;
      let tested = 0;
      for (const spread of [-0.3, -0.16, 0.16, 0.3]) {
        const angled = rotateOriginAround(table, pocket, origin, spread);
        if (!angled) continue;
        tested += 1;
        const { cue, leftTable } = shootAt(table, angled, pocket.x, pocket.y, 900);
        assert.ok(!leftTable, `level ${level.id} pocket ${pocket.id}: escaped at ${spread}`);
        assert.equal(
          cue.state,
          'pocketed',
          `level ${level.id} pocket ${pocket.id}: entry at ${spread} failed (${cue.x.toFixed(1)},${cue.y.toFixed(1)})`,
        );
      }
      assert.ok(tested >= 2, `level ${level.id} pocket ${pocket.id}: too few legal entry angles`);
    }
  });

  test(`level ${level.id} (${level.name}): the capture zone is exactly the drawn mouth`, () => {
    const table = tables.get(level.id);

    for (const pocket of table.pockets) {
      // A ball is swallowed when its centre enters the mouth circle — the same
      // circle the renderer draws. One unit inside is a pot, one unit outside
      // is not.
      const inside = {
        x: pocket.x + pocket.facing.x * (pocket.r - 1),
        y: pocket.y + pocket.facing.y * (pocket.r - 1),
      };
      const outside = {
        x: pocket.x + pocket.facing.x * (pocket.r + 1),
        y: pocket.y + pocket.facing.y * (pocket.r + 1),
      };
      assert.equal(findPocket(table, inside.x, inside.y)?.id, pocket.id);
      const beyond = findPocket(table, outside.x, outside.y);
      assert.ok(!beyond || beyond.id !== pocket.id, `level ${level.id} pocket ${pocket.id} has a suction field`);
    }
  });
}

// --- Geometry and physics --------------------------------------------------

for (const level of ACTIVE_LEVELS) {
  test(`level ${level.id} (${level.name}): a full-power break stays inside and settles`, () => {
    const table = tables.get(level.id);
    const cue = new Ball({ x: level.cue.x, y: level.cue.y, isCue: true, color: '#fff' });
    const rack = level.balls.map((b) => new Ball({ x: b.x, y: b.y, number: b.number, color: '#f00' }));
    const world = new World(table, [cue, ...rack]);
    const target = rack[0];
    world.shoot(cue, target.x - cue.x, target.y - cue.y, MAX_SHOT_SPEED);

    let escapes = 0;
    for (let i = 0; i < Math.ceil(18 / FIXED_DT); i++) {
      world.simulate(FIXED_DT);
      for (const ball of world.balls) {
        if (ball.state !== 'active') continue;
        assert.ok(Number.isFinite(ball.x) && Number.isFinite(ball.y), 'position became NaN');
        if (!pointInPolygon(ball, table.outline)) escapes += 1;
      }
      if (world.isSettled()) break;
    }
    assert.equal(escapes, 0, `level ${level.id}: ${escapes} ball frame(s) outside the table`);
    assert.ok(world.allStopped(), `level ${level.id}: the rack never settled`);
  });

  test(`level ${level.id} (${level.name}): the aim guide works on this outline`, () => {
    const table = tables.get(level.id);
    const cue = new Ball({ x: level.cue.x, y: level.cue.y, isCue: true, color: '#fff' });
    const balls = level.balls.map((b) => new Ball({ x: b.x, y: b.y, number: b.number, color: '#f00' }));
    const world = { balls: [cue, ...balls] };

    const target = balls[0];
    const guide = predictShot(table, world.balls, cue, { x: target.x - cue.x, y: target.y - cue.y });
    assert.ok(guide, `level ${level.id}: no guide`);
    assert.ok(guide.cuePath.length >= 2);
    for (const point of guide.cuePath) {
      assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), `level ${level.id}: guide has NaN`);
    }
    assert.equal(guide.cuePath[0].x, cue.x);
    assert.ok(guide.hit, `level ${level.id}: the guide never hits anything`);

    // Every direction produces a finite guide (two segments when it bounces).
    for (let i = 0; i < 16; i++) {
      const angle = (i * Math.PI * 2) / 16;
      const aimed = predictShot(table, [cue], cue, { x: Math.cos(angle), y: Math.sin(angle) });
      assert.ok(aimed, `level ${level.id}: no guide at angle ${i}`);
      for (const point of aimed.cuePath) {
        assert.ok(Number.isFinite(point.x) && Number.isFinite(point.y), `level ${level.id}: guide NaN at angle ${i}`);
      }
    }

    // Standing in front of a pocket and aiming into it must show the pocket.
    for (const pocket of table.pockets) {
      const [m0, m1] = pocket.mouth;
      const chord = { x: m1.x - m0.x, y: m1.y - m0.y };
      const chordLength = Math.hypot(chord.x, chord.y) || 1;
      let normal = { x: -chord.y / chordLength, y: chord.x / chordLength };
      if (normal.x * pocket.facing.x + normal.y * pocket.facing.y < 0) {
        normal = { x: -normal.x, y: -normal.y };
      }
      const spot = {
        x: pocket.x + normal.x * (pocket.r + R * 3),
        y: pocket.y + normal.y * (pocket.r + R * 3),
      };
      if (!pointInPolygon(spot, table.outline)) continue;
      if (surfaceGap(table, spot) < R + 1.5) continue;
      const probe = new Ball({ x: spot.x, y: spot.y, isCue: true, color: '#fff' });
      const aimed = predictShot(table, [probe], probe, { x: pocket.x - spot.x, y: pocket.y - spot.y });
      assert.ok(aimed && aimed.hit, `level ${level.id} pocket ${pocket.id}: no guide into the pocket`);
      assert.equal(aimed.hit.type, 'pocket', `level ${level.id} pocket ${pocket.id}: guide misses its own pocket`);
      assert.equal(aimed.hit.pocket.id, pocket.id);
    }
  });

  test(`level ${level.id} (${level.name}): a fast ball never tunnels through a cushion`, () => {
    const table = tables.get(level.id);
    const centroid = centroidOf(table.outline);

    for (let direction = 0; direction < 12; direction++) {
      const angle = (direction * Math.PI * 2) / 12;
      const cue = new Ball({ x: level.cue.x, y: level.cue.y, isCue: true, color: '#fff' });
      const world = new World(table, [cue]);
      world.shoot(cue, Math.cos(angle), Math.sin(angle), MAX_SHOT_SPEED);
      for (let i = 0; i < Math.ceil(3 / FIXED_DT); i++) {
        world.simulate(FIXED_DT);
        if (cue.state !== 'active') break;
        assert.ok(
          pointInPolygon(cue, table.outline),
          `level ${level.id}: ball tunnels out at angle ${direction} near ${cue.x.toFixed(0)},${cue.y.toFixed(0)}`,
        );
        assert.ok(surfaceGap(table, cue) > -R * 0.6, `level ${level.id}: ball sank into a cushion`);
        assert.ok(centroid);
      }
    }
  });
}

test('every new table has room for its cue ball to respawn', async () => {
  const { GameSession } = await import('../src/game/session.js');
  for (const level of ACTIVE_LEVELS) {
    const session = new GameSession(level);
    session.cue.state = 'pocketed';
    session.cue.sinkT = 1;
    session.update(FIXED_DT);
    assert.equal(session.cue.state, 'active', `level ${level.id}: cue ball could not respawn`);
    assert.ok(
      pointInPolygon(session.cue, session.table.outline),
      `level ${level.id}: cue respawned outside the table`,
    );
  }
});
