import test from 'node:test';
import assert from 'node:assert/strict';

import { Ball } from '../src/physics/ball.js';
import { World } from '../src/physics/world.js';
import { buildTable } from '../src/geometry/table.js';
import { resolveBallImpulse } from '../src/physics/collision.js';
import { LEVELS } from '../src/game/levels.js';
import { BALL_RADIUS, FIXED_DT, MAX_SHOT_SPEED } from '../src/core/constants.js';
import { pointInPolygon } from '../src/geometry/polygon.js';
import { isOnTable } from './helpers.js';

const SIMPLE_LEVEL = {
  shape: {
    vertices: [
      { x: 0, y: 0 },
      { x: 400, y: 0 },
      { x: 400, y: 320 },
      { x: 0, y: 320 },
    ],
    cornerRadius: 12,
  },
  pockets: [{ x: 0, y: 0, r: 30 }],
  obstacles: [],
};

function makeWorld(level, ballSpecs, balls = []) {
  const table = buildTable(level);
  const all = ballSpecs.map((spec) => new Ball(spec));
  const world = new World(table, [...all, ...balls]);
  return { table, world, balls: all };
}

test('head-on collision transfers momentum and respects restitution', () => {
  const result = resolveBallImpulse(500, 0, 0, 0, 1, 0, 1, 1, 0.96);
  assert.ok(result);
  const totalBefore = 500;
  const totalAfter = result.ax + result.bx;
  assert.ok(Math.abs(totalAfter - totalBefore) < 1e-9, 'momentum must be conserved');
  assert.ok(result.bx > 480, `target should take almost all speed, got ${result.bx}`);
  // With e = 0.96 the cue ball keeps (1 - e) / 2 of its speed.
  assert.ok(Math.abs(result.ax - 10) < 0.5, `cue ball should nearly stop, got ${result.ax}`);

  // A truly elastic collision swaps the velocities.
  const elastic = resolveBallImpulse(500, 0, 0, 0, 1, 0, 1, 1, 1);
  assert.ok(Math.abs(elastic.ax) < 1e-9);
  assert.ok(Math.abs(elastic.bx - 500) < 1e-9);
});

test('separating balls are not given another impulse', () => {
  assert.equal(resolveBallImpulse(100, 0, 500, 0, 1, 0, 1, 1), null);
});

test('a ball bounces off a cushion with the wall restitution', () => {
  const { world, balls } = makeWorld(SIMPLE_LEVEL, [{ x: 300, y: 160, color: '#fff' }]);
  const ball = balls[0];
  ball.vx = 600;
  let bounced = false;
  for (let i = 0; i < 400; i++) {
    world.simulate(FIXED_DT);
    assert.ok(ball.x <= 400 - BALL_RADIUS + 0.01, `ball penetrated the wall: ${ball.x}`);
    if (!bounced && ball.vx < 0) {
      bounced = true;
      // Incoming 600 minus a little rolling friction, reflected with e = 0.82.
      assert.ok(ball.vx < -400 && ball.vx > -520, `unexpected rebound speed ${ball.vx}`);
    }
  }
  assert.ok(bounced, 'ball never bounced back');
});

test('a corner stop never lets a ball through the rounded corner', () => {
  const level = {
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 300 },
        { x: 0, y: 300 },
      ],
      cornerRadius: 60,
    },
    pockets: [{ x: 0, y: 300, r: 30 }],
  };
  const { world, balls, table } = makeWorld(level, [{ x: 340, y: 60, color: '#fff' }]);
  const ball = balls[0];
  ball.vx = 1700;
  ball.vy = 1500;
  for (let i = 0; i < 1200; i++) {
    world.simulate(FIXED_DT);
    assert.ok(pointInPolygon(ball, table.outline), 'ball left the table at the corner');
    assert.ok(isOnTable(table, ball, 1.2), `ball entered the cushion at ${ball.x},${ball.y}`);
  }
});

test('rolling friction always slows a ball down without reversing it', () => {
  const { world, balls } = makeWorld(SIMPLE_LEVEL, [{ x: 200, y: 160, color: '#fff' }]);
  const ball = balls[0];
  ball.vx = 900;
  let previous = Infinity;
  for (let i = 0; i < 900; i++) {
    world.simulate(FIXED_DT);
    const speed = Math.hypot(ball.vx, ball.vy);
    assert.ok(speed <= previous + 1e-6, 'speed must not increase on its own');
    previous = speed;
    if (speed === 0) break;
  }
  assert.equal(ball.speed, 0, 'ball must come to a complete stop');
});

test('a maximum-power shot cannot tunnel through a thin barrier', () => {
  const level = {
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 800, y: 0 },
        { x: 800, y: 400 },
        { x: 0, y: 400 },
      ],
      cornerRadius: 10,
    },
    pockets: [{ x: 0, y: 0, r: 28 }],
    obstacles: [{ type: 'rect', x: 396, y: 100, w: 8, h: 200, radius: 4 }],
  };
  const table = buildTable(level);
  const ball = new Ball({ x: 120, y: 200, color: '#fff' });
  const world = new World(table, [ball]);
  world.shoot(ball, 1, 0, MAX_SHOT_SPEED);
  for (let i = 0; i < 600; i++) world.simulate(FIXED_DT);
  assert.ok(ball.x < 396, `ball tunnelled through the barrier: x=${ball.x}`);
});

test('no ball ever leaves the table under random maximum-speed shots', () => {
  for (const level of LEVELS) {
    const table = buildTable(level);
    for (let shot = 0; shot < 24; shot++) {
      const angle = (shot / 24) * Math.PI * 2;
      const cue = new Ball({ x: level.cue.x, y: level.cue.y, isCue: true, color: '#fff' });
      const others = level.balls.map((b) => new Ball({ x: b.x, y: b.y, number: b.number, color: '#f00' }));
      const world = new World(table, [cue, ...others]);
      world.shoot(cue, Math.cos(angle), Math.sin(angle), MAX_SHOT_SPEED);
      for (let step = 0; step < 260; step++) {
        world.simulate(FIXED_DT);
        for (const ball of world.balls) {
          if (ball.state !== 'active') continue;
          assert.ok(
            pointInPolygon(ball, table.outline),
            `level ${level.id}: ball escaped the table at ${ball.x.toFixed(1)},${ball.y.toFixed(1)}`,
          );
          const onTable = isOnTable(table, ball, 1.5);
          assert.ok(
            onTable,
            `level ${level.id}: ball ${ball.number} dug into the geometry at ${ball.x.toFixed(1)},${ball.y.toFixed(1)}`,
          );
        }
      }
    }
  }
});

test('physics advances in identical fixed steps regardless of frame rate', () => {
  const runWith = (frameTime) => {
    const table = buildTable(LEVELS[0]);
    const cue = new Ball({ x: 200, y: 300, isCue: true, color: '#fff' });
    const world = new World(table, [cue]);
    world.shoot(cue, 1, 0.2, 1200);
    const total = 1.5;
    const frames = Math.round(total / frameTime);
    for (let i = 0; i < frames; i++) world.update(frameTime);
    return { x: cue.x, y: cue.y, time: world.time };
  };

  // Identical accumulated time must produce bit-identical results.
  const once = runWith(1 / 60);
  const twice = runWith(1 / 60);
  assert.equal(once.x, twice.x);
  assert.equal(once.time, twice.time);

  // Different frame slicing may shift the phase by at most one fixed step.
  const fast = runWith(1 / 144);
  const maxTravel = 1200 * FIXED_DT;
  assert.ok(Math.abs(once.time - fast.time) <= FIXED_DT + 1e-9, 'simulated time must stay in step');
  assert.ok(Math.abs(once.x - fast.x) <= maxTravel, `x drift too large: ${once.x} vs ${fast.x}`);
  assert.ok(Math.abs(once.y - fast.y) <= maxTravel, `y drift too large: ${once.y} vs ${fast.y}`);
});

test('balls do not overlap after a hard break', () => {
  const table = buildTable(LEVELS[0]);
  const cue = new Ball({ x: 200, y: 300, isCue: true, color: '#fff' });
  const rack = LEVELS[0].balls.map((b) => new Ball({ x: b.x, y: b.y, number: b.number, color: '#f00' }));
  const world = new World(table, [cue, ...rack]);
  world.shoot(cue, 1, 0, MAX_SHOT_SPEED);
  for (let i = 0; i < 900; i++) world.simulate(FIXED_DT);
  const active = world.balls.filter((b) => b.state === 'active');
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const d = Math.hypot(active[i].x - active[j].x, active[i].y - active[j].y);
      assert.ok(d >= BALL_RADIUS * 2 - 0.5, `balls still overlapping: ${d}`);
    }
  }
});

test('a rendered frame is interpolated between the last two physics steps', () => {
  const { world, balls } = makeWorld(SIMPLE_LEVEL, [{ x: 100, y: 160, color: '#fff' }]);
  const ball = balls[0];
  world.shoot(ball, 1, 0, 600);

  // 75 Hz is not a multiple of the 120 Hz step, so frames regularly land
  // between two simulated states.
  world.update(1 / 75);
  const start = { x: ball.prevX, y: ball.prevY };
  const end = { x: ball.x, y: ball.y };

  assert.ok(world.alpha >= 0 && world.alpha < 1, `alpha out of range: ${world.alpha}`);
  assert.ok(end.x > start.x, 'the step must have moved the ball');
  assert.deepEqual(ball.displayPosition(0), start);
  assert.deepEqual(ball.displayPosition(1), end);

  const middle = ball.displayPosition(0.5);
  assert.ok(middle.x > start.x && middle.x < end.x, 'the frame must sit between the steps');
  assert.ok(Math.abs(middle.x - (start.x + end.x) / 2) < 1e-9, 'interpolation must be linear');

  // The picture may lag physics by a fraction of a step, never lead it.
  assert.equal(ball.displayPosition(2).x, end.x);
  assert.equal(ball.displayPosition(-1).x, start.x);
});

test('a 144 Hz display shows a rolling ball on every frame', () => {
  const { world, balls } = makeWorld(SIMPLE_LEVEL, [{ x: 60, y: 160, color: '#fff' }]);
  const ball = balls[0];
  world.shoot(ball, 1, 0, 700);

  const steps = [];
  // The first frame of a shot only starts the accumulator; sample after that.
  world.update(1 / 144);
  let previous = ball.displayPosition(world.alpha);
  for (let i = 0; i < 60; i++) {
    world.update(1 / 144);
    const current = ball.displayPosition(world.alpha);
    steps.push(Math.hypot(current.x - previous.x, current.y - previous.y));
    previous = current;
    assert.ok(ball.state === 'active', 'the ball must still be rolling for this sample');
  }

  const frozen = steps.filter((step) => step < 1e-6).length;
  assert.equal(frozen, 0, 'no frame may show the ball frozen while it is rolling');
  const mean = steps.reduce((sum, step) => sum + step, 0) / steps.length;
  const worst = Math.max(...steps);
  assert.ok(worst < mean * 1.35, `frame steps must stay even: max ${worst.toFixed(3)} vs mean ${mean.toFixed(3)}`);
});

test('a maximum-power shot uses twice the original top speed', () => {
  // The requirement was a 2x stronger full charge, so the top speed is pinned.
  assert.equal(MAX_SHOT_SPEED, 4300);

  const { world, balls } = makeWorld(SIMPLE_LEVEL, [{ x: 40, y: 160, color: '#fff' }]);
  const ball = balls[0];
  world.shoot(ball, 1, 0, MAX_SHOT_SPEED);
  assert.ok(Math.abs(ball.speed - MAX_SHOT_SPEED) < 1e-9, `cue started at ${ball.speed}`);

  // One fixed step at full power covers roughly speed * dt, no clamping.
  const before = ball.x;
  world.simulate(FIXED_DT);
  const travelled = ball.x - before;
  assert.ok(travelled > MAX_SHOT_SPEED * FIXED_DT * 0.97, `first step travelled only ${travelled}`);
});

test('a simulated break at maximum power stays finite and collision free', () => {
  const table = buildTable(LEVELS[0]);
  const cue = new Ball({ x: LEVELS[0].cue.x, y: LEVELS[0].cue.y, isCue: true, color: '#fff' });
  const rack = LEVELS[0].balls.map((b) => new Ball({ x: b.x, y: b.y, number: b.number, color: '#f00' }));
  const world = new World(table, [cue, ...rack]);
  world.shoot(cue, 1, 0, MAX_SHOT_SPEED);

  for (let step = 0; step < 900; step++) {
    world.simulate(FIXED_DT);
    const active = world.balls.filter((b) => b.state === 'active');
    for (const ball of active) {
      assert.ok(Number.isFinite(ball.x) && Number.isFinite(ball.y), 'position must stay finite');
      assert.ok(Number.isFinite(ball.vx) && Number.isFinite(ball.vy), 'velocity must stay finite');
      assert.ok(pointInPolygon(ball, table.outline), `ball ${ball.number} left the table`);
    }
    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const d = Math.hypot(active[i].x - active[j].x, active[i].y - active[j].y);
        assert.ok(d >= BALL_RADIUS * 2 - 0.75, `balls ${active[i].number}/${active[j].number} overlapped by ${(BALL_RADIUS * 2 - d).toFixed(2)}`);
      }
    }
  }
});
