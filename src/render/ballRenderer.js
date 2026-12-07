/**
 * Ball rendering. The drawn sphere is centred on the exact physics centre and
 * uses the exact physics radius, so what the player sees is what collides.
 * The cue ball is plain white and never carries a number.
 */

import { TAU, clamp01, easeInQuad, lerp } from '../core/math.js';
import { darken, lighten, hexToRgba } from './tableRenderer.js';
import { isStriped } from '../game/levels.js';

/**
 * Where the ball currently appears, taking the sink animation into account.
 * Between fixed physics steps the position is interpolated, so a 120 Hz
 * simulation looks continuous on any display refresh rate.
 */
export function ballVisual(ball, alpha = 1) {
  if (ball.state === 'active' || !ball.sinkPocket) {
    const position = ball.displayPosition ? ball.displayPosition(alpha) : { x: ball.x, y: ball.y };
    return { x: position.x, y: position.y, scale: 1, alpha: 1, depth: 0 };
  }
  const t = clamp01(ball.sinkT);
  const fall = easeInQuad(t);
  return {
    x: lerp(ball.sinkStartX, ball.sinkPocket.x, fall * 0.85),
    y: lerp(ball.sinkStartY, ball.sinkPocket.y, fall * 0.85),
    scale: 1 - 0.45 * fall,
    alpha: 1 - 0.9 * t * t,
    depth: t,
  };
}

/**
 * The soft blob under every ball.
 *
 * The blur is baked into one small sprite at start-up. Applying a canvas
 * `blur()` filter per ball per frame used to dominate the frame budget: each
 * filtered fill forces its own layer, which is what made the animation stutter.
 */
const SHADOW_SPRITE = { size: 96, canvas: null };

export function getShadowSprite() {
  if (SHADOW_SPRITE.canvas) return SHADOW_SPRITE.canvas;
  const size = SHADOW_SPRITE.size;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // The sprite covers 2.6 ball radii, the same footprint the old shape had.
  const radius = size / 2.6;
  ctx.filter = `blur(${(1.5 * radius) / 12}px)`;
  ctx.beginPath();
  ctx.ellipse(size / 2, size / 2, radius * 1.02, radius * 0.86, 0, 0, TAU);
  ctx.fillStyle = '#000000';
  ctx.fill();
  SHADOW_SPRITE.canvas = canvas;
  return canvas;
}

export function drawBallShadow(ctx, x, y, radius, alpha = 0.28) {
  if (alpha <= 0.005) return;
  const sprite = getShadowSprite();
  const span = radius * 2.6;
  ctx.save();
  ctx.globalAlpha = Math.min(1, alpha);
  ctx.drawImage(sprite, x + radius * 0.22 - span / 2, y + radius * 0.34 - span / 2, span, span);
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {object} ball
 * @param {object} options { showShadow, highlight }
 */
export function drawBall(ctx, ball, options = {}) {
  const visual = ballVisual(ball, options.alpha ?? 1);
  if (visual.alpha <= 0.02) return;

  const radius = ball.r * visual.scale;
  const { x, y } = visual;

  ctx.save();
  ctx.globalAlpha = visual.alpha;

  if (options.showShadow !== false) {
    drawBallShadow(ctx, x, y, radius, 0.3 * (1 - visual.depth));
  }

  // Base sphere.
  const base = ball.isCue ? '#ffffff' : ball.color;
  const sphere = ctx.createRadialGradient(
    x - radius * 0.36,
    y - radius * 0.42,
    radius * 0.08,
    x,
    y,
    radius * 1.05,
  );

  if (!ball.isCue && isStriped(ball.number) && ball.state !== 'pocketed') {
    sphere.addColorStop(0, '#ffffff');
    sphere.addColorStop(0.42, '#f2f4f8');
    sphere.addColorStop(0.72, '#cfd6e2');
    sphere.addColorStop(1, '#9aa3b3');
  } else if (ball.isCue) {
    sphere.addColorStop(0, '#ffffff');
    sphere.addColorStop(0.52, '#f4f6f9');
    sphere.addColorStop(0.84, '#d8dde6');
    sphere.addColorStop(1, '#a9b1bf');
  } else {
    sphere.addColorStop(0, lighten(base, 0.55));
    sphere.addColorStop(0.42, lighten(base, 0.12));
    sphere.addColorStop(0.78, base);
    sphere.addColorStop(1, darken(base, 0.45));
  }

  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = sphere;
  ctx.fill();

  // Stripe band for balls 9-15.
  if (!ball.isCue && isStriped(ball.number) && ball.number) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.clip();
    const band = ctx.createLinearGradient(x, y - radius * 0.62, x, y + radius * 0.62);
    band.addColorStop(0, darken(base, 0.18));
    band.addColorStop(0.3, lighten(base, 0.18));
    band.addColorStop(0.72, base);
    band.addColorStop(1, darken(base, 0.4));
    ctx.fillStyle = band;
    ctx.fillRect(x - radius, y - radius * 0.58, radius * 2, radius * 1.16);
    ctx.restore();
  }

  // Shading that unifies the sphere no matter which base colour was used.
  const shade = ctx.createRadialGradient(
    x - radius * 0.3,
    y - radius * 0.36,
    radius * 0.1,
    x + radius * 0.18,
    y + radius * 0.24,
    radius * 1.15,
  );
  shade.addColorStop(0, 'rgba(255, 255, 255, 0.20)');
  shade.addColorStop(0.45, 'rgba(255, 255, 255, 0)');
  shade.addColorStop(1, 'rgba(0, 0, 0, 0.42)');
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fillStyle = shade;
  ctx.fill();

  // Number medallion — always dead centre of the visible marking.
  if (!ball.isCue && ball.number !== null && radius > 3) {
    const medallion = radius * 0.56;
    ctx.beginPath();
    ctx.arc(x, y, medallion, 0, TAU);
    const disc = ctx.createRadialGradient(x - medallion * 0.3, y - medallion * 0.3, 1, x, y, medallion);
    disc.addColorStop(0, '#ffffff');
    disc.addColorStop(0.8, '#f0f2f6');
    disc.addColorStop(1, '#c7ccd6');
    ctx.fillStyle = disc;
    ctx.fill();

    const fontSize = Math.max(5, radius * 0.78);
    ctx.font = `700 ${fontSize}px "Inter", "Segoe UI", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#161a22';
    ctx.fillText(String(ball.number), x, y + fontSize * 0.04);
  }

  // Specular highlight.
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(
    x - radius * 0.34,
    y - radius * 0.4,
    radius * 0.3,
    radius * 0.22,
    -0.6,
    0,
    TAU,
  );
  const glint = ctx.createRadialGradient(
    x - radius * 0.34,
    y - radius * 0.4,
    0,
    x - radius * 0.34,
    y - radius * 0.4,
    radius * 0.42,
  );
  glint.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
  glint.addColorStop(0.55, 'rgba(255, 255, 255, 0.35)');
  glint.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glint;
  ctx.fill();
  ctx.restore();

  // Rim light opposite the highlight keeps the silhouette readable.
  ctx.beginPath();
  ctx.arc(x, y, radius - 0.6, 0, TAU);
  ctx.strokeStyle = hexToRgba(ball.isCue ? '#ffffff' : lighten(base, 0.4), 0.22);
  ctx.lineWidth = Math.max(1, radius * 0.09);
  ctx.stroke();

  // Sinking balls fade into the darkness of the pocket.
  if (visual.depth > 0) {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, TAU);
    ctx.fillStyle = `rgba(2, 4, 9, ${0.75 * visual.depth})`;
    ctx.fill();
  }

  ctx.restore();
}

/** A slim ring that marks the cue ball as the active object. */
export function drawCueHalo(ctx, ball, time, alpha = 0.42, position = null) {
  const pulse = 0.5 + 0.5 * Math.sin(time * 2.4);
  const x = position ? position.x : ball.x;
  const y = position ? position.y : ball.y;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, ball.r + 5 + pulse * 2, 0, TAU);
  ctx.strokeStyle = `rgba(125, 230, 255, ${alpha * (0.5 + pulse * 0.5)})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();
}
