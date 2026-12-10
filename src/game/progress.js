/**
 * Persistent player progress (localStorage).
 *
 * Corrupted, partial or hostile payloads are repaired rather than trusted:
 * a broken save must never stop the game from starting.
 */

const STORAGE_KEY = 'cosmic-billiards.progress.v1';

function defaultProgress(levelIds) {
  const levels = {};
  for (const id of levelIds) {
    levels[id] = { stars: 0, bestTimeLeft: 0, bestShots: 0, completed: false };
  }
  return {
    version: 1,
    unlocked: 1,
    levels,
    audio: { volume: 0.5, muted: false, music: true, musicVolume: 0.25 },
    language: 'en',
  };
}

function toFiniteNumber(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

export class Progress {
  /**
   * @param {Storage|null} storage defaults to window.localStorage when present
   * @param {number[]} levelIds
   */
  constructor(storage, levelIds) {
    this.storage = storage ?? null;
    this.levelIds = [...levelIds];
    this.data = this.load();
  }

  load() {
    const base = defaultProgress(this.levelIds);
    if (!this.storage) return base;

    let raw = null;
    try {
      raw = this.storage.getItem(STORAGE_KEY);
    } catch {
      return base;
    }
    if (!raw) return base;

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return base;
    }
    if (!parsed || typeof parsed !== 'object') return base;

    const maxLevel = Math.max(...this.levelIds);
    base.unlocked = Math.min(maxLevel, Math.max(1, Math.round(toFiniteNumber(parsed.unlocked, 1))));

    if (parsed.levels && typeof parsed.levels === 'object') {
      for (const id of this.levelIds) {
        const stored = parsed.levels[id];
        if (!stored || typeof stored !== 'object') continue;
        base.levels[id] = {
          stars: Math.min(3, Math.max(0, Math.round(toFiniteNumber(stored.stars, 0)))),
          bestTimeLeft: Math.max(0, toFiniteNumber(stored.bestTimeLeft, 0)),
          bestShots: Math.max(0, Math.round(toFiniteNumber(stored.bestShots, 0))),
          completed: stored.completed === true,
        };
      }
    }

    if (parsed.audio && typeof parsed.audio === 'object') {
      base.audio.volume = Math.min(1, Math.max(0, toFiniteNumber(parsed.audio.volume, base.audio.volume)));
      base.audio.muted = parsed.audio.muted === true;
      base.audio.music = parsed.audio.music !== false;
      base.audio.musicVolume = Math.min(1, Math.max(0, toFiniteNumber(parsed.audio.musicVolume, base.audio.musicVolume)));
    }

    if (parsed.language === 'ru' || parsed.language === 'en') {
      base.language = parsed.language;
    }

    return base;
  }

  save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(STORAGE_KEY, JSON.stringify(this.data));
    } catch {
      /* storage may be full or blocked; the game continues in memory */
    }
  }

  isUnlocked(levelId) {
    return levelId <= this.data.unlocked;
  }

  levelStats(levelId) {
    return this.data.levels[levelId] ?? { stars: 0, bestTimeLeft: 0, bestShots: 0, completed: false };
  }

  get totalStars() {
    return this.levelIds.reduce((sum, id) => sum + this.levelStats(id).stars, 0);
  }

  /** Records a finished level; returns true when a new best star count was set. */
  recordResult(levelId, { stars, timeLeft, shots }) {
    const stats = this.levelStats(levelId);
    const improved = stars > stats.stars;
    const next = {
      stars: Math.max(stats.stars, stars),
      bestTimeLeft: Math.max(stats.bestTimeLeft, timeLeft),
      bestShots: stats.bestShots === 0 ? shots : Math.min(stats.bestShots, shots),
      completed: true,
    };
    this.data.levels[levelId] = next;

    const maxLevel = Math.max(...this.levelIds);
    if (levelId + 1 <= maxLevel) {
      this.data.unlocked = Math.max(this.data.unlocked, levelId + 1);
    }
    this.save();
    return improved;
  }

  setAudio(volume, muted, music = this.data.audio.music, musicVolume = this.data.audio.musicVolume) {
    this.data.audio.volume = Math.min(1, Math.max(0, volume));
    this.data.audio.muted = muted;
    this.data.audio.music = music !== false;
    this.data.audio.musicVolume = Math.min(1, Math.max(0, musicVolume));
    this.save();
  }

  setLanguage(lang) {
    if (lang !== 'ru' && lang !== 'en') return;
    this.data.language = lang;
    this.save();
  }

  reset() {
    this.data = defaultProgress(this.levelIds);
    this.save();
  }
}
