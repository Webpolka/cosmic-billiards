/**
 * DOM interface: main menu, level select, in-game HUD and modal overlays.
 * The canvas never sits on top of these elements — they are real DOM controls
 * stacked above the board, so every button receives its click.
 */

import { formatTime } from '../core/math.js';
import { BALL_COLORS, isStriped } from '../game/levels.js';
import { ACTIVE_LEVELS, activeCollection } from '../game/collections.js';
import { renderThumbnail } from '../render/thumbnail.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class Screens {
  constructor({ progress, audio, callbacks }) {
    this.progress = progress;
    this.audio = audio;
    this.callbacks = callbacks;
    this.current = 'menu';
    this.chips = new Map();
    this.lastTimerText = '';
    this.overlay = document.getElementById('overlay');
    this.overlayCard = document.getElementById('overlay-card');
    this.bindStatic();
  }

  bindStatic() {
    const on = (id, handler) => {
      const node = document.getElementById(id);
      if (node) node.addEventListener('click', handler);
    };

    on('btn-play', () => {
      this.audio.unlock();
      this.audio.playUi('click');
      this.callbacks.onStartMusic?.();
      this.callbacks.onOpenLevels();
    });
    on('btn-levels-back', () => {
      this.audio.playUi('back');
      this.callbacks.onExitToMenu();
    });
    on('btn-pause', () => this.callbacks.onPause());
    on('btn-to-menu', () => this.callbacks.onExitToMenu());
    on('btn-sound', () => this.callbacks.onToggleSound());
    on('btn-music', () => this.callbacks.onToggleMusic());

    // Hover feedback for every button on the page.
    document.addEventListener('mouseover', (event) => {
      const target = event.target.closest?.('.btn, .level-card');
      if (target && !target.classList.contains('is-locked')) this.audio.playUi('hover');
    });
  }

  setActiveScreen(name) {
    this.current = name;
    for (const screen of document.querySelectorAll('.screen')) {
      screen.classList.toggle('is-active', screen.id === `screen-${name}`);
    }
  }

  showMenu() {
    this.setActiveScreen('menu');
    this.closeOverlay();
    this.updateSoundButton();
    this.updateMusicButton();
  }

  showLevels() {
    this.setActiveScreen('levels');
    this.closeOverlay();
    this.renderLevelGrid();
    this.updateSoundButton();
    this.updateMusicButton();
  }

  showGame(level) {
    this.setActiveScreen('game');
    this.closeOverlay();
    const levelLabel = document.getElementById('hud-level');
    const nameLabel = document.getElementById('hud-level-name');
    if (levelLabel) levelLabel.textContent = String(level.id);
    if (nameLabel) nameLabel.textContent = level.name;
    this.buildBallTray(level);
    this.lastTimerText = '';
  }

  updateSoundButton() {
    const button = document.getElementById('btn-sound');
    const slider = document.getElementById('volume-slider');
    const value = document.getElementById('volume-value');
    const { volume, muted } = this.progress.data.audio;
    if (button) {
      button.textContent = muted ? 'Звук выключен' : 'Звук включён';
      button.setAttribute('aria-pressed', String(!muted));
    }
    if (slider) slider.value = String(Math.round(volume * 100));
    if (value) value.textContent = `${Math.round(volume * 100)}%`;
  }

  updateMusicButton() {
    const button = document.getElementById('btn-music');
    if (!button) return;
    const on = this.progress.data.audio.music !== false;
    button.textContent = on ? 'Музыка: вкл' : 'Музыка: выкл';
    button.setAttribute('aria-pressed', String(on));
  }

  renderLevelGrid() {
    const grid = document.getElementById('level-grid');
    const total = document.getElementById('total-stars');
    const collection = document.getElementById('levels-collection');
    if (collection) {
      const active = activeCollection();
      collection.textContent = `Коллекция «${active.name}» · ${ACTIVE_LEVELS.length} столов`;
    }
    if (!grid) return;
    grid.textContent = '';
    if (total) total.textContent = String(this.progress.totalStars);

    for (const level of ACTIVE_LEVELS) {
      const unlocked = this.progress.isUnlocked(level.id);
      const stats = this.progress.levelStats(level.id);

      const card = el('button', `level-card${unlocked ? '' : ' is-locked'}`);
      card.type = 'button';
      card.disabled = !unlocked;
      card.setAttribute('aria-label', `Уровень ${level.id}: ${level.name}`);

      const canvas = document.createElement('canvas');
      card.appendChild(canvas);

      const meta = el('div', 'level-meta');
      meta.appendChild(el('span', 'level-index', String(level.id)));
      meta.appendChild(el('span', 'level-title', level.name));

      const stars = el('span', 'level-stars');
      for (let i = 0; i < 3; i++) {
        const star = el('span', i < stats.stars ? 'earned' : '', '★');
        stars.appendChild(star);
      }
      meta.appendChild(stars);
      card.appendChild(meta);
      card.appendChild(el('p', 'level-sub', unlocked ? level.subtitle : 'Заблокировано'));

      card.addEventListener('click', () => {
        if (!unlocked) return;
        this.audio.unlock();
        this.audio.playUi('select');
        this.callbacks.onStartLevel(level.id);
      });

      grid.appendChild(card);

      // Thumbnails are drawn after layout so the canvas has its real size.
      requestAnimationFrame(() => {
        try {
          renderThumbnail(canvas, level);
        } catch {
          /* a broken preview must never block level selection */
        }
      });
    }
  }

  buildBallTray(level) {
    const tray = document.getElementById('ball-tray');
    if (!tray) return;
    tray.textContent = '';
    this.chips.clear();

    for (const definition of level.balls) {
      const color = BALL_COLORS[definition.number] ?? '#cccccc';
      const chip = el('span', 'ball-chip');
      chip.style.setProperty('--chip-color', color);
      if (isStriped(definition.number)) {
        chip.classList.add('is-striped');
      } else {
        chip.style.background = color;
      }
      chip.appendChild(el('span', '', String(definition.number)));
      chip.title = `Шар ${definition.number}`;
      tray.appendChild(chip);
      this.chips.set(definition.number, chip);
    }
  }

  syncHud(session) {
    if (!session) return;
    const timer = document.getElementById('hud-timer');
    if (timer) {
      const text = formatTime(session.timeLeft);
      if (text !== this.lastTimerText) {
        timer.textContent = text;
        this.lastTimerText = text;
      }
      timer.classList.toggle('is-low', session.timeLeft <= 20);
    }

    for (const ball of session.objectBalls) {
      const chip = this.chips.get(ball.number);
      if (!chip) continue;
      const gone = ball.state === 'pocketed';
      if (chip.classList.contains('is-pocketed') !== gone) {
        chip.classList.toggle('is-pocketed', gone);
      }
    }
  }

  closeOverlay() {
    if (!this.overlay) return;
    this.overlay.hidden = true;
    this.overlayCard.textContent = '';
  }

  /**
   * @param {{title:string, subtitle?:string, stars?:number, stats?:{label:string,value:string}[],
   *          actions:{label:string, variant?:string, onClick:Function}[]}} config
   */
  openOverlay(config) {
    if (!this.overlay || !this.overlayCard) return;
    const card = this.overlayCard;
    card.textContent = '';

    card.appendChild(el('h3', '', config.title));
    if (config.subtitle) card.appendChild(el('p', '', config.subtitle));

    if (typeof config.stars === 'number') {
      const row = el('div', 'result-stars');
      for (let i = 0; i < 3; i++) {
        const star = el('span', `star${i < config.stars ? ' is-earned' : ''}`, '★');
        star.style.animationDelay = `${i * 0.1}s`;
        row.appendChild(star);
      }
      card.appendChild(row);
    }

    if (config.stats?.length) {
      const stats = el('div', 'result-stats');
      for (const item of config.stats) {
        const block = el('div', 'stat');
        block.appendChild(el('span', 'stat-label', item.label));
        block.appendChild(el('span', 'stat-value', item.value));
        stats.appendChild(block);
      }
      card.appendChild(stats);
    }

    const actions = el('div', 'overlay-actions');
    for (const action of config.actions ?? []) {
      const button = el('button', `btn ${action.variant === 'primary' ? 'btn-primary' : 'btn-ghost'}`, action.label);
      button.type = 'button';
      button.addEventListener('click', () => {
        this.audio.playUi('click');
        action.onClick();
      });
      actions.appendChild(button);
    }
    card.appendChild(actions);

    this.overlay.hidden = false;
  }

  get overlayOpen() {
    return Boolean(this.overlay && !this.overlay.hidden);
  }
}
