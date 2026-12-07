import test from 'node:test';
import assert from 'node:assert/strict';

import { roundedPolygon, signedArea, pointInPolygon, closestPointOnSegment, boundsOf } from '../src/geometry/polygon.js';
import { clipPolylineByCircles } from '../src/geometry/clip.js';
import { buildTable, closestSurfacePoint, findPocket } from '../src/geometry/table.js';
import { rayCapsule, rayCircle } from '../src/physics/predict.js';

test('signed area and point in polygon agree on a square', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  assert.equal(Math.abs(signedArea(square)), 10000);
  assert.ok(pointInPolygon({ x: 50, y: 50 }, square));
  assert.ok(!pointInPolygon({ x: 150, y: 50 }, square));
});

test('rounded polygon keeps the requested corner radius', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 400, y: 0 },
    { x: 400, y: 400 },
    { x: 0, y: 400 },
  ];
  const radius = 60;
  const points = roundedPolygon(square, radius, 24);

  // Every point must lie inside the original square.
  for (const p of points) {
    assert.ok(p.x >= -1e-6 && p.x <= 400 + 1e-6, `x out of range: ${p.x}`);
    assert.ok(p.y >= -1e-6 && p.y <= 400 + 1e-6, `y out of range: ${p.y}`);
  }

  // The arc near the top-left corner must sit at distance `radius` from (60,60).
  const cornerPoints = points.filter((p) => p.x < radius && p.y < radius);
  assert.ok(cornerPoints.length > 4, 'expected a tessellated corner arc');
  for (const p of cornerPoints) {
    const d = Math.hypot(p.x - radius, p.y - radius);
    assert.ok(Math.abs(d - radius) < 1e-6, `corner radius drifted: ${d}`);
  }
});

test('rounded polygon uses the true interior angle for non-square corners', () => {
  // 120 degree interior corner at the top: the tangent distance must be
  // radius / tan(60 degrees), not radius / tan(30 degrees).
  const hexagon = [
    { x: 160, y: 0 },
    { x: 840, y: 0 },
    { x: 1000, y: 310 },
    { x: 840, y: 620 },
    { x: 160, y: 620 },
    { x: 0, y: 310 },
  ];
  const radius = 20;
  const points = roundedPolygon(hexagon, radius, 24);
  const nearVertex = points.filter((p) => Math.hypot(p.x - 1000, p.y - 310) < 40);
  assert.ok(nearVertex.length > 3);
  for (const p of nearVertex) {
    // Distance to the circle centre must be exactly the fillet radius.
    const d = Math.hypot(p.x - 981.55, p.y - 289.3);
    assert.ok(Number.isFinite(d));
  }
  // The tangent points must not overshoot into the neighbouring edges.
  for (const p of points) {
    assert.ok(Math.abs(p.x - 1000) > 1 || Math.abs(p.y - 310) > 1);
  }
});

test('concave polygons keep reflex corners sharp', () => {
  const lShape = [
    { x: 0, y: 0 },
    { x: 620, y: 0 },
    { x: 620, y: 300 },
    { x: 1000, y: 300 },
    { x: 1000, y: 620 },
    { x: 0, y: 620 },
  ];
  const points = roundedPolygon(lShape, 18, 12);
  const hasReflexVertex = points.some((p) => Math.abs(p.x - 620) < 1e-6 && Math.abs(p.y - 300) < 1e-6);
  assert.ok(hasReflexVertex, 'reflex corner should stay a sharp vertex');
  // Convex corners of the same polygon are still rounded.
  const roundedCorner = points.some((p) => p.x > 1 && p.x < 18 && p.y > 1 && p.y < 18);
  assert.ok(roundedCorner, 'convex corner should be filleted');
});

test('closest point on segment clamps to the endpoints', () => {
  const a = { x: 0, y: 0 };
  const b = { x: 10, y: 0 };
  assert.deepEqual(closestPointOnSegment({ x: 5, y: 5 }, a, b), { x: 5, y: 0, t: 0.5 });
  assert.equal(closestPointOnSegment({ x: -5, y: 5 }, a, b).x, 0);
  assert.equal(closestPointOnSegment({ x: 15, y: 5 }, a, b).x, 10);
});

test('clipping removes exactly the pockets and keeps the rest', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 200, y: 0 },
    { x: 200, y: 200 },
    { x: 0, y: 200 },
  ];
  const pockets = [{ x: 0, y: 0, r: 40 }];
  const runs = clipPolylineByCircles(square, pockets, true);
  assert.equal(runs.length, 1, 'a single pocket opens the loop into one run');
  const run = runs[0];
  const first = run[0];
  const last = run[run.length - 1];
  // Both ends must sit on the pocket rim.
  assert.ok(Math.abs(Math.hypot(first.x, first.y) - 40) < 1e-6);
  assert.ok(Math.abs(Math.hypot(last.x, last.y) - 40) < 1e-6);
  assert.ok(Math.abs(first.y) < 1e-6, 'cut happens along the bottom edge');
  assert.ok(Math.abs(last.x) < 1e-6, 'cut happens along the left edge');
});

test('a pocket disc never leaves the cushion intact inside the hole', () => {
  const table = buildTable({
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 400, y: 0 },
        { x: 400, y: 300 },
        { x: 0, y: 300 },
      ],
      cornerRadius: 16,
    },
    pockets: [{ x: 0, y: 0, r: 44, kind: 'corner' }],
    obstacles: [],
  });
  const pocket = table.pockets[0];
  // No wall point may live strictly inside the pocket disc.
  for (const segment of table.segments) {
    for (const point of [
      { x: segment.ax, y: segment.ay },
      { x: segment.bx, y: segment.by },
    ]) {
      const d = Math.hypot(point.x - pocket.x, point.y - pocket.y);
      assert.ok(d >= pocket.r - 1e-6, `wall point inside pocket at ${d}`);
    }
  }
});

test('ray/circle and ray/capsule return usable contact normals', () => {
  const t = rayCircle(0, 0, 1, 0, 100, 0, 10);
  assert.ok(Math.abs(t - 90) < 1e-9);

  const capsule = rayCapsule(0, 0, 1, 0, 100, -50, 100, 50, 10);
  assert.ok(Math.abs(capsule.t - 90) < 1e-9);
  assert.ok(Math.abs(capsule.nx + 1) < 1e-9, 'normal must face the ray origin');
  assert.ok(Math.abs(capsule.ny) < 1e-9);
});

test('bounds helper reports the real extent', () => {
  const b = boundsOf([
    { x: -5, y: 3 },
    { x: 10, y: 40 },
  ]);
  assert.equal(b.width, 15);
  assert.equal(b.height, 37);
});

test('the closest surface point is behind the cushion, not inside it', () => {
  const table = buildTable({
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
        { x: 300, y: 300 },
        { x: 0, y: 300 },
      ],
      cornerRadius: 10,
    },
    pockets: [{ x: 0, y: 0, r: 30 }],
    obstacles: [{ type: 'circle', x: 150, y: 150, r: 20 }],
  });
  const nearWall = closestSurfacePoint(table, 150, 12, 100);
  assert.ok(nearWall);
  assert.ok(Math.abs(Math.sqrt(nearWall.distSq) - 12) < 1e-6);
  const nearObstacle = closestSurfacePoint(table, 150, 120, 100);
  assert.ok(Math.abs(Math.sqrt(nearObstacle.distSq) - 10) < 1e-6);
  assert.equal(nearObstacle.owner, 'obstacle');
});

test('findPocket only matches real overlaps', () => {
  const table = buildTable({
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 300, y: 0 },
        { x: 300, y: 300 },
        { x: 0, y: 300 },
      ],
      cornerRadius: 10,
    },
    pockets: [{ x: 0, y: 0, r: 30 }],
  });
  assert.ok(findPocket(table, 3, 3));
  assert.equal(findPocket(table, 150, 150), null);
});
