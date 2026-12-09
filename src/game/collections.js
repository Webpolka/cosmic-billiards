/**
 * Table collection registry.
 *
 * The campaign now contains 20 tables: the classic opener (rectangular
 * six-pocket table) followed by the remaining classic tables and the ten
 * voyager tables, renumbered 1..20. Exactly one collection is active.
 */

import { LEVELS as CLASSIC_LEVELS } from './levels.js';
import { VOYAGER_LEVELS } from './levelsVoyager.js';

function renumber(levels, startId) {
  return levels.map((level, index) => ({
    ...level,
    id: startId + index,
    collection: 'campaign',
  }));
}

const CAMPAIGN_LEVELS = [
  ...renumber(CLASSIC_LEVELS, 1),
  ...renumber(VOYAGER_LEVELS, CLASSIC_LEVELS.length + 1),
];

export const COLLECTIONS = [
  {
    id: 'campaign',
    name: 'Кампания',
    subtitle: '20 столов возрастающей сложности',
    levels: CAMPAIGN_LEVELS,
    enabled: true,
  },
  {
    id: 'voyager',
    name: 'Дальний рубеж',
    subtitle: 'Новая коллекция · 10 необычных столов',
    levels: VOYAGER_LEVELS,
    enabled: false,
  },
  {
    id: 'classic',
    name: 'Классическая орбита',
    subtitle: 'Исходная коллекция',
    levels: CLASSIC_LEVELS,
    enabled: false,
  },
];

export function getCollection(id) {
  return COLLECTIONS.find((collection) => collection.id === id) ?? null;
}

/** The collection the player currently sees. */
export function activeCollection() {
  return COLLECTIONS.find((collection) => collection.enabled) ?? COLLECTIONS[0];
}

/** Levels of the active collection, in campaign order. */
export const ACTIVE_LEVELS = activeCollection().levels;

export function getLevel(id) {
  return ACTIVE_LEVELS.find((level) => level.id === id) ?? null;
}

export function levelCount() {
  return ACTIVE_LEVELS.length;
}