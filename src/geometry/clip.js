/**
 * Analytic clipping of a polyline against circular pocket holes.
 *
 * The rail of a table is a single closed polyline. Pockets are discs; wherever
 * the rail passes through a disc it is removed, which is exactly how a real
 * cushion is cut at a pocket. The remaining pieces are the physical walls, so
 * a ball can never bounce off an invisible lip inside an open pocket.
 */

const T_EPS = 1e-7;

/** Parameters in (0,1) where segment [a,b] crosses the circle boundary. */
function segmentCircleBreaks(a, b, circle) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - circle.x;
  const fy = a.y - circle.y;
  const qa = dx * dx + dy * dy;
  if (qa < 1e-12) return [];
  const qb = 2 * (fx * dx + fy * dy);
  const qc = fx * fx + fy * fy - circle.r * circle.r;
  const disc = qb * qb - 4 * qa * qc;
  if (disc <= 0) return [];
  const root = Math.sqrt(disc);
  const breaks = [];
  const t1 = (-qb - root) / (2 * qa);
  const t2 = (-qb + root) / (2 * qa);
  if (t1 > T_EPS && t1 < 1 - T_EPS) breaks.push(t1);
  if (t2 > T_EPS && t2 < 1 - T_EPS) breaks.push(t2);
  return breaks;
}

function insideAnyCircle(point, circles) {
  for (const c of circles) {
    const dx = point.x - c.x;
    const dy = point.y - c.y;
    if (dx * dx + dy * dy < c.r * c.r) return true;
  }
  return false;
}

function samePoint(a, b, eps = 1e-6) {
  return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps;
}

/**
 * Removes every part of `points` that lies inside any pocket disc.
 *
 * @param {{x:number,y:number}[]} points polyline (closed = loop)
 * @param {{x:number,y:number,r:number}[]} circles pocket discs
 * @param {boolean} closed
 * @returns {{x:number,y:number}[][]} open polylines
 */
export function clipPolylineByCircles(points, circles, closed) {
  if (!circles.length) {
    return closed ? [points.concat([points[0]])] : [points.slice()];
  }

  const segmentCount = closed ? points.length : points.length - 1;
  const pieces = [];

  for (let i = 0; i < segmentCount; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const breaks = [0];
    for (const circle of circles) {
      for (const t of segmentCircleBreaks(a, b, circle)) breaks.push(t);
    }
    breaks.push(1);
    breaks.sort((p, q) => p - q);

    for (let k = 0; k < breaks.length - 1; k++) {
      const t0 = breaks[k];
      const t1 = breaks[k + 1];
      if (t1 - t0 < 1e-9) continue;
      const mid = {
        x: a.x + (b.x - a.x) * ((t0 + t1) / 2),
        y: a.y + (b.y - a.y) * ((t0 + t1) / 2),
      };
      if (insideAnyCircle(mid, circles)) continue;
      pieces.push({
        a: { x: a.x + (b.x - a.x) * t0, y: a.y + (b.y - a.y) * t0 },
        b: { x: a.x + (b.x - a.x) * t1, y: a.y + (b.y - a.y) * t1 },
      });
    }
  }

  const runs = [];
  for (const piece of pieces) {
    const last = runs[runs.length - 1];
    if (last && samePoint(last[last.length - 1], piece.a)) {
      last.push(piece.b);
    } else {
      runs.push([piece.a, piece.b]);
    }
  }

  // A closed loop whose first and last pieces touch must be welded together.
  if (closed && runs.length > 1) {
    const first = runs[0];
    const last = runs[runs.length - 1];
    if (samePoint(last[last.length - 1], first[0])) {
      runs[0] = last.concat(first.slice(1));
      runs.pop();
    }
  }

  return runs;
}
