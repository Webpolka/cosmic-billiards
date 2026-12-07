/**
 * Aim guides and the power ring.
 *
 * Both guides share one colour; only the dash pattern distinguishes the cue
 * path from the object-ball direction. The geometry comes straight from
 * `predictShot`, which uses the simulation's own collision maths.
 */

import { TAU, clamp01 } from '../core/math.js';

function powerColor(power) {
  if (power < 0.5) return { from: '#3ddc84', to: '#7ef0a8' };
  if (power < 0.8) return { from: '#f2c53d', to: '#ffe07a' };
  return { from: '#ff5a52', to: '#ff9b6a' };
}

export function drawAimGuides(ctx, guide) {
  if (!guide || !guide.cuePath || guide.cuePath.length < 2) return;

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const dashColor = 'rgba(126, 226, 168, 0.72)';
  const solidColor = 'rgba(126, 226, 168, 0.85)';

  // --- Cue ball path (dashed, at most one bounce) ------------------------
  // The first leg runs all the way to the contact point; the rebound is a
  // short, dimmer tail so it never competes with the aim itself.
  ctx.setLineDash([9, 9]);
  ctx.strokeStyle = dashColor;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(guide.cuePath[0].x, guide.cuePath[0].y);
  ctx.lineTo(guide.cuePath[1].x, guide.cuePath[1].y);
  ctx.stroke();

  if (guide.cuePath.length > 2) {
    ctx.strokeStyle = 'rgba(126, 226, 168, 0.5)';
    ctx.beginPath();
    ctx.moveTo(guide.cuePath[1].x, guide.cuePath[1].y);
    ctx.lineTo(guide.cuePath[2].x, guide.cuePath[2].y);
    ctx.stroke();
  }

  // --- Object ball direction (solid) -------------------------------------
  if (guide.target) {
    ctx.setLineDash([]);
    ctx.strokeStyle = solidColor;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.moveTo(guide.target.x, guide.target.y);
    ctx.lineTo(
      guide.target.x + guide.target.dx * guide.target.length,
      guide.target.y + guide.target.dy * guide.target.length,
    );
    ctx.stroke();

    // Outline the ball that is about to be hit.
    if (guide.hit && guide.hit.ball) {
      ctx.beginPath();
      ctx.arc(guide.hit.ball.x, guide.hit.ball.y, guide.hit.ball.r + 2.5, 0, TAU);
      ctx.strokeStyle = 'rgba(126, 226, 168, 0.9)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
  }

  // Contact marker.
  if (guide.hit) {
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(guide.hit.x, guide.hit.y, 3.2, 0, TAU);
    ctx.fillStyle = 'rgba(200, 255, 225, 0.9)';
    ctx.fill();
  }

  ctx.restore();
}

export function drawPowerRing(ctx, cueBall, power, aimDir = { x: 1, y: 0 }) {
  const value = clamp01(power);
  const radius = cueBall.r + 13;
  const start = -Math.PI / 2;
  const { from, to } = powerColor(value);

  ctx.save();
  ctx.lineCap = 'round';

  // Track.
  ctx.beginPath();
  ctx.arc(cueBall.x, cueBall.y, radius, 0, TAU);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 5;
  ctx.stroke();

  if (value > 0.001) {
    const gradient = ctx.createLinearGradient(
      cueBall.x - radius,
      cueBall.y - radius,
      cueBall.x + radius,
      cueBall.y + radius,
    );
    gradient.addColorStop(0, from);
    gradient.addColorStop(1, to);
    ctx.beginPath();
    ctx.arc(cueBall.x, cueBall.y, radius, start, start + TAU * value);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 5;
    ctx.stroke();

    // Cue stick pulling back behind the ball along the locked aim line.
    const pull = 12 + value * 52;
    const backX = -aimDir.x;
    const backY = -aimDir.y;
    ctx.beginPath();
    ctx.moveTo(cueBall.x + backX * (cueBall.r + 5), cueBall.y + backY * (cueBall.r + 5));
    ctx.lineTo(cueBall.x + backX * (cueBall.r + pull), cueBall.y + backY * (cueBall.r + pull));
    ctx.strokeStyle = 'rgba(232, 214, 178, 0.9)';
    ctx.lineWidth = 3.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(cueBall.x + backX * (cueBall.r + 5), cueBall.y + backY * (cueBall.r + 5));
    ctx.lineTo(cueBall.x + backX * (cueBall.r + pull), cueBall.y + backY * (cueBall.r + pull));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.restore();
}
