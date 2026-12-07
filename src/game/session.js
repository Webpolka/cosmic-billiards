/**
 * One playable level: shot input, timer, rules, stars.
 *
 * The session owns the physics world but never draws anything; the renderer
 * reads its state. Physics only advances while the session is in a playing
 * state, which is what makes the pause button actually freeze the table.
 */

import {
  BALL_RADIUS,
  CANCEL_PULL_FRACTION,
  FIXED_DT,
  MAX_PULL_DISTANCE,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
} from '../core/constants.js';
import { clamp } from '../core/math.js';
import { buildTable, closestSurfacePoint } from '../geometry/table.js';
import { pointInPolygon } from '../geometry/polygon.js';
import { Ball } from '../physics/ball.js';
import { World } from '../physics/world.js';
import { predictShot } from '../physics/predict.js';
import { BALL_COLORS } from './levels.js';

const CUE_COLOR = '#ffffff';

export class GameSession {
  constructor(level, options = {}) {
    if (!level) throw new Error('GameSession requires a level');
    this.level = level;
    this.table = buildTable(level);
    this.onEvent = options.onEvent ?? (() => {});
    this.reset();
  }

  reset() {
    const cue = new Ball({ x: this.level.cue.x, y: this.level.cue.y, isCue: true, color: CUE_COLOR });
    const objectBalls = this.level.balls.map(
      (definition) =>
        new Ball({
          x: definition.x,
          y: definition.y,
          number: definition.number,
          color: BALL_COLORS[definition.number] ?? '#dddddd',
        }),
    );
    this.cue = cue;
    this.world = new World(this.table, [cue, ...objectBalls]);
    this.state = 'aiming';
    this.timeLeft = this.level.time;
    this.shots = 0;
    this.power = 0;
    this.aimDir = { x: 1, y: 0 };
    this.guide = null;
    this.result = null;
    this.chargeAnchor = null;
    this.lastPocketed = [];
    this.refreshGuide();
  }

  get isPlaying() {
    return this.state === 'aiming' || this.state === 'charging' || this.state === 'rolling';
  }

  get isOver() {
    return this.state === 'won' || this.state === 'lost';
  }

  get objectBalls() {
    return this.world.balls.filter((ball) => !ball.isCue);
  }

  get remainingBalls() {
    return this.objectBalls.filter((ball) => ball.state !== 'pocketed');
  }

  /** The aim ray is fresh only while the player can still change direction. */
  refreshGuide() {
    if (this.state !== 'aiming' && this.state !== 'charging') {
      this.guide = null;
      return;
    }
    this.guide = predictShot(this.table, this.world.balls, this.cue, this.aimDir);
  }

  setAim(point) {
    if (this.state !== 'aiming') return;
    const dx = point.x - this.cue.x;
    const dy = point.y - this.cue.y;
    const len = Math.hypot(dx, dy);
    if (len < 0.5) return;
    this.aimDir = { x: dx / len, y: dy / len };
    this.refreshGuide();
  }

  beginCharge(point) {
    if (this.state !== 'aiming') return false;
    this.state = 'charging';
    this.chargeAnchor = { x: point.x, y: point.y };
    this.power = 0;
    this.refreshGuide();
    return true;
  }

  updateCharge(point) {
    if (this.state !== 'charging' || !this.chargeAnchor) return;
    const pull = (this.chargeAnchor.x - point.x) * this.aimDir.x
      + (this.chargeAnchor.y - point.y) * this.aimDir.y;
    this.power = clamp(pull / MAX_PULL_DISTANCE, 0, 1);
  }

  cancelCharge() {
    if (this.state !== 'charging') return;
    this.state = 'aiming';
    this.power = 0;
    this.chargeAnchor = null;
    this.refreshGuide();
  }

  releaseCharge() {
    if (this.state !== 'charging') return;
    const power = this.power;
    this.chargeAnchor = null;
    this.power = 0;

    if (power < CANCEL_PULL_FRACTION) {
      this.state = 'aiming';
      this.refreshGuide();
      this.onEvent({ type: 'charge-cancelled' });
      return;
    }

    const speed = MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * Math.pow(power, 1.15);
    if (!this.world.shoot(this.cue, this.aimDir.x, this.aimDir.y, speed)) {
      this.state = 'aiming';
      this.refreshGuide();
      return;
    }
    this.shots += 1;
    this.state = 'rolling';
    this.guide = null;
    this.onEvent({ type: 'shot', power });
  }

  pause() {
    if (!this.isPlaying) return false;
    this.pausedFrom = this.state;
    this.state = 'paused';
    this.onEvent({ type: 'pause' });
    return true;
  }

  resume() {
    if (this.state !== 'paused') return false;
    this.state = this.pausedFrom ?? 'aiming';
    this.refreshGuide();
    this.onEvent({ type: 'resume' });
    return true;
  }

  /**
   * Advances the session by `deltaSeconds` of real time.
   * @returns {boolean} true when the level reached a final state this call
   */
  update(deltaSeconds) {
    if (!this.isPlaying) return false;

    const steps = this.world.update(deltaSeconds);
    const consumed = steps * FIXED_DT;
    if (consumed > 0) this.timeLeft = Math.max(0, this.timeLeft - consumed);

    this.drainWorldEvents();
    this.handlePocketedCueBall();

    if (this.state === 'rolling' && this.world.isSettled()) {
      this.afterShot();
    }

    if (!this.isOver) {
      if (this.remainingBalls.length === 0) {
        this.finish(true);
        return true;
      }
      if (this.timeLeft <= 0) {
        this.finish(false);
        return true;
      }
    }

    return this.isOver;
  }

  drainWorldEvents() {
    const events = this.world.drainEvents();
    for (const event of events) {
      this.onEvent(event);
      if (event.type === 'pocket' && !event.isCue) this.lastPocketed.push(event.number);
    }
  }

  handlePocketedCueBall() {
    if (this.cue.state !== 'pocketed') return;
    const spot = this.findCueRespawn();
    if (!spot) return;
    this.cue.state = 'active';
    this.cue.sinkT = 0;
    this.cue.sinkPocket = null;
    this.cue.x = spot.x;
    this.cue.y = spot.y;
    this.cue.stop();
    this.cue.syncPrevious();
    this.onEvent({ type: 'cue-respawn', x: spot.x, y: spot.y });
  }

  findCueRespawn() {
    const home = this.level.cue;
    if (this.isFreeSpot(home)) return home;

    const { minX, minY, maxX, maxY } = this.table.bounds;
    const step = BALL_RADIUS * 2.2;
    for (let y = minY + BALL_RADIUS * 2; y < maxY; y += step) {
      for (let x = minX + BALL_RADIUS * 2; x < maxX; x += step) {
        const candidate = { x, y };
        if (this.isFreeSpot(candidate)) return candidate;
      }
    }
    return null;
  }

  isFreeSpot(point, ignoreBall = null) {
    if (!pointInPolygon(point, this.table.outline)) return false;
    // Nothing within three radii means nothing can be in the way.
    const surface = closestSurfacePoint(this.table, point.x, point.y, BALL_RADIUS * 3);
    if (surface) {
      if (surface.inside) return false;
      if (Math.sqrt(surface.distSq) < BALL_RADIUS + 1.5) return false;
    }
    for (const ball of this.world.balls) {
      if (ball === ignoreBall) continue;
      if (ball.state !== 'active') continue;
      if (Math.hypot(ball.x - point.x, ball.y - point.y) < BALL_RADIUS * 2.2) return false;
    }
    return true;
  }

  afterShot() {
    for (const ball of this.world.balls) {
      if (ball.state !== 'active') continue;
      ball.stop();
      ball.syncPrevious();
    }
    if (this.remainingBalls.length === 0) return;
    this.state = 'aiming';
    this.refreshGuide();
  }

  finish(won) {
    const threshold = this.level.starThresholds ?? [Infinity, Infinity];
    let stars = 0;
    if (won) {
      if (this.timeLeft >= threshold[0]) stars = 3;
      else if (this.timeLeft >= threshold[1]) stars = 2;
      else stars = 1;
    }
    this.stars = stars;
    this.result = {
      won,
      stars,
      timeLeft: this.timeLeft,
      shots: this.shots,
      levelId: this.level.id,
    };
    this.state = won ? 'won' : 'lost';
    this.guide = null;
    this.onEvent({ type: won ? 'win' : 'lose', result: this.result });
  }
}
