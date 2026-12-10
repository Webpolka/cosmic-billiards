/**
 * Background music for the whole game.
 *
 * One HTMLAudioElement owns playback, so two tracks can never overlap even if
 * a fast click lands while a track is switching. The playlist is the supplied
 * CDN collection from ./tracks.js; it plays in order and wraps around, with a
 * short volume fade to soften the seams.
 *
 * The element is independent of the Web Audio effect graph, which keeps the
 * music running across level changes and while the synthesised effects are
 * silent. It is routed through the music `GainNode` when Web Audio is
 * available, so the music slider is not capped by HTMLMediaElement.volume.
 */

import { clamp } from '../core/math.js';

/** CDN playlist URLs are injected via setTracks() (see tracks.js); empty until loaded. */
export const MUSIC_TRACKS = Object.freeze([]);

const FADE_IN_SECONDS = 1.6;
const FADE_OUT_SECONDS = 2.2;
const FADE_STEP_MS = 16;

/** Normalises CDN URLs (or {src,title} entries) to {title,src} objects. */
export function normalizeTracks(tracks = []) {
  return Object.freeze((Array.isArray(tracks) ? tracks : []).map((entry) => {
    const src = typeof entry === 'string' ? entry : entry?.src;
    const title = typeof entry === 'string' || entry?.title ? (entry.title ?? (String(src).split('/').pop() ?? src).replace(/\.[a-z0-9]+$/i, '')) : (String(src).split('/').pop() ?? src).replace(/\.[a-z0-9]+$/i, '');
    return { src, title };
  }).filter((t) => typeof t.src === 'string' && t.src.length > 0));
}

/** Pure queue helper: after the last track the first one plays again. */
export function nextTrackIndex(index, total = MUSIC_TRACKS.length) {
  if (total <= 0) return 0;
  return (index + 1) % total;
}

/** Fisher–Yates shuffle of track indices, optionally excluding one index. */
export function shuffleTrackIndices(total, exclude = null) {
  const indices = [];
  for (let i = 0; i < total; i++) {
    if (i !== exclude) indices.push(i);
  }
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  return indices;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class MusicPlayer {
  constructor({ tracks = [], volume = 0.25, enabled = true, bus = null } = {}) {
    this.tracks = normalizeTracks(tracks);
    this.volume = clamp(volume, 0, 1);
    this.enabled = Boolean(enabled);
    this.bus = bus;
    this.routed = false;
    this.appliedGain = 0;
    this.index = this.tracks.length
      ? Math.floor(Math.random() * this.tracks.length)
      : 0;
    this.remaining = this.shuffleIndices(this.index);
    this.fade = 1;
    this.fadeTimer = null;
    this.outroStarted = false;
    this.audio = null;
    this.elementCount = 0;
    this.blocked = false;
    this.failed = false;
    this.errorStreak = 0;
  }

  /** Installs the centrally hosted CDN playlist once it has loaded. */
  setTracks(tracks) {
    this.tracks = normalizeTracks(tracks);
    this.index = this.tracks.length ? Math.floor(Math.random() * this.tracks.length) : 0;
    this.remaining = this.shuffleIndices(this.index);
    this.errorStreak = 0;
    this.failed = false;
    if (this.audio && this.tracks.length) this.loadTrack(this.index);
    if (this.tracks.length) this.retryIfNeeded();
  }

  /** Creates the single <audio> element lazily, on the first playback request. */
  ensureAudio() {
    if (this.audio) return this.audio;
    if (typeof Audio !== 'function') return null;

    const audio = new Audio();
    // The CDN serves `Access-Control-Allow-Origin: *`; anonymous mode is what
    // lets createMediaElementSource read the stream instead of silencing it.
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio.addEventListener('ended', () => this.handleEnded());
    audio.addEventListener('timeupdate', () => this.handleTimeUpdate());
    audio.addEventListener('error', () => this.handleError());
    audio.addEventListener('playing', () => {
      this.blocked = false;
      this.errorStreak = 0;
      this.failed = false;
    });

    this.audio = audio;
    this.elementCount += 1;
    this.connectBus();
    this.loadTrack(this.index);
    return audio;
  }

  /**
   * Sends the element through the game's Web Audio music bus. Falls back to
   * the element's own volume if Web Audio is unavailable, so playback still
   * works everywhere (only quieter on such browsers).
   */
  connectBus() {
    if (!this.audio || this.routed) return this.routed;
    if (this.bus && typeof this.bus.connectMusicElement === 'function') {
      this.routed = this.bus.connectMusicElement(this.audio);
    }
    return this.routed;
  }

  loadTrack(index) {
    const audio = this.audio;
    const track = this.tracks[index];
    if (!audio || !track) return;
    this.outroStarted = false;
    // Stop the previous decoder before swapping the source so two tracks can
    // never overlap while the new one buffers.
    try {
      audio.pause();
    } catch {
      /* the element may not have metadata yet */
    }
    audio.src = track.src;
    audio.load();
  }

  /** Music volume × fade, applied on the music bus (or the element fallback). */
  applyVolume() {
    if (!this.audio) return;
    const gain = this.enabled ? clamp(this.volume * this.fade, 0, 1) : 0;
    this.appliedGain = gain;
    if (this.routed && this.bus) {
      this.bus.setMusicVolume(gain);
    } else {
      this.audio.volume = gain;
    }
  }

  fadeTo(target, seconds) {
    if (!this.audio) return;
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }

    const from = this.fade;
    const duration = Math.max(0, seconds) * 1000;
    if (duration === 0) {
      this.fade = target;
      this.applyVolume();
      return;
    }

    const startedAt = now();
    this.fadeTimer = setInterval(() => {
      const progress = Math.min(1, (now() - startedAt) / duration);
      this.fade = from + (target - from) * progress;
      this.applyVolume();
      if (progress >= 1) {
        clearInterval(this.fadeTimer);
        this.fadeTimer = null;
      }
    }, FADE_STEP_MS);
    // Node never runs this in production; unref keeps test runs from hanging.
    if (typeof this.fadeTimer?.unref === 'function') this.fadeTimer.unref();
  }

  /** Starts or resumes playback; safe to call on every user gesture. */
  start() {
    if (!this.enabled) return;
    const audio = this.ensureAudio();
    if (!audio || this.failed) return;

    if (this.bus?.context?.state === 'suspended') {
      this.bus.context.resume().catch(() => {});
    }

    this.applyVolume();
    if (audio.paused) {
      const promise = audio.play();
      if (promise && typeof promise.catch === 'function') {
        promise.catch(() => {
          // Autoplay policy refused the start; the next gesture retries.
          this.blocked = true;
        });
      }
    }
    this.fadeTo(1, FADE_IN_SECONDS);
  }

  /** Called by the gesture listener to recover from a blocked autoplay. */
  retryIfNeeded() {
    if (!this.enabled || this.failed) return;
    if (!this.playing || this.blocked) this.start();
  }

  /** Stops playback completely and rewinds the current track. */
  stop() {
    if (this.fadeTimer) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.fade = 0;
    this.outroStarted = false;
    if (this.audio) {
      this.audio.pause();
      try {
        this.audio.currentTime = 0;
      } catch {
        /* the media may not have metadata yet */
      }
    }
    this.applyVolume();
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (this.enabled) this.start();
    else this.stop();
  }

  setVolume(value) {
    this.volume = clamp(value, 0, 1);
    this.applyVolume();
  }

  /** Fades the tail of a track so the hand-over to the next one is gentle. */
  handleTimeUpdate() {
    const audio = this.audio;
    if (!audio || this.outroStarted || !Number.isFinite(audio.duration)) return;
    if (audio.duration - audio.currentTime <= FADE_OUT_SECONDS) {
      this.outroStarted = true;
      this.fadeTo(0.05, FADE_OUT_SECONDS);
    }
  }

  /** Builds a fresh shuffled queue that does not start with `exclude`. */
  shuffleIndices(exclude = null) {
    return shuffleTrackIndices(this.tracks.length, exclude);
  }

  handleEnded() {
    if (this.tracks.length <= 1) {
      if (this.audio) {
        this.loadTrack(this.index);
        this.fade = 0;
        this.applyVolume();
        if (this.enabled) this.start();
      }
      return;
    }

    // Never keep the just-finished track in the upcoming queue.
    this.remaining = this.remaining.filter((index) => index !== this.index);
    if (this.remaining.length === 0) {
      this.remaining = this.shuffleIndices(this.index);
    }
    const next = this.remaining.shift();
    if (next !== undefined) this.index = next;

    if (this.audio) {
      this.loadTrack(this.index);
      this.fade = 0;
      this.applyVolume();
      if (this.enabled) this.start();
    }
  }

  handleError() {
    if (!this.audio) return;
    this.errorStreak += 1;
    const track = this.tracks[this.index];
    console.warn(`[CosmicBilliards] music track failed to load: ${track?.src ?? 'unknown'}`);
    // Skip at most one full lap; if every file fails, stop instead of looping.
    if (this.errorStreak >= this.tracks.length) {
      this.failed = true;
      this.stop();
      return;
    }
    this.remaining = this.remaining.filter((index) => index !== this.index);
    if (this.remaining.length === 0) {
      this.remaining = this.shuffleIndices(this.index);
    }
    const next = this.remaining.shift();
    if (next !== undefined) this.index = next;
    this.loadTrack(this.index);
    this.fade = 0;
    this.applyVolume();
    if (this.enabled) this.start();
  }

  get playing() {
    return Boolean(this.audio) && !this.audio.paused;
  }

  /** Small, serialisable snapshot used by the browser checks. */
  get state() {
    return {
      enabled: this.enabled,
      blocked: this.blocked,
      failed: this.failed,
      index: this.index,
      track: this.tracks[this.index]?.src ?? null,
      playing: this.playing,
      elements: this.elementCount,
      routed: this.routed,
      volume: this.volume,
      gain: this.appliedGain,
      busGain: this.routed && this.bus?.musicGain ? this.bus.musicGain.gain.value : null,
      elementVolume: this.audio ? this.audio.volume : 0,
    };
  }
}
