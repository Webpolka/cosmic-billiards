/**
 * Canvas orchestration: viewport fitting, draw order, and the screen/world
 * coordinate transform shared with the mouse input layer.
 *
 * Two caches keep the per-frame cost low and steady: the static table is
 * painted once per size/level into an offscreen layer and blitted, and ball
 * positions are interpolated between fixed physics steps so motion stays
 * smooth whatever the display refresh rate is.
 */

import { drawTable, TABLE_MARGIN } from './tableRenderer.js';
import { drawBall, drawCueHalo } from './ballRenderer.js';
import { drawAimGuides, drawPowerRing } from './aimRenderer.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.cssWidth = 0;
    this.cssHeight = 0;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;
    this.bounds = null;
    this.time = 0;
    this.tableLayer = null;
    this.tableLayerKey = '';
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(320, Math.round(rect.width));
    const height = Math.max(240, Math.round(rect.height));
    this.dpr = dpr;
    this.cssWidth = width;
    this.cssHeight = height;
    const pixelWidth = Math.round(width * dpr);
    const pixelHeight = Math.round(height * dpr);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
  }

  /** Chooses the largest scale that fits the whole table with its frame. */
  fit(table) {
    this.bounds = table.bounds;
    const margin = TABLE_MARGIN;
    const worldWidth = table.bounds.width + margin * 2;
    const worldHeight = table.bounds.height + margin * 2;
    this.scale = Math.min(this.cssWidth / worldWidth, this.cssHeight / worldHeight);
    this.offsetX = (this.cssWidth - table.bounds.width * this.scale) / 2;
    this.offsetY = (this.cssHeight - table.bounds.height * this.scale) / 2;
  }

  toWorld(clientX, clientY) {
    if (!this.bounds) return { x: 0, y: 0 };
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    return {
      x: (localX - this.offsetX) / this.scale + this.bounds.minX,
      y: (localY - this.offsetY) / this.scale + this.bounds.minY,
    };
  }

  toScreen(worldX, worldY) {
    return {
      x: (worldX - this.bounds.minX) * this.scale + this.offsetX,
      y: (worldY - this.bounds.minY) * this.scale + this.offsetY,
    };
  }

  applyTransform() {
    const { ctx, dpr, scale, bounds } = this;
    ctx.setTransform(
      dpr * scale,
      0,
      0,
      dpr * scale,
      dpr * (this.offsetX - bounds.minX * scale),
      dpr * (this.offsetY - bounds.minY * scale),
    );
  }

  /**
   * Paints the cushions, felt, pockets and obstacles into a cached layer.
   * The table never animates, so doing this once instead of every frame
   * removes the most expensive raster work from the animation loop
   * (the frame's large blurred outer shadow in particular).
   */
  ensureTableLayer(session) {
    const key = [
      session.level.id,
      this.canvas.width,
      this.canvas.height,
      this.dpr,
      this.scale,
      this.offsetX,
      this.offsetY,
    ].join(':');
    if (this.tableLayer && this.tableLayerKey === key) return;

    const layer = this.tableLayer ?? document.createElement('canvas');
    layer.width = this.canvas.width;
    layer.height = this.canvas.height;
    const ctx = layer.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, layer.width, layer.height);
    const { dpr, scale, bounds } = this;
    ctx.setTransform(
      dpr * scale,
      0,
      0,
      dpr * scale,
      dpr * (this.offsetX - bounds.minX * scale),
      dpr * (this.offsetY - bounds.minY * scale),
    );
    drawTable(ctx, session.table, session.level.theme ?? {});

    this.tableLayer = layer;
    this.tableLayerKey = key;
  }

  /** Drops the cached table (level change, resize, device pixel ratio change). */
  invalidateTable() {
    this.tableLayerKey = '';
  }

  /**
   * @param {object} session
   * @param {number} deltaSeconds seconds since the previous frame
   * @param {number} alpha blend factor between the last two physics steps
   */
  render(session, deltaSeconds, alpha = session?.world?.alpha ?? 1) {
    if (!session) return;
    this.time += deltaSeconds;
    const { ctx } = this;

    // Size and fit are maintained by resize events, not per frame.
    if (!this.bounds) {
      this.resize();
      this.fit(session.table);
    }

    this.ensureTableLayer(session);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    if (this.tableLayer) ctx.drawImage(this.tableLayer, 0, 0);
    this.applyTransform();

    if (session.state === 'aiming' || session.state === 'charging') {
      drawAimGuides(ctx, session.guide);
    }

    const objectBalls = session.world.balls.filter((ball) => !ball.isCue);
    for (const ball of objectBalls) {
      drawBall(ctx, ball, { showShadow: ball.state === 'active', alpha });
    }

    const cue = session.cue;
    if (cue.state === 'active') {
      const cuePosition = cue.displayPosition(alpha);
      drawBall(ctx, cue, { showShadow: true, alpha });
      const haloAlpha = session.state === 'aiming' || session.state === 'charging' ? 0.45 : 0.16;
      drawCueHalo(ctx, cue, this.time, haloAlpha, cuePosition);
      if (session.state === 'charging') {
        drawPowerRing(ctx, cue, session.power, session.aimDir);
      }
    } else if (cue.state === 'sinking') {
      drawBall(ctx, cue, { showShadow: false, alpha });
    }
  }
}
