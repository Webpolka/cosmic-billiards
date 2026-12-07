/**
 * Animated deep-space backdrop shared by every screen.
 * It lives on its own full-viewport canvas underneath the UI, so the star
 * field never restarts when the player moves between menus and the table.
 *
 * Everything is time-based, never frame-count based: a 60 Hz laptop and a
 * 144 Hz monitor see the same drift and twinkle speed. The sky, nebulae and the
 * twinkling stars are redrawn into the persistent backdrop canvas at 30 Hz,
 * which halves the drawing cost without a visible difference; on the frames in
 * between the canvas simply keeps its last picture. Falling stars need smooth
 * motion, so they live on their own transparent overlay that is cleared and
 * redrawn every frame from a pre-rendered streak sprite, never a new gradient.
 */

import { createRng, TAU } from '../core/math.js';

const STAR_REFRESH_SECONDS = 1 / 30;
const SHOOTING_STAR_MIN_GAP = 9;
const SHOOTING_STAR_MAX_GAP = 18;

export class Starfield {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.meteorCanvas = options.meteorCanvas ?? null;
    this.meteorCtx = this.meteorCanvas ? this.meteorCanvas.getContext('2d') : null;
    this.starCount = options.starCount ?? 260;
    this.time = 0;
    this.field = 0;
    this.stars = [];
    this.nebulas = [];
    this.shootingStars = [];
    this.nextShootingStar = 4 + Math.random() * 4;
    this.sprites = new Map();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.background = null;
    this.sceneTime = -Infinity;
    this.build();
    this.resize();
  }

  build() {
    const rng = createRng(20260405);
    this.stars = [];
    for (let i = 0; i < this.starCount; i++) {
      const depth = rng(); // 0 = far, 1 = near
      const hue = 190 + rng() * 120;
      this.stars.push({
        x: rng(),
        y: rng(),
        depth,
        radius: 0.4 + depth * 1.7,
        baseAlpha: 0.18 + depth * 0.62,
        // Every star breathes at its own pace, so the field never pulses in unison.
        twinkleSpeed: 0.45 + rng() * 1.3,
        phase: rng() * TAU,
        parallax: 0.18 + depth * depth * 1.6,
        sway: 0.8 + depth * 2.6,
        hue,
        alpha: 0,
        // Colours never change; only the alpha does, so they are built once
        // instead of allocating hundreds of strings every frame.
        color: `hsl(${hue}, 80%, ${78 + depth * 12}%)`,
        glowColor: `hsl(${hue}, 90%, 85%)`,
      });
    }

    this.nebulas = [
      { x: 0.18, y: 0.22, r: 0.55, color: 'rgba(64, 108, 255, 0.16)' },
      { x: 0.82, y: 0.75, r: 0.6, color: 'rgba(168, 70, 220, 0.14)' },
      { x: 0.55, y: 0.15, r: 0.4, color: 'rgba(30, 220, 200, 0.08)' },
    ];
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.floor(this.width * dpr);
    this.canvas.height = Math.floor(this.height * dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.meteorCanvas) {
      this.meteorCanvas.width = Math.floor(this.width * dpr);
      this.meteorCanvas.height = Math.floor(this.height * dpr);
      this.meteorCanvas.style.width = `${this.width}px`;
      this.meteorCanvas.style.height = `${this.height}px`;
      this.meteorCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    this.buildBackground();
    this.sceneTime = -Infinity;
  }

  /**
   * The sky gradient and the nebulae never move, so they are painted once per
   * resize into an offscreen layer. Repainting four full-screen gradients on
   * every frame was pure waste and stole time from the table animation.
   */
  buildBackground() {
    const dpr = this.dpr;
    const width = this.width;
    const height = this.height;
    if (width <= 0 || height <= 0) return;

    const layer = this.background ?? document.createElement('canvas');
    layer.width = Math.floor(width * dpr);
    layer.height = Math.floor(height * dpr);
    const ctx = layer.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const gradient = ctx.createLinearGradient(0, 0, width * 0.6, height);
    gradient.addColorStop(0, '#05060f');
    gradient.addColorStop(0.45, '#080a1a');
    gradient.addColorStop(1, '#04050c');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);

    for (const nebula of this.nebulas) {
      const cx = nebula.x * width;
      const cy = nebula.y * height;
      const radius = nebula.r * Math.max(width, height) * 0.7;
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
      glow.addColorStop(0, nebula.color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);
    }

    this.background = layer;
  }

  /** Bakes the streak + head once so drawing a meteor is a single drawImage. */
  shootingSprite(warm = false) {
    const key = warm ? 'warm' : 'cold';
    if (this.sprites.has(key)) return this.sprites.get(key);

    const size = 256;
    const layer = document.createElement('canvas');
    layer.width = size;
    layer.height = Math.round(size / 8);
    const ctx = layer.getContext('2d');
    const headX = size - 8;
    const midY = layer.height / 2;
    const core = warm ? '255, 226, 160' : '196, 240, 255';
    const rim = warm ? '255, 195, 87' : '73, 214, 255';

    const trail = ctx.createLinearGradient(0, midY, headX, midY);
    trail.addColorStop(0, `rgba(${core}, 0)`);
    trail.addColorStop(0.55, `rgba(${rim}, 0.22)`);
    trail.addColorStop(0.86, `rgba(${core}, 0.75)`);
    trail.addColorStop(1, 'rgba(255, 255, 255, 0.95)');
    ctx.fillStyle = trail;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(headX, midY - 2.2);
    ctx.lineTo(headX, midY + 2.2);
    ctx.closePath();
    ctx.fill();

    const glow = ctx.createRadialGradient(headX, midY, 0, headX, midY, 13);
    glow.addColorStop(0, 'rgba(255, 255, 255, 0.95)');
    glow.addColorStop(0.35, `rgba(${core}, 0.55)`);
    glow.addColorStop(1, `rgba(${rim}, 0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(headX, midY, 13, 0, TAU);
    ctx.fill();

    this.sprites.set(key, layer);
    return layer;
  }

  spawnShootingStar() {
    if (this.width <= 0 || this.height <= 0) return null;
    const angle = 0.28 + Math.random() * 0.34; // gentle downward-right glide
    const speed = 700 + Math.random() * 450;
    const duration = 0.65 + Math.random() * 0.4;
    const star = {
      x: (Math.random() * 0.9 - 0.08) * this.width,
      y: (Math.random() * 0.42 - 0.06) * this.height,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      angle,
      duration,
      elapsed: 0,
      length: 140 + Math.random() * 130,
      warm: Math.random() < 0.25,
    };
    this.shootingStars.push(star);
    return star;
  }

  update(dt) {
    this.time += dt;
    // Slow field drift: near stars slide a little faster than distant ones.
    this.field = (this.field + dt * 5.5) % 100000;

    for (const star of this.shootingStars) {
      star.elapsed += dt;
      star.x += star.vx * dt;
      star.y += star.vy * dt;
    }
    this.shootingStars = this.shootingStars.filter((star) => star.elapsed < star.duration);

    this.nextShootingStar -= dt;
    if (this.nextShootingStar <= 0) {
      if (this.shootingStars.length < 2) this.spawnShootingStar();
      this.nextShootingStar = SHOOTING_STAR_MIN_GAP + Math.random() * (SHOOTING_STAR_MAX_GAP - SHOOTING_STAR_MIN_GAP);
    }
  }

  /** Repaints the sky and every twinkling star into the persistent canvas. */
  drawScene() {
    if (this.width <= 0 || this.height <= 0) return;
    const ctx = this.ctx;

    if (!this.background) this.buildBackground();
    if (this.background) ctx.drawImage(this.background, 0, 0, this.width, this.height);

    for (const star of this.stars) {
      // Smooth 0.55..1.0 breathing; never a hard flash.
      const wave = 0.5 + 0.5 * Math.sin(this.time * star.twinkleSpeed + star.phase);
      const alpha = star.baseAlpha * (0.55 + 0.45 * wave);
      star.alpha = alpha;

      let x = (star.x * this.width + this.field * star.parallax) % this.width;
      if (x < 0) x += this.width;
      const y = star.y * this.height + Math.sin(this.time * 0.11 + star.phase) * star.sway;

      ctx.globalAlpha = alpha;
      ctx.fillStyle = star.color;
      ctx.beginPath();
      ctx.arc(x, y, star.radius, 0, TAU);
      ctx.fill();

      if (star.depth > 0.82) {
        ctx.globalAlpha = alpha * 0.16;
        ctx.fillStyle = star.glowColor;
        ctx.beginPath();
        ctx.arc(x, y, star.radius * 3.4, 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    this.sceneTime = this.time;
  }

  drawMeteors() {
    const ctx = this.meteorCtx;
    if (!ctx) return;
    ctx.clearRect(0, 0, this.width, this.height);

    for (const star of this.shootingStars) {
      const progress = star.elapsed / star.duration;
      const alpha = Math.min(1, progress * 7) * Math.min(1, (1 - progress) * 2.4) * 0.9;
      if (alpha <= 0) continue;
      const sprite = this.shootingSprite(star.warm);
      ctx.save();
      ctx.translate(star.x, star.y);
      ctx.rotate(star.angle);
      ctx.globalAlpha = alpha;
      ctx.drawImage(sprite, -star.length, -star.length / 16, star.length, star.length / 8);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  draw() {
    // A slow refresh keeps the twinkle smooth while the frames in between pay
    // nothing at all: the persistent canvas keeps its last picture.
    if (this.time - this.sceneTime >= STAR_REFRESH_SECONDS || this.time < this.sceneTime) {
      this.drawScene();
    }
    this.drawMeteors();
  }
}
