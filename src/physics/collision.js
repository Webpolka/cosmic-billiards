/**
 * Collision primitives.
 *
 * `resolveBallImpulse` is the single implementation of momentum exchange:
 * the live simulation and the aim predictor both call it, which is what makes
 * the solid aiming line match what actually happens after the shot.
 */

import { BALL_RESTITUTION, WALL_RESTITUTION, WALL_TANGENT_FRICTION, REST_SPEED } from '../core/constants.js';
import { closestSurfacePoint } from '../geometry/table.js';

/**
 * Applies a normal impulse between two velocities.
 *
 * @returns {{ax:number,ay:number,bx:number,by:number,vn:number}|null}
 *   new velocities, or null when the pair is already separating.
 */
export function resolveBallImpulse(avx, avy, bvx, bvy, nx, ny, invMassA, invMassB, restitution = BALL_RESTITUTION) {
  const rvx = bvx - avx;
  const rvy = bvy - avy;
  const vn = rvx * nx + rvy * ny;
  if (vn > 0) return null;

  const invSum = invMassA + invMassB;
  if (invSum < 1e-9) return null;

  const j = (-(1 + restitution) * vn) / invSum;
  return {
    ax: avx - j * nx * invMassA,
    ay: avy - j * ny * invMassA,
    bx: bvx + j * nx * invMassB,
    by: bvy + j * ny * invMassB,
    vn,
  };
}

/**
 * Resolves permanent overlap between two balls and exchanges momentum.
 * @returns {null | {impact:number, nx:number, ny:number, x:number, y:number}}
 */
export function resolveBallBall(a, b) {
  if (a.state !== 'active' || b.state !== 'active') return null;

  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minDist = a.r + b.r;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist) return null;

  const dist = Math.sqrt(distSq);
  let nx;
  let ny;
  if (dist < 1e-9) {
    nx = 1;
    ny = 0;
  } else {
    nx = dx / dist;
    ny = dy / dist;
  }

  const overlap = minDist - Math.max(dist, 1e-9);
  const invSum = a.invMass + b.invMass;
  a.x -= nx * overlap * (a.invMass / invSum);
  a.y -= ny * overlap * (a.invMass / invSum);
  b.x += nx * overlap * (b.invMass / invSum);
  b.y += ny * overlap * (b.invMass / invSum);

  const result = resolveBallImpulse(a.vx, a.vy, b.vx, b.vy, nx, ny, a.invMass, b.invMass);
  if (!result) return null;

  a.vx = result.ax;
  a.vy = result.ay;
  b.vx = result.bx;
  b.vy = result.by;

  return {
    impact: -result.vn,
    nx,
    ny,
    x: a.x + nx * a.r,
    y: a.y + ny * a.r,
  };
}

/**
 * Velocity after a cushion contact: specular reflection about the surface
 * normal, scaled by the wall restitution, plus the same tangential friction
 * the solver applies. The aim predictor calls this too, so the dashed rebound
 * and the real bounce cannot disagree.
 */
export function bounceOffSurface(vx, vy, nx, ny, restitution = WALL_RESTITUTION, friction = WALL_TANGENT_FRICTION) {
  const vn = vx * nx + vy * ny;
  if (vn >= 0) return { x: vx, y: vy };

  const impulse = -(1 + restitution) * vn;
  let ox = vx + impulse * nx;
  let oy = vy + impulse * ny;

  const tx = -ny;
  const ty = nx;
  const vt = ox * tx + oy * ty;
  ox -= vt * friction * tx;
  oy -= vt * friction * ty;

  return { x: ox, y: oy };
}

/**
 * Pushes a ball out of the cushions / obstacles and reflects its velocity
 * about the true surface normal at the contact point.
 */
export function resolveBallBoundary(ball, table) {
  if (ball.state !== 'active') return null;

  const contact = closestSurfacePoint(table, ball.x, ball.y, ball.r + 1);
  if (!contact) return null;

  const dist = Math.sqrt(contact.distSq);
  if (!contact.inside && dist >= ball.r) return null;

  let nx;
  let ny;
  if (contact.inside) {
    // Deep penetration into a round obstacle: push straight out of its centre.
    const dx = ball.x - contact.circleX;
    const dy = ball.y - contact.circleY;
    const len = Math.hypot(dx, dy) || 1;
    nx = dx / len;
    ny = dy / len;
  } else if (dist > 1e-6) {
    nx = (ball.x - contact.x) / dist;
    ny = (ball.y - contact.y) / dist;
  } else {
    // Degenerate: centre exactly on the surface. Use the incoming direction.
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed < 1e-9) {
      nx = 0;
      ny = -1;
    } else {
      nx = -ball.vx / speed;
      ny = -ball.vy / speed;
    }
  }

  if (contact.inside) {
    ball.x = contact.circleX + nx * (contact.circleR + ball.r);
    ball.y = contact.circleY + ny * (contact.circleR + ball.r);
  } else {
    ball.x = contact.x + nx * ball.r;
    ball.y = contact.y + ny * ball.r;
  }

  const vn = ball.vx * nx + ball.vy * ny;
  if (vn >= 0) return null;

  const bounced = bounceOffSurface(ball.vx, ball.vy, nx, ny);
  ball.vx = bounced.x;
  ball.vy = bounced.y;

  return {
    impact: -vn,
    nx,
    ny,
    x: contact.x,
    y: contact.y,
    owner: contact.owner,
  };
}

/** Rolling resistance for one substep. */
export function applyRollingFriction(ball, dt, damping, deceleration) {
  if (ball.state !== 'active') return;
  const speed = Math.hypot(ball.vx, ball.vy);
  if (speed <= 0) {
    ball.vx = 0;
    ball.vy = 0;
    return;
  }

  const damped = speed * Math.exp(-damping * dt);
  const reduced = damped - deceleration * dt;
  if (reduced <= REST_SPEED) {
    ball.vx = 0;
    ball.vy = 0;
    return;
  }

  const k = reduced / speed;
  ball.vx *= k;
  ball.vy *= k;
}
