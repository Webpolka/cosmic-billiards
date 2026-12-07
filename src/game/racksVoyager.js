/**
 * Starting layouts for the ten tables of the "Дальний рубеж" collection.
 *
 * One hand-authored configuration per level, kept separate from the table
 * geometry so a layout can be tuned without touching a silhouette, pocket or
 * obstacle. Every entry is an object ball in world units; number 1–10 maps to
 * the standard ball colours.
 *
 * Layout intent (all coordinates validated by tests/voyager.test.js):
 *   1. Star Terminal — two concentric pentagons in the star's open core.
 *   2. Serpent Belt — a trail through all three serpentine corridors.
 *   3. Zeta Gate — three halls, three small constellations.
 *   4. Labyrinth Bay — a slalom in the top hall, two chains down the legs.
 *   5. Comet Crown — an arc around the right rim plus two pockets of debris.
 *   6. Hourglass Gate — mirrored diamonds in the two bowls, a pair in the waist.
 *   7. Crossroads — sentries in every arm and a pair around the crossing.
 *   8. Twin Moons — a triad in the left moon, a cluster in the right one.
 *   9. Crescent Run — two staggered lanes following the curved corridor.
 *  10. Dockyard — four depots around the central gravity well.
 */

export const VOYAGER_RACKS = {
  1: [
    { number: 1, x: 500, y: 245 },
    { number: 2, x: 580.8, y: 303.7 },
    { number: 3, x: 550, y: 398.8 },
    { number: 4, x: 450, y: 398.8 },
    { number: 5, x: 419.2, y: 303.7 },
    { number: 6, x: 582.3, y: 216.7 },
    { number: 7, x: 633.2, y: 373.3 },
    { number: 8, x: 500, y: 470 },
    { number: 9, x: 366.9, y: 373.3 },
    { number: 10, x: 417.7, y: 216.7 },
  ],

  2: [
    { number: 1, x: 330, y: 90 },
    { number: 2, x: 460, y: 115 },
    { number: 3, x: 640, y: 90 },
    { number: 4, x: 320, y: 285 },
    { number: 5, x: 650, y: 285 },
    { number: 6, x: 800, y: 280 },
    { number: 7, x: 260, y: 470 },
    { number: 8, x: 390, y: 450 },
    { number: 9, x: 520, y: 485 },
    { number: 10, x: 700, y: 465 },
  ],

  3: [
    { number: 1, x: 350, y: 100 },
    { number: 2, x: 520, y: 95 },
    { number: 3, x: 690, y: 110 },
    { number: 4, x: 810, y: 140 },
    { number: 5, x: 300, y: 320 },
    { number: 6, x: 500, y: 300 },
    { number: 7, x: 700, y: 350 },
    { number: 8, x: 250, y: 540 },
    { number: 9, x: 430, y: 560 },
    { number: 10, x: 620, y: 530 },
  ],

  4: [
    { number: 1, x: 180, y: 90 },
    { number: 2, x: 330, y: 100 },
    { number: 3, x: 490, y: 230 },
    { number: 4, x: 700, y: 95 },
    { number: 5, x: 150, y: 310 },
    { number: 6, x: 150, y: 380 },
    { number: 7, x: 150, y: 448 },
    { number: 8, x: 850, y: 320 },
    { number: 9, x: 850, y: 390 },
    { number: 10, x: 850, y: 460 },
  ],

  5: [
    { number: 1, x: 800, y: 180 },
    { number: 2, x: 870, y: 250 },
    { number: 3, x: 880, y: 330 },
    { number: 4, x: 850, y: 410 },
    { number: 5, x: 780, y: 465 },
    { number: 6, x: 380, y: 130 },
    { number: 7, x: 480, y: 175 },
    { number: 8, x: 600, y: 140 },
    { number: 9, x: 420, y: 520 },
    { number: 10, x: 540, y: 500 },
  ],

  6: [
    { number: 1, x: 180, y: 210 },
    { number: 2, x: 330, y: 180 },
    { number: 3, x: 180, y: 430 },
    { number: 4, x: 330, y: 460 },
    { number: 5, x: 460, y: 320 },
    { number: 6, x: 540, y: 320 },
    { number: 7, x: 670, y: 180 },
    { number: 8, x: 820, y: 210 },
    { number: 9, x: 670, y: 460 },
    { number: 10, x: 820, y: 430 },
  ],

  7: [
    { number: 1, x: 450, y: 120 },
    { number: 2, x: 560, y: 190 },
    { number: 3, x: 450, y: 520 },
    { number: 4, x: 560, y: 460 },
    { number: 5, x: 140, y: 300 },
    { number: 6, x: 250, y: 365 },
    { number: 7, x: 860, y: 380 },
    { number: 8, x: 755, y: 315 },
    { number: 9, x: 420, y: 290 },
    { number: 10, x: 580, y: 390 },
  ],

  8: [
    { number: 1, x: 180, y: 240 },
    { number: 2, x: 180, y: 400 },
    { number: 3, x: 300, y: 200 },
    { number: 4, x: 480, y: 320 },
    { number: 5, x: 520, y: 320 },
    { number: 6, x: 650, y: 320 },
    { number: 7, x: 720, y: 245 },
    { number: 8, x: 760, y: 320 },
    { number: 9, x: 720, y: 400 },
    { number: 10, x: 650, y: 265 },
  ],

  9: [
    { number: 1, x: 537, y: 125.7 },
    { number: 2, x: 657.9, y: 182.1 },
    { number: 3, x: 714.3, y: 303 },
    { number: 4, x: 679.7, y: 431.8 },
    { number: 5, x: 570.5, y: 508.4 },
    { number: 6, x: 542.2, y: 66 },
    { number: 7, x: 700.3, y: 139.7 },
    { number: 8, x: 774, y: 297.8 },
    { number: 9, x: 728.9, y: 466.3 },
    { number: 10, x: 586, y: 566.3 },
  ],

  10: [
    { number: 1, x: 300, y: 180 },
    { number: 2, x: 380, y: 140 },
    { number: 3, x: 350, y: 250 },
    { number: 4, x: 700, y: 160 },
    { number: 5, x: 770, y: 220 },
    { number: 6, x: 650, y: 500 },
    { number: 7, x: 720, y: 450 },
    { number: 8, x: 600, y: 410 },
    { number: 9, x: 320, y: 470 },
    { number: 10, x: 390, y: 510 },
  ],
};

/** Fresh copy so a session can never modify the authored layout. */
export function rackFor(levelId) {
  const rack = VOYAGER_RACKS[levelId];
  return rack ? rack.map((ball) => ({ ...ball })) : [];
}
