/**
 * Table geometry builder.
 *
 * A level only declares its cushion outline, its pocket discs and its
 * obstacles. Everything downstream — physics, rendering, aim prediction,
 * validation — reads the structure produced here. There are no parallel sets
 * of visual and physical coordinates.
 */

import { roundedPolygon, polylineSegments, ensureCounterClockwise, boundsOf, closestPointOnSegment } from './polygon.js';
import { clipPolylineByCircles } from './clip.js';

const OBSTACLE_CORNER_SEGMENTS = 10;

/** How far a cushion end may sit from a pocket centre and still belong to it. */
const MOUTH_TOLERANCE = 0.75;

/**
 * Endpoints of the cushion runs that terminate on a pocket rim.
 *
 * These two points are literally the jaws of the pocket: the walls stop here,
 * so the visible opening and the physical opening are the same two points.
 *
 * @param {{x:number,y:number}[][]} wallRuns clipped cushion runs
 * @param {{x:number,y:number,r:number}} pocket
 * @returns {{x:number,y:number}[]} zero, one or two points
 */
export function pocketMouthPoints(wallRuns, pocket) {
  const points = [];
  for (const run of wallRuns) {
    if (!run.length) continue;
    for (const point of [run[0], run[run.length - 1]]) {
      const dx = point.x - pocket.x;
      const dy = point.y - pocket.y;
      if (dx * dx + dy * dy > (pocket.r + MOUTH_TOLERANCE) ** 2) continue;
      if (points.some((p) => Math.hypot(p.x - point.x, p.y - point.y) < 1e-6)) continue;
      points.push({ x: point.x, y: point.y });
    }
  }
  return points;
}

function boundsCenter(points) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };
}

function rotatePoint(point, origin, angle) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return {
    x: origin.x + dx * cos - dy * sin,
    y: origin.y + dx * sin + dy * cos,
  };
}

/** Converts a level obstacle declaration into real geometry. */
function buildObstacle(obstacle) {
  if (obstacle.type === 'circle') {
    if (!(obstacle.r > 0)) throw new Error('Circle obstacle needs a positive radius');
    return {
      kind: 'circle',
      x: obstacle.x,
      y: obstacle.y,
      r: obstacle.r,
      points: null,
    };
  }

  if (obstacle.type === 'rect') {
    const { x, y, w, h } = obstacle;
    const angle = obstacle.angle ?? 0;
    const radius = obstacle.radius ?? Math.min(w, h) * 0.5;
    const centre = { x: x + w / 2, y: y + h / 2 };
    const corners = [
      { x, y },
      { x: x + w, y },
      { x: x + w, y: y + h },
      { x, y: y + h },
    ].map((c) => rotatePoint(c, centre, angle));
    const points = roundedPolygon(corners, radius, OBSTACLE_CORNER_SEGMENTS);
    return { kind: 'polygon', points, x: centre.x, y: centre.y };
  }

  throw new Error(`Unknown obstacle type: ${obstacle.type}`);
}

/**
 * @param {object} level
 * @returns {object} fully resolved table geometry
 */
export function buildTable(level) {
  if (!level || !Array.isArray(level.shape?.vertices) || level.shape.vertices.length < 3) {
    throw new Error('Level is missing a valid outline');
  }

  const outline = roundedPolygon(
    level.shape.vertices,
    level.shape.cornerRadius ?? 0,
    level.shape.arcSegments ?? 12,
  );

  const pockets = (level.pockets ?? []).map((p, index) => ({
    id: index,
    x: p.x,
    y: p.y,
    r: p.r,
    kind: p.kind ?? 'corner',
    /** Funnel shape: the throat narrows below the mouth, the drop is the hole. */
    throatRadius: p.r * 0.62,
    dropRadius: p.r * 0.46,
    /** Unit vector pointing from the pocket into the playfield. */
    facing: { x: 0, y: 0 },
    /** Cushion ends that form the jaws (filled in after clipping). */
    mouth: [],
  }));
  if (!pockets.length) throw new Error('Level has no pockets');

  for (const pocket of pockets) {
    if (!(pocket.r > 0)) throw new Error(`Pocket ${pocket.id} has an invalid radius`);
  }

  // Cushions are the outline minus everything swallowed by a pocket disc.
  const wallRuns = clipPolylineByCircles(outline, pockets, true);

  const center = boundsCenter(outline);
  for (const pocket of pockets) {
    pocket.mouth = pocketMouthPoints(wallRuns, pocket);
    const dx = center.x - pocket.x;
    const dy = center.y - pocket.y;
    const len = Math.hypot(dx, dy) || 1;
    pocket.facing = { x: dx / len, y: dy / len };
  }

  const obstacles = (level.obstacles ?? []).map(buildObstacle);

  const segments = [];
  for (const run of wallRuns) {
    for (const segment of polylineSegments(run, false)) {
      segments.push({ ...segment, owner: 'rail' });
    }
  }
  const circles = [];
  for (const obstacle of obstacles) {
    if (obstacle.kind === 'circle') {
      circles.push({ ...obstacle, owner: 'obstacle' });
    } else {
      for (const segment of polylineSegments(obstacle.points, true)) {
        segments.push({ ...segment, owner: 'obstacle' });
      }
    }
  }

  const bounds = boundsOf(outline);
  const playfield = ensureCounterClockwise(outline);

  return {
    level,
    outline: playfield,
    wallRuns,
    pockets,
    obstacles,
    segments,
    circles,
    bounds,
    playfieldSegments: polylineSegments(playfield, true),
  };
}

/**
 * Closest point on the *physical* boundary (cushions cut by pockets plus
 * obstacles). Shared by the collision solver and the aim predictor.
 *
 * @returns {{x:number,y:number,distSq:number,owner:string}|null}
 */
export function closestSurfacePoint(table, x, y, maxDistance = Infinity) {
  let best = null;
  let bestDistSq = maxDistance === Infinity ? Infinity : maxDistance * maxDistance;

  for (let i = 0; i < table.segments.length; i++) {
    const s = table.segments[i];
    // Cheap AABB rejection before the exact distance computation.
    const dx = x < s.minX ? s.minX - x : x > s.maxX ? x - s.maxX : 0;
    const dy = y < s.minY ? s.minY - y : y > s.maxY ? y - s.maxY : 0;
    if (dx * dx + dy * dy > bestDistSq) continue;

    const q = closestPointOnSegment({ x, y }, { x: s.ax, y: s.ay }, { x: s.bx, y: s.by });
    const ddx = x - q.x;
    const ddy = y - q.y;
    const distSq = ddx * ddx + ddy * ddy;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = { x: q.x, y: q.y, distSq, owner: s.owner };
    }
  }

  for (let i = 0; i < table.circles.length; i++) {
    const c = table.circles[i];
    const dx = x - c.x;
    const dy = y - c.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const surfaceX = c.x + (dx / len) * c.r;
    const surfaceY = c.y + (dy / len) * c.r;
    const gap = len - c.r;
    const distSq = gap * gap;
    if (distSq < bestDistSq) {
      bestDistSq = distSq;
      best = {
        x: surfaceX,
        y: surfaceY,
        distSq,
        owner: 'obstacle',
        inside: gap < 0,
        circleX: c.x,
        circleY: c.y,
        circleR: c.r,
      };
    }
  }

  return best;
}

/** The pocket whose disc contains the point, or null. */
export function findPocket(table, x, y) {
  for (const pocket of table.pockets) {
    const dx = x - pocket.x;
    const dy = y - pocket.y;
    if (dx * dx + dy * dy < pocket.r * pocket.r) return pocket;
  }
  return null;
}
