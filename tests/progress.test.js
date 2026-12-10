import test from 'node:test';
import assert from 'node:assert/strict';

import { Progress } from '../src/game/progress.js';
import { LEVELS } from '../src/game/levels.js';

const IDS = LEVELS.map((level) => level.id);

class MemoryStorage {
  constructor(initial = {}) {
    this.map = new Map(Object.entries(initial));
  }
  getItem(key) {
    return this.map.has(key) ? this.map.get(key) : null;
  }
  setItem(key, value) {
    this.map.set(key, String(value));
  }
  removeItem(key) {
    this.map.delete(key);
  }
  keys() {
    return [...this.map.keys()];
  }
}

test('a fresh profile unlocks only the first level', () => {
  const progress = new Progress(new MemoryStorage(), IDS);
  assert.equal(progress.isUnlocked(1), true);
  assert.equal(progress.isUnlocked(2), false);
  assert.equal(progress.totalStars, 0);
  assert.equal(progress.data.audio.volume, 0.5);
  assert.equal(progress.data.audio.musicVolume, 0.25);
});

test('a result unlocks the next level, stores stars and keeps the best score', () => {
  const storage = new MemoryStorage();
  const progress = new Progress(storage, IDS);

  progress.recordResult(1, { stars: 2, timeLeft: 40, shots: 12 });
  assert.equal(progress.isUnlocked(2), true);
  assert.equal(progress.levelStats(1).stars, 2);

  // A worse run must not overwrite the better one.
  progress.recordResult(1, { stars: 1, timeLeft: 10, shots: 20 });
  assert.equal(progress.levelStats(1).stars, 2);
  assert.equal(progress.levelStats(1).bestTimeLeft, 40);
  assert.equal(progress.levelStats(1).bestShots, 12);

  // A better run improves it.
  progress.recordResult(1, { stars: 3, timeLeft: 90, shots: 9 });
  assert.equal(progress.levelStats(1).stars, 3);
  assert.equal(progress.levelStats(1).bestShots, 9);
  assert.equal(progress.totalStars, 3);
});

test('the last level does not try to unlock an eleventh one', () => {
  const progress = new Progress(new MemoryStorage(), IDS);
  progress.data.unlocked = 10;
  progress.recordResult(10, { stars: 3, timeLeft: 50, shots: 10 });
  assert.equal(progress.data.unlocked, 10);
});

test('progress survives a reload', () => {
  const storage = new MemoryStorage();
  const first = new Progress(storage, IDS);
  first.recordResult(3, { stars: 2, timeLeft: 30, shots: 15 });
  first.setAudio(0.35, true);

  const second = new Progress(storage, IDS);
  assert.equal(second.isUnlocked(4), true);
  assert.equal(second.levelStats(3).stars, 2);
  assert.equal(second.data.audio.volume, 0.35);
  assert.equal(second.data.audio.muted, true);
});

test('corrupted saves fall back to defaults without throwing', () => {
  for (const payload of ['{not json', '[1,2,3]', 'null', '"text"', '42']) {
    const storage = new MemoryStorage({ 'cosmic-billiards.progress.v1': payload });
    const progress = new Progress(storage, IDS);
    assert.equal(progress.data.unlocked, 1, `payload ${payload} was not repaired`);
    assert.equal(progress.totalStars, 0);
  }
});

test('hostile field values are clamped', () => {
  const storage = new MemoryStorage({
    'cosmic-billiards.progress.v1': JSON.stringify({
      unlocked: 999,
      levels: { 1: { stars: 99, bestTimeLeft: -5, bestShots: 'x', completed: 'yes' } },
      audio: { volume: 5, muted: 'yes' },
    }),
  });
  const progress = new Progress(storage, IDS);
  assert.equal(progress.data.unlocked, 10);
  assert.equal(progress.levelStats(1).stars, 3);
  assert.equal(progress.levelStats(1).bestTimeLeft, 0);
  assert.equal(progress.levelStats(1).bestShots, 0);
  assert.equal(progress.data.audio.volume, 1);
  assert.equal(progress.data.audio.muted, false);
});

test('a storage that throws never breaks the game', () => {
  const broken = {
    getItem() {
      throw new Error('blocked');
    },
    setItem() {
      throw new Error('blocked');
    },
  };
  const progress = new Progress(broken, IDS);
  assert.equal(progress.data.unlocked, 1);
  assert.doesNotThrow(() => progress.recordResult(1, { stars: 1, timeLeft: 5, shots: 3 }));
});

test('missing localStorage is tolerated', () => {
  const progress = new Progress(null, IDS);
  assert.equal(progress.isUnlocked(1), true);
  assert.doesNotThrow(() => progress.recordResult(1, { stars: 1, timeLeft: 5, shots: 3 }));
});

test('reset restores a clean profile', () => {
  const storage = new MemoryStorage();
  const progress = new Progress(storage, IDS);
  progress.recordResult(2, { stars: 3, timeLeft: 60, shots: 8 });
  progress.reset();
  assert.equal(progress.data.unlocked, 1);
  assert.equal(progress.totalStars, 0);
  assert.equal(progress.isUnlocked(2), false);
});
