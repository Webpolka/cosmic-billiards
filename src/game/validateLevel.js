/**
 * Static and connectivity validation for a level definition.
 *
 * Used by the automated level tests and also at runtime: if a table definition
 * were ever broken, the game reports it instead of silently producing an
 * unplayable board.
 */

import { BALL_RADIUS } from '../core/constants.js';
import { buildTable, closestSurfacePoint, pocketMouthPoints } from '../geometry/table.js';
import { pointInPolygon, boundsOf } from '../geometry/polygon.js';

const MIN_MOUTH_WIDTH = BALL_RADIUS * 2 * 1.5;
const CLEARANCE = 1.2;

function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Reachability of free space using a coarse occupancy grid. */
function floodFillReport(table, startPoint, targets, cellSize = 9) {
  const bounds = boundsOf(table.outline);
  const cols = Math.ceil(bounds.width / cellSize) + 2;
  const rows = Math.ceil(bounds.height / cellSize) + 2;
  const free = new Uint8Array(cols * rows);

  const left = bounds.minX - cellSize;
  const top = bounds.minY - cellSize;

  const cellCentre = (cx, cy) => ({ x: left + (cx + 0.5) * cellSize, y: top + (cy + 0.5) * cellSize });

  for (let cy = 0; cy < rows; cy++) {
    for (let cx = 0; cx < cols; cx++) {
      const point = cellCentre(cx, cy);
      if (!pointInPolygon(point, table.outline)) continue;
      const surface = closestSurfacePoint(table, point.x, point.y, BALL_RADIUS * 3);
      if (surface && Math.sqrt(surface.distSq) < BALL_RADIUS + 0.5) continue;
      free[cy * cols + cx] = 1;
    }
  }

  const toCell = (p) => ({
    cx: Math.min(cols - 1, Math.max(0, Math.round((p.x - left) / cellSize - 0.5))),
    cy: Math.min(rows - 1, Math.max(0, Math.round((p.y - top) / cellSize - 0.5))),
  });

  const start = toCell(startPoint);
  const visited = new Uint8Array(cols * rows);
  const queue = [];
  if (free[start.cy * cols + start.cx]) {
    queue.push(start.cy * cols + start.cx);
    visited[start.cy * cols + start.cx] = 1;
  } else {
    // Snap to the nearest free cell.
    let best = null;
    for (let cy = 0; cy < rows; cy++) {
      for (let cx = 0; cx < cols; cx++) {
        if (!free[cy * cols + cx]) continue;
        const d = (cx - start.cx) ** 2 + (cy - start.cy) ** 2;
        if (!best || d < best.d) best = { d, index: cy * cols + cx };
      }
    }
    if (best) {
      queue.push(best.index);
      visited[best.index] = 1;
    }
  }

  while (queue.length) {
    const index = queue.pop();
    const cx = index % cols;
    const cy = (index - cx) / cols;
    const neighbours = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];
    for (const [nx, ny] of neighbours) {
      if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
      const nIndex = ny * cols + nx;
      if (visited[nIndex] || !free[nIndex]) continue;
      visited[nIndex] = 1;
      queue.push(nIndex);
    }
  }

  const unreachable = [];
  for (const target of targets) {
    const cell = toCell(target);
    let reachable = false;
    for (let dy = -2; dy <= 2 && !reachable; dy++) {
      for (let dx = -2; dx <= 2 && !reachable; dx++) {
        const nx = cell.cx + dx;
        const ny = cell.cy + dy;
        if (nx < 0 || ny < 0 || nx >= cols || ny >= rows) continue;
        if (visited[ny * cols + nx]) reachable = true;
      }
    }
    if (!reachable) unreachable.push(target);
  }

  return unreachable;
}

/**
 * @returns {{errors:string[], warnings:string[], table:object|null}}
 */
export function validateLevel(level) {
  const errors = [];
  const warnings = [];

  let table = null;
  try {
    table = buildTable(level);
  } catch (error) {
    errors.push(`geometry: ${error.message}`);
    return { errors, warnings, table };
  }

  if (!(level.time > 0)) errors.push('time must be positive');
  if (!Array.isArray(level.balls) || level.balls.length === 0) errors.push('level has no object balls');
  if (!level.cue) errors.push('level has no cue ball position');

  const occupied = [];

  const checkBall = (ball, label) => {
    if (!pointInPolygon(ball, table.outline)) {
      errors.push(`${label} is outside the table`);
      return;
    }
    const surface = closestSurfacePoint(table, ball.x, ball.y, BALL_RADIUS * 4);
    if (surface) {
      const gap = Math.sqrt(surface.distSq);
      if (gap < BALL_RADIUS + CLEARANCE) {
        errors.push(`${label} overlaps the geometry (gap ${gap.toFixed(2)})`);
      }
    }
    for (const pocket of table.pockets) {
      const gap = distance(ball, pocket);
      if (gap < pocket.r + BALL_RADIUS * 0.5) {
        errors.push(`${label} starts inside pocket ${pocket.id}`);
      }
    }
    for (const other of occupied) {
      if (distance(ball, other.point) < BALL_RADIUS * 2 - 0.6) {
        errors.push(`${label} overlaps ${other.label}`);
      }
    }
    occupied.push({ point: ball, label });
  };

  if (level.cue) checkBall(level.cue, 'cue');
  for (const ball of level.balls ?? []) {
    checkBall(ball, `ball ${ball.number}`);
    if (!Number.isInteger(ball.number) || ball.number < 1 || ball.number > 15) {
      errors.push(`ball number ${ball.number} is out of range`);
    }
  }

  const numbers = (level.balls ?? []).map((b) => b.number);
  if (new Set(numbers).size !== numbers.length) errors.push('duplicate ball numbers');

  for (const pocket of table.pockets) {
    const mouth = pocketMouthPoints(table.wallRuns, pocket);
    if (mouth.length !== 2) {
      errors.push(`pocket ${pocket.id} has ${mouth.length} cushion ends (expected 2)`);
      continue;
    }
    const width = distance(mouth[0], mouth[1]);
    if (width < MIN_MOUTH_WIDTH) {
      errors.push(`pocket ${pocket.id} mouth is too narrow (${width.toFixed(1)})`);
    }
    // The jaws must not pinch the ball: the widest ball crossing is its diameter.
    if (pocket.r * 2 < BALL_RADIUS * 2 * 1.4) {
      errors.push(`pocket ${pocket.id} is smaller than 1.4 ball diameters`);
    }
    const mouthCentre = { x: (mouth[0].x + mouth[1].x) / 2, y: (mouth[0].y + mouth[1].y) / 2 };
    for (const obstacle of table.obstacles) {
      if (obstacle.kind !== 'circle') continue;
      if (distance(mouthCentre, obstacle) < obstacle.r + BALL_RADIUS) {
        errors.push(`pocket ${pocket.id} is blocked by an obstacle`);
      }
    }
  }

  const unreachable = floodFillReport(
    table,
    level.cue ?? { x: 0, y: 0 },
    (level.balls ?? []).map((b) => ({ x: b.x, y: b.y })),
  );
  if (unreachable.length) {
    errors.push(`${unreachable.length} ball(s) sit in a sealed region`);
  }

  return { errors, warnings, table };
}
