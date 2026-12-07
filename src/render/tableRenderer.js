/**
 * Draws the table strictly from the geometry object used by the physics.
 * The cushion runs here are the same clipped polylines the collision solver
 * uses, so a rendered opening is always a real opening.
 */

import { TAU } from '../core/math.js';

export const RAIL_BAND = 24;
export const FRAME_BAND = 21;
export const TABLE_MARGIN = RAIL_BAND + FRAME_BAND + 8;

function tracePath(ctx, points, close = false) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  if (close) ctx.closePath();
}

function traceRuns(ctx, runs) {
  ctx.beginPath();
  for (const run of runs) {
    if (run.length < 2) continue;
    ctx.moveTo(run[0].x, run[0].y);
    for (let i = 1; i < run.length; i++) ctx.lineTo(run[i].x, run[i].y);
  }
}

export function drawTable(ctx, table, theme) {
  const bounds = table.bounds;
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const felt = theme.felt ?? '#0d3b4f';

  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // --- Outer frame -------------------------------------------------------
  const frameGradient = ctx.createLinearGradient(bounds.minX, bounds.minY, bounds.maxX, bounds.maxY);
  frameGradient.addColorStop(0, '#232c42');
  frameGradient.addColorStop(0.28, '#39466a');
  frameGradient.addColorStop(0.55, '#1a2233');
  frameGradient.addColorStop(0.78, '#333f60');
  frameGradient.addColorStop(1, '#151b29');

  // The frame is a solid body: it follows the full outline, so pockets cut
  // into it later instead of interrupting its silhouette.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
  ctx.shadowBlur = 46;
  ctx.shadowOffsetY = 16;
  tracePath(ctx, table.outline, true);
  ctx.strokeStyle = frameGradient;
  ctx.lineWidth = (RAIL_BAND + FRAME_BAND) * 2;
  ctx.stroke();
  ctx.restore();

  // Outer rim light so the frame separates from the star field.
  ctx.save();
  ctx.globalAlpha = 0.5;
  tracePath(ctx, table.outline, true);
  ctx.strokeStyle = hexToRgba(theme.accent ?? '#59d7ff', 0.5);
  ctx.lineWidth = 2;
  ctx.stroke();
  tracePath(ctx, table.outline, true);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.lineWidth = (RAIL_BAND + FRAME_BAND) * 2 - 6;
  ctx.stroke();
  ctx.restore();

  // --- Cushions ----------------------------------------------------------
  traceRuns(ctx, table.wallRuns);
  ctx.strokeStyle = theme.railDark ?? darken(felt, 0.55);
  ctx.lineWidth = RAIL_BAND * 2;
  ctx.stroke();

  traceRuns(ctx, table.wallRuns);
  ctx.strokeStyle = theme.rail ?? darken(felt, 0.35);
  ctx.lineWidth = RAIL_BAND * 2 - 9;
  ctx.stroke();

  // --- Felt --------------------------------------------------------------
  ctx.save();
  tracePath(ctx, table.outline, true);
  for (const pocket of table.pockets) {
    ctx.moveTo(pocket.x + pocket.r, pocket.y);
    ctx.arc(pocket.x, pocket.y, pocket.r, 0, TAU, true);
  }
  const feltGradient = ctx.createRadialGradient(
    cx - bounds.width * 0.12,
    cy - bounds.height * 0.18,
    30,
    cx,
    cy,
    Math.max(bounds.width, bounds.height) * 0.8,
  );
  feltGradient.addColorStop(0, lighten(felt, 0.1));
  feltGradient.addColorStop(0.5, felt);
  feltGradient.addColorStop(1, darken(felt, 0.42));
  ctx.fillStyle = feltGradient;
  ctx.fill('evenodd');
  ctx.restore();

  // Contact shadow where the cushions meet the cloth.
  ctx.save();
  ctx.globalAlpha = 0.38;
  traceRuns(ctx, table.wallRuns);
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = 13;
  ctx.stroke();
  ctx.restore();

  // Lit inner lip right at the nose of the cushion.
  ctx.save();
  ctx.globalAlpha = 0.32;
  traceRuns(ctx, table.wallRuns);
  ctx.strokeStyle = theme.accent ?? '#59d7ff';
  ctx.lineWidth = 2.4;
  ctx.stroke();
  ctx.restore();

  // Felt grain: faint diagonal fibres give the surface a fabric feel.
  ctx.save();
  tracePath(ctx, table.outline, true);
  for (const pocket of table.pockets) {
    ctx.moveTo(pocket.x + pocket.r, pocket.y);
    ctx.arc(pocket.x, pocket.y, pocket.r, 0, TAU, true);
  }
  ctx.clip('evenodd');

  ctx.globalAlpha = 0.032;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  ctx.beginPath();
  const step = 26;
  for (let x = bounds.minX - bounds.height; x < bounds.maxX + bounds.height; x += step) {
    ctx.moveTo(x, bounds.minY);
    ctx.lineTo(x + bounds.height, bounds.maxY);
  }
  ctx.stroke();

  // Broad specular sheen from the room lights.
  ctx.globalAlpha = 1;
  const sheen = ctx.createRadialGradient(
    cx - bounds.width * 0.18,
    cy - bounds.height * 0.3,
    10,
    cx - bounds.width * 0.18,
    cy - bounds.height * 0.3,
    bounds.width * 0.62,
  );
  sheen.addColorStop(0, 'rgba(255, 255, 255, 0.09)');
  sheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.03)');
  sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(bounds.minX, bounds.minY, bounds.width, bounds.height);
  ctx.restore();

  // --- Pockets -----------------------------------------------------------
  for (const pocket of table.pockets) {
    drawPocket(ctx, pocket, theme);
  }

  // --- Obstacles ---------------------------------------------------------
  for (const obstacle of table.obstacles) {
    if (obstacle.kind === 'circle') {
      drawRoundObstacle(ctx, obstacle.x, obstacle.y, obstacle.r, theme);
    } else {
      drawPolygonObstacle(ctx, obstacle.points, theme);
    }
  }

  ctx.restore();
}

/**
 * A pocket is drawn as the object a real pocket is: a cut mouth, a sloping
 * funnel wall, a narrow throat and a dark drop below it. The mouth circle has
 * exactly the capture radius physics uses, so what you see is what swallows
 * the ball — no painted hole larger or smaller than the real one.
 */
function drawPocket(ctx, pocket, theme) {
  const { x, y, r } = pocket;
  const rail = theme.rail ?? '#16323d';
  const accent = theme.accent ?? '#59d7ff';
  const facing = pocket.facing ?? { x: 0, y: 0 };
  const mouth = Array.isArray(pocket.mouth) ? pocket.mouth : [];
  const throat = pocket.throatRadius ?? r * 0.62;
  const drop = pocket.dropRadius ?? r * 0.46;

  ctx.save();

  // Cloth shadow around the cut: the rail shades the felt near the opening.
  const halo = ctx.createRadialGradient(x, y, r * 0.85, x, y, r + 12);
  halo.addColorStop(0, 'rgba(0, 0, 0, 0.55)');
  halo.addColorStop(0.4, 'rgba(0, 0, 0, 0.3)');
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.beginPath();
  ctx.arc(x, y, r + 12, 0, TAU);
  ctx.fillStyle = halo;
  ctx.fill();

  // Mouth collar, sitting on the frame side of the lip so it never eats into
  // the opening: the hole stays exactly `r`.
  const collar = ctx.createLinearGradient(x - r, y - r, x + r, y + r);
  collar.addColorStop(0, lighten(rail, 0.4));
  collar.addColorStop(0.45, '#0f141e');
  collar.addColorStop(0.7, lighten(rail, 0.22));
  collar.addColorStop(1, '#0b0f17');
  ctx.beginPath();
  ctx.arc(x, y, r + 1.4, 0, TAU);
  ctx.strokeStyle = collar;
  ctx.lineWidth = 3;
  ctx.stroke();

  // The funnel wall: lit at the near lip, falling away into the throat.
  const cone = ctx.createLinearGradient(
    x - facing.x * r,
    y - facing.y * r,
    x + facing.x * r,
    y + facing.y * r,
  );
  cone.addColorStop(0, '#1b2a3d');
  cone.addColorStop(0.4, '#0a1220');
  cone.addColorStop(1, '#02040a');
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = cone;
  ctx.fill();

  // The lip overhangs the funnel: its shadow falls on the far wall.
  const away = Math.atan2(-facing.y, -facing.x);
  ctx.beginPath();
  ctx.arc(x, y, r * 0.9, away - 1.15, away + 1.15);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.92, away + Math.PI - 1.05, away + Math.PI + 1.05);
  ctx.strokeStyle = 'rgba(180, 210, 255, 0.14)';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  // Throat: the walls narrow and the opening goes black.
  const throatFill = ctx.createRadialGradient(x, y, drop * 0.7, x, y, throat + 2);
  throatFill.addColorStop(0, '#000000');
  throatFill.addColorStop(0.72, '#05080f');
  throatFill.addColorStop(1, 'rgba(5, 8, 15, 0)');
  ctx.beginPath();
  ctx.arc(x, y, throat + 2, 0, TAU);
  ctx.fillStyle = throatFill;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y, throat, 0, TAU);
  ctx.strokeStyle = 'rgba(160, 196, 245, 0.16)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, throat * 0.86, 0, TAU);
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.75)';
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Sunken bottom, offset slightly so the depth is readable from above.
  ctx.beginPath();
  ctx.ellipse(x + facing.x * r * 0.1, y + facing.y * r * 0.1, drop, drop * 0.94, 0, 0, TAU);
  ctx.fillStyle = '#000000';
  ctx.fill();

  // Cushion jaw: the rail wraps the pocket from one mouth corner to the other
  // along the side that is *not* the opening. Its two ends are the physical
  // wall ends, so the drawn jaw and the collider stop at the same points.
  if (mouth.length === 2) {
    const a0 = Math.atan2(mouth[0].y - y, mouth[0].x - x);
    const a1 = Math.atan2(mouth[1].y - y, mouth[1].x - x);
    let short = a1 - a0;
    while (short > Math.PI) short -= TAU;
    while (short < -Math.PI) short += TAU;
    const longSweep = short > 0 ? short - TAU : short + TAU;
    const anticlockwise = longSweep < 0;

    ctx.beginPath();
    ctx.arc(x, y, r - 3.2, a0, a0 + longSweep, anticlockwise);
    ctx.strokeStyle = hexToRgba(rail, 0.98);
    ctx.lineWidth = 6.4;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(x, y, r - 6, a0, a0 + longSweep, anticlockwise);
    ctx.strokeStyle = hexToRgba(accent, 0.5);
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Bright rounded jaw tips mark where the cushion ends and the mouth begins.
    for (const point of mouth) {
      ctx.beginPath();
      ctx.arc(point.x, point.y, 2.7, 0, TAU);
      ctx.fillStyle = lighten(rail, 0.22);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(point.x - facing.x * 1.1, point.y - facing.y * 1.1, 0.9, 0, TAU);
      ctx.fillStyle = hexToRgba(accent, 0.6);
      ctx.fill();
    }
  }

  // Bounce light on the far lip of the funnel.
  ctx.beginPath();
  ctx.arc(x, y, r - 1.2, Math.atan2(-facing.y, -facing.x) - 0.8, Math.atan2(-facing.y, -facing.x) + 0.8);
  ctx.strokeStyle = hexToRgba(accent, 0.28);
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.restore();
}

function drawRoundObstacle(ctx, x, y, r, theme) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;

  const gradient = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  gradient.addColorStop(0, lighten(theme.rail ?? '#243444', 0.42));
  gradient.addColorStop(0.6, theme.rail ?? '#243444');
  gradient.addColorStop(1, darken(theme.rail ?? '#243444', 0.45));
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(x, y, r - 1, 0, TAU);
  ctx.strokeStyle = hexToRgba(theme.accent ?? '#59d7ff', 0.45);
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(x - r * 0.28, y - r * 0.32, r * 0.34, 0, TAU);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
}

function drawPolygonObstacle(ctx, points, theme) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.5)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 4;
  tracePath(ctx, points, true);

  const first = points[0];
  let maxX = first.x;
  let maxY = first.y;
  let minX = first.x;
  let minY = first.y;
  for (const p of points) {
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
  }
  const gradient = ctx.createLinearGradient(minX, minY, maxX, maxY);
  gradient.addColorStop(0, lighten(theme.rail ?? '#243444', 0.3));
  gradient.addColorStop(0.5, theme.rail ?? '#243444');
  gradient.addColorStop(1, darken(theme.rail ?? '#243444', 0.4));
  ctx.fillStyle = gradient;
  ctx.fill();
  ctx.restore();

  ctx.save();
  tracePath(ctx, points, true);
  ctx.strokeStyle = hexToRgba(theme.accent ?? '#59d7ff', 0.4);
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.restore();
}

// --- Colour helpers ------------------------------------------------------

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const value = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  const int = parseInt(value, 16);
  return { r: (int >> 16) & 255, g: (int >> 8) & 255, b: int & 255 };
}

export function hexToRgba(hex, alpha) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function lighten(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

export function darken(hex, amount) {
  const { r, g, b } = hexToRgb(hex);
  const mix = (c) => Math.round(c * (1 - amount));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}
