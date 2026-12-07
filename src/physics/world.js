/**
 * Deterministic ball simulation with a fixed timestep.
 *
 * The render frame rate never influences the result: real time is accumulated
 * and consumed in FIXED_DT slices. Each slice is further split into adaptive
 * substeps so that no ball can travel more than a fraction of its radius per
 * integration step — that is the anti-tunnelling guarantee (CCD by
 * conservative substepping combined with position-level overlap resolution).
 */

import {
  FIXED_DT,
  MAX_SUBSTEPS,
  SUBSTEP_TRAVEL_RATIO,
  BALL_RADIUS,
  ROLLING_DAMPING,
  ROLLING_DECELERATION,
  MAX_SHOT_SPEED,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { findPocket } from '../geometry/table.js';
import { applyRollingFriction, resolveBallBall, resolveBallBoundary } from './collision.js';

const AUDIBLE_IMPACT = 8;
const SPEED_LIMIT = MAX_SHOT_SPEED * 1.15;

export class World {
  constructor(table, balls) {
    this.table = table;
    this.balls = balls;
    this.accumulator = 0;
    this.time = 0;
    this.events = [];
    /** Fraction of a fixed step left over after the last update, for rendering. */
    this.alpha = 0;
  }

  get cueBall() {
    return this.balls.find((ball) => ball.isCue) ?? null;
  }

  get objectBalls() {
    return this.balls.filter((ball) => !ball.isCue);
  }

  get activeBalls() {
    return this.balls.filter((ball) => ball.state === 'active');
  }

  get remainingObjectBalls() {
    return this.balls.filter((ball) => !ball.isCue && ball.state !== 'pocketed');
  }

  /** True when every ball on the table has come to a complete stop. */
  allStopped() {
    for (const ball of this.balls) {
      if (ball.state === 'active' && Math.hypot(ball.vx, ball.vy) > 0) return false;
    }
    return true;
  }

  isSettled() {
    for (const ball of this.balls) {
      if (ball.state === 'sinking') return false;
      if (ball.state === 'active' && Math.hypot(ball.vx, ball.vy) > 0) return false;
    }
    return true;
  }

  pushEvent(event) {
    this.events.push(event);
  }

  drainEvents() {
    const drained = this.events;
    this.events = [];
    return drained;
  }

  /** Fires the cue ball along a unit direction with the given speed. */
  shoot(cue, dirX, dirY, speed) {
    if (!cue || cue.state !== 'active') return false;
    const len = Math.hypot(dirX, dirY);
    if (len < 1e-9) return false;
    const clamped = clamp(speed, 0, MAX_SHOT_SPEED);
    cue.vx = (dirX / len) * clamped;
    cue.vy = (dirY / len) * clamped;
    return true;
  }

  /** Consumes real elapsed time in fixed slices. */
  update(deltaSeconds) {
    if (!Number.isFinite(deltaSeconds) || deltaSeconds <= 0) return 0;
    this.accumulator += Math.min(deltaSeconds, 0.25);
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 12) {
      this.simulate(FIXED_DT);
      this.accumulator -= FIXED_DT;
      steps += 1;
    }
    // Leftover time is exactly how far the frame is past the last fixed step.
    this.alpha = clamp(this.accumulator / FIXED_DT, 0, 1);
    return steps;
  }

  /** One fixed step of simulation. */
  simulate(dt) {
    const moving = this.activeBalls;

    // Remember where every moving ball started this step: the renderer blends
    // between that position and the new one, so motion stays continuous even
    // when the display refresh rate is not a multiple of FIXED_DT.
    for (const ball of moving) {
      ball.prevX = ball.x;
      ball.prevY = ball.y;
    }

    let maxSpeed = 0;
    for (const ball of moving) {
      const speed = Math.hypot(ball.vx, ball.vy);
      if (speed > maxSpeed) maxSpeed = speed;
    }

    const travel = maxSpeed * dt;
    const substeps = travel > 0
      ? clamp(Math.ceil(travel / (BALL_RADIUS * SUBSTEP_TRAVEL_RATIO)), 1, MAX_SUBSTEPS)
      : 1;
    const h = dt / substeps;

    for (let step = 0; step < substeps; step++) {
      const active = this.activeBalls;

      for (const ball of active) {
        ball.x += ball.vx * h;
        ball.y += ball.vy * h;
      }

      for (const ball of active) {
        applyRollingFriction(ball, h, ROLLING_DAMPING, ROLLING_DECELERATION);
      }

      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const hit = resolveBallBall(active[i], active[j]);
          if (hit && hit.impact > AUDIBLE_IMPACT) {
            this.pushEvent({
              type: 'ball',
              impact: hit.impact,
              x: hit.x,
              y: hit.y,
            });
          }
        }
      }

      for (const ball of active) {
        if (ball.state !== 'active') continue;
        const hit = resolveBallBoundary(ball, this.table);
        if (!hit) continue;
        if (hit.impact > AUDIBLE_IMPACT) {
          this.pushEvent({
            type: hit.owner === 'obstacle' ? 'obstacle' : 'rail',
            impact: hit.impact,
            x: hit.x,
            y: hit.y,
          });
        }
      }

      for (const ball of active) {
        if (ball.state !== 'active') continue;
        const pocket = findPocket(this.table, ball.x, ball.y);
        if (!pocket) continue;
        ball.beginSink(pocket);
        this.pushEvent({ type: 'pocket', x: pocket.x, y: pocket.y, number: ball.number, isCue: ball.isCue });
      }
    }

    for (const ball of this.activeBalls) {
      const speed = Math.hypot(ball.vx, ball.vy);
      if (speed > SPEED_LIMIT) {
        const k = SPEED_LIMIT / speed;
        ball.vx *= k;
        ball.vy *= k;
      }
    }

    for (const ball of this.balls) {
      if (ball.state !== 'sinking') continue;
      ball.sinkT += dt / ball.sinkDuration;
      if (ball.sinkT >= 1) {
        ball.sinkT = 1;
        ball.state = 'pocketed';
        ball.pocketedAt = this.time;
        this.pushEvent({ type: 'pocket-drop', x: ball.sinkPocket?.x ?? ball.x, y: ball.sinkPocket?.y ?? ball.y });
      }
    }

    this.time += dt;
  }
}
