/**
 * Application entry point: wires audio, progress, screens, renderer, input and
 * the session together and owns the single animation loop.
 */

import './styles/main.css';

import { AudioEngine } from './audio/audioEngine.js';
import { MusicPlayer } from './audio/musicPlayer.js';
import { formatTime } from './core/math.js';
import { ACTIVE_LEVELS, getLevel, levelCount } from './game/collections.js';
import { Progress } from './game/progress.js';
import { GameSession } from './game/session.js';
import { AimController } from './game/input.js';
import { validateLevel } from './game/validateLevel.js';
import { GameRenderer } from './render/renderer.js';
import { Starfield } from './render/starfield.js';
import { Screens } from './ui/screens.js';

const MAX_LEVEL = levelCount();
const PERF_WINDOW = 120;

/**
 * Frame statistics for the animation loop.
 * Plain numbers only: it records what the loop already knows, so measuring
 * the frame rate can never change the frame rate.
 */
const perf = {
  frames: 0,
  index: 0,
  filled: 0,
  frameMs: new Array(PERF_WINDOW).fill(0),
  updateMs: 0,
  renderMs: 0,
  record(frameMs, updateMs, renderMs) {
    this.frames += 1;
    this.frameMs[this.index] = frameMs;
    this.index = (this.index + 1) % PERF_WINDOW;
    if (this.filled < PERF_WINDOW) this.filled += 1;
    this.updateMs = updateMs;
    this.renderMs = renderMs;
  },
  snapshot() {
    if (!this.filled) return { frames: 0, fps: 0, avgMs: 0, p95Ms: 0, maxMs: 0, updateMs: 0, renderMs: 0 };
    const values = this.frameMs.slice(0, this.filled).sort((a, b) => a - b);
    const total = values.reduce((sum, value) => sum + value, 0);
    const avgMs = total / values.length;
    return {
      frames: this.frames,
      fps: avgMs > 0 ? 1000 / avgMs : 0,
      avgMs,
      p95Ms: values[Math.min(values.length - 1, Math.floor(values.length * 0.95))],
      maxMs: values[values.length - 1],
      updateMs: this.updateMs,
      renderMs: this.renderMs,
    };
  },
  reset() {
    this.frames = 0;
    this.index = 0;
    this.filled = 0;
    this.frameMs.fill(0);
  },
};

function safeStorage() {
  try {
    const key = '__cosmic_billiards_probe__';
    window.localStorage.setItem(key, '1');
    window.localStorage.removeItem(key);
    return window.localStorage;
  } catch {
    return null;
  }
}

function boot() {
  const starfieldCanvas = document.getElementById('starfield');
  const tableCanvas = document.getElementById('table-canvas');
  if (!starfieldCanvas || !tableCanvas) return;

  const audio = new AudioEngine();
  const progress = new Progress(safeStorage(), ACTIVE_LEVELS.map((level) => level.id));
  audio.setVolume(progress.data.audio.volume);
  audio.setMuted(progress.data.audio.muted);
  audio.setMusicVolume(progress.data.audio.volume);

  const music = new MusicPlayer({
    bus: audio,
    volume: progress.data.audio.volume,
    enabled: progress.data.audio.music,
  });

  const starfield = new Starfield(starfieldCanvas, {
    meteorCanvas: document.getElementById('meteors'),
  });
  const renderer = new GameRenderer(tableCanvas);

  const state = {
    screen: 'menu',
    session: null,
    level: null,
    resultHandled: false,
  };

  const goToMenu = () => {
    endSession();
    state.screen = 'menu';
    screens.showMenu();
  };

  const goToLevels = () => {
    endSession();
    state.screen = 'levels';
    screens.showLevels();
  };

  const screens = new Screens({
    progress,
    audio,
    callbacks: {
      onStartLevel: (levelId) => startLevel(levelId),
      onPause: () => togglePause(),
      onExitToMenu: () => {
        audio.playUi('back');
        goToMenu();
      },
      onOpenLevels: () => goToLevels(),
      onToggleSound: () => {
        const nextMuted = !progress.data.audio.muted;
        progress.setAudio(progress.data.audio.volume, nextMuted, progress.data.audio.music);
        audio.setMuted(nextMuted);
        screens.updateSoundButton();
        audio.playUi('click');
      },
      onToggleMusic: () => {
        const nextMusic = !progress.data.audio.music;
        progress.setAudio(progress.data.audio.volume, progress.data.audio.muted, nextMusic);
        music.setEnabled(nextMusic);
        screens.updateMusicButton();
        audio.playUi('click');
      },
      onStartMusic: () => music.start(),
    },
  });

  const controller = new AimController({
    canvas: tableCanvas,
    renderer,
    getSession: () => (state.screen === 'game' ? state.session : null),
    onInteract: () => audio.unlock(),
  });
  controller.attach();

  function handleEvent(event) {
    switch (event.type) {
      case 'shot':
        audio.playShot(event.power);
        break;
      case 'ball':
        audio.playBallImpact(event.impact);
        break;
      case 'rail':
        audio.playRailImpact(event.impact);
        break;
      case 'obstacle':
        audio.playObstacleImpact(event.impact);
        break;
      case 'pocket':
        audio.playPocket();
        break;
      case 'pocket-drop':
        audio.playPocketDrop();
        break;
      case 'cue-respawn':
        audio.playUi('back');
        break;
      case 'charge-cancelled':
        audio.playUi('hover');
        break;
      default:
        break;
    }
  }

  function startLevel(levelId) {
    const level = getLevel(levelId);
    if (!level) return;

    const validation = validateLevel(level);
    if (validation.errors.length) {
      console.warn(`[CosmicBilliards] level ${level.id} failed validation`, validation.errors);
      screens.openOverlay({
        title: 'Стол недоступен',
        subtitle: 'Геометрия уровня повреждена. Выберите другой стол.',
        actions: [{ label: 'В меню', variant: 'primary', onClick: () => screens.showMenu() }],
      });
      return;
    }

    endSession();
    audio.unlock();
    music.start();

    state.level = level;
    state.session = new GameSession(level, { onEvent: handleEvent });
    state.resultHandled = false;
    state.screen = 'game';

    controller.reset();
    screens.showGame(level);
    renderer.resize();
    renderer.fit(state.session.table);
    audio.playLevelStart();
  }

  function endSession() {
    state.session = null;
    state.level = null;
    state.resultHandled = false;
    controller.reset();
  }

  function togglePause() {
    const session = state.session;
    if (!session) return;

    if (session.state === 'paused') {
      session.resume();
      audio.playResume();
      screens.closeOverlay();
      return;
    }

    if (!session.isPlaying) return;
    session.pause();
    audio.playPause();
    screens.openOverlay({
      title: 'Пауза',
      subtitle: `${state.level.id}. ${state.level.name}`,
      actions: [
        {
          label: 'Продолжить',
          variant: 'primary',
          onClick: () => {
            session.resume();
            audio.playResume();
            screens.closeOverlay();
          },
        },
        { label: 'Заново', onClick: () => startLevel(state.level.id) },
        { label: 'В меню', onClick: goToMenu },
      ],
    });
  }

  function onSessionFinished(session) {
    if (state.resultHandled) return;
    state.resultHandled = true;

    const result = session.result;
    const level = state.level;
    if (!result || !level) return;

    if (result.won) {
      const improved = progress.recordResult(level.id, {
        stars: result.stars,
        timeLeft: result.timeLeft,
        shots: result.shots,
      });
      audio.playWin();
      for (let i = 0; i < result.stars; i++) setTimeout(() => audio.playStar(i), 420 + i * 150);
      if (level.id < MAX_LEVEL) setTimeout(() => audio.playUnlock(), 1000);

      if (level.id >= MAX_LEVEL) {
        // Finishing the last table goes straight to the campaign summary.
        showCampaignSummary(result);
        return;
      }

      const actions = [
        { label: 'Повторить', onClick: () => startLevel(level.id) },
        {
          label: 'Следующий уровень',
          variant: 'primary',
          onClick: () => startLevel(level.id + 1),
        },
      ];

      screens.openOverlay({
        title: 'Уровень пройден',
        subtitle: improved ? 'Новый лучший результат!' : level.name,
        stars: result.stars,
        stats: [
          { label: 'Звёзды', value: `${result.stars} / 3` },
          { label: 'Время', value: formatTime(result.timeLeft) },
          { label: 'Удары', value: String(result.shots) },
        ],
        actions,
      });
      return;
    }

    audio.playLose();
    screens.openOverlay({
      title: 'Время вышло',
      subtitle: `Осталось шаров: ${session.remainingBalls.length}`,
      stats: [
        { label: 'Шары', value: String(session.remainingBalls.length) },
        { label: 'Удары', value: String(result.shots) },
      ],
      actions: [
        { label: 'Повторить', variant: 'primary', onClick: () => startLevel(level.id) },
        { label: 'В меню', onClick: goToMenu },
      ],
    });
  }

  function showCampaignSummary(finalResult) {
    screens.openOverlay({
      title: 'Кампания пройдена',
      subtitle: 'Все десять столов покорены. Отличная работа, пилот.',
      stars: finalResult ? finalResult.stars : undefined,
      stats: finalResult
        ? [
          { label: 'Всего звёзд', value: `${progress.totalStars} / ${MAX_LEVEL * 3}` },
          { label: 'Время', value: formatTime(finalResult.timeLeft) },
          { label: 'Удары', value: String(finalResult.shots) },
        ]
        : [
          { label: 'Звёзды', value: `${progress.totalStars} / ${MAX_LEVEL * 3}` },
          { label: 'Столов', value: String(MAX_LEVEL) },
        ],
      actions: [
        { label: 'Выбор уровня', variant: 'primary', onClick: goToLevels },
        { label: 'В меню', onClick: goToMenu },
      ],
    });
  }

  // Volume slider.
  const slider = document.getElementById('volume-slider');
  if (slider) {
    slider.addEventListener('input', (event) => {
      const value = Number(event.target.value) / 100;
      progress.setAudio(value, progress.data.audio.muted, progress.data.audio.music);
      audio.setVolume(value);
      music.setVolume(value);
      if (!progress.data.audio.muted) audio.playUi('hover');
      screens.updateSoundButton();
    });
  }

  // Resize handling.
  const syncViewport = () => {
    starfield.resize();
    renderer.resize();
    if (state.session) renderer.fit(state.session.table);
    renderer.invalidateTable();
  };

  window.addEventListener('resize', syncViewport);

  // The canvas is resized by layout, never by the animation loop: reading the
  // layout every frame was one of the things stalling the render pipeline.
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(syncViewport);
    observer.observe(tableCanvas);
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.screen === 'game') {
      event.preventDefault();
      togglePause();
    }
  });

  // Audio must be unlocked by a real gesture.
  const unlockOnce = () => {
    audio.unlock();
    // Browsers only allow audible playback after a real gesture; this is the one
    // place where the music is started by the player's first interaction.
    music.start();
    window.removeEventListener('pointerdown', unlockOnce);
    window.removeEventListener('keydown', unlockOnce);
  };
  window.addEventListener('pointerdown', unlockOnce);
  window.addEventListener('keydown', unlockOnce);

  state.screen = 'menu';
  screens.showMenu();
  screens.updateSoundButton();
  screens.updateMusicButton();

  let lastTimestamp = performance.now();

  function frame(timestamp) {
    const frameMs = Math.max(0, timestamp - lastTimestamp);
    const delta = Math.min(0.05, frameMs / 1000);
    lastTimestamp = timestamp;

    starfield.update(delta);
    starfield.draw();

    let updateMs = 0;
    let renderMs = 0;
    if (state.screen === 'game' && state.session) {
      const session = state.session;
      const beforeUpdate = performance.now();
      session.update(delta);
      const afterUpdate = performance.now();
      // Render between fixed steps: physics stays deterministic while the
      // picture blends the last two steps, so motion is never quantised.
      renderer.render(session, delta, session.world.alpha);
      const afterRender = performance.now();
      updateMs = afterUpdate - beforeUpdate;
      renderMs = afterRender - afterUpdate;
      screens.syncHud(session);
      if (session.isOver) onSessionFinished(session);
    }

    perf.record(frameMs, updateMs, renderMs);
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);

  // PWA: install the offline worker after the first paint. A new version is
  // activated immediately; reload once so the page runs the new modules too.
  // The controller guard keeps the very first install from reloading in a loop.
  // Only production registers it: dev modules change constantly and the built
  // worker precaches the hashed bundle. BASE_URL keeps it inside the Pages
  // sub-path when the game is published under /REPOSITORY/.
  if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch((error) => console.warn('[CosmicBilliards] service worker failed:', error.message));

    const hadController = Boolean(navigator.serviceWorker.controller);
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // Only an *update* reloads: the first install has no controller yet.
      if (refreshing || !hadController || !navigator.serviceWorker.controller) return;
      refreshing = true;
      window.location.reload();
    });
  }

  // Expose a tiny surface for browser-level smoke tests.
  window.__cosmicBilliards = {
    startLevel,
    renderer,
    perf,
    syncViewport,
    get state() {
      return state;
    },
    get progress() {
      return progress;
    },
    get audio() {
      return audio;
    },
    get music() {
      return music;
    },
    get starfield() {
      return starfield;
    },
  };
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
