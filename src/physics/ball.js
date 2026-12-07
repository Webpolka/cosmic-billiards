import { BALL_RADIUS, BALL_MASS } from '../core/constants.js';

let nextBallId = 1;

/**
 * A simulated ball. Position is the exact centre used by physics *and*
 * rendering, so the drawn sphere can never drift away from the collider.
 */
export class Ball {
  constructor({ number = null, color = '#ffffff', x = 0, y = 0, isCue = false, radius = BALL_RADIUS, mass = BALL_MASS } = {}) {
    this.id = nextBallId++;
    this.number = number;
    this.color = color;
    this.isCue = isCue;
    this.r = radius;
    this.mass = mass;
    this.invMass = 1 / mass;
    this.x = x;
    this.y = y;
    /** Position at the start of the last fixed step, used to interpolate frames. */
    this.prevX = x;
    this.prevY = y;
    this.vx = 0;
    this.vy = 0;
    /** 'active' | 'sinking' | 'pocketed' */
    this.state = 'active';
    this.sinkT = 0;
    this.sinkPocket = null;
    this.sinkStartX = x;
    this.sinkStartY = y;
    this.sinkDuration = 0.42;
    this.pocketedAt = 0;
  }

  get speed() {
    return Math.hypot(this.vx, this.vy);
  }

  get isMoving() {
    return this.state === 'active' && Math.hypot(this.vx, this.vy) > 0;
  }

  setVelocity(vx, vy) {
    this.vx = vx;
    this.vy = vy;
  }

  stop() {
    this.vx = 0;
    this.vy = 0;
  }

  /** Marks the current position as the interpolation origin. */
  syncPrevious() {
    this.prevX = this.x;
    this.prevY = this.y;
  }

  /**
   * Where the ball should be drawn for a frame that sits `alpha` of the way
   * between the last two fixed physics steps. Rendering never extrapolates:
   * alpha is clamped to [0, 1] so the picture can lag physics but never lead it.
   */
  displayPosition(alpha = 1) {
    if (this.state !== 'active' || !Number.isFinite(alpha)) {
      return { x: this.x, y: this.y };
    }
    const t = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
    if (t >= 1) return { x: this.x, y: this.y };
    return {
      x: this.prevX + (this.x - this.prevX) * t,
      y: this.prevY + (this.y - this.prevY) * t,
    };
  }

  beginSink(pocket) {
    this.state = 'sinking';
    this.sinkT = 0;
    this.sinkPocket = pocket;
    this.sinkStartX = this.x;
    this.sinkStartY = this.y;
    this.sinkDuration = 0.42;
  }

  /** Serialisable snapshot (used by save data and tests). */
  toJSON() {
    return { id: this.id, number: this.number, x: this.x, y: this.y, state: this.state };
  }
}
