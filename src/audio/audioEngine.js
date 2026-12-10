/**
 * Procedural sound engine built on the Web Audio API.
 *
 * Nothing is pre-recorded: every effect is synthesised on demand, which keeps
 * the game dependency-free and lets collision sounds follow the real impulse
 * magnitude. Voices are capped, and stacked collision layers are ducked so a
 * break shot cannot clip the shared bus.
 */

import { clamp } from '../core/math.js';

const MAX_VOICES_PER_SOUND = 8;
const MIN_REPEAT_INTERVAL = 0.01;

/**
 * Post-compressor output trim (unity).
 *
 * Sources are normalised at the voice level, so no make-up gain is applied
 * here. Keeping this at 1.0 prevents a dense collision cluster from being
 * pushed back over 0 dBFS after compression.
 */
const OUTPUT_GAIN = 1.0;

/** Uniform trim for every synthesised effect voice (unity: no amplification). */
const EFFECT_GAIN = 1.0;

/**
 * Dedicated SFX-bus calibration. Music masters arrive at roughly -14 LUFS,
 * while these short synthesised transients have a much lower RMS. This fixed
 * stage puts both buses in the same loudness range; the Master/SFX slider and
 * the music bus are not touched. It is a separate node, not OUTPUT_GAIN.
 */
const SFX_BUS_GAIN = 2.2;

/** Remove inaudible rumble before it consumes headroom in the shared limiter. */
const SFX_HIGHPASS_HZ = 90;

/** Gentle presence lift so clicks survive laptop speakers and dense music. */
const SFX_PRESENCE_HZ = 2600;
const SFX_PRESENCE_DB = 1.5;

/** Peaks above this level (~-10 dBFS) are tamed by the shared compressor. */
const COMPRESSOR_THRESHOLD = -10;

/** Keeps the whole mix below 0 dBFS after the shared gain stage. */
const COMPRESSOR_RATIO = 6;

export class AudioEngine {
  constructor() {
    this.context = null;
    this.master = null;
    this.uiBus = null;
    this.musicGain = null;
    this.compressor = null;
    this.output = null;
    this.limiter = null;
    this.musicSource = null;
    this.noiseBuffer = null;
    this.volume = 0.5;
    this.musicVolume = 0.25;
    this.muted = false;
    this.voices = new Map();
    this.lastPlayed = new Map();
    this.variants = new Map();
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

    // Two parallel buses share the compressor/limiter: effects can be muted
    // without touching the music, yet both use the same output protection.
    this.master = this.context.createGain();
    this.master.gain.value = this.muted ? 0 : this.volume;

    this.musicGain = this.context.createGain();
    this.musicGain.gain.value = this.musicVolume;

    // SFX-only calibration chain: the master node stays a pure user volume
    // control, while this fixed stage makes the short effects sit correctly
    // against the loudness of the streamed music.
    this.sfxHighPass = this.context.createBiquadFilter();
    this.sfxHighPass.type = 'highpass';
    this.sfxHighPass.frequency.value = SFX_HIGHPASS_HZ;
    this.sfxHighPass.Q.value = 0.7;

    this.sfxPresence = this.context.createBiquadFilter();
    this.sfxPresence.type = 'highshelf';
    this.sfxPresence.frequency.value = SFX_PRESENCE_HZ;
    this.sfxPresence.gain.value = SFX_PRESENCE_DB;

    this.sfxBus = this.context.createGain();
    this.sfxBus.gain.value = SFX_BUS_GAIN;

    // UI cues keep their original level and are controlled by the same
    // volume/mute setting, but bypass the collision calibration.
    this.uiBus = this.context.createGain();
    this.uiBus.gain.value = this.muted ? 0 : this.volume;

    this.compressor = this.context.createDynamicsCompressor();
    this.compressor.threshold.value = COMPRESSOR_THRESHOLD;
    this.compressor.knee.value = 12;
    this.compressor.ratio.value = COMPRESSOR_RATIO;
    this.compressor.attack.value = 0.003;
    this.compressor.release.value = 0.18;

    this.output = this.context.createGain();
    this.output.gain.value = OUTPUT_GAIN;

    // Final safety limiter: a dense collision cluster must never cross 0 dBFS,
    // so peaks are caught before the destination.
    this.limiter = this.context.createDynamicsCompressor();
    this.limiter.threshold.value = -2;
    this.limiter.knee.value = 0;
    this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.001;
    this.limiter.release.value = 0.08;

    this.master.connect(this.sfxHighPass);
    this.sfxHighPass.connect(this.sfxPresence);
    this.sfxPresence.connect(this.sfxBus);
    this.sfxBus.connect(this.compressor);
    this.uiBus.connect(this.compressor);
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
      primer.connect(this.limiter);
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
    if (this.uiBus) this.uiBus.gain.value = this.muted ? 0 : this.volume;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.master) this.master.gain.value = this.muted ? 0 : this.volume;
    if (this.uiBus) this.uiBus.gain.value = this.muted ? 0 : this.volume;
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
  claimVoice(name, minInterval = MIN_REPEAT_INTERVAL) {
    // UI hover can fire before the first gesture has created the context.
    if (!this.context) return false;
    const now = this.context.currentTime;
    const last = this.lastPlayed.get(name) ?? -1;
    if (now - last < minInterval) return false;
    const active = this.voices.get(name) ?? 0;
    if (active >= MAX_VOICES_PER_SOUND) return false;
    this.lastPlayed.set(name, now);
    this.voices.set(name, active + 1);
    return true;
  }

  /** Softens stacked collision layers so a break shot cannot peak linearly. */
  voiceDuck(name) {
    const active = this.voices.get(name) ?? 1;
    return 1 / Math.sqrt(Math.max(1, active));
  }

  releaseVoice(name, afterSeconds) {
    const release = () => {
      const active = this.voices.get(name) ?? 0;
      this.voices.set(name, Math.max(0, active - 1));
    };
    if (typeof setTimeout === 'function') setTimeout(release, afterSeconds * 1000);
    else release();
  }

  /** Rotates through a few timbral variants so repeated hits do not sound mechanical. */
  nextVariant(name, count) {
    const current = this.variants.get(name) ?? 0;
    this.variants.set(name, current + 1);
    return current % count;
  }

  now() {
    return this.context.currentTime;
  }

  /** Single oscillator with an exponential decay envelope. */
  tone({ frequency, type = 'sine', duration = 0.15, gain = 0.2, sweepTo = null, delay = 0, attack = 0.002, bus = null }) {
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
    amp.connect(bus ?? this.uiBus);
    osc.onended = () => {
      try { osc.disconnect(); } catch { /* already disconnected */ }
      try { amp.disconnect(); } catch { /* already disconnected */ }
    };
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  /** Filtered noise burst, used for clicks and impacts. */
  noise({ duration = 0.08, gain = 0.2, frequency = 2000, q = 1, type = 'bandpass', sweepTo = null, delay = 0, bus = null }) {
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
    amp.connect(bus ?? this.uiBus);
    source.onended = () => {
      try { source.disconnect(); } catch { /* already disconnected */ }
      try { filter.disconnect(); } catch { /* already disconnected */ }
      try { amp.disconnect(); } catch { /* already disconnected */ }
    };
    source.start(start);
    source.stop(start + duration + 0.02);
  }

  // --- Game sounds -------------------------------------------------------

  playShot(power = 0.5) {
    const p = clamp(power, 0, 1);
    if (!this.claimVoice('shot')) return;
    const variant = this.nextVariant('shot', 3);
    const clickFreq = [3400, 3000, 3800][variant] - p * 700;
    // Crisp cue tip click; the short envelope keeps it from smearing.
    this.noise({ duration: 0.04 + p * 0.015, gain: 0.15 + p * 0.16, frequency: clickFreq, q: 1.9, bus: this.master });
    // Bright, quick body so the strike reads even on small speakers.
    this.tone({ frequency: 760 + p * 220 + variant * 50, type: 'triangle', duration: 0.07, gain: 0.11 + p * 0.08, sweepTo: 280, bus: this.master });
    // Subtle low thump for weight, kept short and quiet.
    this.tone({ frequency: 150 + p * 40, type: 'sine', duration: 0.08, gain: 0.05 + p * 0.04, sweepTo: 70, bus: this.master });
    this.releaseVoice('shot', 0.12);
  }

  playBallImpact(impact, maxImpact = 1800) {
    const strength = clamp(impact / maxImpact, 0, 1);
    // World only reports impacts above 8 (~0.0044 of maxImpact); do not raise
    // a second, higher gate here or quiet physics contacts become silent.
    if (strength < 0.004) return;
    // Collisions inside one physics step share a timestamp: allow the burst,
    // cap it by voice count and duck the stacked layers instead of dropping
    // events merely because they happened within 20 ms of each other.
    if (!this.claimVoice('ball', 0)) return;
    const duck = this.voiceDuck('ball');
    const variant = this.nextVariant('ball', 3);
    const clickFreq = [2500, 2900, 2200][variant] + strength * 1100;
    // Fast, bright transient: the part that cuts through the music.
    this.noise({ duration: 0.028 + strength * 0.022, gain: (0.075 + strength * 0.2) * duck, frequency: clickFreq, q: 2.8, bus: this.master });
    // Mid body gives the ball its identity without muddying the low end.
    this.tone({ frequency: 1500 + strength * 900 + variant * 100, type: 'sine', duration: 0.045 + strength * 0.02, gain: (0.05 + strength * 0.1) * duck, sweepTo: 650, bus: this.master });
    // Strong hits get a denser, more pronounced clack.
    if (strength > 0.45) {
      this.tone({ frequency: 3000 + strength * 900 + variant * 150, type: 'triangle', duration: 0.022, gain: (0.03 + strength * 0.05) * duck, sweepTo: 1500, bus: this.master });
    }
    this.releaseVoice('ball', 0.09);
  }

  playRailImpact(impact, maxImpact = 1800) {
    const strength = clamp(impact / maxImpact, 0, 1);
    if (strength < 0.004) return;
    if (!this.claimVoice('rail', 0)) return;
    const duck = this.voiceDuck('rail');
    const variant = this.nextVariant('rail', 3);
    const bandFreq = [950, 1150, 820][variant] + strength * 450;
    // Cushion contact: clearer mid band instead of a dull thud.
    this.noise({ duration: 0.055 + strength * 0.04, gain: (0.05 + strength * 0.18) * duck, frequency: bandFreq, q: 1.3, type: 'bandpass', bus: this.master });
    // Low but defined body; avoids muddy sub-bass.
    this.tone({ frequency: 230 + strength * 120 + variant * 25, type: 'sine', duration: 0.09 + strength * 0.04, gain: (0.07 + strength * 0.1) * duck, sweepTo: 100, bus: this.master });
    // A touch of brightness on firmer rails.
    if (strength > 0.35) {
      this.tone({ frequency: 1700 + strength * 500, type: 'triangle', duration: 0.03, gain: (0.025 + strength * 0.03) * duck, sweepTo: 900, bus: this.master });
    }
    this.releaseVoice('rail', 0.18);
  }

  playObstacleImpact(impact, maxImpact = 1800) {
    const strength = clamp(impact / maxImpact, 0, 1);
    if (strength < 0.004) return;
    if (!this.claimVoice('obstacle', 0)) return;
    const duck = this.voiceDuck('obstacle');
    const variant = this.nextVariant('obstacle', 3);
    const clickFreq = [2700, 3100, 2400][variant] + strength * 600;
    // Harder, more clicky impact than a cushion.
    this.noise({ duration: 0.045 + strength * 0.025, gain: (0.045 + strength * 0.16) * duck, frequency: clickFreq, q: 3.2, type: 'bandpass', bus: this.master });
    this.tone({ frequency: 720 + strength * 320 + variant * 60, type: 'square', duration: 0.08 + strength * 0.03, gain: (0.04 + strength * 0.08) * duck, sweepTo: 360, bus: this.master });
    this.releaseVoice('obstacle', 0.14);
  }

  playPocket() {
    if (!this.claimVoice('pocket')) return;
    const variant = this.nextVariant('pocket', 3);
    const root = [520, 580, 660][variant];
    // Pleasant, short descending chime.
    this.tone({ frequency: root, type: 'triangle', duration: 0.16, gain: 0.13, sweepTo: Math.round(root * 0.5), bus: this.master });
    this.tone({ frequency: root * 1.5, type: 'sine', duration: 0.12, gain: 0.06, delay: 0.05, sweepTo: Math.round(root * 0.75), bus: this.master });
    this.noise({ duration: 0.12, gain: 0.05, frequency: 1100, q: 0.9, type: 'bandpass', sweepTo: 450, bus: this.master });
    this.releaseVoice('pocket', 0.25);
  }

  playPocketDrop() {
    if (!this.claimVoice('drop')) return;
    const variant = this.nextVariant('drop', 2);
    const root = [170, 195][variant];
    // Weighty but not muddy drop; a little rattle keeps it natural.
    this.tone({ frequency: root, type: 'sine', duration: 0.24, gain: 0.12, sweepTo: 60, bus: this.master });
    this.noise({ duration: 0.18, gain: 0.05, frequency: 700, q: 0.8, type: 'bandpass', sweepTo: 260, bus: this.master });
    this.tone({ frequency: 900 + variant * 120, type: 'triangle', duration: 0.06, gain: 0.03, delay: 0.06, sweepTo: 450, bus: this.master });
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
