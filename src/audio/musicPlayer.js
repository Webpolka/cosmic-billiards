/**
 * Background music for the whole game.
 *
 * One HTMLAudioElement owns playback, so two tracks can never overlap even if
 * a fast click lands while a track is switching. The five provided tracks play
 * in order and wrap around; a short volume fade softens the seams.
 *
 * The element is independent of the Web Audio graph, which keeps the music
 * running across level changes and while the synthesised effects are silent.
 * Its volume is always derived from the shared game volume, so the existing
 * slider controls music and effects together.
 */

import { clamp } from '../core/math.js';

/**
 * Music trim in the shared mix. The loudness itself comes from the Web Audio
 * bus in AudioEngine (compression + make-up gain), not from element.volume,
 * which is capped at 1.0 by the HTMLMediaElement API.
 */
export const MUSIC_GAIN = 1;

const FADE_IN_SECONDS = 1.6;
const FADE_OUT_SECONDS = 2.2;
const FADE_STEP_MS = 50;

export const MUSIC_TRACKS = [
  { title: 'Galactic Vibes', src: 'assets/ogg/galactic-vibes_91669.ogg' },
  { title: 'Celestial Serenity', src: 'assets/ogg/celestial-serenity_95143.ogg' },
  { title: 'Galactic Groove', src: 'assets/ogg/galactic-groove_89591.ogg' },
  { title: 'Celestial Sorrow', src: 'assets/ogg/celestial-sorrow_92621.ogg' },
  { title: 'Kosmicheskaya Glubina', src: 'assets/ogg/kosmicheskaya-glubina-17-c6cafb.ogg' },
];

/** Pure queue helper: after the last track the first one plays again. */
export function nextTrackIndex(index, total = MUSIC_TRACKS.length) {
  if (total <= 0) return 0;
  return (index + 1) % total;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class MusicPlayer {
  constructor({ tracks = MUSIC_TRACKS, volume = 0.7, enabled = true, bus = null } = {}) {
    this.tracks = tracks;
    this.volume = clamp(volume, 0, 1);
    this.enabled = Boolean(enabled);
    this.bus = bus;
    this.routed = false;
    this.appliedGain = 0;
    this.index = 0;
    this.fade = 1;
    this.fadeTimer = null;
    this.outroStarted = false;
    this.audio = null;
    this.elementCount = 0;
    this.blocked = false;
    this.errorStreak = 0;
  }

  /** Creates the single <audio> element lazily, on the first playback request. */
  ensureAudio() {
    if (this.audio) return this.audio;
    if (typeof Audio !== 'function') return null;

    const audio = new Audio();
    audio.preload = 'auto';
    audio.loop = false;
    audio.volume = 0;
    audio.addEventListener('ended', () => this.handleEnded());
    audio.addEventListener('timeupdate', () => this.handleTimeUpdate());
    audio.addEventListener('error', () => this.handleError());
    audio.addEventListener('playing', () => {
      this.blocked = false;
      this.errorStreak = 0;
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
    audio.src = new URL(track.src, document.baseURI).href;
    audio.load();
  }

  /** Shared game volume × music trim × fade, applied on the audio bus. */
  applyVolume() {
    if (!this.audio) return;
    const gain = this.enabled ? clamp(this.volume * MUSIC_GAIN * this.fade, 0, 1) : 0;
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
    if (!audio) return;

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

  handleEnded() {
    this.index = nextTrackIndex(this.index, this.tracks.length);
    this.loadTrack(this.index);
    this.fade = 0;
    this.applyVolume();
    this.start();
  }

  handleError() {
    this.errorStreak += 1;
    // Skip at most one full lap; if every file fails, stop instead of looping.
    if (this.errorStreak >= this.tracks.length) {
      this.stop();
      return;
    }
    this.handleEnded();
  }

  get playing() {
    return Boolean(this.audio) && !this.audio.paused;
  }

  /** Small, serialisable snapshot used by the browser checks. */
  get state() {
    return {
      enabled: this.enabled,
      blocked: this.blocked,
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
