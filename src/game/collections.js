/**
 * Table collection registry.
 *
 * The campaign is a list of collections; exactly one is active. The classic
 * ten tables are kept intact and can be re-enabled by flipping `enabled`,
 * without touching the game code: every screen and session reads the active
 * collection from here.
 */

import { LEVELS as CLASSIC_LEVELS } from './levels.js';
import { VOYAGER_LEVELS } from './levelsVoyager.js';

export const COLLECTIONS = [
  {
    id: 'voyager',
    name: 'Дальний рубеж',
    subtitle: 'Новая коллекция · 10 необычных столов',
    levels: VOYAGER_LEVELS,
    enabled: true,
  },
  {
    id: 'classic',
    name: 'Классическая орбита',
    subtitle: 'Исходная коллекция · временно отключена',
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
