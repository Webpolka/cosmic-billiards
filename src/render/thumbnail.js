/** Miniature table previews for the level-select grid. */

import { buildTable } from '../geometry/table.js';
import { drawTable, TABLE_MARGIN } from './tableRenderer.js';

const cache = new Map();

/**
 * Renders (or reuses) a level thumbnail onto the provided canvas.
 * @param {HTMLCanvasElement} canvas
 * @param {object} level
 */
export function renderThumbnail(canvas, level) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const cssWidth = canvas.clientWidth || 220;
  const cssHeight = canvas.clientHeight || 120;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(cssWidth * dpr);
  canvas.height = Math.round(cssHeight * dpr);

  // Two collections share level ids, so the cache key includes the collection.
  const cacheKey = `${level.collection ?? 'classic'}:${level.id}`;
  let table = cache.get(cacheKey);
  if (!table) {
    table = buildTable(level);
    cache.set(cacheKey, table);
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const margin = TABLE_MARGIN * 0.55;
  const scale = Math.min(
    cssWidth / (table.bounds.width + margin * 2),
    cssHeight / (table.bounds.height + margin * 2),
  );
  const offsetX = (cssWidth - table.bounds.width * scale) / 2;
  const offsetY = (cssHeight - table.bounds.height * scale) / 2;

  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (offsetX - table.bounds.minX * scale),
    dpr * (offsetY - table.bounds.minY * scale),
  );

  drawTable(ctx, table, level.theme ?? {});

  // Balls as simple dots so the rack shape is recognisable.
  for (const ball of level.balls) {
    ctx.beginPath();
    ctx.arc(ball.x, ball.y, 12, 0, Math.PI * 2);
    ctx.fillStyle = '#e8f3ff';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(level.cue.x, level.cue.y, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
