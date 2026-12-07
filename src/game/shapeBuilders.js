/**
 * Outline generators for the second table collection.
 *
 * Every builder returns a simple polygon (a plain point list). `buildTable`
 * then rounds it, cuts the pockets out of it and turns it into physical
 * cushions — so a generated outline is a *real* table, not a drawing.
 */

import { TAU } from '../core/math.js';

/**
 * Sampled circular arc, both endpoints included.
 * @returns {{x:number,y:number}[]}
 */
export function arcPoints(cx, cy, radius, startAngle, sweep, steps) {
  const points = [];
  const count = Math.max(1, Math.round(steps));
  for (let i = 0; i <= count; i++) {
    const angle = startAngle + (sweep * i) / count;
    points.push({ x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius });
  }
  return points;
}

/**
 * Star with flattened points: each tip ends in a short straight landing that
 * is wide enough to hold a pocket, while the valleys stay sharp.
 *
 * @param {number} tips number of points
 * @param {number} tipHalfAngle half width of the flat tip, radians
 */
export function starOutline(cx, cy, outerRadius, innerRadius, tips, tipHalfAngle, rotation = 0) {
  const points = [];
  const tipStep = TAU / tips;
  for (let i = 0; i < tips; i++) {
    const angle = rotation + i * tipStep;
    points.push({
      x: cx + Math.cos(angle - tipHalfAngle) * outerRadius,
      y: cy + Math.sin(angle - tipHalfAngle) * outerRadius,
    });
    points.push({
      x: cx + Math.cos(angle + tipHalfAngle) * outerRadius,
      y: cy + Math.sin(angle + tipHalfAngle) * outerRadius,
    });
    const valley = angle + tipStep / 2;
    points.push({
      x: cx + Math.cos(valley) * innerRadius,
      y: cy + Math.sin(valley) * innerRadius,
    });
  }
  return points;
}

/** Re-orders a sampled arc so it starts right after its largest angular gap. */
function startAfterGap(points, cx, cy) {
  if (points.length < 3) return points;
  const angles = points.map((p) => Math.atan2(p.y - cy, p.x - cx));
  let gap = -1;
  let index = 0;
  for (let i = 0; i < angles.length; i++) {
    const next = (i + 1) % angles.length;
    let delta = angles[next] - angles[i];
    if (delta <= 0) delta += TAU;
    if (delta > gap) {
      gap = delta;
      index = next;
    }
  }
  return points.slice(index).concat(points.slice(0, index));
}

/**
 * Union of two overlapping circles: a two-lobed table joined by a waist.
 * Works for any pair of circles whose rims cross.
 */
export function peanutOutline(cx1, cy1, r1, cx2, cy2, r2, samples = 40) {
  const step = TAU / samples;
  const outerPart = (cx, cy, radius, otherX, otherY, otherR) => {
    const kept = [];
    for (let i = 0; i < samples; i++) {
      const angle = i * step;
      const x = cx + Math.cos(angle) * radius;
      const y = cy + Math.sin(angle) * radius;
      if (Math.hypot(x - otherX, y - otherY) > otherR + 0.4) kept.push({ x, y });
    }
    return startAfterGap(kept, cx, cy);
  };

  const first = outerPart(cx1, cy1, r1, cx2, cy2, r2);
  const second = outerPart(cx2, cy2, r2, cx1, cy1, r1);
  if (first.length < 3 || second.length < 3) {
    throw new Error('peanutOutline: circles must overlap without containing each other');
  }
  return first.concat(second);
}

/**
 * Rectangle with semicircular bays bulging out of chosen walls.
 *
 * @param {{minX:number,minY:number,maxX:number,maxY:number}} box
 * @param {{wall:'top'|'right'|'bottom'|'left', centre:number, radius:number, steps?:number}[]} bays
 *   `centre` is the coordinate along the wall (x for top/bottom, y for sides).
 */
export function bayOutline(box, bays = []) {
  const { minX, minY, maxX, maxY } = box;
  const byWall = { top: [], right: [], bottom: [], left: [] };
  for (const bay of bays) byWall[bay.wall].push(bay);
  for (const wall of Object.keys(byWall)) byWall[wall].sort((a, b) => a.centre - b.centre);

  const points = [];
  const push = (x, y) => points.push({ x, y });

  // Top wall: left to right, bulging upwards (negative y).
  push(minX, minY);
  for (const bay of byWall.top) {
    const steps = bay.steps ?? 28;
    push(bay.centre - bay.radius, minY);
    for (let i = 1; i < steps; i++) {
      const angle = Math.PI + (Math.PI * i) / steps;
      push(bay.centre + Math.cos(angle) * bay.radius, minY + Math.sin(angle) * bay.radius);
    }
    push(bay.centre + bay.radius, minY);
  }
  push(maxX, minY);

  // Right wall: top to bottom, bulging right.
  {
    for (const bay of byWall.right) {
      const steps = bay.steps ?? 28;
      push(maxX, bay.centre - bay.radius);
      for (let i = 1; i < steps; i++) {
        const angle = -Math.PI / 2 + (Math.PI * i) / steps;
        push(maxX + Math.cos(angle) * bay.radius, bay.centre + Math.sin(angle) * bay.radius);
      }
      push(maxX, bay.centre + bay.radius);
    }
  }
  push(maxX, maxY);

  // Bottom wall: right to left, bulging down.
  {
    const list = byWall.bottom.slice().sort((a, b) => b.centre - a.centre);
    for (const bay of list) {
      const steps = bay.steps ?? 28;
      push(bay.centre + bay.radius, maxY);
      for (let i = 1; i < steps; i++) {
        const angle = (Math.PI * i) / steps;
        push(bay.centre + Math.cos(angle) * bay.radius, maxY + Math.sin(angle) * bay.radius);
      }
      push(bay.centre - bay.radius, maxY);
    }
  }
  push(minX, maxY);

  // Left wall: bottom to top, bulging left.
  {
    const list = byWall.left.slice().sort((a, b) => b.centre - a.centre);
    for (const bay of list) {
      const steps = bay.steps ?? 28;
      push(minX, bay.centre + bay.radius);
      for (let i = 1; i < steps; i++) {
        const angle = Math.PI / 2 + (Math.PI * i) / steps;
        push(minX + Math.cos(angle) * bay.radius, bay.centre + Math.sin(angle) * bay.radius);
      }
      push(minX, bay.centre - bay.radius);
    }
  }

  return points;
}
