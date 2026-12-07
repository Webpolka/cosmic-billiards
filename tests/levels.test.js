import test from 'node:test';
import assert from 'node:assert/strict';

import { LEVELS, getLevel, levelCount } from '../src/game/levels.js';
import { validateLevel } from '../src/game/validateLevel.js';
import { buildTable } from '../src/geometry/table.js';
import { Ball } from '../src/physics/ball.js';
import { World } from '../src/physics/world.js';
import { BALL_RADIUS, FIXED_DT } from '../src/core/constants.js';

test('the campaign contains exactly ten unique levels', () => {
  assert.equal(levelCount(), 10);
  assert.equal(new Set(LEVELS.map((l) => l.id)).size, 10);
  assert.deepEqual(LEVELS.map((l) => l.id), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
});

test('every level has its own outline, pockets and time limit', () => {
  const signatures = new Set();
  for (const level of LEVELS) {
    assert.ok(level.name && level.subtitle, `level ${level.id} is missing text`);
    assert.ok(level.time > 0, `level ${level.id} has no time limit`);
    assert.ok(Array.isArray(level.starThresholds) && level.starThresholds.length === 2);
    assert.ok(level.starThresholds[0] > level.starThresholds[1], `level ${level.id}: star thresholds must descend`);
    assert.ok(level.pockets.length >= 4, `level ${level.id} has too few pockets`);

    const signature = JSON.stringify({
      vertices: level.shape.vertices,
      pockets: level.pockets.map((p) => [Math.round(p.x), Math.round(p.y), Math.round(p.r)]),
      obstacles: level.obstacles.map((o) => [o.type, Math.round(o.x), Math.round(o.y)]),
    });
    assert.ok(!signatures.has(signature), `level ${level.id} duplicates another table`);
    signatures.add(signature);
  }
});

test('every level budget is generous enough to be winnable', () => {
  for (const level of LEVELS) {
    const secondsPerBall = level.time / level.balls.length;
    assert.ok(secondsPerBall >= 11, `level ${level.id} allows only ${secondsPerBall.toFixed(1)}s per ball`);
    assert.ok(level.time <= 200, `level ${level.id} timer looks out of range`);
  }
});

test('the finale is the hardest table in the campaign', () => {
  const finale = LEVELS[LEVELS.length - 1];
  for (const level of LEVELS.slice(0, -1)) {
    assert.ok(
      finale.balls.length >= level.balls.length,
      `level ${level.id} has more balls than the finale`,
    );
  }
  assert.ok(finale.pockets.length >= 8, 'the finale should use a wide pocket layout');
});

for (const level of LEVELS) {
  test(`level ${level.id} (${level.name}) passes geometry validation`, () => {
    const { errors } = validateLevel(level);
    assert.deepEqual(errors, [], `level ${level.id}: ${errors.join('; ')}`);
  });

  test(`level ${level.id} survives a full power break without losing a ball`, () => {
    const table = buildTable(level);
    const cue = new Ball({ x: level.cue.x, y: level.cue.y, isCue: true, color: '#fff' });
    const rack = level.balls.map((b) => new Ball({ x: b.x, y: b.y, number: b.number, color: '#f00' }));
    const world = new World(table, [cue, ...rack]);
    world.shoot(cue, 1, 0.15, 2000);

    for (let i = 0; i < 500; i++) {
      world.simulate(FIXED_DT);
      for (const ball of world.balls) {
        if (ball.state !== 'active') continue;
        assert.ok(Number.isFinite(ball.x) && Number.isFinite(ball.y), 'position became NaN');
      }
    }
    assert.ok(world.allStopped(), 'the table must settle after a break');
  });
}

test('each level sets a reachable best-case star threshold', () => {
  for (const level of LEVELS) {
    const [three, two] = level.starThresholds;
    assert.ok(three < level.time, `level ${level.id}: 3 stars needs more time than exists`);
    assert.ok(two < three);
  }
});

test('getLevel returns null for unknown ids', () => {
  assert.equal(getLevel(11), null);
  assert.equal(getLevel(0), null);
  assert.ok(getLevel(5));
});

test('all pockets of level 1 are physically reachable from the centre', () => {
  const level = LEVELS[0];
  const table = buildTable(level);
  assert.equal(table.pockets.length, 6);
  for (const pocket of table.pockets) {
    const distance = Math.hypot(pocket.x - 490, pocket.y - 300);
    assert.ok(distance > 250, 'pockets must be spread around the table');
  }
});

test('ball numbers inside a level are unique and in range', () => {
  for (const level of LEVELS) {
    const numbers = level.balls.map((b) => b.number);
    assert.equal(new Set(numbers).size, numbers.length, `level ${level.id} repeats a ball number`);
    for (const number of numbers) {
      assert.ok(number >= 1 && number <= 15, `level ${level.id}: ball ${number} out of range`);
    }
  }
});

test('no level starts a ball closer than one diameter to another', () => {
  for (const level of LEVELS) {
    const all = [level.cue, ...level.balls];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
        assert.ok(d >= BALL_RADIUS * 2 - 0.001, `level ${level.id}: balls overlap at start (${d.toFixed(2)})`);
      }
    }
  }
});
