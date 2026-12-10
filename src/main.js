/**
 * Application entry point: wires audio, progress, screens, renderer, input and
 * the session together and owns the single animation loop.
 *
 * Navigation lives here because it has to coordinate the game session, the
 * pause overlay, settings (which can be opened from two places) and the
 * desktop-only gate. Screens only draws what it is told to draw.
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
import { applyTranslations, t, resolveLanguage, languageFromSearch, portalHref, DEFAULT_LANGUAGE } from './i18n.js';
import { loadCdnTracks } from './audio/tracks.js';

const MAX_LEVEL = levelCount();
const MIN_DESKTOP_WIDTH = 768;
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
  // URL locale (set by the early boot script) wins over the saved preference,
  // which wins over the English default.
  const bootLang = resolveLanguage(
    languageFromSearch(window.location.search) ?? document.documentElement.dataset.langBoot,
    progress.data.language,
  );
  if (bootLang !== progress.data.language) progress.setLanguage(bootLang);
  audio.setVolume(progress.data.audio.volume);
  audio.setMuted(progress.data.audio.muted);

  const music = new MusicPlayer({
    bus: audio,
    volume: progress.data.audio.musicVolume,
    enabled: progress.data.audio.music,
  });
  // Centralised playlist: loaded from the shared CDN_TRACKS export; the game
  // keeps running silently if that module is unreachable (see tracks.js).
  loadCdnTracks().then((tracks) => { if (tracks.length) music.setTracks(tracks); }).catch(() => {});

  const desktopQuery = window.matchMedia(`(min-width: ${MIN_DESKTOP_WIDTH}px)`);
  const fullscreenSupported = typeof document.documentElement.requestFullscreen === 'function';

  // The saved language is applied before the first interaction, so a returning
  // player never sees a flash of the other language.
  applyTranslations(progress.data.language ?? DEFAULT_LANGUAGE);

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

  let settingsReturn = 'menu';
  let gatePaused = false;
  let viewportFrame = 0;

  const screens = new Screens({
    progress,
    audio,
    callbacks: {
      onStartLevel: (levelId) => startLevel(levelId),
      onQuickPlay: () => startLevel(currentLevelId()),
      onPause: () => togglePause(),
      onExitToMenu: () => {
        audio.playUi('back');
        goToMenu();
      },
      onOpenLevels: () => goToLevels(),
      onOpenSettings: () => openSettings('menu'),
      onCloseSettings: () => closeSettings(),
      onSetLanguage: (lang) => setLanguage(lang),
      onToggleFullscreen: () => toggleFullscreen(),
      onToggleSound: () => toggleSound(),
      onToggleMusic: () => toggleMusic(),
      onStartMusic: () => music.start(),
    },
  });

  const controller = new AimController({
    canvas: tableCanvas,
    renderer,
    getSession: () => (state.screen === 'game' && !isGated() ? state.session : null),
    onInteract: () => audio.unlock(),
  });
  controller.attach();

  // --- Navigation -------------------------------------------------------

  function tLang(key, params) {
    return t(progress.data.language ?? DEFAULT_LANGUAGE, key, params);
  }

  function isGated() {
    return !desktopQuery.matches;
  }

  function currentLevelId() {
    const lastId = Math.max(...progress.levelIds);
    return Math.min(lastId, Math.max(1, progress.data.unlocked ?? 1));
  }

  function endSession() {
    state.session = null;
    state.level = null;
    state.resultHandled = false;
    controller.reset();
  }

  function goToMenu() {
    endSession();
    state.screen = 'menu';
    screens.showMenu();
  }

  function goToLevels() {
    endSession();
    state.screen = 'levels';
    screens.showLevels();
  }

  function startLevel(levelId) {
    const level = getLevel(levelId);
    if (!level) return;

    const validation = validateLevel(level);
    if (validation.errors.length) {
      console.warn(`[CosmicBilliards] level ${level.id} failed validation`, validation.errors);
      screens.openOverlay({
        kind: 'error',
        title: tLang('levelUnavailableTitle'),
        subtitle: tLang('levelUnavailableText'),
        actions: [{ label: tLang('toMenu'), variant: 'primary', onClick: goToMenu }],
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
    screens.updateFullscreenControls(Boolean(document.fullscreenElement));

    syncViewport();
    requestAnimationFrame(syncViewport);
    audio.playLevelStart();
  }

  // --- Settings ---------------------------------------------------------

  function openSettings(returnTo) {
    settingsReturn = state.screen === 'game' ? 'pause' : (returnTo ?? 'menu');
    screens.closeOverlay();
    state.screen = 'settings';
    screens.showSettings();
  }

  function closeSettings() {
    if (settingsReturn === 'pause' && state.session) {
      state.screen = 'game';
      screens.returnToGame();
      requestAnimationFrame(syncViewport);
      if (state.session.state === 'paused') openPauseOverlay();
      return;
    }
    goToMenu();
  }

  function setLanguage(lang) {
    if (lang !== 'ru' && lang !== 'en') return;
    progress.setLanguage(lang);
    // Keep the URL shareable in the chosen language without reloading.
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('lang', lang);
      window.history.replaceState(window.history.state, '', url);
    } catch { /* history may be unavailable (e.g. file://) */ }
    screens.applyLanguage();
    syncPortalLink();
  }

  function syncPortalLink() {
    const lang = progress.data.language ?? DEFAULT_LANGUAGE;
    document.querySelectorAll('.portal-link').forEach((link) => {
      link.setAttribute('href', portalHref(lang));
    });
  }

  function toggleSound() {
    const { volume, muted, music: musicOn, musicVolume } = progress.data.audio;
    const nextMuted = !muted;
    progress.setAudio(volume, nextMuted, musicOn, musicVolume);
    audio.setMuted(nextMuted);
    if (!nextMuted) audio.playUi('click');
    screens.updateSoundSwitch();
  }

  function toggleMusic() {
    const { volume, muted, musicVolume } = progress.data.audio;
    const nextMusic = progress.data.audio.music === false;
    progress.setAudio(volume, muted, nextMusic, musicVolume);
    music.setEnabled(nextMusic);
    screens.updateMusicSwitch();
    audio.playUi('click');
  }

  // --- Fullscreen -------------------------------------------------------

  async function toggleFullscreen() {
    if (!fullscreenSupported) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        // Must run directly from the click/keydown handler (browser policy).
        await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      }
    } catch (error) {
      console.warn('[CosmicBilliards] fullscreen request was rejected:', error?.message ?? error);
    }
  }

  document.addEventListener('fullscreenchange', () => {
    screens.updateFullscreenControls(Boolean(document.fullscreenElement));
    // The viewport changes after the browser finishes the transition.
    requestAnimationFrame(syncViewport);
    setTimeout(syncViewport, 180);
  });

  // --- Pause ------------------------------------------------------------

  function pauseActions() {
    return [
      { label: tLang('resume'), variant: 'primary', onClick: resumeGame },
      { label: tLang('restart'), onClick: () => startLevel(state.level.id) },
      { label: tLang('settings'), onClick: () => openSettings('pause') },
      { label: tLang('toMenu'), onClick: goToMenu },
    ];
  }

  function openPauseOverlay() {
    const level = state.level;
    if (!level) return;
    screens.openOverlay({
      kind: 'pause',
      title: tLang('pauseTitle'),
      subtitle: tLang('pauseSubtitle', { id: level.id, name: level.name }),
      actions: pauseActions(),
    });
  }

  function resumeGame() {
    const session = state.session;
    if (!session) return;
    if (session.state === 'paused') {
      session.resume();
      audio.playResume();
    }
    screens.closeOverlay();
  }

  function togglePause() {
    const session = state.session;
    if (!session) return;
    if (screens.overlayKind === 'pause') {
      resumeGame();
      return;
    }
    if (screens.overlayOpen) return;
    if (session.state === 'paused') {
      resumeGame();
      return;
    }
    if (!session.isPlaying) return;
    session.pause();
    audio.playPause();
    openPauseOverlay();
  }

  // --- Game events ------------------------------------------------------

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

      screens.openOverlay({
        kind: 'win',
        title: tLang('winTitle'),
        subtitle: improved ? tLang('winBest') : level.name,
        stars: result.stars,
        stats: [
          { label: tLang('statStars'), value: tLang('starsOfThree', { stars: result.stars }) },
          { label: tLang('statTime'), value: formatTime(result.timeLeft) },
          { label: tLang('statShots'), value: String(result.shots) },
        ],
        actions: [
          { label: tLang('retry'), onClick: () => startLevel(level.id) },
          { label: tLang('nextLevel'), variant: 'primary', onClick: () => startLevel(level.id + 1) },
        ],
      });
      return;
    }

    audio.playLose();
    screens.openOverlay({
      kind: 'lose',
      title: tLang('loseTitle'),
      subtitle: tLang('loseSubtitle', { count: session.remainingBalls.length }),
      stats: [
        { label: tLang('statBalls'), value: String(session.remainingBalls.length) },
        { label: tLang('statShots'), value: String(result.shots) },
      ],
      actions: [
        { label: tLang('retry'), variant: 'primary', onClick: () => startLevel(level.id) },
        { label: tLang('toMenu'), onClick: goToMenu },
      ],
    });
  }

  function showCampaignSummary(finalResult) {
    screens.openOverlay({
      kind: 'win',
      title: tLang('campaignDoneTitle'),
      subtitle: tLang('campaignDoneSubtitle', { count: MAX_LEVEL }),
      stats: [
        { label: tLang('statTotalStars'), value: `${progress.totalStars} / ${MAX_LEVEL * 3}` },
        { label: tLang('statTime'), value: formatTime(finalResult.timeLeft) },
        { label: tLang('statShots'), value: String(finalResult.shots) },
      ],
      actions: [
        { label: tLang('levelSelect'), variant: 'primary', onClick: goToLevels },
        { label: tLang('toMenu'), onClick: goToMenu },
      ],
    });
  }

  // --- Settings controls ------------------------------------------------

  const sfxSlider = document.getElementById('sfx-volume');
  if (sfxSlider) {
    sfxSlider.addEventListener('input', (event) => {
      const value = Number(event.target.value) / 100;
      const { muted, music: musicOn, musicVolume } = progress.data.audio;
      progress.setAudio(value, muted, musicOn, musicVolume);
      audio.setVolume(value);
      screens.setSlider('sfx-volume', value, 'sfx-volume-value');
      if (!muted) audio.playUi('hover');
    });
  }

  const musicSlider = document.getElementById('music-volume');
  if (musicSlider) {
    musicSlider.addEventListener('input', (event) => {
      const value = Number(event.target.value) / 100;
      const { volume, muted, music: musicOn } = progress.data.audio;
      progress.setAudio(volume, muted, musicOn, value);
      music.setVolume(value);
      screens.setSlider('music-volume', value, 'music-volume-value');
    });
  }

  // --- Viewport ---------------------------------------------------------

  function syncViewport() {
    if (isGated()) return;
    starfield.resize();
    renderer.resize();
    if (state.session && state.screen === 'game') renderer.fit(state.session.table);
    renderer.invalidateTable();
  }

  function scheduleViewportSync() {
    if (viewportFrame) return;
    viewportFrame = requestAnimationFrame(() => {
      viewportFrame = 0;
      syncViewport();
    });
  }

  window.addEventListener('resize', scheduleViewportSync);

  // The canvas is resized by layout, never by the animation loop: reading the
  // layout every frame was one of the things stalling the render pipeline.
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(scheduleViewportSync);
    observer.observe(tableCanvas);
  }

  // --- Desktop-only gate ------------------------------------------------

  function syncDesktopGate() {
    const gated = isGated();
    document.body.classList.toggle('is-gated', gated);
    // Only the gate may scroll horizontally; mirrored on <html> because the
    // viewport width is driven by the root scroller (see main.css).
    document.documentElement.classList.toggle('is-gated', gated);

    if (gated) {
      const session = state.session;
      if (session?.isPlaying) {
        if (session.state === 'charging') session.cancelCharge();
        session.pause();
        gatePaused = true;
      }
      controller.reset();
      return;
    }

    // Returning to a desktop width restores exactly the paused state that was
    // interrupted; a manually opened pause overlay stays open.
    if (gatePaused && state.session?.state === 'paused' && !screens.overlayOpen) {
      state.session.resume();
    }
    gatePaused = false;
    // If the language was changed on the gate while the level grid was hidden,
    // rebuild it now that its thumbnails have a real size again.
    if (state.screen === 'levels') screens.renderLevelGrid();
    showFsWelcome();
    syncViewport();
    requestAnimationFrame(syncViewport);
  }

  desktopQuery.addEventListener('change', syncDesktopGate);

  // --- Keyboard ---------------------------------------------------------

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || event.repeat) return;
    if (isGated()) return;
    // Escape is the browser's own way out of fullscreen; let it through.
    if (document.fullscreenElement) return;

    if (state.screen === 'settings') {
      event.preventDefault();
      closeSettings();
      return;
    }
    if (screens.overlayOpen) {
      if (screens.overlayKind === 'pause') {
        event.preventDefault();
        resumeGame();
      }
      return;
    }
    if (state.screen === 'game') {
      event.preventDefault();
      togglePause();
    }
  });

  // --- Audio unlock -----------------------------------------------------

  // Browsers only allow audible playback after a real gesture. Every gesture
  // retries a blocked start; when music is already playing this is a no-op, so
  // tracks never restart or stack.
  const unlockAudio = () => {
    audio.unlock();
    music.retryIfNeeded();
  };
  // Capture phase: the context must exist before button handlers try to play
  // a UI click, and before hover feedback runs on the same interaction.
  window.addEventListener('pointerdown', unlockAudio, { passive: true, capture: true });
  window.addEventListener('keydown', unlockAudio, { capture: true });

  // --- Fullscreen welcome -----------------------------------------------
  // Offered once per tab (sessionStorage). OK requests fullscreen directly
  // from the click; a rejection (or no API) just closes the prompt.

  const FS_WELCOME_KEY = 'cosmic-billiards.fsWelcome.v1';
  const fsWelcome = document.getElementById('fs-welcome');
  const fsWelcomeOk = document.getElementById('fs-welcome-ok');

  function fsWelcomeSeen() {
    try { return window.sessionStorage.getItem(FS_WELCOME_KEY) === '1'; } catch { return false; }
  }
  function markFsWelcomeSeen() {
    try { window.sessionStorage.setItem(FS_WELCOME_KEY, '1'); } catch { /* private mode */ }
  }

  function showFsWelcome() {
    if (!fsWelcome || fsWelcomeSeen() || isGated()) return;
    fsWelcome.hidden = false;
  }

  function dismissFsWelcome(requestFullscreen) {
    markFsWelcomeSeen();
    if (fsWelcome) fsWelcome.hidden = true;
    if (requestFullscreen && fullscreenSupported && !document.fullscreenElement) {
      try {
        const result = document.documentElement.requestFullscreen({ navigationUI: 'hide' });
        if (result && typeof result.catch === 'function') result.catch(() => {});
      } catch { /* API unavailable: the game stays playable windowed */ }
    }
  }

  if (fsWelcomeOk) {
    fsWelcomeOk.addEventListener('click', () => {
      audio.unlock();
      dismissFsWelcome(true);
    });
  }

  // --- Boot -------------------------------------------------------------

  syncPortalLink();
  screens.setFullscreenSupported(fullscreenSupported);
  screens.updateFullscreenControls(Boolean(document.fullscreenElement));
  screens.updateAudioControls();
  state.screen = 'menu';
  screens.showMenu();
  syncDesktopGate();
  showFsWelcome();

  let lastTimestamp = performance.now();

  function frame(timestamp) {
    const frameMs = Math.max(0, timestamp - lastTimestamp);
    const delta = Math.min(0.05, frameMs / 1000);
    lastTimestamp = timestamp;

    starfield.update(delta);
    starfield.draw();

    let updateMs = 0;
    let renderMs = 0;
    if (!isGated() && state.screen === 'game' && state.session) {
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
    screens,
    setLanguage,
    toggleFullscreen,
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
