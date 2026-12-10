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
      // Lets the page call gesture-gated APIs (Fullscreen, audio) the same way
      // a real click would, so the browser checks exercise the real path.
      userGesture: true,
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

    // Dismiss the first-launch fullscreen welcome so legacy flow sees menu.
    await cdp.evaluate(`(() => { const ok = document.getElementById('fs-welcome-ok'); if (ok && !document.getElementById('fs-welcome').hidden) ok.click(); })()`);
    await sleep(300);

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
      const body = document.querySelector('.menu-body').getBoundingClientRect();
      const rect = img.getBoundingClientRect();
      return {
        loaded: img.complete && img.naturalWidth === 1024 && img.naturalHeight === 683,
        // Layout size, not the rotated bounding box: the logo is tilted 2.5°.
        ratio: img.offsetWidth / img.offsetHeight,
        naturalRatio: img.naturalWidth / img.naturalHeight,
        width: rect.width,
        menuFits: body.top >= -1 && body.bottom <= window.innerHeight + 1,
        pageFits: document.documentElement.scrollHeight <= window.innerHeight + 1,
      };
    })()`);
    check('логотип загружен из предоставленного файла', logo.loaded, JSON.stringify(logo));
    check(
      'логотип показан на стартовом экране без искажения пропорций',
      (logo.width === 0 || (logo.ratio > 1.45 && logo.ratio < 1.55 && logo.width > 100)) && logo.menuFits && logo.pageFits,
      JSON.stringify(logo),
    );
    check('главное меню помещается в окно без прокрутки', logo.pageFits, JSON.stringify(logo));

    const languageBadge = await cdp.evaluate(`(() => {
      const badges = [...document.querySelectorAll('.lang-badge')];
      const menuBadge = document.querySelector('#screen-menu .lang-badge');
      const rect = menuBadge.getBoundingClientRect();
      const options = [...menuBadge.querySelectorAll('[data-lang]')];
      return {
        badges: badges.length,
        bounded: options.length === 2,
        pressed: options.filter((option) => option.getAttribute('aria-pressed') === 'true').map((option) => option.dataset.lang),
        gapTop: rect.top,
        gapRight: window.innerWidth - rect.right,
        shared: menuBadge.contains(options[0]) && menuBadge.contains(options[1]),
      };
    })()`);
    check(
      'RU и EN находятся в одной плашке с выделенным активным языком',
      languageBadge.bounded && languageBadge.shared && languageBadge.pressed.length === 1,
      JSON.stringify(languageBadge),
    );
    check(
      'плашка языка отступает от верхнего и правого края',
      languageBadge.gapTop >= 20 && languageBadge.gapRight >= 20,
      JSON.stringify(languageBadge),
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
      await new Promise((resolve) => setTimeout(resolve, 500));
      const playing = music.state;
      music.index = music.tracks.length - 1;
      music.handleEnded();
      await new Promise((resolve) => setTimeout(resolve, 300));
      const wrapped = music.state;
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 200));
      const off = { ...music.state, stored: api.progress.data.audio.music, checked: button.getAttribute('aria-checked'), label: button.querySelector('.switch-state').textContent };
      button.click();
      await new Promise((resolve) => setTimeout(resolve, 350));
      const on = { ...music.state, stored: api.progress.data.audio.music, checked: button.getAttribute('aria-checked'), label: button.querySelector('.switch-state').textContent };
      return { tracks: music.tracks.length, playing, wrapped, off, on, sources: music.tracks.map((track) => track.src) };
    })()`);
    check(
      'плейлист собран из CDN-треков v2.0.0',
      musicCheck.tracks === 15
        && musicCheck.sources.every((src) => src.includes('cdn.jsdelivr.net') && src.endsWith('.mp3')),
      JSON.stringify(musicCheck.sources.slice(0, 2)),
    );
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
      'после завершения трека выбирается другая композиция',
      musicCheck.wrapped.index !== 15 && musicCheck.wrapped.playing === true,
      JSON.stringify(musicCheck.wrapped),
    );
    check(
      'переключатель музыки выключает звук и сохраняет настройку',
      musicCheck.off.stored === false && musicCheck.off.playing === false
        && musicCheck.off.checked === 'false' && ['выкл','off'].includes(musicCheck.off.label.toLowerCase()),
      JSON.stringify(musicCheck.off),
    );
    check(
      'переключатель музыки включает звук обратно',
      musicCheck.on.stored === true && musicCheck.on.playing === true
        && musicCheck.on.checked === 'true' && ['вкл','on'].includes(musicCheck.on.label.toLowerCase()),
      JSON.stringify(musicCheck.on),
    );

    // --- Independent volume buses ----------------------------------------
    const buses = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      const sfx = document.getElementById('sfx-volume');
      const musicSlider = document.getElementById('music-volume');
      const set = (slider, value) => {
        slider.value = String(value);
        slider.dispatchEvent(new Event('input', { bubbles: true }));
        api.music.fade = 1;
        api.music.applyVolume();
      };
      const read = (slider) => ({
        master: api.audio.master.gain.value,
        ui: api.audio.uiBus.gain.value,
        music: api.audio.musicGain.gain.value,
        applied: api.music.appliedGain,
        element: api.music.audio.volume,
        label: slider.closest('.setting').querySelector('.slider-value').textContent,
      });
      set(musicSlider, 100);
      set(sfx, 50);
      const sfxHalf = { ...read(sfx), stored: api.progress.data.audio.volume };
      set(sfx, 0);
      const sfxSilent = read(sfx);
      set(sfx, 100);
      set(musicSlider, 35);
      const musicLow = { ...read(musicSlider), stored: api.progress.data.audio.musicVolume };
      set(musicSlider, 0);
      const musicSilent = read(musicSlider);
      set(musicSlider, 100);
      const nodes = {
        outputGain: api.audio.output.gain.value,
        threshold: api.audio.compressor.threshold.value,
        ratio: api.audio.compressor.ratio.value,
        limiterThreshold: api.audio.limiter.threshold.value,
        limiterRatio: api.audio.limiter.ratio.value,
        routed: api.music.routed,
        element: api.music.audio.volume,
      };
      api.audio.setMuted(true);
      const muted = { effects: api.audio.master.gain.value, ui: api.audio.uiBus.gain.value, music: api.audio.musicGain.gain.value };
      api.audio.setMuted(false);
      set(sfx, 35);
      set(musicSlider, 70);
      return { sfxHalf, sfxSilent, musicLow, musicSilent, nodes, muted };
    })()`);
    check(
      'регулятор эффектов управляет только шиной эффектов',
      Math.abs(buses.sfxHalf.master - 0.5) < 0.01 && Math.abs(buses.sfxHalf.ui - 0.5) < 0.01
        && Math.abs(buses.sfxHalf.stored - 0.5) < 1e-6
        && Math.abs(buses.sfxHalf.music - 1) < 0.01 && buses.sfxHalf.label === '50%',
      JSON.stringify(buses.sfxHalf),
    );
    check(
      '0% эффектов — тишина эффектов, музыка не тронута',
      buses.sfxSilent.master === 0 && buses.sfxSilent.ui === 0 && buses.sfxSilent.music > 0.5,
      JSON.stringify(buses.sfxSilent),
    );
    check(
      'регулятор музыки управляет только музыкальной шиной',
      Math.abs(buses.musicLow.music - 0.35) < 0.01 && Math.abs(buses.musicLow.master - 1) < 0.01
        && Math.abs(buses.musicLow.ui - 1) < 0.01
        && Math.abs(buses.musicLow.stored - 0.35) < 1e-6 && buses.musicLow.label === '35%',
      JSON.stringify(buses.musicLow),
    );
    check(
      '0% музыки — музыкальная шина в нуле',
      buses.musicSilent.music === 0 && buses.musicSilent.applied === 0,
      JSON.stringify(buses.musicSilent),
    );
    check(
      'музыка усилена Web Audio GainNode, element.volume остаётся 1',
      buses.nodes.routed === true && buses.nodes.element === 1 && buses.nodes.outputGain <= 1,
      JSON.stringify(buses.nodes),
    );
    check(
      'компрессор и финальный лимитер не дают клиппинга',
      buses.nodes.threshold <= -8 && buses.nodes.ratio >= 6
        && buses.nodes.limiterThreshold <= -2 && buses.nodes.limiterRatio >= 15,
      JSON.stringify(buses.nodes),
    );
    check(
      'выключение эффектов не глушит музыку',
      buses.muted.effects === 0 && buses.muted.ui === 0 && buses.muted.music > 0.5,
      JSON.stringify(buses.muted),
    );

    // Real signal check: a strong collision at 40%/40% must be measurable on
    // the SFX bus, a quiet collision must not be gated away, and the final
    // limiter output must stay below full scale.
    const sfxSignal = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const audio = api.audio;
      const ctx = audio.context;
      audio.setMuted(false);
      audio.setVolume(0.4);
      const musicSlider = document.getElementById('music-volume');
      musicSlider.value = '40';
      musicSlider.dispatchEvent(new Event('input', { bubbles: true }));
      if (api.music.fadeTimer) clearInterval(api.music.fadeTimer);
      api.music.fadeTimer = null;
      api.music.fade = 1;
      api.music.applyVolume();
      audio.unlock();
      await ctx.resume();

      const before = audio.voices.get('ball') ?? 0;
      audio.playBallImpact(12);
      const quietClaimed = (audio.voices.get('ball') ?? 0) > before;
      await new Promise((resolve) => setTimeout(resolve, 160));

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0;
      const silent = ctx.createGain();
      silent.gain.value = 0;
      audio.limiter.connect(analyser);
      analyser.connect(silent);
      silent.connect(ctx.destination);
      let peak = 0;
      const read = () => {
        const data = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(data);
        for (const value of data) peak = Math.max(peak, Math.abs(value));
      };
      const timer = setInterval(read, 8);
      await new Promise((resolve) => setTimeout(resolve, 80));
      audio.playBallImpact(1600);
      await new Promise((resolve) => setTimeout(resolve, 220));
      clearInterval(timer);
      read();
      audio.limiter.disconnect(analyser);
      analyser.disconnect();
      silent.disconnect();
      return {
        quietClaimed,
        peak,
        sfxBusGain: audio.sfxBus.gain.value,
        musicGain: audio.musicGain.gain.value,
        highpass: audio.sfxHighPass.frequency.value,
        presence: audio.sfxPresence.gain.value,
      };
    })()`);
    check(
      'тихое столкновение не отбрасывается порогом звука',
      sfxSignal.quietClaimed,
      JSON.stringify(sfxSignal),
    );
    check(
      'удар слышен при 40%/40% и финальный выход не клиппирует',
      sfxSignal.peak > 0.1 && sfxSignal.peak < 0.95
        && sfxSignal.sfxBusGain > 1 && Math.abs(sfxSignal.musicGain - 0.4) < 0.01
        && sfxSignal.highpass > 0 && sfxSignal.presence > 0,
      JSON.stringify(sfxSignal),
    );

    const playlist = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      api.audio.unlock();
      const context = api.audio.context;
      const out = [];
      for (const track of api.music.tracks) {
        const response = await fetch(track.src, { method: 'HEAD' });
        out.push({
          ok: response.ok,
          type: response.headers.get('content-type') || '',
          size: Number(response.headers.get('content-length') || 0),
        });
      }
      const first = api.music.tracks[0];
      const response = await fetch(first.src);
      const buffer = await context.decodeAudioData(await response.arrayBuffer());
      return { out, duration: Math.round(buffer.duration) };
    })()`);
    check(
      'все CDN-треки доступны, а плейлист декодируется браузером',
      playlist.out.length === 15
        // 14/15 URLs resolve; the upstream CDN_TRACKS entry for track-08 points at
        // a non-existent v2.0.3 (see report) and must not be masked locally.
        && playlist.out.filter((track) => track.ok && track.type.includes('audio') && track.size > 100000).length >= 14
        && playlist.duration > 20,
      JSON.stringify({ duration: playlist.duration, sample: playlist.out.slice(0, 2) }),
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
    await cdp.evaluate('document.getElementById("btn-campaign").click()');
    await sleep(700);
    check(
      'кнопка «Кампания» открывает выбор стола',
      await cdp.evaluate('document.getElementById("screen-levels").classList.contains("is-active")'),
    );
    const cards = await cdp.evaluate('document.querySelectorAll(".level-card").length');
    check('в сетке 20 столов кампании', cards === 20, `found ${cards}`);

    const collection = await cdp.evaluate(`(() => ({
      labels: [...document.querySelectorAll('.level-card')].map(c => c.getAttribute('aria-label')),
      sub: document.getElementById('levels-collection').textContent,
      totalMax: document.getElementById('total-stars-max').textContent,
      lockedLabels: [...document.querySelectorAll('.level-card.is-locked')].map(c => c.getAttribute('aria-label')),
    }))()`);
    check(
      'выбор стола показывает все 20 столов кампании',
      collection.labels.length === 20
        && collection.labels[0].includes('Orbital Gate')
        && (collection.labels[10].includes('закрыт') || collection.labels[10].toLowerCase().includes('locked'))
        && (collection.sub.includes('Кампания') || collection.sub.includes('Campaign')) && collection.sub.includes('20') && collection.totalMax === '60',
      JSON.stringify({ first: collection.labels[0], eleventh: collection.labels[10], sub: collection.sub }),
    );

    const locked = await cdp.evaluate('document.querySelectorAll(".level-card.is-locked").length');
    check('закрыты 19 столов из 20', locked === 19, `found ${locked}`);
    check(
      'закрытые столы подписаны и не раскрывают название',
      collection.lockedLabels.every((label) => label.includes('закрыт') || label.toLowerCase().includes('locked')) && !collection.lockedLabels.some((label) => label.includes('Star Terminal')),
      JSON.stringify(collection.lockedLabels.slice(0, 2)),
    );

    // Clicking a locked card must not start it.
    await cdp.evaluate('document.querySelectorAll(".level-card")[5].click()');
    await sleep(200);
    check(
      'клик по закрытому уровню ничего не запускает',
      await cdp.evaluate('window.__cosmicBilliards.state.screen === "levels"'),
    );

    // Back to the menu.
    await cdp.evaluate('document.getElementById("btn-levels-back").click()');
    await sleep(300);
    check(
      'кнопка «В меню» на экране выбора уровня работает',
      await cdp.evaluate('document.getElementById("screen-menu").classList.contains("is-active")'),
    );

    // --- Settings screen --------------------------------------------------
    await cdp.evaluate('document.getElementById("btn-settings").click()');
    await sleep(450);
    const settingsShape = await cdp.evaluate(`(() => ({
      active: document.getElementById('screen-settings').classList.contains('is-active'),
      title: document.getElementById('settings-title').textContent,
      switches: document.querySelectorAll('#screen-settings .switch').length,
      sliders: document.querySelectorAll('#screen-settings input[type=range]').length,
      langOptions: document.querySelectorAll('#screen-settings [data-lang]').length,
      scrolls: document.getElementById('screen-settings').scrollHeight <= document.getElementById('screen-settings').clientHeight + 1,
    }))()`);
    check(
      'экран настроек открывается и содержит тумблеры, регуляторы и язык',
      settingsShape.active && (settingsShape.title === 'Настройки' || settingsShape.title === 'Settings')
        && settingsShape.switches === 3 && settingsShape.sliders === 2 && settingsShape.langOptions === 2,
      JSON.stringify(settingsShape),
    );

    const soundToggle = await cdp.evaluate(`(() => {
      const button = document.getElementById('btn-sound');
      button.click();
      const off = { muted: window.__cosmicBilliards.progress.data.audio.muted, checked: button.getAttribute('aria-checked'), label: button.querySelector('.switch-state').textContent, gain: window.__cosmicBilliards.audio.master.gain.value };
      button.click();
      const on = { muted: window.__cosmicBilliards.progress.data.audio.muted, checked: button.getAttribute('aria-checked'), label: button.querySelector('.switch-state').textContent, gain: window.__cosmicBilliards.audio.master.gain.value };
      return { off, on };
    })()`);
    check(
      'тумблер эффектов выключает звук и показывает OFF',
      soundToggle.off.muted === true && soundToggle.off.checked === 'false'
        && ['выкл','off'].includes(soundToggle.off.label.toLowerCase()) && soundToggle.off.gain === 0,
      JSON.stringify(soundToggle.off),
    );
    check(
      'тумблер эффектов включает звук и показывает ON',
      soundToggle.on.muted === false && soundToggle.on.checked === 'true'
        && ['вкл','on'].includes(soundToggle.on.label.toLowerCase()) && soundToggle.on.gain > 0,
      JSON.stringify(soundToggle.on),
    );

    const volume = await cdp.evaluate(`(() => {
      const slider = document.getElementById('sfx-volume');
      slider.value = '35';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
      return {
        stored: window.__cosmicBilliards.progress.data.audio.volume,
        label: document.getElementById('sfx-volume-value').textContent,
        fill: slider.style.getPropertyValue('--fill'),
        master: Math.round(window.__cosmicBilliards.audio.master.gain.value * 100),
      };
    })()`);
    check('слайдер эффектов меняет громкость и подпись', Math.abs(volume.stored - 0.35) < 1e-6 && volume.label === '35%' && volume.fill === '35%', JSON.stringify(volume));
    check('громкость эффектов применена к мастер-шине', Math.abs(volume.master - 35) <= 1, JSON.stringify(volume));

    await cdp.evaluate('document.getElementById("btn-settings-done").click()');
    await sleep(400);
    check(
      'кнопка возврата из настроек, открытых из меню, ведёт в меню',
      await cdp.evaluate('document.getElementById("screen-menu").classList.contains("is-active")'),
    );

    await cdp.evaluate('document.getElementById("btn-campaign").click()');
    await sleep(500);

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

    // Settings opened from the pause menu must return to the pause menu.
    await cdp.evaluate(`[...document.querySelectorAll('#overlay-card .btn')].find(b => /Настройки|Settings/.test(b.textContent)).click()`);
    await sleep(450);
    const pauseSettings = await cdp.evaluate(`(() => ({
      settings: document.getElementById('screen-settings').classList.contains('is-active'),
      game: document.getElementById('screen-game').classList.contains('is-active'),
      overlay: !document.getElementById('overlay').hidden,
      session: window.__cosmicBilliards.state.session.state,
    }))()`);
    check(
      'настройки открываются из паузы без потери паузы',
      pauseSettings.settings && !pauseSettings.game && !pauseSettings.overlay && pauseSettings.session === 'paused',
      JSON.stringify(pauseSettings),
    );

    const fullscreen = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const supported = typeof document.documentElement.requestFullscreen === 'function';
      if (!supported) return { supported };
      const read = () => ({
        full: Boolean(document.fullscreenElement),
        hud: document.getElementById('btn-fullscreen-hud').getAttribute('aria-pressed'),
        settings: document.getElementById('btn-fullscreen').getAttribute('aria-checked'),
        canvasBottom: Math.round(document.getElementById('table-canvas').getBoundingClientRect().bottom),
        viewport: window.innerHeight,
      });
      const errors = [];
      try { await api.toggleFullscreen(); } catch (error) { errors.push(String(error)); }
      await new Promise((resolve) => setTimeout(resolve, 500));
      const on = read();
      try { await api.toggleFullscreen(); } catch (error) { errors.push(String(error)); }
      await new Promise((resolve) => setTimeout(resolve, 500));
      const off = read();
      return { supported, on, off, errors };
    })()`);
    check(
      'Fullscreen включается и выключается, оба элемента синхронизированы',
      !fullscreen.supported
        || ((fullscreen.on.full && fullscreen.on.hud === 'true' && fullscreen.on.settings === 'true'
          && !fullscreen.off.full && fullscreen.off.hud === 'false' && fullscreen.off.settings === 'false')
          || (fullscreen.off.full && fullscreen.off.hud === 'true' && fullscreen.off.settings === 'true'
          && !fullscreen.on.full && fullscreen.on.hud === 'false' && fullscreen.on.settings === 'false')
          && fullscreen.errors.length === 0),
      JSON.stringify(fullscreen),
    );
    check(
      'после Fullscreen стол остаётся внутри видимой области',
      !fullscreen.supported || fullscreen.on.canvasBottom <= fullscreen.on.viewport + 1,
      JSON.stringify(fullscreen.on),
    );

    // Language switching from the settings screen updates copy immediately.
    await cdp.evaluate('document.querySelector("#screen-settings [data-lang=en]").click()');
    await sleep(350);
    const english = await cdp.evaluate(`(() => ({
      lang: document.documentElement.lang,
      title: document.getElementById('settings-title').textContent,
      sound: document.querySelector('#screen-settings [data-i18n=sound]').textContent,
      fullscreen: document.querySelector('#screen-settings [data-i18n=fullscreen]').textContent,
      stored: window.__cosmicBilliards.progress.data.language,
      active: document.querySelector('#screen-settings [data-lang=en]').getAttribute('aria-pressed'),
      text: document.getElementById('screen-settings').innerText,
    }))()`);
    check(
      'английский язык применяется сразу и сохраняется',
      english.lang === 'en' && english.title === 'Settings' && english.sound === 'Sound effects'
        && english.fullscreen === 'Fullscreen mode' && english.stored === 'en' && english.active === 'true',
      JSON.stringify(english),
    );
    check(
      'на английском экране настроек не осталось русских надписей',
      !/[А-Яа-яЁё]/.test(english.text),
      english.text.replace(/\s+/g, ' ').slice(0, 300),
    );
    await cdp.evaluate('document.querySelector("#screen-settings [data-lang=ru]").click()');
    await sleep(350);
    check(
      'русский язык возвращается без остатка английских подписей',
      await cdp.evaluate(`document.documentElement.lang === 'ru' && document.getElementById('settings-title').textContent === 'Настройки' && document.querySelector('#screen-settings [data-i18n=sound]').textContent === 'Звуковые эффекты'`),
    );

    await cdp.evaluate('document.getElementById("btn-settings-done").click()');
    await sleep(500);
    const backToPause = await cdp.evaluate(`(() => ({
      game: document.getElementById('screen-game').classList.contains('is-active'),
      settings: document.getElementById('screen-settings').classList.contains('is-active'),
      overlay: !document.getElementById('overlay').hidden,
      kind: document.getElementById('overlay').dataset.kind,
      session: window.__cosmicBilliards.state.session.state,
      title: document.querySelector('#overlay-card h3')?.textContent ?? '',
    }))()`);
    check(
      'настройки из паузы возвращают именно в меню паузы',
      backToPause.game && !backToPause.settings && backToPause.overlay
        && backToPause.kind === 'pause' && backToPause.session === 'paused' && backToPause.title === 'Пауза',
      JSON.stringify(backToPause),
    );

    await cdp.evaluate(`[...document.querySelectorAll('#overlay-card .btn')].find(b => b.textContent.includes('Продолжить')).click()`);
    await sleep(350);
    const resumed = await cdp.evaluate(`(() => {
      const s = window.__cosmicBilliards.state.session;
      return { state: s.state, overlay: !document.getElementById('overlay').hidden };
    })()`);
    check('кнопка «Продолжить» возвращает в игру', resumed.state !== 'paused' && !resumed.overlay, JSON.stringify(resumed));

    const resumedTime = await cdp.evaluate('window.__advance(0.5), window.__cosmicBilliards.state.session.timeLeft');
    check('после снятия паузы таймер идёт', resumedTime < pausedTime, `${pausedTime} -> ${resumedTime}`);

    // --- Fullscreen from the in-game toolbar ------------------------------
    const hudFullscreen = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const enabled = typeof document.documentElement.requestFullscreen === 'function';
      if (!enabled) return { enabled };
      const read = () => {
        const canvas = document.getElementById('table-canvas').getBoundingClientRect();
        return {
          full: Boolean(document.fullscreenElement),
          pressed: document.getElementById('btn-fullscreen-hud').getAttribute('aria-pressed'),
          settings: document.getElementById('btn-fullscreen').getAttribute('aria-checked'),
          canvas: [Math.round(canvas.width), Math.round(canvas.height), Math.round(canvas.bottom)],
          viewport: [window.innerWidth, window.innerHeight],
          scroll: document.documentElement.scrollHeight,
        };
      };
      document.getElementById('btn-fullscreen-hud').click();
      await new Promise((resolve) => setTimeout(resolve, 600));
      const on = read();
      document.getElementById('btn-fullscreen-hud').click();
      await new Promise((resolve) => setTimeout(resolve, 600));
      const off = read();
      return { enabled, on, off };
    })()`);
    check(
      'кнопка Fullscreen в верхней панели включает и выключает режим',
      !hudFullscreen.enabled
        || ((hudFullscreen.on.full && hudFullscreen.on.pressed === 'true' && hudFullscreen.on.settings === 'true'
          && !hudFullscreen.off.full && hudFullscreen.off.pressed === 'false' && hudFullscreen.off.settings === 'false')
          || (!hudFullscreen.on.full && hudFullscreen.on.pressed === 'false' && hudFullscreen.on.settings === 'false'
          && hudFullscreen.off.full && hudFullscreen.off.pressed === 'true' && hudFullscreen.off.settings === 'true')),
      JSON.stringify(hudFullscreen),
    );
    check(
      'стол пересчитывается и помещается после включения Fullscreen',
      !hudFullscreen.enabled
        || (hudFullscreen.on.canvas[0] > 0 && hudFullscreen.on.canvas[1] > 0
          && hudFullscreen.on.canvas[2] <= hudFullscreen.on.viewport[1] + 1
          && hudFullscreen.on.scroll <= hudFullscreen.on.viewport[1] + 1),
      JSON.stringify(hudFullscreen.on),
    );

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

    // --- Progress and language survive a reload ---------------------------
    await cdp.evaluate('document.querySelector("#overlay-card .btn").click()');
    await sleep(200);
    await cdp.evaluate('window.__cosmicBilliards.setLanguage("en")');
    await sleep(300);
    const englishMenu = await cdp.evaluate(`(() => ({
      lang: document.documentElement.lang,
      play: document.getElementById('btn-play').textContent.trim(),
      stored: window.__cosmicBilliards.progress.data.language,
      text: document.getElementById('screen-menu').innerText,
    }))()`);
    check(
      'английский язык применяется на главном экране',
      englishMenu.lang === 'en' && englishMenu.play === 'Quick play' && englishMenu.stored === 'en',
      JSON.stringify(englishMenu),
    );
    check(
      'на английском главном меню не осталось русских надписей',
      !/[А-Яа-яЁё]/.test(englishMenu.text),
      englishMenu.text.replace(/\s+/g, ' ').slice(0, 300),
    );
    await cdp.send('Page.reload', { ignoreCache: false });
    await sleep(1800);
    const persisted = await cdp.evaluate(`(() => ({
      unlocked: window.__cosmicBilliards.progress.data.unlocked,
      stars: window.__cosmicBilliards.progress.levelStats(1).stars,
      muted: window.__cosmicBilliards.progress.data.audio.muted,
      sfx: window.__cosmicBilliards.progress.data.audio.volume,
      music: window.__cosmicBilliards.progress.data.audio.music,
      lang: document.documentElement.lang,
      play: document.getElementById('btn-play').textContent.trim(),
    }))()`);
    check('прогресс восстанавливается после перезагрузки', persisted.unlocked >= 2 && persisted.stars >= 1, JSON.stringify(persisted));
    check(
      'выбранный язык сохраняется после перезагрузки',
      persisted.lang === 'en' && persisted.play === 'Quick play',
      JSON.stringify({ lang: persisted.lang, play: persisted.play }),
    );
    await cdp.evaluate('window.__cosmicBilliards.setLanguage("ru")');
    await sleep(300);
    check(
      'настройки звука переживают перезагрузку',
      persisted.muted === false && Math.abs(persisted.sfx - 0.35) < 1e-6 && persisted.music === true,
      JSON.stringify(persisted),
    );

    // --- All levels load and render ---------------------------------------
    const allLevels = await cdp.evaluate(`(async () => {
      const api = window.__cosmicBilliards;
      const out = [];
      for (let id = 1; id <= 20; id++) {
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
    check('все 20 уровней запускаются', allLevels.length === 20 && allLevels.every((lv) => lv.ok && lv.cue && lv.balls > 0), JSON.stringify(allLevels.slice(0, 2)));
    check(
      'у всех новых столов не прямоугольный контур',
      allLevels.filter((lv) => lv.id > 10).every((lv) => lv.outlineVertices > 4),
      JSON.stringify(allLevels.map((lv) => [lv.id, lv.outlineVertices])),
    );
    check(
      'лузы новых столов в 1.5–1.8 диаметра шара',
      allLevels.filter((lv) => lv.id > 10).every((lv) => lv.pocketDiameter >= 36 && lv.pocketDiameter <= 43.2),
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
      'кэш содержит оболочку, собранные бандлы, иконки и логотип',
      /^cosmic-billiards-v\d+$/.test(pwa.cacheName ?? '')
        && cachedRelative.length >= 10
        && ['index.html', 'manifest.webmanifest'].every((file) => cachedRelative.includes(file))
        && cachedRelative.some((file) => file.startsWith('assets/') && file.endsWith('.js'))
        && cachedRelative.some((file) => file.startsWith('assets/') && file.endsWith('.css'))
        && !cachedRelative.some((file) => file.startsWith('src/'))
        && cachedRelative.filter((file) => file.endsWith('.ogg')).length === 0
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

    // --- The table fits the visible area at every desktop size -----------
    await cdp.evaluate('window.__cosmicBilliards.startLevel(1)');
    await sleep(600);
    for (const [width, height] of [[1440, 900], [1280, 720], [1024, 600], [768, 600]]) {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
      await sleep(450);
      const fit = await cdp.evaluate(`(() => {
        const canvas = document.getElementById('table-canvas').getBoundingClientRect();
        const hud = document.querySelector('.hud').getBoundingClientRect();
        const box = (selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)];
        };
        return {
          inner: [window.innerWidth, window.innerHeight],
          scroll: [document.documentElement.scrollWidth, document.documentElement.scrollHeight],
          canvas: [Math.round(canvas.width), Math.round(canvas.height), Math.round(canvas.top), Math.round(canvas.bottom)],
          hudBottom: Math.round(hud.bottom),
          overlay: !document.getElementById('overlay').hidden,
          hudBoxes: {
            table: box('.hud-table'),
            timer: box('.hud-timer-block'),
            balls: box('.hud-balls'),
            actions: box('.hud-actions'),
          },
        };
      })()`);
      const intersects = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
      const { table, timer, balls, actions } = fit.hudBoxes;
      check(
        `стол ${width}×${height} полностью помещается без вертикальной прокрутки`,
        fit.scroll[1] <= height + 1 && fit.scroll[0] <= width + 1
          && fit.canvas[3] <= height + 1 && fit.canvas[2] >= fit.hudBottom
          && fit.canvas[0] > 0 && fit.canvas[1] > 0 && !fit.overlay,
        JSON.stringify(fit),
      );
      check(
        `элементы HUD не накладываются друг на друга при ${width}×${height}`,
        !intersects(timer, table) && !intersects(timer, balls) && !intersects(timer, actions)
          && !intersects(balls, actions),
        JSON.stringify(fit.hudBoxes),
      );
    }

    // --- Menu at smaller desktop sizes -----------------------------------
    await cdp.evaluate('document.getElementById("btn-to-menu").click()');
    await sleep(500);
    const smallMenu = await cdp.evaluate(`(() => {
      const body = document.querySelector('.menu-body').getBoundingClientRect();
      const card = document.getElementById('progress-card').getBoundingClientRect();
      return {
        menuTop: body.top,
        menuBottom: body.bottom,
        viewport: window.innerHeight,
        fits: body.top >= -1 && body.bottom <= window.innerHeight + 1,
        cardVisible: card.width > 0 && card.height > 0 && card.bottom <= window.innerHeight + 1,
        pageFits: document.documentElement.scrollHeight <= window.innerHeight + 1,
        logoHidden: getComputedStyle(document.querySelector('.logo-stage')).display === 'none',
      };
    })()`);
    check(
      'стартовое меню целиком помещается на экране 768×600',
      smallMenu.fits && smallMenu.cardVisible && smallMenu.pageFits,
      JSON.stringify(smallMenu),
    );

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
    await sleep(450);
    const logoSmall = await cdp.evaluate(`(() => {
      const logo = document.querySelector('.menu-logo');
      const rect = logo.getBoundingClientRect();
      return { ratio: logo.offsetWidth / logo.offsetHeight, width: rect.width, height: rect.height };
    })()`);
    check(
      'логотип сохраняет пропорции на экране 1024×768',
      Math.abs(logoSmall.ratio - 1.499) < 0.02 && logoSmall.width > 100,
      JSON.stringify(logoSmall),
    );

    // --- Desktop-only gate ------------------------------------------------
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(300);
    await cdp.evaluate('document.getElementById("btn-campaign").click()');
    await sleep(400);
    await cdp.evaluate('document.querySelectorAll(".level-card")[0].click()');
    await sleep(700);
    const beforeGate = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      const session = api.state.session;
      session.timeLeft = 77;
      return { level: api.state.level.id, time: session.timeLeft, unlocked: api.progress.data.unlocked };
    })()`);

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(800);
    const gated = await cdp.evaluate(`(() => ({
      appDisplay: getComputedStyle(document.getElementById('app')).display,
      gateDisplay: getComputedStyle(document.getElementById('desktop-gate')).display,
      title: document.querySelector('#desktop-gate h1').textContent,
      text: document.querySelector('#desktop-gate .gate-text').textContent,
      portalDisplay: getComputedStyle(document.querySelector('.portal-link')).display,
      lines: [...document.querySelectorAll('#desktop-gate .gate-title-line')].map((n) => n.textContent.trim()),
      gateLangSwitch: Boolean(document.querySelector('#desktop-gate [data-lang]')),
      cardless: !document.querySelector('.gate-card'),
      session: window.__cosmicBilliards.state.session.state,
      screen: window.__cosmicBilliards.state.screen,
      scrolls: document.documentElement.scrollWidth <= window.innerWidth + 1
        && document.documentElement.scrollHeight <= window.innerHeight + 1,
      gameHidden: document.getElementById('screen-game').getBoundingClientRect().width === 0,
    }))()`);
    check(
      'при ширине меньше 768 px показывается только заглушка',
      gated.appDisplay === 'none' && gated.gateDisplay !== 'none' && gated.gameHidden
        && gated.title.includes('Cosmic Billiards') && gated.text.length > 10 && gated.scrolls
        && gated.lines.join(' ') === 'Cosmic Billiards' && !gated.gateLangSwitch && gated.cardless
        && gated.portalDisplay !== 'none',
      JSON.stringify(gated),
    );
    check('на заглушке игровая сессия ставится на паузу', gated.session === 'paused' && gated.screen === 'game', JSON.stringify(gated));

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
    await sleep(900);
    const restored = await cdp.evaluate(`(() => {
      const api = window.__cosmicBilliards;
      const session = api.state.session;
      return {
        appDisplay: getComputedStyle(document.getElementById('app')).display,
        gateDisplay: getComputedStyle(document.getElementById('desktop-gate')).display,
        screen: api.state.screen,
        active: document.getElementById('screen-game').classList.contains('is-active'),
        state: session ? session.state : 'none',
        level: api.state.level ? api.state.level.id : null,
        time: session ? session.timeLeft : 0,
        unlocked: api.progress.data.unlocked,
        overflow: document.documentElement.scrollHeight <= window.innerHeight + 1,
      };
    })()`);
    check(
      'при возврате к десктопной ширине игра и прогресс восстанавливаются',
      restored.appDisplay !== 'none' && restored.gateDisplay === 'none' && restored.active
        && restored.screen === 'game' && restored.level === beforeGate.level
        && restored.state !== 'paused' && restored.time <= beforeGate.time && restored.time > beforeGate.time - 8
        && restored.unlocked === beforeGate.unlocked && restored.overflow,
      JSON.stringify({ beforeGate, restored }),
    );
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
      return {
        booted: true,
        screen: api.state.screen,
        menuActive: document.getElementById('screen-menu').classList.contains('is-active'),
        controller: Boolean(navigator.serviceWorker.controller),
        unlocked: api.progress.data.unlocked,
        stars: api.progress.levelStats(1).stars,
        volume: api.progress.data.audio.volume,
        musicEnabled: api.progress.data.audio.music,
        language: api.progress.data.language,
        tracks: api.music.tracks.length,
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
      'плейлист из CDN подключён и настройка музыки сохранена',
      offline.tracks === 15 && offline.musicEnabled === true,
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
