import test from 'node:test';
import assert from 'node:assert/strict';

import { LEVELS } from '../src/game/levels.js';
import { buildTable, closestSurfacePoint } from '../src/geometry/table.js';
import { Ball } from '../src/physics/ball.js';
import { World } from '../src/physics/world.js';
import { pointInPolygon } from '../src/geometry/polygon.js';
import { BALL_RADIUS, FIXED_DT } from '../src/core/constants.js';

const R = BALL_RADIUS;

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
  const hit = closestSurfacePoint(table, point.x, point.y, 400);
  return hit ? Math.sqrt(hit.distSq) : Infinity;
}

function clearLine(table, from, to, minGap) {
  const samples = 26;
  const limit = 0.78;
  for (let i = 1; i <= samples; i++) {
    const t = (i / samples) * limit;
    const point = { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
    if (surfaceGap(table, point) < minGap) return false;
  }
  return true;
}

/**
 * Finds a legal cue position with a clear straight line into the pocket.
 * Every direction is tried, starting with the one pointing at the table
 * centroid, because some pockets sit on a concave corner.
 */
function findShotOrigin(table, pocket, centroid) {
  const baseAngle = Math.atan2(centroid.y - pocket.y, centroid.x - pocket.x);
  const distances = [3.2, 4.5, 6, 8, 10.5, 13].map((k) => pocket.r + k * R);
  const angularOffsets = [];
  for (let i = 0; i < 36; i++) {
    angularOffsets.push((i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2) * (Math.PI / 18));
  }

  for (const distance of distances) {
    for (const offset of angularOffsets) {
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

/** Returns a copy of `origin` rotated around the pocket, or null if illegal. */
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

function shoot(level, table, origin, targetX, targetY, speed) {
  const dirX = targetX - origin.x;
  const dirY = targetY - origin.y;
  const cue = new Ball({ x: origin.x, y: origin.y, isCue: true, color: '#fff' });
  const world = new World(table, [cue]);
  world.shoot(cue, dirX, dirY, speed);

  let leftTable = false;
  for (let i = 0; i < Math.ceil(8 / FIXED_DT); i++) {
    world.simulate(FIXED_DT);
    if (cue.state === 'active' && !pointInPolygon(cue, table.outline)) leftTable = true;
    if (cue.state !== 'active' && cue.sinkT >= 1) break;
  }
  return { cue, leftTable };
}

const tables = new Map();
for (const level of LEVELS) tables.set(level.id, buildTable(level));

for (const level of LEVELS) {
  test(`level ${level.id} (${level.name}): every pocket accepts a straight shot`, () => {
    const table = tables.get(level.id);
    const centroid = centroidOf(table.outline);

    for (const pocket of table.pockets) {
      const origin = findShotOrigin(table, pocket, centroid);
      assert.ok(origin, `pocket ${pocket.id} has no legal shooting position`);

      for (const speed of [300, 800, 1600]) {
        const { cue, leftTable } = shoot(level, table, origin, pocket.x, pocket.y, speed);
        assert.ok(!leftTable, `pocket ${pocket.id}: ball escaped the table at speed ${speed}`);
        assert.ok(
          cue.state !== 'active',
          `pocket ${pocket.id}: ball was not captured at speed ${speed} (stopped at ${cue.x.toFixed(1)}, ${cue.y.toFixed(1)})`,
        );
        assert.equal(cue.sinkPocket?.id, pocket.id, `pocket ${pocket.id}: ball fell into a different pocket`);
      }
    }
  });

  test(`level ${level.id}: pockets accept angled entries near the jaws`, () => {
    const table = tables.get(level.id);
    const centroid = centroidOf(table.outline);

    for (const pocket of table.pockets) {
      const origin = findShotOrigin(table, pocket, centroid);
      assert.ok(origin, `pocket ${pocket.id} has no legal shooting position`);
      let tested = 0;

      for (const spread of [-0.34, -0.2, 0, 0.2, 0.34]) {
        const angled = spread === 0 ? origin : rotateOriginAround(table, pocket, origin, spread);
        if (!angled) continue;
        tested += 1;
        for (const speed of [420, 1200]) {
          const { cue, leftTable } = shoot(level, table, angled, pocket.x, pocket.y, speed);
          assert.ok(!leftTable, `pocket ${pocket.id}: ball escaped at entry angle ${spread}`);
          assert.ok(
            cue.state !== 'active',
            `pocket ${pocket.id}: entry at angle ${spread}, speed ${speed} failed (stopped at ${cue.x.toFixed(1)},${cue.y.toFixed(1)})`,
          );
        }
      }
      assert.ok(tested >= 3, `pocket ${pocket.id}: too few legal entry angles (${tested})`);
    }
  });

  test(`level ${level.id}: a genuine miss bounces back instead of being captured`, () => {
    const table = tables.get(level.id);
    const centroid = centroidOf(table.outline);

    for (const pocket of table.pockets) {
      const origin = findShotOrigin(table, pocket, centroid);
      if (!origin) continue;
      const dx = pocket.x - origin.x;
      const dy = pocket.y - origin.y;
      const len = Math.hypot(dx, dy);
      const nx = -dy / len;
      const ny = dx / len;
      const side = centroid.x > pocket.x ? 1 : -1;
      const offset = pocket.r + R * 2 + 16;
      const aimX = pocket.x + nx * offset * side;
      const aimY = pocket.y + ny * offset * side;

      const dirX = aimX - origin.x;
      const dirY = aimY - origin.y;
      const cue = new Ball({ x: origin.x, y: origin.y, isCue: true, color: '#fff' });
      const world = new World(table, [cue]);
      world.shoot(cue, dirX, dirY, 900);

      let capturedTime = null;
      const window = 0.45;
      for (let i = 0; i < Math.ceil(8 / FIXED_DT); i++) {
        world.simulate(FIXED_DT);
        assert.ok(pointInPolygon(cue, table.outline), `pocket ${pocket.id}: missed ball escaped the table`);
        if (cue.state !== 'active' && capturedTime === null) capturedTime = world.time;
        if (capturedTime !== null) break;
        if (world.time > 1.2 && cue.speed === 0) break;
      }

      assert.ok(
        capturedTime === null || capturedTime > window,
        `pocket ${pocket.id}: a clear miss was swallowed after ${(capturedTime ?? 0).toFixed(3)}s`,
      );
      assert.ok(surfaceGap(table, cue) > BALL_RADIUS - 1.5, 'ball ended up inside the geometry');
    }
  });
}

test('the sink animation moves the ball into the pocket and removes it', () => {
  const level = LEVELS[0];
  const table = tables.get(1);
  const pocket = table.pockets[0];
  const cue = new Ball({ x: pocket.x + 90, y: pocket.y + 90, isCue: true, color: '#fff' });
  const world = new World(table, [cue]);
  world.shoot(cue, -1, -1, 700);

  let sawSinking = false;
  for (let i = 0; i < 600; i++) {
    world.simulate(FIXED_DT);
    if (cue.state === 'sinking') {
      sawSinking = true;
      const distanceToPocket = Math.hypot(cue.x - pocket.x, cue.y - pocket.y);
      assert.ok(distanceToPocket < pocket.r + BALL_RADIUS, 'sinking ball should be inside the pocket');
      break;
    }
  }
  assert.ok(sawSinking, 'capture did not start a sink');

  for (let i = 0; i < 200; i++) world.simulate(FIXED_DT);
  assert.equal(cue.state, 'pocketed');
  assert.equal(cue.sinkT, 1);
  assert.ok(level);
});

test('corner pockets of level 1 swallow balls from every inward direction', () => {
  const table = tables.get(1);
  for (const pocket of table.pockets.filter((p) => p.kind === 'corner')) {
    for (let i = 0; i < 6; i++) {
      const angle = (-Math.PI / 2) + (i * Math.PI) / 12;
      const distance = pocket.r + 5 * R;
      const x = pocket.x + Math.cos(angle) * distance * (pocket.x > 400 ? -1 : 1);
      const y = pocket.y + Math.sin(angle) * distance * 0 + (pocket.y > 300 ? -1 : 1) * distance * Math.abs(Math.sin(angle));
      const origin = { x, y };
      if (!pointInPolygon(origin, table.outline)) continue;
      if (surfaceGap(table, origin) < R + 2) continue;
      if (!clearLine(table, origin, pocket, R + 0.5)) continue;
      const { cue } = shoot(LEVELS[0], table, origin, pocket.x, pocket.y, 700);
      assert.ok(cue.state !== 'active', `corner pocket ${pocket.id} rejected a valid entry`);
    }
  }
});
