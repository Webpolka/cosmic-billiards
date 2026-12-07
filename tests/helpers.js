import { World } from '../src/physics/world.js';
import { Ball } from '../src/physics/ball.js';
import { buildTable, closestSurfacePoint } from '../src/geometry/table.js';
import { pointInPolygon } from '../src/geometry/polygon.js';
import { BALL_RADIUS, FIXED_DT } from '../src/core/constants.js';

export function makeTable(level) {
  return buildTable(level);
}

export function makeBall(overrides = {}) {
  return new Ball({ x: 0, y: 0, color: '#fff', number: 1, ...overrides });
}

/**
 * Runs a shot and records the path of a tracked ball.
 * @returns {{world:World, table:object, path:{x:number,y:number}[], cue:object, target:object|null}}
 */
export function simulateShot(level, cuePos, dir, speed, options = {}) {
  const table = buildTable(level);
  const cue = new Ball({ x: cuePos.x, y: cuePos.y, isCue: true, color: '#fff' });
  const balls = [cue];
  for (const b of options.balls ?? []) {
    balls.push(new Ball({ x: b.x, y: b.y, number: b.number ?? 1, color: b.color ?? '#f00' }));
  }
  const world = new World(table, balls);
  world.shoot(cue, dir.x, dir.y, speed);

  const maxTime = options.maxTime ?? 12;
  const steps = Math.ceil(maxTime / FIXED_DT);
  const path = [{ x: cue.x, y: cue.y }];
  let targetVelocity = null;
  let targetAfterImpact = null;

  for (let i = 0; i < steps; i++) {
    world.simulate(FIXED_DT);
    path.push({ x: cue.x, y: cue.y });
    if (!targetVelocity && options.trackTarget) {
      const target = balls.find((b) => b !== cue);
      if (target && (Math.abs(target.vx) > 1e-6 || Math.abs(target.vy) > 1e-6)) {
        targetVelocity = { x: target.vx, y: target.vy };
        targetAfterImpact = { x: target.x, y: target.y };
      }
    }
    if (world.isSettled()) break;
  }

  return { world, table, path, cue, balls, targetVelocity, targetAfterImpact };
}

/** Ensemble of world positions of a ball, sampled once per fixed step. */
export function samplePath(start, dir, distance, stepLength = 4) {
  const points = [];
  const count = Math.max(1, Math.floor(distance / stepLength));
  for (let i = 0; i <= count; i++) {
    points.push({ x: start.x + dir.x * i * stepLength, y: start.y + dir.y * i * stepLength });
  }
  return points;
}

export function distanceToSurface(table, point) {
  const surface = closestSurfacePoint(table, point.x, point.y, 400);
  return surface ? Math.sqrt(surface.distSq) : Infinity;
}

export function isOnTable(table, point, tolerance = 0.5) {
  return pointInPolygon(point, table.outline) && distanceToSurface(table, point) > BALL_RADIUS - tolerance;
}
