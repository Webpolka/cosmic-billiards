import test from 'node:test';
import assert from 'node:assert/strict';

import { LEVELS } from '../src/game/levels.js';
import { buildTable, closestSurfacePoint } from '../src/geometry/table.js';
import { Ball } from '../src/physics/ball.js';
import { World } from '../src/physics/world.js';
import { predictShot, REFLECT_LINE_LENGTH, TARGET_LINE_LENGTH } from '../src/physics/predict.js';
import { BALL_RADIUS, FIXED_DT } from '../src/core/constants.js';
import { pointInPolygon } from '../src/geometry/polygon.js';

const R = BALL_RADIUS;
const table1 = buildTable(LEVELS[0]);

function gapToGeometry(table, point) {
  const hit = closestSurfacePoint(table, point.x, point.y, 500);
  return hit ? Math.sqrt(hit.distSq) : Infinity;
}

/** A legal ball centre: inside the playfield and clear of every obstacle. */
function isFreePosition(table, point, minGap) {
  if (!pointInPolygon(point, table.outline)) return false;
  const hit = closestSurfacePoint(table, point.x, point.y, 500);
  if (!hit || hit.inside) return false;
  return Math.sqrt(hit.distSq) >= minGap;
}

function makeCue(x, y) {
  return new Ball({ x, y, isCue: true, color: '#ffffff' });
}

/** Simulates a shot and reports the first ball-ball contact and bounce. */
function simulateDetailed(table, balls, cue, dir, speed, maxSteps = 900) {
  const world = new World(table, balls);
  world.shoot(cue, dir.x, dir.y, speed);

  let target = null;
  let targetVelocity = null;
  let cueAtImpact = null;
  let bounceVelocity = null;
  let bouncePosition = null;
  const path = [{ x: cue.x, y: cue.y }];
  const straightPath = [{ x: cue.x, y: cue.y }];
  let straightEnded = false;

  for (let step = 0; step < maxSteps; step++) {
    const beforeVx = cue.vx;
    const beforeVy = cue.vy;
    world.simulate(FIXED_DT);
    path.push({ x: cue.x, y: cue.y });

    if (!straightEnded) {
      const speed = Math.hypot(cue.vx, cue.vy);
      const initialSpeed = Math.hypot(dir.x, dir.y);
      const same = speed > 1e-9
        && (cue.vx * dir.x + cue.vy * dir.y) / (speed * initialSpeed) > 0.9999;
      if (same) straightPath.push({ x: cue.x, y: cue.y });
      else straightEnded = true;
    }

    for (const ball of balls) {
      if (ball === cue || ball.state !== 'active') continue;
      if (!target || target === ball) {
        if (targetVelocity === null && (Math.abs(ball.vx) > 1e-9 || Math.abs(ball.vy) > 1e-9)) {
          target = ball;
          targetVelocity = { x: ball.vx, y: ball.vy };
          cueAtImpact = path[path.length - 2];
        }
      }
    }

    if (bounceVelocity === null && (beforeVx !== 0 || beforeVy !== 0)) {
      // A reflection off the cushion: the velocity rotated by more than 60 deg.
      const currentSpeed = Math.hypot(cue.vx, cue.vy);
      if (currentSpeed > 1e-6) {
        const dot = (cue.vx * beforeVx + cue.vy * beforeVy) / (currentSpeed * Math.hypot(beforeVx, beforeVy));
        if (dot < 0.5) {
          bounceVelocity = { x: cue.vx, y: cue.vy };
          bouncePosition = { x: cue.x, y: cue.y };
        }
      }
    }

    if (world.isSettled()) break;
  }

  return { world, path, straightPath, target, targetVelocity, cueAtImpact, bounceVelocity, bouncePosition, cue };
}

test('the cue guide starts exactly at the cue ball centre', () => {
  const cue = makeCue(250, 300);
  const guide = predictShot(table1, [cue], cue, { x: 1, y: 0 });
  assert.ok(guide);
  assert.equal(guide.cuePath[0].x, cue.x);
  assert.equal(guide.cuePath[0].y, cue.y);
});

test('the cue guide is long: it runs to the far cushion, not a few pixels', () => {
  const cue = makeCue(250, 300);
  const guide = predictShot(table1, [cue], cue, { x: 1, y: 0 });
  const contact = guide.cuePath[1];
  const length = Math.hypot(contact.x - cue.x, contact.y - cue.y);
  assert.ok(length > 500, `guide too short: ${length}`);
  // It must stop on the cushion, not run through it.
  assert.ok(Math.abs(contact.x - 968) < 1.5, `guide ended at x=${contact.x}`);
});

test('the cue guide accounts for the ball radius', () => {
  const cue = makeCue(250, 300);
  const guide = predictShot(table1, [cue], cue, { x: 1, y: 0 });
  const contact = guide.cuePath[1];
  // Right cushion of level 1 sits at x = 980.
  assert.ok(Math.abs(980 - contact.x - R) < 1.0, `expected the guide to stop one radius short, got ${contact.x}`);
  // The single reflection is a short dashed tail, not a line across the table.
  const end = guide.cuePath[2];
  const reflectedLength = Math.hypot(end.x - contact.x, end.y - contact.y);
  assert.ok(
    Math.abs(reflectedLength - REFLECT_LINE_LENGTH) < 6,
    `reflected leg is ${reflectedLength.toFixed(1)}, expected about ${REFLECT_LINE_LENGTH}`,
  );
  assert.ok(end.x - R > 1, 'the rebound must not reach the opposite cushion');
});

test('the first dashed leg ends exactly on the cushion, not at an arbitrary length', () => {
  for (let i = 0; i < 12; i++) {
    const angle = -1.2 + (i / 11) * 2.4;
    const dir = { x: Math.cos(angle), y: Math.sin(angle) };
    const cue = makeCue(420, 300);
    const guide = predictShot(table1, [cue], cue, dir);
    if (guide.hit?.type !== 'rail') continue;
    const contact = guide.cuePath[1];
    // The last point of the first leg is exactly one radius from the rail.
    const gap = gapToGeometry(table1, contact);
    assert.ok(Math.abs(gap - R) < 0.05, `angle ${angle.toFixed(2)}: contact sits ${gap.toFixed(3)} from the rail`);
    // And the leg is not clipped by a fixed length.
    assert.ok(Math.hypot(contact.x - cue.x, contact.y - cue.y) > 100);
  }
});

test('the reflected dashed leg is bounded and has no second bounce', () => {
  const table = buildTable({
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 1600, y: 0 },
        { x: 1600, y: 900 },
        { x: 0, y: 900 },
      ],
      cornerRadius: 10,
    },
    pockets: [{ x: 0, y: 0, r: 28 }],
  });
  const cue = makeCue(500, 450);
  const guide = predictShot(table, [cue], cue, { x: 1, y: 0 });
  assert.equal(guide.cuePath.length, 3, 'exactly one reflection');
  const contact = guide.cuePath[1];
  const end = guide.cuePath[2];
  const length = Math.hypot(end.x - contact.x, end.y - contact.y);
  assert.ok(Math.abs(length - REFLECT_LINE_LENGTH) < 6, `reflected leg is ${length.toFixed(1)}`);
  assert.equal(length, 3 * TARGET_LINE_LENGTH, 'the rebound is about three solid rays long');
  // 450 units is far short of the opposite cushion 1600 away.
  assert.ok(end.x > 0, 'the rebound stays inside the table');
  assert.ok(gapToGeometry(table, end) > R, 'the rebound ends in open space');
});

test('the cue guide performs at most one reflection', () => {
  const cue = makeCue(250, 300);
  for (let i = 0; i < 36; i++) {
    const angle = (i / 36) * Math.PI * 2;
    const guide = predictShot(table1, [cue], cue, { x: Math.cos(angle), y: Math.sin(angle) });
    assert.ok(guide.cuePath.length <= 3, `too many vertices: ${guide.cuePath.length}`);
  }
});

test('the cue guide never crosses a cushion or obstacle', () => {
  for (const level of LEVELS) {
    const table = buildTable(level);
    const cue = makeCue(level.cue.x, level.cue.y);
    for (let i = 0; i < 48; i++) {
      const angle = (i / 48) * Math.PI * 2;
      const guide = predictShot(table, [], cue, { x: Math.cos(angle), y: Math.sin(angle) });
      assert.ok(guide);
      for (let s = 0; s < guide.cuePath.length - 1; s++) {
        const a = guide.cuePath[s];
        const b = guide.cuePath[s + 1];
        const length = Math.hypot(b.x - a.x, b.y - a.y);
        const samples = Math.max(2, Math.ceil(length / 4));
        for (let k = 0; k <= samples; k++) {
          const t = k / samples;
          const point = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
          assert.ok(
            gapToGeometry(table, point) > R - 0.75,
            `level ${level.id}: guide entered the geometry at ${point.x.toFixed(1)},${point.y.toFixed(1)}`,
          );
        }
      }
    }
  }
});

test('the predicted cue path matches the real cue path until first contact', () => {
  for (const level of LEVELS) {
    const table = buildTable(level);
    const cuePositions = [
      level.cue,
      { x: level.cue.x + 40, y: level.cue.y + 30 },
    ];
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2;
      const dir = { x: Math.cos(angle), y: Math.sin(angle) };
      const cue = makeCue(cuePositions[0].x, cuePositions[0].y);
      const startX = cue.x;
      const startY = cue.y;
      const guide = predictShot(table, [], cue, dir);
      const end = guide.cuePath[1];
      const segmentLength = Math.hypot(end.x - startX, end.y - startY);
      const ux = (end.x - startX) / segmentLength;
      const uy = (end.y - startY) / segmentLength;

      const sim = simulateDetailed(table, [cue], cue, dir, 1400, 400);

      // Every sampled position must lie on the predicted straight line...
      // Only the monotonic approach matters; after the bounce the ball walks
      // back along the same line and would trivially re-enter the interval.
      let travelled = 0;
      for (const p of sim.straightPath) {
        const rx = p.x - startX;
        const ry = p.y - startY;
        const along = rx * ux + ry * uy;
        if (along <= travelled || along > segmentLength) continue;
        const perpendicular = Math.abs(rx * uy - ry * ux);
        assert.ok(
          perpendicular < 0.2,
          `level ${level.id}, angle ${i}: path deviated ${perpendicular.toFixed(3)} from the guide`,
        );
        travelled = along;
      }
      // ...and the ball must actually get there. Positions are sampled once
      // per fixed step, so the contact can be up to one step away.
      const stepTravel = 1400 * FIXED_DT;
      assert.ok(
        travelled > segmentLength - stepTravel - 1,
        `level ${level.id}, angle ${i}: ball stopped ${(segmentLength - travelled).toFixed(1)} short of the predicted contact`,
      );
    }
  }
});

test('the predicted bounce direction matches the real bounce', () => {
  // A clean rectangle with a single corner pocket keeps this focused on the
  // reflection law d' = d - 2(d.n)n rather than on pocket jaws.
  const table = buildTable({
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 800, y: 0 },
        { x: 800, y: 420 },
        { x: 0, y: 420 },
      ],
      cornerRadius: 10,
    },
    pockets: [{ x: 0, y: 0, r: 28 }],
  });

  const cases = [
    { from: { x: 400, y: 210 }, angle: 0 },
    { from: { x: 400, y: 210 }, angle: Math.PI / 2 },
    { from: { x: 400, y: 210 }, angle: -Math.PI / 2 },
    { from: { x: 400, y: 210 }, angle: 0.9 },
    { from: { x: 620, y: 140 }, angle: -0.35 },
    { from: { x: 200, y: 320 }, angle: 2.4 },
  ];

  for (const scenario of cases) {
    const dir = { x: Math.cos(scenario.angle), y: Math.sin(scenario.angle) };
    const cue = makeCue(scenario.from.x, scenario.from.y);
    const guide = predictShot(table, [], cue, dir);
    assert.ok(guide.cuePath.length === 3, 'expected one reflection');

    const predicted = {
      x: guide.cuePath[2].x - guide.cuePath[1].x,
      y: guide.cuePath[2].y - guide.cuePath[1].y,
    };
    const sim = simulateDetailed(table, [cue], cue, dir, 1200, 500);
    assert.ok(sim.bounceVelocity, `no bounce observed for angle ${scenario.angle}`);

    // Bounce position must match the predicted contact point.
    const contactDrift = Math.hypot(sim.bouncePosition.x - guide.cuePath[1].x, sim.bouncePosition.y - guide.cuePath[1].y);
    assert.ok(contactDrift < 6, `bounce happened ${contactDrift.toFixed(2)} away from the predicted contact`);

    const realLen = Math.hypot(sim.bounceVelocity.x, sim.bounceVelocity.y);
    const predLen = Math.hypot(predicted.x, predicted.y);
    const cos = (predicted.x * sim.bounceVelocity.x + predicted.y * sim.bounceVelocity.y) / (predLen * realLen);
    assert.ok(cos > 0.995, `bounce direction off by acos(${cos.toFixed(4)})`);
  }
});

test('the solid guide points along the real initial motion of the object ball', () => {
  for (const level of LEVELS) {
    const table = buildTable(level);
    let checked = 0;

    for (const ballDef of level.balls.slice(0, 4)) {
      // Start ten ball radii behind the object ball, aiming straight at it.
      for (const approach of [-0.25, 0, 0.25]) {
        const target = new Ball({ x: ballDef.x, y: ballDef.y, number: ballDef.number, color: '#f00' });
        const baseAngle = Math.atan2(level.cue.y - target.y, level.cue.x - target.x) + approach;
        const dist = R * 12;
        const cue = makeCue(target.x + Math.cos(baseAngle) * dist, target.y + Math.sin(baseAngle) * dist);
        if (!isFreePosition(table, cue, R + 1)) continue;

        const dir = { x: target.x - cue.x, y: target.y - cue.y };
        const guide = predictShot(table, [cue, target], cue, dir);
        if (!guide.target) continue;

        const originX = target.x;
        const originY = target.y;
        // The solid line must start at the object ball centre.
        assert.equal(guide.target.x, originX);
        assert.equal(guide.target.y, originY);

        const sim = simulateDetailed(table, [cue, target], cue, dir, 1200, 400);
        if (!sim.targetVelocity) continue;

        const predicted = { x: guide.target.dx, y: guide.target.dy };
        const real = { x: sim.targetVelocity.x, y: sim.targetVelocity.y };
        const cos = (predicted.x * real.x + predicted.y * real.y) / Math.hypot(real.x, real.y);
        assert.ok(
          cos > 0.9995,
          `level ${level.id} ball ${ballDef.number}: solid guide off by acos(${cos.toFixed(6)})`,
        );
        checked += 1;
      }
    }
    assert.ok(checked > 0, `level ${level.id}: no object-ball guide scenario exercised`);
  }
});

test('a dead-straight hit sends the object ball along the line of centres', () => {
  const target = new Ball({ x: 600, y: 300, number: 3, color: '#f00' });
  const cue = makeCue(300, 300);
  const guide = predictShot(table1, [cue, target], cue, { x: 1, y: 0 });
  assert.ok(guide.target);
  assert.ok(Math.abs(guide.target.dx - 1) < 1e-6);
  assert.ok(Math.abs(guide.target.dy) < 1e-6);
});

test('a thin cut still produces a tangential object-ball direction', () => {
  const target = new Ball({ x: 600, y: 300, number: 3, color: '#f00' });
  // Aim so the cue ball clips the very edge of the object ball.
  const cue = makeCue(300, 300 + (R * 2) * 0.92);
  const guide = predictShot(table1, [cue, target], cue, { x: 1, y: 0 });
  assert.ok(guide.target, 'a thin cut must still be predicted');
  const along = guide.target.dx;
  assert.ok(along > 0, 'the object ball must move forward');
  assert.ok(Math.abs(guide.target.dy) > 0.2, 'a cut must send the ball sideways');

  const sim = simulateDetailed(table1, [cue, target], cue, { x: 1, y: 0 }, 1000, 600);
  assert.ok(sim.targetVelocity);
  const cos = (guide.target.dx * sim.targetVelocity.x + guide.target.dy * sim.targetVelocity.y)
    / Math.hypot(sim.targetVelocity.x, sim.targetVelocity.y);
  assert.ok(cos > 0.999, `thin cut direction mismatch: ${cos}`);
});

test('the solid object-ball guide is short', () => {
  const target = new Ball({ x: 600, y: 300, number: 3, color: '#f00' });
  const cue = makeCue(300, 300);
  const guide = predictShot(table1, [cue, target], cue, { x: 1, y: 0 });
  assert.ok(guide.target);
  assert.equal(guide.target.length, TARGET_LINE_LENGTH, 'open table: exactly the short guide length');
  assert.ok(guide.target.length <= 520 / 3 + 0.5, 'the guide is at least three times shorter than before');
});

test('the solid object-ball guide stops at the first obstacle if it is closer', () => {
  const table = table1;
  // 80 units from the right cushion at x = 980, aiming straight at it.
  const target = new Ball({ x: 900, y: 300, number: 1, color: '#f00' });
  const cue = makeCue(830, 300);
  const guide = predictShot(table, [cue, target], cue, { x: 1, y: 0 });
  assert.ok(guide.target);
  const expected = 80 - R;
  assert.ok(
    Math.abs(guide.target.length - expected) < 0.5,
    `guide is ${guide.target.length.toFixed(2)}, expected ${expected}`,
  );
  assert.ok(guide.target.length < TARGET_LINE_LENGTH, 'the wall truncates the short guide');
  const end = {
    x: guide.target.x + guide.target.dx * guide.target.length,
    y: guide.target.y + guide.target.dy * guide.target.length,
  };
  assert.ok(Math.abs(gapToGeometry(table, end) - R) < 0.5, 'the guide ends one radius from the wall');
});

test('a shot aimed into a pocket is predicted at the mouth and is actually potted', () => {
  const table = buildTable({
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 900, y: 0 },
        { x: 900, y: 500 },
        { x: 0, y: 500 },
      ],
      cornerRadius: 10,
    },
    pockets: [
      { x: 0, y: 0, r: 30 },
      { x: 900, y: 500, r: 30 },
    ],
  });
  const cue = makeCue(160, 160);
  const dir = { x: -160, y: -160 };
  const guide = predictShot(table, [cue], cue, dir);
  assert.equal(guide.hit?.type, 'pocket', 'the guide must terminate in the pocket');
  const mouth = guide.cuePath[1];
  assert.ok(Math.abs(Math.hypot(mouth.x, mouth.y) - 30) < 0.5, 'the guide stops at the pocket mouth');

  const sim = simulateDetailed(table, [cue], cue, dir, 1200, 900);
  assert.equal(cue.state, 'pocketed', 'the simulated ball must actually drop');
  assert.ok(sim);
});

test('prediction is null for a stopped or pocketed cue ball', () => {
  const table = buildTable(LEVELS[0]);
  const cue = makeCue(250, 300);
  cue.state = 'pocketed';
  assert.equal(predictShot(table, [cue], cue, { x: 1, y: 0 }), null);
  cue.state = 'active';
  assert.equal(predictShot(table, [cue], cue, { x: 0, y: 0 }), null);
});
