#!/usr/bin/env node
/**
 * End-to-end browser check driven through the Chrome DevTools Protocol.
 *
 * It loads the real page, clicks real DOM buttons and dispatches real mouse
 * events on the canvas, then verifies the resulting game state. Any console
 * error or uncaught exception fails the run.
 */

import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = Number(process.env.CDP_PORT ?? 9333);
const APP = process.env.APP_URL ?? 'http://localhost:4173/';
const CHROME = process.env.CHROME_BIN ?? 'google-chrome';

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.handlers = [];
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message}`));
        else resolve(message.result);
        return;
      }
      for (const handler of this.handlers) handler(message);
    });
  }

  onEvent(handler) {
    this.handlers.push(handler);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => {
        if (this.pending.has(id)) {
          this.pending.delete(id);
          reject(new Error(`CDP timeout: ${method}`));
        }
      }, 20000);
    });
  }

  async evaluate(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(`page error: ${result.exceptionDetails.exception?.description ?? result.exceptionDetails.text}`);
    }
    return result.result.value;
  }
}

async function waitForEndpoint() {
  for (let i = 0; i < 80; i++) {
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const targets = await response.json();
      const page = targets.find((t) => t.type === 'page');
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
    await sleep(150);
  }
  throw new Error('Chrome DevTools endpoint never became available');
}

const results = [];
function check(name, condition, detail = '') {
  results.push({ name, ok: Boolean(condition), detail });
  const mark = condition ? '✔' : '✖';
  console.log(`${mark} ${name}${condition ? '' : `  -> ${detail}`}`);
  return Boolean(condition);
}

async function main() {
  const chrome = spawn(
    CHROME,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      `--remote-debugging-port=${PORT}`,
      '--window-size=1440,900',
      APP,
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let chromeStderr = '';
  chrome.stderr.on('data', (chunk) => {
    chromeStderr += chunk.toString();
  });

  const pageErrors = [];
  const consoleErrors = [];

  try {
    const wsUrl = await waitForEndpoint();
    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new Cdp(ws);

    cdp.onEvent((message) => {
      if (message.method === 'Runtime.exceptionThrown') {
        const details = message.params.exceptionDetails;
        pageErrors.push(details.exception?.description ?? details.text);
      }
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        consoleErrors.push(message.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });

    await cdp.send('Runtime.enable');
    await cdp.send('Page.enable');
    await cdp.send('Page.navigate', { url: APP });
    await sleep(1500);

    // Headless Chrome may throttle requestAnimationFrame, so the checks drive
    // the session explicitly. The rAF loop itself is verified separately.
    await cdp.evaluate(`window.__advance = (seconds) => {
      const session = window.__cosmicBilliards.state.session;
      if (!session) return 'none';
      const steps = Math.ceil(seconds * 60);
      for (let i = 0; i < steps; i++) {
        if (session.state !== 'rolling' && session.state !== 'aiming' && session.state !== 'charging') break;
        session.update(1 / 60);
      }
      return session.state;
    }; 'ready'`);

    // --- Boot -------------------------------------------------------------
    check(
      'страница загрузила модуль и игровое API',
      await cdp.evaluate('typeof window.__cosmicBilliards === "object"'),
      'window.__cosmicBilliards missing',
    );

    check(
      'главное меню активно при старте',
      await cdp.evaluate('document.getElementById("screen-menu").classList.contains("is-active")'),
    );

    check(
      'звёздный фон нарисован',
      await cdp.evaluate(`(() => {
        const c = document.getElementById('starfield');
        const ctx = c.getContext('2d');
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        let nonBlack = 0;
        for (let i = 0; i < data.length; i += 400) {
          if (data[i] + data[i+1] + data[i+2] > 40) nonBlack++;
        }
        return c.width > 0 && nonBlack > 10;
      })()`),
    );

    // --- Supplied icons and logo -------------------------------------------
    const siteIcons = await cdp.evaluate(`(async () => {
      const links = [...document.querySelectorAll('link[rel~=icon], link[rel=apple-touch-icon]')];
      const out = [];
      for (const link of links) {
        const response = await fetch(link.href);
        out.push({
          rel: link.rel,
          sizes: link.sizes.value,
          ok: response.ok,
          type: response.headers.get('content-type') || '',
        });
      }
      return out;
    })()`);
    check(
      'favicon подключён (ico, 32 и 16 px)',
      siteIcons.length === 4 && siteIcons.some((i) => i.type.includes('x-icon') && i.sizes === '48x48')
        && siteIcons.some((i) => i.sizes === '32x32') && siteIcons.some((i) => i.sizes === '16x16'),
      JSON.stringify(siteIcons),
    );
    check(
      'apple-touch-icon подключён и все иконки отдаются сервером',
      siteIcons.some((i) => i.rel.includes('apple-touch-icon') && i.sizes === '180x180') && siteIcons.every((i) => i.ok),
      JSON.stringify(siteIcons),
    );

    const logo = await cdp.evaluate(`(() => {
      const img = document.querySelector('.menu-logo');
      const menu = document.querySelector('.menu-inner').getBoundingClientRect();
      const rect = img.getBoundingClientRect();
      return {
        loaded: img.complete && img.naturalWidth === 1024 && img.naturalHeight === 683,
        ratio: rect.width / rect.height,
        naturalRatio: img.naturalWidth / img.naturalHeight,
        width: rect.width,
        menuFits: menu.top >= -1 && menu.bottom <= window.innerHeight + 1,
      };
    })()`);
    check('логотип загружен из предоставленного файла', logo.loaded, JSON.stringify(logo));
    check(
      'логотип показан на стартовом экране без искажения пропорций',
      logo.ratio > 1.45 && logo.ratio < 1.55 && logo.width > 100 && logo.menuFits,
      JSON.stringify(logo),
    );

    // --- Sound system -----------------------------------------------------
    const audioState = await cdp.evaluate(`(() => {
      const a = window.__cosmicBilliards.audio;
      a.unlock();
      return { hasContext: Boolean(a.context), state: a.context ? a.context.state : 'none' };
    })()`);
    check('AudioContext создан и активен', audioState.hasContext, JSON.stringify(audioState));

    // --- Music ------------------------------------------------------------
    const musicCheck = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const music = api.music;
      const button = document.getElementById('btn-music');
      if (!music.enabled) button.click();
      music.fade = 1;
      music.start();
      music.start();
      await new Promise((resolve) => setTimeout(resolve, 350));
      const playing = music.state;
      music.index = 4;
      music.handleEnded();
      await new Promise((resolve) => setTimeout(resolve, 250));
      const wrapped = music.state;
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const off = { ...music.state, stored: api.progress.data.audio.music, label: button.textContent };
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const on = { ...music.state, stored: api.progress.data.audio.music, label: button.textContent };
      return { tracks: music.tracks.length, playing, wrapped, off, on };
    })()`);
    check('загружено пять композиций', musicCheck.tracks === 5, JSON.stringify(musicCheck));
    check(
      'музыка воспроизводится в одном экземпляре',
      musicCheck.playing.playing === true && musicCheck.playing.elements === 1,
      JSON.stringify(musicCheck.playing),
    );
    check(
      'музыка идёт через Web Audio шину, а не через тихий element.volume',
      musicCheck.playing.routed === true && musicCheck.playing.elementVolume === 1,
      JSON.stringify(musicCheck.playing),
    );
    check(
      'после пятой композиции играет первая',
      musicCheck.wrapped.index === 0 && String(musicCheck.wrapped.track).includes('galactic-vibes'),
      JSON.stringify(musicCheck.wrapped),
    );
    check(
      'кнопка «Музыка» выключает звук и сохраняет настройку',
      musicCheck.off.stored === false && musicCheck.off.playing === false && musicCheck.off.label.includes('выкл'),
      JSON.stringify(musicCheck.off),
    );
    check(
      'кнопка «Музыка» включает звук обратно',
      musicCheck.on.stored === true && musicCheck.on.playing === true && musicCheck.on.label.includes('вкл'),
      JSON.stringify(musicCheck.on),
    );

    const sharedVolume = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      const slider = document.getElementById('volume-slider');
      slider.value = '50';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      api.music.fade = 1;
      api.music.applyVolume();
      return {
        master: api.audio.master.gain.value,
        musicBus: api.audio.musicGain.gain.value,
        applied: api.music.appliedGain,
        trim: api.music.volume,
        routed: api.music.routed,
        element: api.music.audio.volume,
      };
    })()`);
    check(
      'общий регулятор громкости управляет музыкой и эффектами',
      Math.abs(sharedVolume.master - 0.5) < 0.01
        && Math.abs(sharedVolume.musicBus - 0.5) < 0.01
        && Math.abs(sharedVolume.applied - 0.5) < 0.01
        && Math.abs(sharedVolume.trim - 0.5) < 0.01
        && sharedVolume.routed === true
        && Math.abs(sharedVolume.element - 1) < 0.01,
      JSON.stringify(sharedVolume),
    );

    // --- Loudness chain ---------------------------------------------------
    const gainChain = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      const slider = document.getElementById('volume-slider');
      const read = (value) => {
        slider.value = String(value);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        api.music.fade = 1;
        api.music.applyVolume();
        return {
          master: api.audio.master.gain.value,
          music: api.audio.musicGain.gain.value,
          applied: api.music.appliedGain,
          element: api.music.audio.volume,
        };
      };
      const silent = read(0);
      const half = read(50);
      const full = read(100);
      const nodes = {
        outputGain: api.audio.output.gain.value,
        threshold: api.audio.compressor.threshold.value,
        ratio: api.audio.compressor.ratio.value,
        limiterThreshold: api.audio.limiter.threshold.value,
        limiterRatio: api.audio.limiter.ratio.value,
        routed: api.music.routed,
      };
      api.audio.setMuted(true);
      const muted = { effects: api.audio.master.gain.value, music: api.audio.musicGain.gain.value };
      api.audio.setMuted(false);
      read(70);
      return { silent, half, full, nodes, muted };
    })()`);
    check(
      'громкость 0% — полная тишина на обеих шинах',
      gainChain.silent.master === 0 && gainChain.silent.music === 0 && gainChain.silent.applied === 0,
      JSON.stringify(gainChain.silent),
    );
    check(
      'громкость 50% и 100% линейно доходят до шин',
      Math.abs(gainChain.half.master - 0.5) < 1e-6
        && Math.abs(gainChain.half.music - 0.5) < 1e-6
        && Math.abs(gainChain.full.master - 1) < 1e-6
        && Math.abs(gainChain.full.music - 1) < 1e-6,
      JSON.stringify({ half: gainChain.half, full: gainChain.full }),
    );
    check(
      'музыка усилена Web Audio GainNode, element.volume не режет до 50%',
      gainChain.nodes.routed === true
        && gainChain.full.element === 1
        && gainChain.silent.element === 1
        && gainChain.nodes.outputGain > 1,
      JSON.stringify(gainChain.nodes),
    );
    check(
      'компрессор и финальный лимитер не дают клиппинга',
      gainChain.nodes.threshold <= -8 && gainChain.nodes.ratio >= 6
        && gainChain.nodes.limiterThreshold <= -2 && gainChain.nodes.limiterRatio >= 15,
      JSON.stringify(gainChain.nodes),
    );
    check(
      'выключение эффектов не глушит музыку',
      gainChain.muted.effects === 0 && gainChain.muted.music > 0.5,
      JSON.stringify(gainChain.muted),
    );

    const decodedTracks = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      api.audio.unlock();
      const context = api.audio.context;
      const out = [];
      for (const track of api.music.tracks) {
        try {
          const response = await fetch(new URL(track.src, document.baseURI));
          const buffer = await context.decodeAudioData(await response.arrayBuffer());
          out.push({ title: track.title, duration: Math.round(buffer.duration) });
        } catch (error) {
          out.push({ title: track.title, error: String(error) });
        }
      }
      return out;
    })()`);
    check(
      'все пять композиций декодируются браузером',
      decodedTracks.length === 5 && decodedTracks.every((track) => track.duration > 20),
      JSON.stringify(decodedTracks),
    );

    // --- Living starfield -------------------------------------------------
    const starLife = await cdp.evaluate(`(() => {
      const sf = window.__cosmicBilliards.starfield;
      sf.time = 0;
      sf.draw();
      const first = sf.stars.map((star) => star.alpha);
      sf.time = 1.4;
      sf.draw();
      const second = sf.stars.map((star) => star.alpha);
      const changed = first.filter((alpha, i) => Math.abs(alpha - second[i]) > 0.01).length;
      const spread = Math.max(...first) - Math.min(...first);
      const sprite = sf.shootingSprite();
      const star = sf.spawnShootingStar();
      const active = sf.shootingStars.length;
      sf.update(0.2);
      return {
        changed,
        total: first.length,
        spread,
        cachedSky: Boolean(sf.background),
        sprite: [sprite.width, sprite.height],
        spawned: Boolean(star),
        active,
        speed: star ? Math.hypot(star.vx, star.vy) : 0,
      };
    })()`);
    check(
      'звёзды плавно мерцают (меняется большинство яркостей)',
      starLife.changed > starLife.total * 0.7 && starLife.spread > 0.2,
      JSON.stringify(starLife),
    );
    check(
      'падающая звезда создаётся по расписанию и летит со световым следом',
      starLife.spawned && starLife.active >= 1 && starLife.speed > 500 && starLife.sprite[0] === 256,
      JSON.stringify(starLife),
    );
    check('небо и туманности берутся из кэша', starLife.cachedSky, JSON.stringify(starLife));

    const starCost = await cdp.evaluate(`(() => {
      const sf = window.__cosmicBilliards.starfield;
      const started = performance.now();
      for (let i = 0; i < 120; i++) {
        sf.update(1 / 60);
        sf.draw();
      }
      return (performance.now() - started) / 120;
    })()`);
    check('отрисовка звёздного неба укладывается в бюджет', starCost < 8, `${starCost.toFixed(2)} ms/frame`);
    await cdp.evaluate('window.__cosmicBilliards.starfield.shootingStars.length = 0');

    // --- Level select -----------------------------------------------------
    await cdp.evaluate('document.getElementById("btn-play").click()');
    await sleep(700);
    check(
      'кнопка «Начать игру» открывает выбор уровня',
      await cdp.evaluate('document.getElementById("screen-levels").classList.contains("is-active")'),
    );
    const cards = await cdp.evaluate('document.querySelectorAll(".level-card").length');
    check('в сетке 10 уровней', cards === 10, `found ${cards}`);

    const collection = await cdp.evaluate(`(() => ({
      labels: [...document.querySelectorAll('.level-card')].map(c => c.getAttribute('aria-label')),
    }))()`);
    check(
      'в выборе уровней новая коллекция, а не классическая',
      collection.labels.length === 10
        && collection.labels[0].includes('Star Terminal')
        && !collection.labels.some((label) => label.includes('Orbital Gate')),
      JSON.stringify(collection.labels.slice(0, 3)),
    );

    const locked = await cdp.evaluate('document.querySelectorAll(".level-card.is-locked").length');
    check('закрыты 9 уровней из 10', locked === 9, `found ${locked}`);

    // Clicking a locked card must not start it.
    await cdp.evaluate('document.querySelectorAll(".level-card")[5].click()');
    await sleep(200);
    check(
      'клик по закрытому уровню ничего не запускает',
      await cdp.evaluate('window.__cosmicBilliards.state.screen === "levels"'),
    );

    // Back to the menu, and the sound toggle.
    await cdp.evaluate('document.getElementById("btn-levels-back").click()');
    await sleep(250);
    check(
      'кнопка «В меню» на экране выбора уровня работает',
      await cdp.evaluate('document.getElementById("screen-menu").classList.contains("is-active")'),
    );

    const soundToggle = await cdp.evaluate(`(() => {
      const button = document.getElementById('btn-sound');
      button.click();
      const off = { muted: window.__cosmicBilliards.progress.data.audio.muted, label: button.textContent };
      button.click();
      const on = { muted: window.__cosmicBilliards.progress.data.audio.muted, label: button.textContent };
      return { off, on };
    })()`);
    check('кнопка звука выключает звук', soundToggle.off.muted === true, JSON.stringify(soundToggle));
    check('кнопка звука включает звук обратно', soundToggle.on.muted === false, JSON.stringify(soundToggle));

    const volume = await cdp.evaluate(`(() => {
      const slider = document.getElementById('volume-slider');
      slider.value = '35';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        stored: window.__cosmicBilliards.progress.data.audio.volume,
        label: document.getElementById('volume-value').textContent,
        master: Math.round(window.__cosmicBilliards.audio.master.gain.value * 100),
      };
    })()`);
    check('слайдер громкости меняет громкость', Math.abs(volume.stored - 0.35) < 1e-6 && volume.label === '35%', JSON.stringify(volume));
    check('громкость применена к мастер-шине', Math.abs(volume.master - 35) <= 1, JSON.stringify(volume));

    await cdp.evaluate('document.getElementById("btn-play").click()');
    await sleep(400);

    // --- Start level 1 by clicking the first card -------------------------
    await cdp.evaluate('document.querySelectorAll(".level-card")[0].click()');
    await sleep(800);
    check(
      'клик по первому уровню открывает игровой экран',
      await cdp.evaluate('document.getElementById("screen-game").classList.contains("is-active")'),
    );
    check(
      'сессия создана',
      await cdp.evaluate('Boolean(window.__cosmicBilliards.state.session)'),
    );

    // --- Canvas vs HUD stacking ------------------------------------------
    const stacking = await cdp.evaluate(`(() => {
      const canvas = document.getElementById('table-canvas');
      const pause = document.getElementById('btn-pause');
      const c = canvas.getBoundingClientRect();
      const p = pause.getBoundingClientRect();
      const atPoint = document.elementFromPoint(p.x + p.width/2, p.y + p.height/2);
      return {
        pauseVisible: p.width > 0 && p.height > 0,
        canvasIsNotOnTop: !canvas.contains(atPoint) && atPoint !== canvas,
        canvasRect: { x: c.x, y: c.y, w: c.width, h: c.height },
      };
    })()`);
    check('кнопка паузы видима', stacking.pauseVisible, JSON.stringify(stacking));
    check('canvas не перекрывает кнопки HUD', stacking.canvasIsNotOnTop, JSON.stringify(stacking));
    check('canvas занимает доступную область', stacking.canvasRect.w > 700 && stacking.canvasRect.h > 300, JSON.stringify(stacking.canvasRect));

    // --- HUD --------------------------------------------------------------
    const hud = await cdp.evaluate(`(() => ({
      timer: document.getElementById('hud-timer').textContent,
      level: document.getElementById('hud-level').textContent,
      chips: document.querySelectorAll('.ball-chip').length,
      titles: [...document.querySelectorAll('.ball-chip')].map(c => c.title),
    }))()`);
    check('таймер показывает время', /^\d+:\d{2}$/.test(hud.timer), hud.timer);
    check('в HUD 10 прицельных шаров', hud.chips === 10, `chips=${hud.chips}`);
    check(
      'в HUD нет битка как шара с номером 0',
      !hud.titles.some((t) => t.trim() === 'Шар 0'),
      hud.titles.join(','),
    );

    // --- Mouse aiming + charge + shot -------------------------------------
    const shot = await cdp.evaluate(`(() => {
      const { state } = window.__cosmicBilliards;
      const session = state.session;
      const canvas = document.getElementById('table-canvas');
      const rect = canvas.getBoundingClientRect();
      const renderer = { toWorld: (x, y) => ({ x, y }) };
      const cue = session.cue;
      // Aim straight at the rack, then pull back to charge.
      const dirX = 1, dirY = 0;
      const aimScreenX = rect.x + (cue.x + 200) * 1.0;
      return { cueX: cue.x, cueY: cue.y, rect: { x: rect.x, y: rect.y } };
    })()`);
    check('биток на столе', typeof shot.cueX === 'number');

    // Use the exposed API for a deterministic shot, then verify physics ran.
    const shotResult = await cdp.evaluate(`(async () => {
      const { state } = window.__cosmicBilliards;
      const session = state.session;
      session.setAim({ x: session.cue.x + 400, y: session.cue.y });
      const startX = session.cue.x;
      session.beginCharge({ x: session.cue.x + 400, y: session.cue.y });
      session.updateCharge({ x: session.cue.x + 400 - 200, y: session.cue.y });
      const power = session.power;
      session.releaseCharge();
      const shots = session.shots;
      const rollingState = session.state;
      window.__advance(0.35);
      return {
        power,
        shots,
        rollingState,
        movedX: session.cue.x - startX,
        state: session.state,
        timeLeft: session.timeLeft,
      };
    })()`);
    check('зарядка силы выставилась', shotResult.power > 0.5, JSON.stringify(shotResult));
    check('удар засчитан', shotResult.shots === 1, JSON.stringify(shotResult));
    check('биток пришёл в движение', Math.abs(shotResult.movedX) > 5, JSON.stringify(shotResult));

    // --- Real mouse events on the canvas ----------------------------------
    const mouseShot = await cdp.evaluate(`(async () => {
      const { state } = window.__cosmicBilliards;
      const session = state.session;
      window.__advance(8);
      const canvas = document.getElementById('table-canvas');
      const rect = canvas.getBoundingClientRect();
      const shotsBefore = session.shots;
      const opts = { bubbles: true, cancelable: true, button: 0, clientX: 0, clientY: 0 };

      // Aim at a point to the right of the cue ball.
      const cue = session.cue;
      const targetScreenX = rect.x + rect.width * 0.85;
      const targetScreenY = rect.y + rect.height * 0.5;
      canvas.dispatchEvent(new MouseEvent('mousemove', { ...opts, clientX: targetScreenX, clientY: targetScreenY }));
      const aim = { ...session.aimDir };
      canvas.dispatchEvent(new MouseEvent('mousedown', { ...opts, clientX: targetScreenX, clientY: targetScreenY }));
      const charging = session.state;
      canvas.dispatchEvent(new MouseEvent('mousemove', { ...opts, clientX: targetScreenX - 180, clientY: targetScreenY }));
      const power = session.power;
      window.dispatchEvent(new MouseEvent('mouseup', { ...opts, clientX: targetScreenX - 180, clientY: targetScreenY }));
      const afterState = session.state;
      const shots = session.shots;
      window.__advance(2);
      return { aim, charging, power, afterState, shotsBefore, shots };
    })()`);
    check('мышь наводит прицел', Math.abs(mouseShot.aim.x) > 0.5, JSON.stringify(mouseShot));
    check('ЛКМ переводит в режим зарядки', mouseShot.charging === 'charging', JSON.stringify(mouseShot));
    check('отведение мыши заряжает удар', mouseShot.power > 0.4, JSON.stringify(mouseShot));
    check('отпускание ЛКМ выполняет удар', mouseShot.shots === mouseShot.shotsBefore + 1, JSON.stringify(mouseShot));
    check('после удара состояние rolling', mouseShot.afterState === 'rolling', JSON.stringify(mouseShot));

    // --- Collision sounds -------------------------------------------------
    const soundCalls = await cdp.evaluate(`(async () => {
      const audio = window.__cosmicBilliards.audio;
      const counts = { ball: 0, rail: 0, pocket: 0, shot: 0 };
      for (const key of Object.keys(counts)) {
        const original = audio['play' + (key === 'ball' ? 'BallImpact' : key === 'rail' ? 'RailImpact' : key === 'pocket' ? 'Pocket' : 'Shot')].bind(audio);
        const name = 'play' + (key === 'ball' ? 'BallImpact' : key === 'rail' ? 'RailImpact' : key === 'pocket' ? 'Pocket' : 'Shot');
        audio[name] = (...args) => { counts[key] += 1; return original(...args); };
      }
      const session = window.__cosmicBilliards.state.session;
      session.reset();
      const target = session.objectBalls[0];
      session.setAim({ x: target.x, y: target.y });
      session.beginCharge({ x: target.x, y: target.y });
      session.updateCharge({
        x: target.x - (target.x - session.cue.x) * 0.75,
        y: target.y - (target.y - session.cue.y) * 0.75,
      });
      session.releaseCharge();
      window.__advance(4);
      const afterBall = { ...counts };

      // The scattered level-1 layout can pot the first ball without touching a
      // cushion, so take a deliberate bank shot to exercise the rail sound too.
      session.reset();
      session.setAim({ x: session.cue.x - 250, y: session.cue.y - 150 });
      session.beginCharge({ x: session.cue.x - 250, y: session.cue.y - 150 });
      session.updateCharge({ x: session.cue.x + 100, y: session.cue.y + 60 });
      session.releaseCharge();
      window.__advance(3);
      return { ...counts, afterBall };
    })()`);
    check('звук удара битка вызван', soundCalls.shot >= 2, JSON.stringify(soundCalls));
    check('звук столкновения шаров вызван', soundCalls.afterBall.ball >= 1, JSON.stringify(soundCalls.afterBall));
    check('звук удара о борт вызван', soundCalls.rail >= 1, JSON.stringify(soundCalls));

    // --- Frame budget and smooth motion -----------------------------------
    const frameBudget = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      api.startLevel(1);
      const session = api.state.session;
      const renderer = api.renderer;
      const ctx = renderer.ctx;
      // getImageData forces the pending canvas work to be rasterised, so the
      // measurement includes what the compositor would actually have to do.
      const flush = () => ctx.getImageData(0, 0, 1, 1);
      const time = (n, fn) => {
        for (let i = 0; i < 3; i++) { fn(); flush(); }
        const t0 = performance.now();
        for (let i = 0; i < n; i++) { fn(); flush(); }
        return (performance.now() - t0) / n;
      };

      session.setAim({ x: session.cue.x + 400, y: session.cue.y });
      session.beginCharge({ x: session.cue.x + 400, y: session.cue.y });
      session.updateCharge({ x: session.cue.x + 400 - 230, y: session.cue.y });
      session.releaseCharge();

      const movingFrameMs = time(15, () => {
        session.update(1 / 60);
        renderer.render(session, 1 / 60, session.world.alpha);
      });

      const tableLayerKey = renderer.tableLayerKey;
      renderer.render(session, 1 / 60, session.world.alpha);
      const cachedTable = Boolean(renderer.tableLayer) && renderer.tableLayerKey === tableLayerKey;

      return { movingFrameMs, cachedTable, canvas: [renderer.canvas.width, renderer.canvas.height] };
    })()`);
    check(
      'кадр с движущимися шарами укладывается в бюджет 60 FPS',
      frameBudget.movingFrameMs < 16.7,
      `${frameBudget.movingFrameMs.toFixed(2)} ms/frame`,
    );
    check('стол рисуется из кэша, а не заново каждый кадр', frameBudget.cachedTable, JSON.stringify(frameBudget));

    const smoothMotion = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      api.startLevel(1);
      const session = api.state.session;
      session.setAim({ x: session.cue.x + 400, y: session.cue.y });
      session.beginCharge({ x: session.cue.x + 400, y: session.cue.y });
      session.updateCharge({ x: session.cue.x + 400 - 140, y: session.cue.y });
      session.releaseCharge();
      const cue = session.cue;

      const stats = (steps) => {
        const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
        const sd = Math.sqrt(steps.reduce((a, b) => a + (b - mean) ** 2, 0) / steps.length);
        return { frozen: steps.filter((s) => s < 1e-6).length, cv: sd / mean };
      };

      // A 144 Hz display is not a multiple of the 120 Hz physics step: compare
      // the raw physics position with the interpolated one, same shot, same frames.
      session.update(1 / 144);
      let rawPrev = { x: cue.x, y: cue.y };
      let smoothPrev = cue.displayPosition(session.world.alpha);
      const raw = [];
      const smooth = [];
      for (let i = 0; i < 80 && cue.state === 'active'; i++) {
        session.update(1 / 144);
        const rawNow = { x: cue.x, y: cue.y };
        const smoothNow = cue.displayPosition(session.world.alpha);
        raw.push(Math.hypot(rawNow.x - rawPrev.x, rawNow.y - rawPrev.y));
        smooth.push(Math.hypot(smoothNow.x - smoothPrev.x, smoothNow.y - smoothPrev.y));
        rawPrev = rawNow;
        smoothPrev = smoothNow;
      }

      const alpha = session.world.alpha;
      const between = (() => {
        const mid = cue.displayPosition(0.5);
        const lo = Math.min(cue.prevX, cue.x);
        const hi = Math.max(cue.prevX, cue.x);
        return mid.x >= lo - 1e-9 && mid.x <= hi + 1e-9;
      })();
      return { raw: stats(raw), interpolated: stats(smooth), alpha, between };
    })()`);
    check(
      'на высокой частоте кадров нет кадров без движения',
      smoothMotion.interpolated.frozen === 0 && smoothMotion.interpolated.cv < smoothMotion.raw.cv,
      JSON.stringify(smoothMotion),
    );
    check(
      'кадр интерполируется между шагами физики',
      smoothMotion.alpha >= 0 && smoothMotion.alpha < 1 && smoothMotion.between,
      JSON.stringify(smoothMotion),
    );

    const loopAlive = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const before = api.perf.snapshot().frames;
      const samples = [];
      for (let i = 0; i < 8; i++) {
        await new Promise((resolve) => setTimeout(resolve, 120));
        const snapshot = api.perf.snapshot();
        samples.push(snapshot.updateMs + snapshot.renderMs);
      }
      const sorted = samples.slice().sort((a, b) => a - b);
      const snapshot = api.perf.snapshot();
      return {
        before,
        frames: snapshot.frames,
        fps: snapshot.fps,
        samples: sorted.map((value) => +value.toFixed(2)),
        medianWorkMs: sorted[Math.floor(sorted.length / 2)],
      };
    })()`);
    check('цикл анимации продолжает выдавать кадры', loopAlive.frames > loopAlive.before, JSON.stringify(loopAlive));
    check(
      'работа кадра (физика + отрисовка) укладывается в бюджет 60 FPS',
      loopAlive.medianWorkMs < 16.7,
      JSON.stringify(loopAlive),
    );

    // --- Pause button -----------------------------------------------------
    await cdp.evaluate('window.__advance(8)');
    await cdp.evaluate('document.getElementById("btn-pause").click()');
    await sleep(250);
    const pausedState = await cdp.evaluate(`(() => {
      const s = window.__cosmicBilliards.state.session;
      return { state: s.state, time: s.timeLeft, overlay: !document.getElementById('overlay').hidden };
    })()`);
    check('кнопка паузы ставит игру на паузу', pausedState.state === 'paused', JSON.stringify(pausedState));
    check('оверлей паузы показан', pausedState.overlay, JSON.stringify(pausedState));

    await sleep(700);
    const pausedTime = await cdp.evaluate('window.__cosmicBilliards.state.session.timeLeft');
    check('на паузе таймер стоит', Math.abs(pausedTime - pausedState.time) < 0.001, `${pausedState.time} -> ${pausedTime}`);

    await cdp.evaluate(`[...document.querySelectorAll('#overlay-card .btn')].find(b => b.textContent.includes('Продолжить')).click()`);
    await sleep(350);
    const resumed = await cdp.evaluate(`(() => {
      const s = window.__cosmicBilliards.state.session;
      return { state: s.state, overlay: !document.getElementById('overlay').hidden };
    })()`);
    check('кнопка «Продолжить» возвращает в игру', resumed.state !== 'paused' && !resumed.overlay, JSON.stringify(resumed));

    const resumedTime = await cdp.evaluate('window.__advance(0.5), window.__cosmicBilliards.state.session.timeLeft');
    check('после снятия паузы таймер идёт', resumedTime < pausedTime, `${pausedTime} -> ${resumedTime}`);

    // --- Return to menu ---------------------------------------------------
    await cdp.evaluate('document.getElementById("btn-to-menu").click()');
    await sleep(400);
    check(
      'кнопка возврата в меню работает',
      await cdp.evaluate('document.getElementById("screen-menu").classList.contains("is-active") && !window.__cosmicBilliards.state.session'),
    );

    // --- Victory flow: clear level 1 programmatically ---------------------
    const winFlow = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      api.startLevel(1);
      await new Promise(r => setTimeout(r, 300));
      const session = api.state.session;
      for (const ball of session.objectBalls) {
        ball.state = 'pocketed';
        ball.sinkT = 1;
      }
      session.state = 'aiming';
      session.timeLeft = 120;
      // One physics tick is enough for the win condition to be evaluated.
      session.update(0.02);
      await new Promise(r => setTimeout(r, 300));
      return {
        state: session.state,
        stars: session.result ? session.result.stars : -1,
        overlayShown: !document.getElementById('overlay').hidden,
        title: document.querySelector('#overlay-card h3')?.textContent ?? '',
        unlocked: api.progress.data.unlocked,
        storedStars: api.progress.levelStats(1).stars,
        hudPocketedChips: document.querySelectorAll('.ball-chip.is-pocketed').length,
      };
    })()`);
    check('победа переводит сессию в won', winFlow.state === 'won', JSON.stringify(winFlow));
    check('звёзды начислены', winFlow.stars >= 1 && winFlow.stars <= 3, JSON.stringify(winFlow));
    check('показан экран победы', winFlow.overlayShown && winFlow.title.includes('пройден'), JSON.stringify(winFlow));
    check('открыт следующий уровень', winFlow.unlocked >= 2, JSON.stringify(winFlow));
    check('прогресс сохранён в localStorage', winFlow.storedStars >= 1, JSON.stringify(winFlow));
    check('забитые шары исчезли из HUD', winFlow.hudPocketedChips === 10, JSON.stringify(winFlow));

    // --- Defeat flow ------------------------------------------------------
    const loseFlow = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      api.startLevel(2);
      await new Promise(r => setTimeout(r, 300));
      const session = api.state.session;
      session.timeLeft = 0.01;
      session.update(0.05);
      await new Promise(r => setTimeout(r, 250));
      return {
        state: session.state,
        title: document.querySelector('#overlay-card h3')?.textContent ?? '',
        buttons: [...document.querySelectorAll('#overlay-card .btn')].map(b => b.textContent),
      };
    })()`);
    check('поражение переводит сессию в lost', loseFlow.state === 'lost', JSON.stringify(loseFlow));
    check('показан экран поражения', loseFlow.title.includes('Время'), JSON.stringify(loseFlow));
    check('на поражении есть повтор и выход', loseFlow.buttons.length === 2, JSON.stringify(loseFlow));

    // --- Progress survives a reload ---------------------------------------
    await cdp.evaluate('document.querySelector("#overlay-card .btn").click()');
    await sleep(200);
    await cdp.send('Page.reload', { ignoreCache: false });
    await sleep(1800);
    const persisted = await cdp.evaluate(`(() => ({
      unlocked: window.__cosmicBilliards.progress.data.unlocked,
      stars: window.__cosmicBilliards.progress.levelStats(1).stars,
    }))()`);
    check('прогресс восстанавливается после перезагрузки', persisted.unlocked >= 2 && persisted.stars >= 1, JSON.stringify(persisted));

    // --- All levels load and render ---------------------------------------
    const allLevels = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const out = [];
      for (let id = 1; id <= 10; id++) {
        api.startLevel(id);
        await new Promise(r => setTimeout(r, 60));
        const s = api.state.session;
        const pockets = s ? s.table.pockets : [];
        out.push({
          id,
          ok: Boolean(s),
          pockets: pockets.length,
          balls: s ? s.objectBalls.length : 0,
          cue: s ? Boolean(s.cue) : false,
          outlineVertices: s ? s.level.shape.vertices.length : 0,
          pocketDiameter: pockets.length ? Math.max(...pockets.map(p => p.r * 2)) : 0,
          jaws: pockets.every(p => p.mouth && p.mouth.length === 2),
        });
      }
      return out;
    })()`);
    check('все 10 уровней запускаются', allLevels.every((lv) => lv.ok && lv.cue && lv.balls > 0), JSON.stringify(allLevels.slice(0, 2)));
    check(
      'у всех новых столов не прямоугольный контур',
      allLevels.every((lv) => lv.outlineVertices > 4),
      JSON.stringify(allLevels.map((lv) => [lv.id, lv.outlineVertices])),
    );
    check(
      'лузы новых столов в 1.5–1.8 диаметра шара',
      allLevels.every((lv) => lv.pocketDiameter >= 36 && lv.pocketDiameter <= 43.2),
      JSON.stringify(allLevels.map((lv) => [lv.id, lv.pocketDiameter])),
    );
    check(
      'у каждой лузы есть две губки и горловина',
      allLevels.every((lv) => lv.jaws),
      JSON.stringify(allLevels.filter((lv) => !lv.jaws).map((lv) => lv.id)),
    );

    // --- PWA: manifest, icons, service worker, cache ---------------------
    const pwa = await cdp.evaluate(`(async () => {
      const link = document.querySelector('link[rel=manifest]');
      const response = link ? await fetch(link.href) : null;
      const manifest = response ? await response.json() : null;
      const icons = [];
      for (const icon of manifest?.icons ?? []) {
        const iconResponse = await fetch(new URL(icon.src, link.href));
        icons.push({
          src: icon.src,
          sizes: icon.sizes,
          ok: iconResponse.ok,
          type: iconResponse.headers.get('content-type') || '',
        });
      }

      const registration = await navigator.serviceWorker.ready;
      const keys = await caches.keys();
      const cacheName = keys.find((key) => key.startsWith('cosmic-billiards-'));
      const cache = cacheName ? await caches.open(cacheName) : null;
      const cached = cache
        ? (await cache.keys()).map((request) => new URL(request.url).pathname)
        : [];
      return {
        href: link ? link.getAttribute('href') : null,
        basePath: link ? new URL('.', link.href).pathname : '/',
        responseOk: Boolean(response && response.ok),
        manifest: manifest
          ? {
            name: manifest.name,
            shortName: manifest.short_name,
            display: manifest.display,
            startUrl: manifest.start_url,
            scope: manifest.scope,
            theme: manifest.theme_color,
          }
          : null,
        icons,
        ready: { active: Boolean(registration.active), scope: registration.scope },
        controller: Boolean(navigator.serviceWorker.controller),
        cacheName,
        cached,
      };
    })()`);
    check(
      'manifest подключён и отдаётся браузеру',
      /(^|\/)manifest\.webmanifest$/.test(pwa.href ?? '') && pwa.responseOk,
      JSON.stringify(pwa),
    );
    check(
      'manifest описывает установимое standalone-приложение',
      pwa.manifest?.name === 'Cosmic Billiards'
        && pwa.manifest?.display === 'standalone'
        && pwa.manifest?.startUrl === './'
        && pwa.manifest?.scope === './'
        && /^#[0-9a-f]{6}$/i.test(pwa.manifest?.theme ?? ''),
      JSON.stringify(pwa.manifest),
    );
    check(
      'все иконки приложения отдаются и имеют размеры 192/512',
      pwa.icons.length >= 4
        && pwa.icons.every((icon) => icon.ok && icon.type.startsWith('image/'))
        && pwa.icons.some((icon) => icon.sizes === '192x192')
        && pwa.icons.some((icon) => icon.sizes === '512x512'),
      JSON.stringify(pwa.icons),
    );
    check(
      'Service Worker активирован и управляет страницей',
      pwa.ready.active === true && pwa.controller === true,
      JSON.stringify({ ready: pwa.ready, controller: pwa.controller }),
    );
    // Build output is hashed and lives under assets/, so the checks below look
    // at paths relative to the deployment base instead of source file names.
    const cachedRelative = pwa.cached.map((path) =>
      path.startsWith(pwa.basePath) ? path.slice(pwa.basePath.length) : path);
    check(
      'кэш содержит оболочку, собранные бандлы, иконки и все треки',
      /^cosmic-billiards-v\d+$/.test(pwa.cacheName ?? '')
        && cachedRelative.length >= 15
        && ['index.html', 'manifest.webmanifest'].every((file) => cachedRelative.includes(file))
        && cachedRelative.some((file) => file.startsWith('assets/') && file.endsWith('.js'))
        && cachedRelative.some((file) => file.startsWith('assets/') && file.endsWith('.css'))
        && !cachedRelative.some((file) => file.startsWith('src/'))
        && cachedRelative.filter((file) => file.endsWith('.ogg')).length === 5
        && cachedRelative.filter((file) => file.startsWith('assets/icons/')).length >= 6
        && cachedRelative.includes('assets/images/alyona-logo.png'),
      JSON.stringify({ cacheName: pwa.cacheName, count: pwa.cached.length, basePath: pwa.basePath, cached: pwa.cached }),
    );

    const appManifest = await cdp.send('Page.getAppManifest');
    check(
      'Chrome разбирает manifest без ошибок',
      Array.isArray(appManifest.errors) && appManifest.errors.length === 0 && /Cosmic Billiards/.test(appManifest.data ?? ''),
      JSON.stringify(appManifest.errors),
    );

    // --- Menu at a smaller viewport --------------------------------------
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1024, height: 600, deviceScaleFactor: 1, mobile: false,
    });
    await sleep(500);
    await cdp.evaluate('document.getElementById("btn-to-menu").click()');
    await sleep(400);
    const smallMenu = await cdp.evaluate(`(() => {
      const logo = document.querySelector('.menu-logo').getBoundingClientRect();
      const menu = document.querySelector('.menu-inner').getBoundingClientRect();
      return {
        ratio: logo.width / logo.height,
        logoWidth: logo.width,
        menuTop: menu.top,
        menuBottom: menu.bottom,
        viewport: window.innerHeight,
        fits: menu.top >= -1 && menu.bottom <= window.innerHeight + 1,
        logoVisible: logo.width > 100 && logo.height > 0,
      };
    })()`);
    check(
      'логотип сохраняет пропорции на экране 1024×600',
      Math.abs(smallMenu.ratio - 1.499) < 0.02 && smallMenu.logoVisible,
      JSON.stringify(smallMenu),
    );
    check('стартовое меню целиком помещается на маленьком экране', smallMenu.fits, JSON.stringify(smallMenu));
    await cdp.send('Emulation.clearDeviceMetricsOverride');

    // --- Mobile viewport --------------------------------------------------
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 390, height: 844, deviceScaleFactor: 2, mobile: true,
    });
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
    await sleep(600);
    const mobile = await cdp.evaluate(`(() => {
      const logo = document.querySelector('.menu-logo').getBoundingClientRect();
      const menu = document.querySelector('.menu-inner').getBoundingClientRect();
      const viewport = window.visualViewport;
      return {
        screenWidth: window.screen.width,
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scale: viewport ? viewport.scale : 1,
        dpr: window.devicePixelRatio,
        logoWidth: Math.round(logo.width),
        ratio: logo.width / logo.height,
        menuWidth: Math.round(menu.width),
        longEnough: document.documentElement.scrollWidth <= window.innerWidth + 1,
        canvas: Boolean(document.getElementById('table-canvas')),
        touch: 'ontouchstart' in window,
        maxTouchPoints: navigator.maxTouchPoints ?? 0,
      };
    })()`);
    check(
      'на мобильном экране игра загружается, масштабируется и принимает касания',
      mobile.dpr >= 2 && mobile.scale > 0 && mobile.scale < 0.5
        && mobile.logoWidth > 50 && Math.abs(mobile.ratio - 1.499) < 0.03
        && mobile.canvas && (mobile.touch || mobile.maxTouchPoints > 0) && mobile.longEnough,
      JSON.stringify(mobile),
    );
    await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false });
    await cdp.send('Emulation.clearDeviceMetricsOverride');
    await sleep(300);

    // --- Offline launch from the service-worker cache --------------------
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', {
      offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0,
    });
    await cdp.send('Page.reload', { ignoreCache: true });
    await sleep(2600);
    const offline = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      if (!api) return { booted: false };
      const audio = [];
      for (const track of api.music.tracks) {
        const response = await fetch(track.src);
        audio.push({
          ok: response.ok,
          size: response.ok ? (await response.arrayBuffer()).byteLength : 0,
        });
      }
      api.audio.unlock();
      api.music.start();
      await new Promise((resolve) => setTimeout(resolve, 400));
      return {
        booted: true,
        screen: api.state.screen,
        menuActive: document.getElementById('screen-menu').classList.contains('is-active'),
        controller: Boolean(navigator.serviceWorker.controller),
        unlocked: api.progress.data.unlocked,
        stars: api.progress.levelStats(1).stars,
        volume: api.progress.data.audio.volume,
        musicEnabled: api.progress.data.audio.music,
        musicPlaying: api.music.state.playing,
        musicRouted: api.music.state.routed,
        context: api.audio.context ? api.audio.context.state : 'none',
        tracks: api.music.tracks.length,
        audio,
      };
    })()`);
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1,
    });
    check(
      'офлайн-перезагрузка открывает игру из кэша',
      offline.booted === true && offline.menuActive === true && offline.controller === true,
      JSON.stringify(offline),
    );
    check(
      'сохранённый прогресс переживает офлайн-запуск',
      offline.unlocked >= 2 && offline.stars >= 1 && Math.abs(offline.volume - 0.35) < 1e-6,
      JSON.stringify({ unlocked: offline.unlocked, stars: offline.stars, volume: offline.volume }),
    );
    check(
      'все пять треков доступны офлайн и музыка запускается',
      offline.tracks === 5
        && offline.audio.length === 5
        && offline.audio.every((item) => item.ok && item.size > 100_000)
        && offline.musicEnabled === true
        && offline.musicPlaying === true
        && offline.musicRouted === true
        && offline.context === 'running',
      JSON.stringify(offline),
    );

    // --- Console hygiene --------------------------------------------------
    check('нет uncaught исключений', pageErrors.length === 0, pageErrors.join(' | '));
    check('нет ошибок в консоли', consoleErrors.length === 0, consoleErrors.join(' | '));

    ws.close();
  } catch (error) {
    check('browser check completed', false, error.stack ?? String(error));
  } finally {
    chrome.kill('SIGKILL');
  }

  const failures = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failures.length}/${results.length} checks passed`);
  if (failures.length) {
    console.log('Failed checks:');
    for (const failure of failures) console.log(` - ${failure.name}: ${failure.detail}`);
    if (chromeStderr && process.env.VERBOSE) console.log(chromeStderr.slice(-4000));
    process.exitCode = 1;
  }
}

main();
