/**
 * Polygon utilities. Every table, obstacle and guide shape is expressed as a
 * polyline (array of `{x, y}` points). This module is the single source of
 * truth for containment, signed area, corner rounding and closest-point
 * queries — the drawing code and the physics code both consume its output.
 */

import { normalize, dot, cross, sub } from '../core/vec2.js';

/** Number of segments used for a quarter turn of a rounded corner. */
export const ARC_SEGMENTS_PER_QUARTER = 12;

/** Signed area. Positive means counter-clockwise in screen coordinates. */
export function signedArea(points) {
  let area = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.y - b.x * a.y;
  }
  return area / 2;
}

/** Returns the polygon wound in a predictable direction (positive area). */
export function ensureCounterClockwise(points) {
  return signedArea(points) < 0 ? points.slice().reverse() : points.slice();
}

export function boundsOf(points) {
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
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY };
}

/** Even-odd point in polygon test (works for concave shapes). */
export function pointInPolygon(point, points) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i];
    const b = points[j];
    const intersects =
      a.y > point.y !== b.y > point.y &&
      point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y || 1e-12) + a.x;
    if (intersects) inside = !inside;
  }
  return inside;
}

/** Closest point on segment [a, b] to `p`, plus the parameter t in [0, 1]. */
export function closestPointOnSegment(p, a, b) {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-12) return { x: a.x, y: a.y, t: 0 };
  let t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return { x: a.x + abx * t, y: a.y + aby * t, t };
}

/**
 * Builds the rounded outline of a polygon.
 *
 * Reflex (concave) vertices stay sharp: rounding them would require negative
 * tangent distances and produces self-intersecting fillets, and a sharp inner
 * corner is both physically exact and visually correct for a table.
 *
 * @param {{x:number,y:number}[]} vertices corners of the polygon
 * @param {number} radius fillet radius applied to convex corners
 * @param {number} segmentsPerQuarter tessellation density of each arc
 * @returns {{x:number,y:number}[]} closed polyline (first point not repeated)
 */
export function roundedPolygon(vertices, radius, segmentsPerQuarter = ARC_SEGMENTS_PER_QUARTER) {
  const pts = ensureCounterClockwise(vertices);
  const n = pts.length;
  if (n < 3) throw new Error('roundedPolygon: needs at least 3 vertices');

  const out = [];
  const filletRadius = Math.max(0, radius);

  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const curr = pts[i];
    const next = pts[(i + 1) % n];

    const inDir = normalize(sub(curr, prev));
    const outDir = normalize(sub(next, curr));

    const inLen = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const outLen = Math.hypot(next.x - curr.x, next.y - curr.y);

    // Counter-clockwise winding puts the interior on the left, so a convex
    // corner turns left (positive cross product).
    const turn = cross(inDir, outDir);
    const convex = turn > 1e-6;

    // `dot` gives the *turning* angle between the edge directions; the
    // interior angle of a convex corner is its supplement.
    const cosAngle = Math.max(-1, Math.min(1, dot(inDir, outDir)));
    const turnAngle = Math.acos(cosAngle);
    const interior = Math.PI - turnAngle;
    const half = interior / 2;

    let d = 0;
    if (convex && filletRadius > 0 && Math.abs(Math.tan(half)) > 1e-4) {
      d = filletRadius / Math.tan(half);
      const maxD = Math.min(inLen, outLen) * 0.48;
      if (d > maxD) d = maxD;
    }

    if (d < 1e-4) {
      out.push({ x: curr.x, y: curr.y });
      continue;
    }

    const effectiveRadius = d * Math.tan(half);
    const tangentIn = { x: curr.x - inDir.x * d, y: curr.y - inDir.y * d };
    const tangentOut = { x: curr.x + outDir.x * d, y: curr.y + outDir.y * d };

    // Centre of the fillet sits on the internal bisector.
    const bisector = normalize({ x: -inDir.x + outDir.x, y: -inDir.y + outDir.y });
    const centreDistance = effectiveRadius / Math.sin(half);
    const centre = {
      x: curr.x + bisector.x * centreDistance,
      y: curr.y + bisector.y * centreDistance,
    };

    const startAngle = Math.atan2(tangentIn.y - centre.y, tangentIn.x - centre.x);
    const endAngle = Math.atan2(tangentOut.y - centre.y, tangentOut.x - centre.x);
    let sweep = endAngle - startAngle;
    while (sweep > Math.PI) sweep -= Math.PI * 2;
    while (sweep < -Math.PI) sweep += Math.PI * 2;

    const steps = Math.max(2, Math.ceil((Math.abs(sweep) / (Math.PI / 2)) * segmentsPerQuarter));
    out.push({ x: tangentIn.x, y: tangentIn.y });
    for (let s = 1; s < steps; s++) {
      const angle = startAngle + (sweep * s) / steps;
      out.push({
        x: centre.x + Math.cos(angle) * effectiveRadius,
        y: centre.y + Math.sin(angle) * effectiveRadius,
      });
    }
    out.push({ x: tangentOut.x, y: tangentOut.y });
  }

  return out;
}

/** Expands a polyline into individual segments (closed polylines wrap around). */
export function polylineSegments(points, closed) {
  const segments = [];
  const limit = closed ? points.length : points.length - 1;
  for (let i = 0; i < limit; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    segments.push({
      ax: a.x,
      ay: a.y,
      bx: b.x,
      by: b.y,
      minX: Math.min(a.x, b.x),
      maxX: Math.max(a.x, b.x),
      minY: Math.min(a.y, b.y),
      maxY: Math.max(a.y, b.y),
    });
  }
  return segments;
}
