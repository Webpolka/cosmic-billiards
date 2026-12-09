/**
 * Second table collection — ten tables whose *outlines* are all different.
 *
 * Each level declares only its silhouette (generated or hand-authored), its
 * pocket positions and its ball layout. `buildTable` turns that into the same
 * kind of physical cushions, jaws and capture discs as the classic tables, so
 * nothing here is decoration: the felt you see is the felt physics uses.
 *
 * Pocket scale: the mouth is 1.5–1.8 ball diameters wide (radius 19–20 world
 * units against a 24-unit ball), i.e. roughly half the old 27–32 radius.
 */

import { TAU } from '../core/math.js';
import { rackFor } from './racksVoyager.js';
import { arcPoints, bayOutline, peanutOutline, starOutline } from './shapeBuilders.js';

/** Mouth radius of a corner-style pocket (2 × 20 = 40 units = 1.67 ball diameters). */
const CORNER_R = 20;
/** Mouth radius of a side pocket (2 × 19 = 38 units = 1.58 ball diameters). */
const SIDE_R = 19;

const corner = (x, y, r = CORNER_R) => ({ x, y, r, kind: 'corner' });
const side = (x, y, r = SIDE_R) => ({ x, y, r, kind: 'side' });

// --- 1. Star Terminal ------------------------------------------------------

const STAR_CENTRE = { x: 500, y: 330 };
const STAR_OUTER = 335;
const STAR_INNER = 178;
const STAR_TIPS = 6;
const STAR_TIP_HALF = (7.5 * Math.PI) / 180;
const STAR_POCKETS = [];
for (let i = 0; i < STAR_TIPS; i++) {
  const angle = -Math.PI / 2 + (i * TAU) / STAR_TIPS;
  // The pocket sits on the flat landing of the point, not on its apex.
  const distance = STAR_OUTER * Math.cos(STAR_TIP_HALF);
  STAR_POCKETS.push(
    corner(STAR_CENTRE.x + Math.cos(angle) * distance, STAR_CENTRE.y + Math.sin(angle) * distance),
  );
}

// --- 9. Crescent Run -------------------------------------------------------

const C_CENTRE = { x: 520, y: 320 };
const C_OUTER = 300;
const C_INNER = 150;
const C_GAP_START = (210 * Math.PI) / 180;
const C_GAP_SWEEP = (300 * Math.PI) / 180;
const C_OUTLINE = [
  ...arcPoints(C_CENTRE.x, C_CENTRE.y, C_OUTER, C_GAP_START, C_GAP_SWEEP, 46),
  ...arcPoints(C_CENTRE.x, C_CENTRE.y, C_INNER, C_GAP_START + C_GAP_SWEEP, -C_GAP_SWEEP, 26),
];
const cPoint = (angleDegrees, radius) => {
  const angle = (angleDegrees * Math.PI) / 180;
  return {
    x: C_CENTRE.x + Math.cos(angle) * radius,
    y: C_CENTRE.y + Math.sin(angle) * radius,
  };
};
const cPocket = (angleDegrees, radius, kind = 'side') => {
  const point = cPoint(angleDegrees, radius);
  return kind === 'corner' ? corner(point.x, point.y) : side(point.x, point.y);
};

// --- 10. Dockyard ----------------------------------------------------------

const DOCK_BOX = { minX: 80, minY: 60, maxX: 920, maxY: 580 };
const DOCK_BAY_RADIUS = 105;
const DOCK_BAYS = [
  { wall: 'top', centre: 500, radius: DOCK_BAY_RADIUS, steps: 14 },
  { wall: 'right', centre: 320, radius: DOCK_BAY_RADIUS, steps: 14 },
  { wall: 'bottom', centre: 500, radius: DOCK_BAY_RADIUS, steps: 14 },
  { wall: 'left', centre: 320, radius: DOCK_BAY_RADIUS, steps: 14 },
];

export const VOYAGER_LEVELS = [
  {
    id: 1,
    name: 'Star Terminal',
    subtitle: 'Шестиконечная звезда с лузами на каждом луче',
    subtitleEn: 'A six-pointed star with a pocket on every ray',
    time: 178,
    starThresholds: [96, 44],
    theme: { felt: '#0b3a52', rail: '#12303f', accent: '#5fd9ff' },
    shape: {
      vertices: starOutline(STAR_CENTRE.x, STAR_CENTRE.y, STAR_OUTER, STAR_INNER, STAR_TIPS, STAR_TIP_HALF, -Math.PI / 2),
      cornerRadius: 14,
      arcSegments: 5,
    },
    pockets: STAR_POCKETS,
    cue: { x: 500, y: 330 },
    balls: rackFor(1),
    obstacles: [],
  },

  {
    id: 2,
    name: 'Serpent Belt',
    subtitle: 'Змеевидный серпантин из трёх коридоров',
    subtitleEn: 'A winding serpentine of three corridors',
    time: 182,
    starThresholds: [98, 46],
    theme: { felt: '#123f34', rail: '#10332b', accent: '#5de3a4' },
    shape: {
      vertices: [
        { x: 90, y: 30 },
        { x: 910, y: 30 },
        { x: 910, y: 360 },
        { x: 230, y: 360 },
        { x: 230, y: 410 },
        { x: 910, y: 410 },
        { x: 910, y: 550 },
        { x: 90, y: 550 },
        { x: 90, y: 220 },
        { x: 770, y: 220 },
        { x: 770, y: 170 },
        { x: 90, y: 170 },
      ],
      cornerRadius: 14,
      arcSegments: 8,
    },
    pockets: [
      side(90, 100),
      side(910, 100),
      side(910, 300),
      side(910, 480),
      side(500, 30),
      side(500, 550),
      side(90, 480),
    ],
    cue: { x: 150, y: 480 },
    balls: rackFor(2),
    obstacles: [],
  },

  {
    id: 3,
    name: 'Zeta Gate',
    subtitle: 'Z-образный переход между тремя залами',
    subtitleEn: 'A Z-shaped passage between three halls',
    time: 186,
    starThresholds: [100, 47],
    theme: { felt: '#3a1f3f', rail: '#2d1832', accent: '#f08bff' },
    shape: {
      vertices: [
        { x: 120, y: 40 },
        { x: 880, y: 40 },
        { x: 880, y: 260 },
        { x: 1000, y: 260 },
        { x: 1000, y: 420 },
        { x: 400, y: 420 },
        { x: 400, y: 480 },
        { x: 760, y: 480 },
        { x: 760, y: 640 },
        { x: 60, y: 640 },
        { x: 60, y: 480 },
        { x: 240, y: 480 },
        { x: 240, y: 260 },
        { x: 720, y: 260 },
        { x: 720, y: 200 },
        { x: 120, y: 200 },
      ],
      cornerRadius: 16,
      arcSegments: 6,
    },
    pockets: [
      side(120, 120),
      side(880, 120),
      side(940, 260),
      side(1000, 340),
      side(760, 560),
      side(60, 560),
      side(500, 640),
    ],
    cue: { x: 250, y: 120 },
    balls: rackFor(3),
    obstacles: [],
  },

  {
    id: 4,
    name: 'Labyrinth Bay',
    subtitle: 'П-образный зал с двумя внутренними перегородками',
    subtitleEn: 'A U-shaped hall with two inner partitions',
    time: 168,
    starThresholds: [90, 42],
    theme: { felt: '#123149', rail: '#0e283c', accent: '#63b9ff' },
    shape: {
      vertices: [
        { x: 60, y: 40 },
        { x: 940, y: 40 },
        { x: 940, y: 600 },
        { x: 760, y: 600 },
        { x: 760, y: 260 },
        { x: 240, y: 260 },
        { x: 240, y: 600 },
        { x: 60, y: 600 },
      ],
      cornerRadius: 18,
    },
    pockets: [
      side(60, 120),
      side(940, 120),
      side(500, 40),
      side(60, 400),
      side(940, 400),
      side(150, 600),
      side(850, 600),
    ],
    cue: { x: 150, y: 480 },
    balls: rackFor(4),
    obstacles: [
      { type: 'rect', x: 380, y: 40, w: 62, h: 150, radius: 14 },
      { type: 'rect', x: 560, y: 112, w: 62, h: 148, radius: 14 },
    ],
  },

  {
    id: 5,
    name: 'Comet Crown',
    subtitle: 'Асимметричное поле с неровными берегами',
    subtitleEn: 'An asymmetric field with ragged shores',
    time: 184,
    starThresholds: [99, 46],
    theme: { felt: '#402314', rail: '#331c10', accent: '#ffb066' },
    shape: {
      vertices: [
        { x: 90, y: 120 },
        { x: 300, y: 50 },
        { x: 520, y: 115 },
        { x: 740, y: 45 },
        { x: 950, y: 125 },
        { x: 985, y: 320 },
        { x: 880, y: 435 },
        { x: 955, y: 585 },
        { x: 700, y: 625 },
        { x: 470, y: 570 },
        { x: 250, y: 620 },
        { x: 70, y: 530 },
        { x: 35, y: 320 },
      ],
      cornerRadius: 22,
    },
    pockets: [
      side(195, 85),
      side(630, 80),
      side(967, 222),
      side(932, 377),
      side(160, 575),
      side(52, 425),
    ],
    cue: { x: 250, y: 330 },
    balls: rackFor(5),
    obstacles: [
      { type: 'circle', x: 450, y: 300, r: 58 },
      { type: 'circle', x: 300, y: 470, r: 40 },
    ],
  },

  {
    id: 6,
    name: 'Hourglass Gate',
    subtitle: 'Две широкие чаши и узкое горло между ними',
    subtitleEn: 'Two wide bowls joined by a narrow throat',
    time: 176,
    starThresholds: [95, 44],
    theme: { felt: '#2b2a52', rail: '#22213f', accent: '#9d9dff' },
    shape: {
      vertices: [
        { x: 80, y: 40 },
        { x: 400, y: 40 },
        { x: 500, y: 250 },
        { x: 600, y: 40 },
        { x: 920, y: 40 },
        { x: 920, y: 600 },
        { x: 600, y: 600 },
        { x: 500, y: 390 },
        { x: 400, y: 600 },
        { x: 80, y: 600 },
      ],
      cornerRadius: 20,
    },
    pockets: [
      side(240, 40),
      side(760, 40),
      side(80, 320),
      side(920, 320),
      side(240, 600),
      side(760, 600),
    ],
    cue: { x: 250, y: 320 },
    balls: rackFor(6),
    obstacles: [],
  },

  {
    id: 7,
    name: 'Crossroads',
    subtitle: 'Крест с четырьмя рукавами и лузами на торцах',
    subtitleEn: 'A cross with four arms and pockets at their ends',
    time: 190,
    starThresholds: [102, 48],
    theme: { felt: '#3b1230', rail: '#2e0e26', accent: '#ff7ab8' },
    shape: {
      vertices: [
        { x: 360, y: 40 },
        { x: 640, y: 40 },
        { x: 640, y: 250 },
        { x: 940, y: 250 },
        { x: 940, y: 430 },
        { x: 640, y: 430 },
        { x: 640, y: 600 },
        { x: 360, y: 600 },
        { x: 360, y: 430 },
        { x: 60, y: 430 },
        { x: 60, y: 250 },
        { x: 360, y: 250 },
      ],
      cornerRadius: 26,
    },
    pockets: [
      side(500, 40),
      side(500, 600),
      side(60, 340),
      side(940, 340),
      side(790, 250),
      side(210, 430),
    ],
    cue: { x: 500, y: 340 },
    balls: rackFor(7),
    obstacles: [],
  },

  {
    id: 8,
    name: 'Twin Moons',
    subtitle: 'Две соединённые сферы с перешейком',
    subtitleEn: 'Two joined spheres with an isthmus',
    time: 180,
    starThresholds: [96, 45],
    theme: { felt: '#123a44', rail: '#0e2e36', accent: '#6fe6e0' },
    shape: {
      vertices: peanutOutline(300, 320, 225, 700, 320, 225, 44),
      cornerRadius: 0,
    },
    pockets: [
      side(105, 207),
      side(75, 320),
      side(105, 433),
      side(895, 207),
      side(925, 320),
      side(895, 433),
    ],
    cue: { x: 300, y: 320 },
    balls: rackFor(8),
    obstacles: [],
  },

  {
    id: 9,
    name: 'Crescent Run',
    subtitle: 'Изогнутая дуга с широкими участками и торцами',
    subtitleEn: 'A curved arc with wide sections and end caps',
    time: 188,
    starThresholds: [101, 47],
    theme: { felt: '#3b3010', rail: '#2d250b', accent: '#ffd35c' },
    shape: {
      vertices: C_OUTLINE,
      cornerRadius: 0,
    },
    pockets: [
      cPocket(240, C_OUTER),
      cPocket(285, C_OUTER),
      cPocket(330, C_OUTER),
      cPocket(15, C_OUTER),
      cPocket(60, C_OUTER),
      cPocket(105, C_OUTER),
      cPocket(210, 225, 'corner'),
      cPocket(150, 225, 'corner'),
    ],
    cue: cPoint(222, 225),
    balls: rackFor(9),
    obstacles: [],
  },

  {
    id: 10,
    name: 'Dockyard',
    subtitle: 'Финальный док с четырьмя нишами-лузами',
    subtitleEn: 'The final dock with four pocket alcoves',
    time: 200,
    starThresholds: [110, 52],
    theme: { felt: '#40101c', rail: '#330c16', accent: '#ff6f7a' },
    shape: {
      vertices: bayOutline(DOCK_BOX, DOCK_BAYS),
      cornerRadius: 0,
    },
    pockets: [
      corner(500, DOCK_BOX.minY - DOCK_BAY_RADIUS),
      corner(DOCK_BOX.maxX + DOCK_BAY_RADIUS, 320),
      corner(500, DOCK_BOX.maxY + DOCK_BAY_RADIUS),
      corner(DOCK_BOX.minX - DOCK_BAY_RADIUS, 320),
      side(240, 60),
      side(760, 60),
      side(80, 190),
      side(80, 450),
      side(920, 190),
      side(920, 450),
      side(240, 580),
      side(760, 580),
    ],
    cue: { x: 320, y: 320 },
    balls: rackFor(10),
    obstacles: [{ type: 'circle', x: 500, y: 320, r: 72 }],
  },
].map((level) => ({ ...level, collection: 'voyager' }));

export function getVoyagerLevel(id) {
  return VOYAGER_LEVELS.find((level) => level.id === id) ?? null;
}
