/**
 * Campaign data. Ten tables, each with its own outline, pocket layout, ball
 * rack, obstacles, time limit and star thresholds.
 *
 * Coordinates are world units; 1 unit is roughly one CSS pixel at base scale.
 * Every level is validated by tests/levels.test.js (containment, overlaps,
 * pocket mouth width, simulatability).
 */

import { BALL_RADIUS } from '../core/constants.js';

const RACK_SPACING_RATIO = 2.12; // centre spacing in a rack, in ball radii

/** Classic pool ball colours, indexed by ball number. */
export const BALL_COLORS = {
  1: '#f3c73f',
  2: '#2f6fe0',
  3: '#d8342f',
  4: '#7b3fbf',
  5: '#ef7f2c',
  6: '#1f9e63',
  7: '#9c2d3f',
  8: '#22222c',
  9: '#f3c73f',
  10: '#2f6fe0',
  11: '#d8342f',
  12: '#7b3fbf',
  13: '#ef7f2c',
  14: '#1f9e63',
  15: '#9c2d3f',
};

export function isStriped(number) {
  return number > 8;
}

/**
 * Triangle rack positions. Row 0 holds the apex ball.
 * @returns {{x:number,y:number}[]}
 */
export function triangleRack(apexX, apexY, count, spacing = BALL_RADIUS * RACK_SPACING_RATIO) {
  const positions = [];
  const rowStep = spacing * Math.cos(Math.PI / 6);
  let index = 0;
  for (let row = 0; index < count; row++) {
    for (let k = 0; k <= row && index < count; k++) {
      positions.push({
        x: apexX + row * rowStep,
        y: apexY + (k - row / 2) * spacing,
      });
      index += 1;
    }
  }
  return positions;
}

function rackBalls(firstNumber, positions) {
  return positions.map((p, i) => ({ number: firstNumber + i, x: p.x, y: p.y }));
}

function ringBalls(centreX, centreY, radius, count, startAngle = 0) {
  const balls = [];
  for (let i = 0; i < count; i++) {
    const angle = startAngle + (i * Math.PI * 2) / count;
    balls.push({
      number: i + 1,
      x: centreX + Math.cos(angle) * radius,
      y: centreY + Math.sin(angle) * radius,
    });
  }
  return balls;
}

const corner = (x, y, r = 32) => ({ x, y, r, kind: 'corner' });
const side = (x, y, r = 27) => ({ x, y, r, kind: 'side' });

export const LEVELS = [
  {
    id: 1,
    name: 'Orbital Gate',
    subtitle: 'Классический стол на орбите Земли',
    subtitleEn: 'A classic table in Earth orbit',
    time: 150,
    starThresholds: [80, 40],
    theme: { felt: '#0d3b4f', rail: '#16323d', accent: '#49d6ff' },
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 980, y: 0 },
        { x: 980, y: 600 },
        { x: 0, y: 600 },
      ],
      cornerRadius: 18,
    },
    pockets: [corner(0, 0), corner(980, 0), corner(980, 600), corner(0, 600), side(490, 0), side(490, 600)],
    cue: { x: 245, y: 300 },
    balls: rackBalls(1, triangleRack(640, 300, 10)),
    obstacles: [],
  },

  {
    id: 2,
    name: 'Twin Crescent',
    subtitle: 'Две гравитационные воронки',
    subtitleEn: 'Two gravitational funnels',
    time: 145,
    starThresholds: [70, 32],
    theme: { felt: '#221a44', rail: '#251d3f', accent: '#a483ff' },
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 620 },
        { x: 0, y: 620 },
      ],
      cornerRadius: 24,
    },
    pockets: [corner(0, 0), corner(1000, 0), corner(1000, 620), corner(0, 620), side(500, 0), side(500, 620)],
    cue: { x: 205, y: 470 },
    balls: rackBalls(1, triangleRack(755, 175, 10)),
    obstacles: [
      { type: 'circle', x: 345, y: 195, r: 62 },
      { type: 'circle', x: 655, y: 425, r: 62 },
    ],
  },

  {
    id: 3,
    name: 'Hexagon Drift',
    subtitle: 'Шестигранная арена',
    subtitleEn: 'A hexagonal arena',
    time: 140,
    starThresholds: [62, 30],
    theme: { felt: '#0c4038', rail: '#143a33', accent: '#41e0b0' },
    shape: {
      vertices: [
        { x: 160, y: 0 },
        { x: 840, y: 0 },
        { x: 1000, y: 310 },
        { x: 840, y: 620 },
        { x: 160, y: 620 },
        { x: 0, y: 310 },
      ],
      cornerRadius: 20,
    },
    pockets: [
      corner(160, 0, 30),
      corner(840, 0, 30),
      corner(1000, 310, 30),
      corner(840, 620, 30),
      corner(160, 620, 30),
      corner(0, 310, 30),
    ],
    cue: { x: 250, y: 310 },
    balls: rackBalls(1, triangleRack(680, 310, 10)),
    obstacles: [],
  },

  {
    id: 4,
    name: 'Split Horizon',
    subtitle: 'Две перегородки делят поле',
    subtitleEn: 'Two partitions split the field',
    time: 150,
    starThresholds: [70, 34],
    theme: { felt: '#3a1830', rail: '#2f1527', accent: '#ff86b0' },
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 620 },
        { x: 0, y: 620 },
      ],
      cornerRadius: 18,
    },
    pockets: [corner(0, 0), corner(1000, 0), corner(1000, 620), corner(0, 620), side(500, 0), side(500, 620)],
    cue: { x: 150, y: 480 },
    balls: rackBalls(1, triangleRack(815, 300, 10)),
    obstacles: [
      { type: 'rect', x: 300, y: 0, w: 26, h: 250, radius: 13 },
      { type: 'rect', x: 674, y: 350, w: 26, h: 270, radius: 13 },
    ],
  },

  {
    id: 5,
    name: 'Trapezoid Drift',
    subtitle: 'Сужение к дальнему борту',
    subtitleEn: 'Narrows toward the far cushion',
    time: 145,
    starThresholds: [66, 30],
    theme: { felt: '#123a56', rail: '#0f2f45', accent: '#5fb4ff' },
    shape: {
      vertices: [
        { x: 120, y: 0 },
        { x: 860, y: 0 },
        { x: 1000, y: 620 },
        { x: 0, y: 620 },
      ],
      cornerRadius: 18,
    },
    pockets: [
      corner(120, 0, 30),
      corner(860, 0, 30),
      corner(1000, 620, 32),
      corner(0, 620, 32),
      side(490, 0, 26),
      side(500, 620, 27),
    ],
    cue: { x: 300, y: 500 },
    balls: rackBalls(1, triangleRack(690, 190, 10)),
    obstacles: [],
  },

  {
    id: 6,
    name: 'Ring Station',
    subtitle: 'Восемь луз вокруг ядра',
    subtitleEn: 'Eight pockets around the core',
    time: 140,
    starThresholds: [62, 28],
    theme: { felt: '#402c10', rail: '#33230d', accent: '#ffc357' },
    shape: {
      vertices: [
        { x: 120, y: 0 },
        { x: 860, y: 0 },
        { x: 980, y: 120 },
        { x: 980, y: 500 },
        { x: 860, y: 620 },
        { x: 120, y: 620 },
        { x: 0, y: 500 },
        { x: 0, y: 120 },
      ],
      cornerRadius: 14,
    },
    pockets: [
      corner(120, 0, 29),
      corner(860, 0, 29),
      corner(980, 120, 29),
      corner(980, 500, 29),
      corner(860, 620, 29),
      corner(120, 620, 29),
      corner(0, 500, 29),
      corner(0, 120, 29),
    ],
    cue: { x: 490, y: 72 },
    balls: ringBalls(490, 320, 176, 8, Math.PI / 12),
    obstacles: [{ type: 'circle', x: 490, y: 320, r: 62 }],
  },

  {
    id: 7,
    name: 'Comet Canal',
    subtitle: 'Г-образный коридор',
    subtitleEn: 'An L-shaped corridor',
    time: 155,
    starThresholds: [72, 34],
    theme: { felt: '#132f2a', rail: '#102522', accent: '#69e2a8' },
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 620, y: 0 },
        { x: 620, y: 300 },
        { x: 1000, y: 300 },
        { x: 1000, y: 620 },
        { x: 0, y: 620 },
      ],
      cornerRadius: 18,
    },
    pockets: [
      corner(0, 0, 32),
      corner(620, 300, 30),
      corner(1000, 620, 32),
      corner(0, 620, 32),
      side(310, 0, 26),
      side(0, 320, 26),
      side(810, 620, 27),
      side(1000, 460, 26),
    ],
    cue: { x: 210, y: 470 },
    balls: rackBalls(1, triangleRack(790, 490, 9)),
    obstacles: [],
  },

  {
    id: 8,
    name: 'Meteor Maze',
    subtitle: 'Четыре астероида и два отражателя',
    subtitleEn: 'Four asteroids and two deflectors',
    time: 150,
    starThresholds: [68, 30],
    theme: { felt: '#2c1440', rail: '#241035', accent: '#c07bff' },
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 620 },
        { x: 0, y: 620 },
      ],
      cornerRadius: 20,
    },
    pockets: [corner(0, 0), corner(1000, 0), corner(1000, 620), corner(0, 620), side(500, 0), side(500, 620)],
    cue: { x: 130, y: 310 },
    balls: rackBalls(1, triangleRack(855, 310, 10)),
    obstacles: [
      { type: 'circle', x: 300, y: 175, r: 40 },
      { type: 'circle', x: 700, y: 175, r: 40 },
      { type: 'circle', x: 300, y: 445, r: 40 },
      { type: 'circle', x: 700, y: 445, r: 40 },
      { type: 'rect', x: 452, y: 250, w: 96, h: 18, radius: 9, angle: -0.45 },
      { type: 'rect', x: 452, y: 352, w: 96, h: 18, radius: 9, angle: 0.45 },
    ],
  },

  {
    id: 9,
    name: 'Vortex Corridor',
    subtitle: 'Серпантин: два прохода по краям',
    subtitleEn: 'A serpentine with two side passages',
    time: 160,
    starThresholds: [76, 36],
    theme: { felt: '#0b3450', rail: '#0a2a40', accent: '#4dd2ff' },
    shape: {
      vertices: [
        { x: 0, y: 0 },
        { x: 1000, y: 0 },
        { x: 1000, y: 620 },
        { x: 0, y: 620 },
      ],
      cornerRadius: 18,
    },
    pockets: [
      corner(0, 0, 32),
      corner(1000, 0, 32),
      corner(1000, 620, 32),
      corner(0, 620, 32),
      side(500, 0, 27),
      side(500, 620, 27),
      side(0, 300, 26),
      side(1000, 300, 26),
    ],
    cue: { x: 130, y: 545 },
    balls: rackBalls(1, triangleRack(850, 545, 10)),
    obstacles: [
      { type: 'rect', x: 0, y: 430, w: 700, h: 24, radius: 12 },
      { type: 'rect', x: 300, y: 166, w: 700, h: 24, radius: 12 },
    ],
  },

  {
    id: 10,
    name: 'Event Horizon',
    subtitle: 'Финальная арена у чёрной дыры',
    subtitleEn: 'The final arena by a black hole',
    time: 175,
    starThresholds: [84, 40],
    theme: { felt: '#42101a', rail: '#34101a', accent: '#ff6a6a' },
    shape: {
      vertices: [
        { x: 0, y: 130 },
        { x: 130, y: 0 },
        { x: 380, y: 0 },
        { x: 380, y: 96 },
        { x: 620, y: 96 },
        { x: 620, y: 0 },
        { x: 870, y: 0 },
        { x: 1000, y: 130 },
        { x: 1000, y: 500 },
        { x: 870, y: 620 },
        { x: 130, y: 620 },
        { x: 0, y: 500 },
      ],
      cornerRadius: 16,
    },
    pockets: [
      corner(0, 130, 31),
      corner(130, 0, 30),
      corner(380, 0, 28),
      corner(620, 0, 28),
      corner(870, 0, 30),
      corner(1000, 130, 31),
      corner(1000, 500, 31),
      corner(870, 620, 31),
      corner(130, 620, 31),
      corner(0, 500, 31),
      side(500, 620, 28),
    ],
    cue: { x: 500, y: 470 },
    balls: [
      ...rackBalls(1, ringBalls(500, 300, 150, 8, Math.PI / 8)),
      ...rackBalls(9, [
        { x: 250, y: 250 },
        { x: 750, y: 250 },
        { x: 250, y: 430 },
        { x: 750, y: 430 },
      ]),
    ],
    obstacles: [
      { type: 'circle', x: 500, y: 300, r: 44 },
      { type: 'circle', x: 160, y: 330, r: 26 },
      { type: 'circle', x: 840, y: 330, r: 26 },
    ],
  },
];

export function getLevel(id) {
  return LEVELS.find((level) => level.id === id) ?? null;
}

export function levelCount() {
  return LEVELS.length;
}
