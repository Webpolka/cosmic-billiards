/**
 * Minimal 2D vector helpers used by the geometry and physics layers.
 * Vectors are plain `{ x, y }` objects so hot loops stay allocation-light.
 */

export function sub(a, b) {
  return { x: a.x - b.x, y: a.y - b.y };
}

export function dot(a, b) {
  return a.x * b.x + a.y * b.y;
}

export function cross(a, b) {
  return a.x * b.y - a.y * b.x;
}

/** Returns a unit vector; zero vectors stay zero. */
export function normalize(v) {
  const len = Math.hypot(v.x, v.y);
  if (len < 1e-9) return { x: 0, y: 0 };
  return { x: v.x / len, y: v.y / len };
}

/** Reflects a direction about a surface with unit normal `n`. */
export function reflect(d, n) {
  const k = 2 * dot(d, n);
  return { x: d.x - k * n.x, y: d.y - k * n.y };
}
