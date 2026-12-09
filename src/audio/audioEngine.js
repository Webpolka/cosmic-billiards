/**
 * Procedural sound engine built on the Web Audio API.
 *
 * Nothing is pre-recorded: every effect is synthesised on demand, which keeps
 * the game dependency-free and lets collision sounds follow the real impulse
 * magnitude. All voices are throttled and normalised so a break shot cannot
 * clip the master bus.
 */

import { clamp } from '../core/math.js';

const MAX_VOICES_PER_SOUND = 5;
const MIN_REPEAT_INTERVAL = 0.02;

/**
 * Post-compressor make-up gain.
 *
 * HTMLMediaElement.volume tops out at 1.0 and solo effects peaks only reach a
 * fraction of full scale, so the whole mix was quiet even at 100%. Both buses
 * are compressed first and then lifted here, which raises the perceived level
 * without letting peaks exceed full scale.
 */
const OUTPUT_GAIN = 1.7;

/** Uniform lift for every synthesised effect voice. */
const EFFECT_GAIN = 1.6;

/** Peaks above this level (~-10 dBFS) are tamed by the shared compressor. */
const COMPRESSOR_THRESHOLD = -10;

/** Keeps the whole mix below 0 dBFS after the make-up gain. */
const COMPRESSOR_RATIO = 6;

export class AudioEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.musicGain = null;
    this.compressor = null;
    this.output = null;
    this.limiter = null;
    this.musicSource = null;
    this.noiseBuffer = null;
    this.volume = 0.7;
    this.musicVolume = 0.7;
    this.muted = false;
    this.voices = new Map();
    this.lastPlayed = new Map();
    this.unlocked = false;
  }

  /** Creates the AudioContext on the first user gesture (browser policy). */
  ensureContext() {
    if (this.context) {
      if (this.context.state === 'suspended') {
        this.context.resume().catch(() => {});
      }
      return true;
    }

    const Ctor = typeof window !== 'undefined'
      ? (window.AudioContext || window.webkitAudioContext)
      : null;
    if (!Ctor) return false;

    try {
      this.context = new Ctor();
    } catch {
      return false;
    }

    // Two parallel buses into one limiter: effects can be muted without
    // touching the music, yet both share the same output level.
    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;

    this.musicGain = this.context.createGain();
    this.musicGain.gain.value = this.musicVolume;

    this.compressor = this.context.createDynamicsCompressor();
    this.compressor.threshold.value = COMPRESSOR_THRESHOLD;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = COMPRESSOR_RATIO;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.18;

    this.output = this.context.createGain();
    this.output.gain.value = OUTPUT_GAIN;

    // Final safety limiter: the make-up stage must never push a dense collision
    // cluster over 0 dBFS, so peaks are caught before the destination.
    this.limiter = this.context.createDynamicsCompressor();
    this.limiter.threshold.value = -2;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.08;

    this.master.connect(this.compressor);
    this.musicGain.connect(this.compressor);
    this.compressor.connect(this.output);
    this.output.connect(this.limiter);
    this.limiter.connect(this.context.destination);
    this.noiseBuffer = this.createNoiseBuffer();

    // Prime the context with an inaudible buffer. Safari refuses to start the
    // graph on the first gesture without it; other browsers simply no-op.
    try {
      const primer = this.context.createBufferSource();
      primer.buffer = this.context.createBuffer(1, 1, this.context.sampleRate);
      primer.connect(this.context.destination);
      primer.start(0);
    } catch {
      /* the context is still usable without the primer */
    }

    this.unlocked = true;
    return true;
  }

  unlock() {
    if (!this.ensureContext()) return false;
    // Called from a real gesture; resume is best-effort and must never throw.
    if (this.context.state !== 'running') {
      this.context.resume().catch(() => {});
    }
    return true;
  }

  createNoiseBuffer() {
    const length = Math.floor(this.context.sampleRate * 0.5);
    const buffer = this.context.createBuffer(1, length, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  setVolume(value) {
    this.volume = clamp(value, 0, 1);
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
  }

  /**
   * Routes a media element through the music bus instead of relying on the
   * element's own volume ceiling. The element is created lazily, so this is
   * called once from MusicPlayer.ensureAudio().
   *
   * @returns {boolean} true when the element is running through the graph
   */
  connectMusicElement(element) {
    if (this.musicSource) return true;
    if (!this.ensureContext() || !this.musicGain) return false;
    try {
      this.musicSource = this.context.createMediaElementSource(element);
      this.musicSource.connect(this.musicGain);
      // The graph owns the level now; the element stays at unity.
      element.volume = 1;
      return true;
    } catch {
      this.musicSource = null;
      return false;
    }
  }

  /** Music level after the shared volume, trim and fade have been applied. */
  setMusicVolume(value) {
    this.musicVolume = clamp(value, 0, 1);
    if (this.musicGain) this.musicGain.gain.value = this.musicVolume;
  }

  get enabled() {
    return Boolean(this.context) && !this.muted;
  }

  /** Voice bookkeeping so repeated collisions cannot flood the graph. */
  claimVoice(name) {
    // UI hover can fire before the first gesture has created the context.
    if (!this.context) return false;
    const now = this.context.currentTime;
    const last = this.lastPlayed.get(name) ?? -1;
    if (now - last < MIN_REPEAT_INTERVAL) return false;
    const active = this.voices.get(name) ?? 0;
    if (active >= MAX_VOICES_PER_SOUND) return false;
    this.lastPlayed.set(name, now);
    this.voices.set(name, active + 1);
    return true;
  }

  releaseVoice(name, afterSeconds) {
    const release = () => {
      const active = this.voices.get(name) ?? 0;
      this.voices.set(name, Math.max(0, active - 1));
    };
    if (typeof setTimeout === 'function') setTimeout(release, afterSeconds * 1000);
    else release();
  }

  now() {
    return this.context.currentTime;
  }

  /** Single oscillator with an exponential decay envelope. */
  tone({ frequency, type = 'sine', duration = 0.15, gain = 0.2, sweepTo = null, delay = 0, attack = 0.002 }) {
    if (!this.enabled) return;
    const ctx = this.context;
    const start = this.now() + delay;
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, frequency), start);
    if (sweepTo !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), start + duration);
    }

    const effectGain = gain * EFFECT_GAIN;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, effectGain), start + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(amp);
    amp.connect(this.master);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  /** Filtered noise burst, used for clicks and impacts. */
  noise({ duration = 0.08, gain = 0.2, frequency = 2000, q = 1, type = 'bandpass', sweepTo = null, delay = 0 }) {
    if (!this.enabled || !this.noiseBuffer) return;
    const ctx = this.context;
    const start = this.now() + delay;

    const source = ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, start);
    filter.Q.value = q;
    if (sweepTo !== null) {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), start + duration);
    }

    const amp = ctx.createGain();
    const effectGain = gain * EFFECT_GAIN;
    amp.gain.setValueAtTime(0.0001, start);
    amp.gain.exponentialRampToValueAtTime(Math.max(0.0002, effectGain), start + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    source.connect(filter);
    filter.connect(amp);
    amp.connect(this.master);
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  // --- Game sounds -------------------------------------------------------

  playShot(power = 0.5) {
    const p = clamp(power, 0, 1);
    if (!this.claimVoice('shot')) return;
    const gain = 0.16 + p * 0.22;
    this.noise({ duration: 0.06, gain, frequency: 3200 - p * 900, q: 1.4 });
    this.tone({ frequency: 520 + p * 260, type: 'triangle', duration: 0.09, gain: 0.12 + p * 0.1, sweepTo: 220 });
    this.releaseVoice('shot', 0.12);
  }

  playBallImpact(impact, maxImpact = 1800) {
    const strength = clamp(impact / maxImpact, 0, 1);
    if (strength < 0.02) return;
    if (!this.claimVoice('ball')) return;
    const gain = 0.05 + strength * 0.3;
    this.noise({ duration: 0.045 + strength * 0.03, gain, frequency: 1500 + strength * 1600, q: 2.2 });
    this.tone({ frequency: 900 + strength * 700, type: 'sine', duration: 0.06, gain: 0.06 + strength * 0.16, sweepTo: 400 });
    this.releaseVoice('ball', 0.09);
  }

  playRailImpact(impact, maxImpact = 1800) {
    const strength = clamp(impact / maxImpact, 0, 1);
    if (strength < 0.03) return;
    if (!this.claimVoice('rail')) return;
    const gain = 0.05 + strength * 0.26;
    this.noise({ duration: 0.07 + strength * 0.05, gain, frequency: 500, q: 0.8, type: 'lowpass' });
    this.tone({ frequency: 150 + strength * 90, type: 'sine', duration: 0.12, gain: 0.08 + strength * 0.18, sweepTo: 70 });
    this.releaseVoice('rail', 0.18);
  }

  playObstacleImpact(impact, maxImpact = 1800) {
    const strength = clamp(impact / maxImpact, 0, 1);
    if (strength < 0.03) return;
    if (!this.claimVoice('obstacle')) return;
    const gain = 0.04 + strength * 0.2;
    this.noise({ duration: 0.06, gain, frequency: 2400, q: 3, type: 'bandpass' });
    this.tone({ frequency: 640 + strength * 320, type: 'square', duration: 0.1, gain: 0.04 + strength * 0.1, sweepTo: 320 });
    this.releaseVoice('obstacle', 0.14);
  }

  playPocket() {
    if (!this.claimVoice('pocket')) return;
    this.tone({ frequency: 420, type: 'sine', duration: 0.22, gain: 0.16, sweepTo: 120 });
    this.noise({ duration: 0.16, gain: 0.08, frequency: 900, q: 0.7, type: 'bandpass', sweepTo: 300 });
    this.releaseVoice('pocket', 0.25);
  }

  playPocketDrop() {
    if (!this.claimVoice('drop')) return;
    this.tone({ frequency: 120, type: 'sine', duration: 0.32, gain: 0.14, sweepTo: 45 });
    this.noise({ duration: 0.3, gain: 0.07, frequency: 320, q: 0.6, type: 'lowpass' });
    this.releaseVoice('drop', 0.35);
  }

  playUi(kind = 'click') {
    if (!this.claimVoice(`ui-${kind}`)) return;
    const table = {
      click: { frequency: 880, duration: 0.06, gain: 0.1 },
      hover: { frequency: 1280, duration: 0.04, gain: 0.05 },
      back: { frequency: 440, duration: 0.09, gain: 0.09 },
      select: { frequency: 660, duration: 0.1, gain: 0.1 },
    };
    const spec = table[kind] ?? table.click;
    this.tone({ type: 'triangle', sweepTo: spec.frequency * 1.35, ...spec });
    this.releaseVoice(`ui-${kind}`, 0.12);
  }

  playLevelStart() {
    this.tone({ frequency: 330, type: 'sine', duration: 0.18, gain: 0.12, sweepTo: 660 });
    this.tone({ frequency: 660, type: 'triangle', duration: 0.22, gain: 0.09, delay: 0.1, sweepTo: 990 });
  }

  playPause() {
    this.tone({ frequency: 520, type: 'sine', duration: 0.12, gain: 0.1, sweepTo: 300 });
  }

  playResume() {
    this.tone({ frequency: 300, type: 'sine', duration: 0.12, gain: 0.1, sweepTo: 520 });
  }

  playStar(index = 0) {
    const notes = [784, 988, 1319];
    this.tone({ frequency: notes[index % notes.length], type: 'triangle', duration: 0.28, gain: 0.14, delay: index * 0.12 });
  }

  playWin() {
    const notes = [523, 659, 784, 1047];
    notes.forEach((frequency, i) => {
      this.tone({ frequency, type: 'triangle', duration: 0.5, gain: 0.13, delay: i * 0.11 });
      this.tone({ frequency: frequency * 2, type: 'sine', duration: 0.32, gain: 0.05, delay: i * 0.11 });
    });
  }

  playLose() {
    const notes = [392, 330, 262, 196];
    notes.forEach((frequency, i) => {
      this.tone({ frequency, type: 'sine', duration: 0.45, gain: 0.12, delay: i * 0.14, sweepTo: frequency * 0.92 });
    });
  }

  playUnlock() {
    this.tone({ frequency: 660, type: 'triangle', duration: 0.2, gain: 0.1, sweepTo: 1320 });
    this.tone({ frequency: 990, type: 'sine', duration: 0.3, gain: 0.07, delay: 0.08, sweepTo: 1600 });
  }
}
