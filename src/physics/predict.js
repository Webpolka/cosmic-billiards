/**
 * Aim prediction.
 *
 * The guide is produced by ray casting the *same* geometry that the simulation
 * collides with, and the object-ball direction comes from the same impulse
 * function the simulation uses. There is no second, approximate physics model
 * for the visuals.
 */

import { normalize } from '../core/vec2.js';
import { bounceOffSurface, resolveBallImpulse } from './collision.js';

/**
 * The solid ray from the object ball is deliberately short: it only has to
 * show where the ball is heading, not the whole future of the shot.
 */
export const TARGET_LINE_LENGTH = 150;

/**
 * The dashed rebound is bounded as well — roughly three solid-ray lengths.
 * It is never continued to the next cushion.
 */
export const REFLECT_LINE_LENGTH = TARGET_LINE_LENGTH * 3;
const NORMAL_EPSILON = 1e-6;
/** Hits closer than this are the contact itself, not a new obstacle. */
const MIN_GUIDE_LENGTH = 1.5;

/** Smallest positive t where the ray meets a circle, or -1. */
export function rayCircle(ox, oy, dx, dy, cx, cy, radius) {
  const fx = ox - cx;
  const fy = oy - cy;
  const b = 2 * (fx * dx + fy * dy);
  const c = fx * fx + fy * fy - radius * radius;
  const disc = b * b - 4 * c;
  if (disc < 0) return -1;
  const root = Math.sqrt(disc);
  const t1 = (-b - root) / 2;
  const t2 = (-b + root) / 2;
  if (t1 >= 0) return t1;
  if (t2 >= 0) return t2;
  return -1;
}

/**
 * Ray versus a segment inflated by `radius` (a capsule) — the exact shape a
 * ball of that radius sweeps along a wall.
 */
export function rayCapsule(ox, oy, dx, dy, ax, ay, bx, by, radius) {
  let bestT = Infinity;
  let nx = 0;
  let ny = 0;

  const ends = [
    [ax, ay],
    [bx, by],
  ];
  for (const [px, py] of ends) {
    const t = rayCircle(ox, oy, dx, dy, px, py, radius);
    if (t < 0 || t >= bestT) continue;
    const hx = ox + dx * t - px;
    const hy = oy + dy * t - py;
    const len = Math.hypot(hx, hy);
    if (len < 1e-9) continue;
    const cnx = hx / len;
    const cny = hy / len;
    if (cnx * dx + cny * dy >= -NORMAL_EPSILON) continue;
    bestT = t;
    nx = cnx;
    ny = cny;
  }

  const ux = bx - ax;
  const uy = by - ay;
  const len = Math.hypot(ux, uy);
  if (len > 1e-9) {
    const uxN = ux / len;
    const uyN = uy / len;
    const px = -uyN;
    const py = uxN;
    const sideDist = (ox - ax) * px + (oy - ay) * py;
    const denom = dx * px + dy * py;
    if (Math.abs(denom) > 1e-9 && Math.abs(sideDist) > 1e-9) {
      const sign = sideDist > 0 ? 1 : -1;
      const t = (sign * radius - sideDist) / denom;
      if (t >= 0 && t < bestT) {
        const hx = ox + dx * t;
        const hy = oy + dy * t;
        const along = (hx - ax) * uxN + (hy - ay) * uyN;
        const snx = sign * px;
        const sny = sign * py;
        if (along >= 0 && along <= len && snx * dx + sny * dy < -NORMAL_EPSILON) {
          bestT = t;
          nx = snx;
          ny = sny;
        }
      }
    }
  }

  if (!Number.isFinite(bestT)) return null;
  return { t: bestT, nx, ny };
}

/**
 * Casts the swept ball against the whole table and every other ball.
 * @returns {null | {t:number,nx:number,ny:number,type:string,ball?:object}}
 */
export function castBallRay(table, balls, ox, oy, dx, dy, radius, ignoreIds = new Set()) {
  let best = null;

  for (const segment of table.segments) {
    const hit = rayCapsule(ox, oy, dx, dy, segment.ax, segment.ay, segment.bx, segment.by, radius);
    if (!hit) continue;
    if (!best || hit.t < best.t) {
      best = { t: hit.t, nx: hit.nx, ny: hit.ny, type: segment.owner === 'obstacle' ? 'obstacle' : 'rail' };
    }
  }

  for (const circle of table.circles) {
    const t = rayCircle(ox, oy, dx, dy, circle.x, circle.y, circle.r + radius);
    if (t < 0) continue;
    const hx = ox + dx * t - circle.x;
    const hy = oy + dy * t - circle.y;
    const len = Math.hypot(hx, hy) || 1;
    const nx = hx / len;
    const ny = hy / len;
    if (nx * dx + ny * dy >= -NORMAL_EPSILON) continue;
    if (!best || t < best.t) best = { t, nx, ny, type: 'obstacle' };
  }

  // A ball whose centre enters a pocket disc is captured, so the guide must
  // stop there instead of shooting out through the opening.
  for (const pocket of table.pockets) {
    const t = rayCircle(ox, oy, dx, dy, pocket.x, pocket.y, pocket.r);
    if (t < 0) continue;
    if (!best || t < best.t) {
      best = { t, nx: 0, ny: 0, type: 'pocket', pocket };
    }
  }

  for (const ball of balls) {
    if (ball.state !== 'active' || ignoreIds.has(ball.id)) continue;
    const t = rayCircle(ox, oy, dx, dy, ball.x, ball.y, ball.r + radius);
    if (t < 0) continue;
    const hx = ox + dx * t - ball.x;
    const hy = oy + dy * t - ball.y;
    const len = Math.hypot(hx, hy) || 1;
    const nx = hx / len;
    const ny = hy / len;
    if (nx * dx + ny * dy >= -NORMAL_EPSILON) continue;
    if (!best || t < best.t) best = { t, nx, ny, type: 'ball', ball };
  }

  return best;
}

/**
 * Builds the dashed (cue) and solid (object ball) guides.
 *
 * @param {object} table geometry
 * @param {object[]} balls all balls
 * @param {object} cue the cue ball
 * @param {{x:number,y:number}} dir unit direction
 * @returns {null | {
 *   cuePath: {x:number,y:number}[],
 *   hit: {type:string,x:number,y:number,ball?:object}|null,
 *   target: {x:number,y:number,dx:number,dy:number,length:number}|null,
 * }}
 */
export function predictShot(table, balls, cue, dir) {
  const d = normalize(dir);
  if (Math.hypot(d.x, d.y) < 1e-9 || cue.state !== 'active') return null;

  const ignore = new Set([cue.id]);
  const first = castBallRay(table, balls, cue.x, cue.y, d.x, d.y, cue.r, ignore);

  const cuePath = [{ x: cue.x, y: cue.y }];

  if (!first) {
    cuePath.push({ x: cue.x + d.x * 4000, y: cue.y + d.y * 4000 });
    return { cuePath, hit: null, target: null };
  }

  const impactX = cue.x + d.x * first.t;
  const impactY = cue.y + d.y * first.t;
  cuePath.push({ x: impactX, y: impactY });

  if (first.type === 'pocket') {
    return {
      cuePath,
      hit: { type: 'pocket', x: impactX, y: impactY, pocket: first.pocket },
      target: null,
    };
  }

  if (first.type === 'ball') {
    const ball = first.ball;
    const nx = (ball.x - impactX) / (cue.r + ball.r);
    const ny = (ball.y - impactY) / (cue.r + ball.r);
    const result = resolveBallImpulse(
      d.x,
      d.y,
      0,
      0,
      nx,
      ny,
      cue.invMass,
      ball.invMass,
    );
    let tx = nx;
    let ty = ny;
    if (result) {
      const resolved = normalize({ x: result.bx, y: result.by });
      if (Math.hypot(resolved.x, resolved.y) > 1e-9) {
        tx = resolved.x;
        ty = resolved.y;
      }
    }

    const second = castBallRay(
      table,
      balls,
      ball.x,
      ball.y,
      tx,
      ty,
      ball.r,
      new Set([cue.id, ball.id]),
    );
    const length = Math.min(second ? second.t : TARGET_LINE_LENGTH, TARGET_LINE_LENGTH);

    return {
      cuePath,
      hit: { type: 'ball', x: impactX, y: impactY, ball },
      target: { x: ball.x, y: ball.y, dx: tx, dy: ty, length },
    };
  }

  // Wall / obstacle: one reflection, using the solver's own bounce law. The
  // rebound is capped at ~3 solid-ray lengths, or at the next obstacle if that
  // comes sooner — it never runs on to the next cushion.
  const bounced = bounceOffSurface(d.x, d.y, first.nx, first.ny);
  const reflected = normalize(bounced);
  if (Math.hypot(reflected.x, reflected.y) > 1e-9) {
    const second = castBallRay(table, balls, impactX, impactY, reflected.x, reflected.y, cue.r, ignore);
    const length = second && second.t > MIN_GUIDE_LENGTH
      ? Math.min(second.t, REFLECT_LINE_LENGTH)
      : REFLECT_LINE_LENGTH;
    if (length > MIN_GUIDE_LENGTH) {
      cuePath.push({
        x: impactX + reflected.x * length,
        y: impactY + reflected.y * length,
      });
    }
  }

  return {
    cuePath,
    hit: { type: first.type, x: impactX, y: impactY },
    target: null,
  };
}
