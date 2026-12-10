/**
 * DOM interface: main menu, level select, settings, in-game HUD and overlays.
 *
 * The canvas never sits on top of these elements — they are real DOM controls
 * stacked above the board, so every button receives its click. All visible
 * copy goes through the localisation layer; only table names (proper nouns)
 * stay as authored.
 */

import { formatTime } from '../core/math.js';
import { getLevel, ACTIVE_LEVELS, activeCollection } from '../game/collections.js';
import { BALL_COLORS, isStriped } from '../game/levels.js';
import { renderThumbnail } from '../render/thumbnail.js';
import { applyTranslations, portalHref, t } from '../i18n.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function collectionKey(collection) {
  const id = collection?.id ?? 'campaign';
  return `collection${id.charAt(0).toUpperCase()}${id.slice(1)}`;
}

export class Screens {
  constructor({ progress, audio, callbacks }) {
    this.progress = progress;
    this.audio = audio;
    this.callbacks = callbacks;
    this.current = 'menu';
    this.chips = new Map();
    this.lastTimerText = '';
    this.leaveTimer = null;
    this.overlay = document.getElementById('overlay');
    this.overlayCard = document.getElementById('overlay-card');
    this.lastFocus = null;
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
      this.callbacks.onQuickPlay?.();
    });
    on('btn-campaign', () => {
      this.audio.unlock();
      this.audio.playUi('click');
      this.callbacks.onStartMusic?.();
      this.callbacks.onOpenLevels?.();
    });
    on('btn-settings', () => {
      this.audio.unlock();
      this.audio.playUi('click');
      this.callbacks.onOpenSettings?.();
    });
    on('btn-settings-back', () => {
      this.audio.playUi('back');
      this.callbacks.onCloseSettings?.();
    });
    on('btn-settings-done', () => {
      this.audio.playUi('back');
      this.callbacks.onCloseSettings?.();
    });
    on('btn-levels-back', () => {
      this.callbacks.onExitToMenu?.();
    });
    on('btn-pause', () => this.callbacks.onPause?.());
    on('btn-to-menu', () => this.callbacks.onExitToMenu?.());
    on('btn-sound', () => this.callbacks.onToggleSound?.());
    on('btn-music', () => this.callbacks.onToggleMusic?.());
    on('btn-fullscreen', () => this.callbacks.onToggleFullscreen?.());
    on('btn-fullscreen-hud', () => this.callbacks.onToggleFullscreen?.());

    // Every language badge (menu, settings, desktop gate) shares one handler.
    document.querySelectorAll('[data-lang]').forEach((button) => {
      button.addEventListener('click', () => {
        const lang = button.getAttribute('data-lang');
        if (lang === this.currentLang()) return;
        this.audio.playUi('click');
        this.callbacks.onSetLanguage?.(lang);
      });
    });

    // Hover feedback only when the pointer actually enters a control.
    document.addEventListener('pointerover', (event) => {
      const target = event.target.closest?.('.btn, .switch, .level-card');
      if (!target || target.disabled || target.classList.contains('is-locked')) return;
      if (target.contains(event.relatedTarget)) return;
      this.audio.playUi('hover');
    });
  }

  // --- Language ---------------------------------------------------------

  currentLang() {
    return this.progress.data.language ?? 'en';
  }

  applyLanguage() {
    const lang = this.currentLang();
    applyTranslations(lang);

    const description = document.querySelector('meta[name="description"]');
    if (description) description.setAttribute('content', t(lang, 'metaDescription'));

    this.updateLanguageButtons();
    this.updateProgressCard();
    this.updateAudioControls();
    this.updateSwitchLabels();
    this.updateFullscreenControls(Boolean(document.fullscreenElement));
    this.updateBallChipLabels();
    document.querySelectorAll('.portal-link').forEach((link) => {
      link.setAttribute('href', portalHref(lang));
    });
    if (this.current === 'levels') this.renderLevelGrid();
  }

  updateLanguageButtons() {
    const lang = this.currentLang();
    document.querySelectorAll('[data-lang]').forEach((button) => {
      const active = button.getAttribute('data-lang') === lang;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
  }

  // --- Screen switching -------------------------------------------------

  setActiveScreen(name) {
    const next = document.getElementById(`screen-${name}`);
    if (!next) return;
    if (this.current === name && next.classList.contains('is-active')) return;

    if (this.leaveTimer) {
      clearTimeout(this.leaveTimer);
      this.leaveTimer = null;
    }
    // A rapid second navigation must not leave two ghosts behind.
    document.querySelectorAll('.screen.is-leaving').forEach((node) => node.classList.remove('is-leaving'));

    // Keep inactive screens out of the tab order and assistive tree while
    // they are transparent, so only the visible screen is interactive.
    document.querySelectorAll('.screen').forEach((node) => {
      node.inert = true;
      node.setAttribute('aria-hidden', 'true');
    });

    const previous = document.querySelector('.screen.is-active');
    if (previous && previous !== next) {
      previous.classList.remove('is-active');
      previous.classList.add('is-leaving');
      this.leaveTimer = setTimeout(() => {
        previous.classList.remove('is-leaving');
        this.leaveTimer = null;
      }, 260);
    }

    next.classList.remove('is-leaving');
    next.classList.add('is-active');
    next.inert = false;
    next.setAttribute('aria-hidden', 'false');
    this.current = name;
    this.syncPortalVisibility();
  }

  // The Cosmic Games portal button lives only on the main menu: starting a
  // level, the level grid, settings and every in-game state hide it, and it
  // returns as soon as the player is back in the menu. (On the mobile gate
  // it stays visible via the body.is-gated rule in CSS.)
  syncPortalVisibility() {
    document.body.classList.toggle('portal-visible', this.current === 'menu');
  }

  showMenu() {
    this.closeOverlay();
    this.applyLanguage();
    this.setActiveScreen('menu');
  }

  showLevels() {
    this.closeOverlay();
    this.applyLanguage();
    this.setActiveScreen('levels');
    // Built after the screen is laid out so every thumbnail canvas has a size.
    this.renderLevelGrid();
  }

  showSettings() {
    this.applyLanguage();
    this.setActiveScreen('settings');
  }

  showGame(level) {
    this.closeOverlay();
    const levelLabel = document.getElementById('hud-level');
    const nameLabel = document.getElementById('hud-level-name');
    if (levelLabel) levelLabel.textContent = String(level.id);
    if (nameLabel) nameLabel.textContent = level.name;
    this.buildBallTray(level);
    this.lastTimerText = '';
    this.setActiveScreen('game');
  }

  /** Returns to the table without rebuilding the HUD (used after settings). */
  returnToGame() {
    this.setActiveScreen('game');
  }

  // --- Menu progress card -----------------------------------------------

  updateProgressCard() {
    const lang = this.currentLang();
    const ids = this.progress.levelIds;
    const total = ids.length || ACTIVE_LEVELS.length || 20;
    const done = ids.filter((id) => this.progress.levelStats(id).completed).length;
    const lastId = Math.max(...ids);
    const currentId = Math.min(lastId, Math.max(1, this.progress.data.unlocked ?? 1));
    const current = getLevel(currentId) ?? ACTIVE_LEVELS[0];
    const next = currentId < lastId ? getLevel(currentId + 1) : null;

    const setText = (id, value) => {
      const node = document.getElementById(id);
      if (node) node.textContent = value;
    };
    const stars = this.progress.totalStars;
    const pct = total ? Math.round((done / total) * 100) : 0;

    setText('progress-level', String(currentId));
    setText('progress-current-name', current?.name ?? '');
    setText('progress-completed', String(done));
    setText('progress-next', next ? next.name : t(lang, 'campaignComplete'));
    setText('progress-stars', String(stars));
    setText('progress-sub', t(lang, 'progressSub', { done, total }));

    const fill = document.getElementById('progress-fill');
    if (fill) fill.style.width = `${pct}%`;
    const bar = document.getElementById('progress-bar');
    if (bar) bar.setAttribute('aria-valuenow', String(pct));
  }

  // --- Level grid -------------------------------------------------------

  renderLevelGrid() {
    const lang = this.currentLang();
    const grid = document.getElementById('level-grid');
    if (!grid) return;

    const collection = activeCollection();
    const collectionName = t(lang, collectionKey(collection));
    const total = ACTIVE_LEVELS.length;

    const collectionLabel = document.getElementById('levels-collection');
    if (collectionLabel) {
      collectionLabel.textContent = t(lang, 'levelsSub', {
        collection: collectionName,
        count: total,
      });
    }
    const stars = document.getElementById('total-stars');
    if (stars) stars.textContent = String(this.progress.totalStars);
    const starsMax = document.getElementById('total-stars-max');
    if (starsMax) starsMax.textContent = String(total * 3);
    const starsTotal = document.getElementById('levels-stars');
    if (starsTotal) {
      starsTotal.setAttribute('title', t(lang, 'totalStars', { stars: this.progress.totalStars }));
    }

    grid.textContent = '';
    for (const level of ACTIVE_LEVELS) {
      const unlocked = this.progress.isUnlocked(level.id);
      const stats = this.progress.levelStats(level.id);
      const subtitle = lang === 'en' ? (level.subtitleEn ?? level.subtitle) : level.subtitle;

      const card = el('button', `level-card${unlocked ? '' : ' is-locked'}`);
      card.type = 'button';
      card.disabled = !unlocked;
      card.setAttribute(
        'aria-label',
        unlocked
          ? t(lang, 'levelCardLabel', { id: level.id, name: level.name })
          : t(lang, 'levelLockedLabel', { id: level.id }),
      );

      const canvas = document.createElement('canvas');
      card.appendChild(canvas);

      const meta = el('div', 'level-meta');
      meta.appendChild(el('span', 'level-index', String(level.id)));
      meta.appendChild(el('span', 'level-title', level.name));

      const starsRow = el('span', 'level-stars');
      starsRow.setAttribute('role', 'img');
      starsRow.setAttribute('aria-label', t(lang, 'starsEarned', { stars: stats.stars }));
      for (let i = 0; i < 3; i++) {
        const star = el('span', i < stats.stars ? 'earned' : '', '★');
        star.setAttribute('aria-hidden', 'true');
        starsRow.appendChild(star);
      }
      meta.appendChild(starsRow);
      card.appendChild(meta);
      card.appendChild(el('p', 'level-sub', unlocked ? subtitle : t(lang, 'locked')));

      if (!unlocked) {
        const lock = el('span', 'level-lock');
        lock.setAttribute('aria-hidden', 'true');
        lock.appendChild(el('span', 'lock-icon'));
        card.appendChild(lock);
      }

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

  // --- HUD --------------------------------------------------------------

  buildBallTray(level) {
    const tray = document.getElementById('ball-tray');
    if (!tray) return;
    tray.textContent = '';
    this.chips.clear();

    for (const definition of level.balls) {
      const color = BALL_COLORS[definition.number] ?? '#cccccc';
      const chip = el('span', 'ball-chip');
      chip.dataset.number = String(definition.number);
      chip.style.setProperty('--chip-color', color);
      if (isStriped(definition.number)) {
        chip.classList.add('is-striped');
      } else {
        chip.style.background = color;
      }
      chip.appendChild(el('span', '', String(definition.number)));
      chip.title = t(this.currentLang(), 'ballLabel', { number: definition.number });
      chip.setAttribute('aria-label', chip.title);
      tray.appendChild(chip);
      this.chips.set(definition.number, chip);
    }
  }

  updateBallChipLabels() {
    const lang = this.currentLang();
    for (const [number, chip] of this.chips) {
      const pocketed = chip.classList.contains('is-pocketed');
      const label = t(lang, pocketed ? 'ballPocketed' : 'ballLabel', { number });
      chip.title = label;
      chip.setAttribute('aria-label', label);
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
        const label = t(this.currentLang(), gone ? 'ballPocketed' : 'ballLabel', {
          number: ball.number,
        });
        chip.title = label;
        chip.setAttribute('aria-label', label);
      }
    }
  }

  // --- Settings ---------------------------------------------------------

  setSwitch(buttonId, checked) {
    const node = document.getElementById(buttonId);
    if (!node) return;
    node.setAttribute('aria-checked', String(Boolean(checked)));
    const state = node.querySelector('.switch-state');
    if (state) state.textContent = t(this.currentLang(), checked ? 'on' : 'off');
  }

  updateSwitchLabels() {
    for (const id of ['btn-sound', 'btn-music', 'btn-fullscreen']) {
      const node = document.getElementById(id);
      if (!node) continue;
      const checked = node.getAttribute('aria-checked') === 'true';
      const state = node.querySelector('.switch-state');
      if (state) state.textContent = t(this.currentLang(), checked ? 'on' : 'off');
    }
  }

  updateSoundSwitch() {
    this.setSwitch('btn-sound', !this.progress.data.audio.muted);
  }

  updateMusicSwitch() {
    this.setSwitch('btn-music', this.progress.data.audio.music !== false);
  }

  updateFullscreenControls(fullscreen) {
    const lang = this.currentLang();
    this.setSwitch('btn-fullscreen', fullscreen);

    const hud = document.getElementById('btn-fullscreen-hud');
    if (hud) {
      hud.setAttribute('aria-pressed', String(fullscreen));
      const label = t(lang, fullscreen ? 'fullscreenExit' : 'fullscreenEnter');
      hud.title = label;
      hud.setAttribute('aria-label', label);
    }
    const settings = document.getElementById('btn-fullscreen');
    if (settings) {
      settings.title = t(lang, fullscreen ? 'fullscreenExit' : 'fullscreenEnter');
    }
  }

  updateAudioControls() {
    const { volume, musicVolume } = this.progress.data.audio;
    this.setSlider('sfx-volume', volume, 'sfx-volume-value');
    if (typeof musicVolume === 'number') {
      this.setSlider('music-volume', musicVolume, 'music-volume-value');
    }
    this.updateSoundSwitch();
    this.updateMusicSwitch();
  }

  setSlider(inputId, value, outputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const pct = Math.max(0, Math.min(100, Math.round((Number(value) || 0) * 100)));
    input.value = String(pct);
    input.style.setProperty('--fill', `${pct}%`);
    const output = document.getElementById(outputId);
    if (output) output.textContent = `${pct}%`;
  }

  setFullscreenSupported(supported) {
    for (const id of ['btn-fullscreen', 'btn-fullscreen-hud']) {
      const node = document.getElementById(id);
      if (!node) continue;
      node.disabled = !supported;
      node.setAttribute('aria-disabled', String(!supported));
    }
  }

  // --- Overlays ---------------------------------------------------------

  closeOverlay() {
    if (!this.overlay) return;
    this.overlay.hidden = true;
    this.overlay.dataset.kind = '';
    this.overlayCard.textContent = '';
    if (this.lastFocus && typeof this.lastFocus.focus === 'function' && this.lastFocus.isConnected) {
      this.lastFocus.focus({ preventScroll: true });
    }
    this.lastFocus = null;
  }

  /**
   * @param {{title:string, subtitle?:string, kind?:string, stars?:number,
   *          stats?:{label:string,value:string}[], actions:{label:string, variant?:string, onClick:Function}[]}} config
   */
  openOverlay(config) {
    if (!this.overlay || !this.overlayCard) return;
    const card = this.overlayCard;
    this.lastFocus = document.activeElement;
    card.textContent = '';

    const title = el('h3', '', config.title);
    title.id = 'overlay-title';
    card.appendChild(title);
    if (config.subtitle) card.appendChild(el('p', '', config.subtitle));

    if (typeof config.stars === 'number') {
      const row = el('div', 'result-stars');
      row.setAttribute('aria-hidden', 'true');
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
    let firstButton = null;
    for (const action of config.actions ?? []) {
      const button = el('button', `btn ${action.variant === 'primary' ? 'btn-primary' : 'btn-ghost'}`, action.label);
      button.type = 'button';
      button.addEventListener('click', () => {
        this.audio.playUi('click');
        action.onClick();
      });
      if (!firstButton) firstButton = button;
      actions.appendChild(button);
    }
    card.appendChild(actions);

    this.overlay.dataset.kind = config.kind ?? '';
    this.overlay.hidden = false;
    if (firstButton) firstButton.focus({ preventScroll: true });
  }

  get overlayOpen() {
    return Boolean(this.overlay && !this.overlay.hidden);
  }

  get overlayKind() {
    return this.overlay?.dataset.kind ?? '';
  }
}
