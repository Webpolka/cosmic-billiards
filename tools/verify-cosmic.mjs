#!/usr/bin/env node
/** Focused browser verification for the Cosmic Games standardisation:
 *  locale boot (?lang), portal link position, mobile gate, fullscreen
 *  welcome (sessionStorage), audio defaults & persistence, CDN tracks.
 *  One fresh Chrome profile per run; storage is cleared between scenarios
 *  by navigating with evaluate-side localStorage/sessionStorage clears.
 */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = Number(process.env.CDP_PORT ?? 9555);
const APP = process.env.APP_URL ?? 'http://localhost:5173/';
const CHROME = process.env.CHROME_BIN ?? 'google-chrome';

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
  '--mute-audio', '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${PORT}`, '--window-size=1440,900', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] });

let wsUrl;
for (let i = 0; i < 80; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
    const t = await r.json();
    const p = t.find((x) => x.type === 'page');
    if (p) { wsUrl = p.webSocketDebuggerUrl; break; }
  } catch {}
  await sleep(150);
}
const ws = new WebSocket(wsUrl);
await new Promise((res) => ws.addEventListener('open', res, { once: true }));
let id = 1; const pending = new Map(); const handlers = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); return; }
  for (const h of handlers) h(m);
});
const send = (method, params = {}) => new Promise((res) => { const i = id++; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
const errors = [];
handlers.push((m) => { if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? 'exception'); });
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok: Boolean(ok) }); console.log(`${ok ? '✔' : '✖'} ${name}${ok ? '' : ' -> ' + detail}`); };

await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');

async function navigate(url) { await send('Page.navigate', { url }); await sleep(2000); }

// Clear storage then load a locale URL
async function freshLoad(url) {
  await navigate(APP);
  await ev(`(() => { localStorage.clear(); sessionStorage.clear(); })()`);
  await navigate(url);
}

try {
  // ---------- Desktop EN (default, clean storage) ----------
  await freshLoad(APP);
  const en = await ev(`(() => {
    const api = window.__cosmicBilliards;
    const link = document.querySelector('.portal-link');
    const r = link.getBoundingClientRect();
    return {
      booted: Boolean(api), lang: document.documentElement.lang,
      fsVisible: !document.getElementById('fs-welcome').hidden,
      fsTitle: document.getElementById('fs-welcome-title').textContent.trim(),
      fsText: document.getElementById('fs-welcome').querySelector('p').textContent.trim().slice(0, 60),
      fsBtn: document.getElementById('fs-welcome-ok').textContent.trim(),
      portalHref: link.href, portalText: link.textContent.trim(),
      portalRect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      portalCount: document.querySelectorAll('.portal-link').length,
      cornerTopDelta: Math.abs(Math.round(r.y) - Math.round(document.querySelector('#screen-menu .topbar .lang-badge').getBoundingClientRect().y)),
      cornerSideDelta: Math.abs(Math.round(r.x) - Math.round(window.innerWidth - document.querySelector('#screen-menu .topbar .lang-badge').getBoundingClientRect().right)),
      cornerOverlap: (() => { const lr = document.querySelector('#screen-menu .topbar .lang-badge').getBoundingClientRect(); return !(r.right < lr.left || lr.right < r.left) && !(r.bottom < lr.top || lr.bottom < r.top); })(),
      musicDefault: api.progress.data.audio.musicVolume,
      sfxDefault: api.progress.data.audio.volume,
      tracks: api.music.tracks.length,
      track0: api.music.tracks[0]?.src ?? null,
    };
  })()`);
  check('Desktop EN boots (default English)', en.booted && en.lang === 'en', JSON.stringify(en));
  check('Fullscreen welcome visible on first load (EN title/text/OK)',
    en.fsVisible && en.fsTitle === 'FULLSCREEN MODE' && en.fsText.startsWith('For the best gaming experience') && en.fsBtn === 'OK', JSON.stringify(en));
  check('Portal link top-left, single instance, href+text',
    en.portalCount === 1 && en.portalRect.x <= 28 && en.portalRect.y <= 28 && en.portalRect.w >= 44 && en.portalRect.h >= 44
    && en.portalHref.includes('webpolka.github.io/cosmic-games') && en.portalText === 'Go to Universe', JSON.stringify(en));
  check('Corner grid: portal and language switch share identical edge distances (desktop)',
    en.cornerTopDelta === 0 && en.cornerSideDelta === 0 && !en.cornerOverlap, JSON.stringify(en));
  check('Fresh audio defaults Music 25% / SFX 50%', en.musicDefault === 0.25 && en.sfxDefault === 0.5, JSON.stringify(en));
  check('CDN_TRACKS loaded (15 tracks, v2.0.0 tracks/)', en.tracks === 15 && en.track0.includes('@v2.0.0/tracks/'), en.track0);

  // Dismiss welcome via OK (real click path) then verify sessionStorage behaviour
  await ev(`document.getElementById('fs-welcome-ok').click()`);
  await sleep(400);
  const afterOk = await ev(`(() => ({
    hidden: document.getElementById('fs-welcome').hidden,
    session: sessionStorage.getItem('cosmic-billiards.fsWelcome.v1'),
    full: Boolean(document.fullscreenElement),
  }))()`);
  check('OK dismisses welcome, sets sessionStorage, attempts fullscreen',
    afterOk.hidden && afterOk.session === '1', JSON.stringify(afterOk));
  if (afterOk.full) await ev(`document.exitFullscreen().catch(()=>{})`);
  await sleep(300);

  // Reload same tab: welcome must NOT reappear; volumes user-set must persist
  await ev(`(() => {
    const api = window.__cosmicBilliards;
    api.progress.setAudio(0.7, false, true, 0.4);
  })()`);
  await send('Page.reload', {}); await sleep(2000);
  const reloaded = await ev(`(() => ({
    fsVisible: !document.getElementById('fs-welcome').hidden,
    music: window.__cosmicBilliards.progress.data.audio.musicVolume,
    sfx: window.__cosmicBilliards.progress.data.audio.volume,
    lang: document.documentElement.lang,
    tracks: window.__cosmicBilliards.music.tracks.length,
  }))()`);
  check('Reload same tab: no welcome again; user volumes 40/70 preserved',
    !reloaded.fsVisible && reloaded.music === 0.4 && reloaded.sfx === 0.7, JSON.stringify(reloaded));

  // Clear settings -> defaults again
  await ev(`(() => { localStorage.removeItem('cosmic-billiards.progress.v1'); })()`);
  await send('Page.reload', {}); await sleep(2000);
  const cleared = await ev(`(() => ({
    music: window.__cosmicBilliards.progress.data.audio.musicVolume,
    sfx: window.__cosmicBilliards.progress.data.audio.volume,
  }))()`);
  check('Cleared settings -> defaults 25/50 again', cleared.music === 0.25 && cleared.sfx === 0.5, JSON.stringify(cleared));

  // ---------- Desktop RU via ?lang=ru ----------
  await freshLoad(`${APP}?lang=ru`);
  const ru = await ev(`(() => {
    const link = document.querySelector('.portal-link');
    return {
      lang: document.documentElement.lang,
      stored: window.__cosmicBilliards.progress.data.language,
      play: document.getElementById('btn-play').textContent.trim(),
      portal: link.textContent.trim(), href: link.href,
      fsTitle: document.getElementById('fs-welcome-title').textContent.trim(),
      fsVisible: !document.getElementById('fs-welcome').hidden,
      settings: (() => { document.getElementById('btn-settings').click(); return document.getElementById('settings-title').textContent.trim(); })(),
    };
  })()`);
  check('Desktop RU ?lang=ru fully Russian (menu, settings, portal, fs)',
    ru.lang === 'ru' && ru.stored === 'ru' && ru.play === 'Быстрая игра' && ru.portal === 'Во Вселенную'
    && ru.fsTitle === 'ПОЛНОЭКРАННЫЙ РЕЖИМ' && ru.fsVisible && ru.settings === 'Настройки', JSON.stringify(ru));
  // switch language without reload
  await ev(`document.querySelector('#screen-settings [data-lang=en]').click()`);
  await sleep(400);
  const switched = await ev(`(() => ({
    lang: document.documentElement.lang,
    title: document.getElementById('settings-title').textContent.trim(),
    urlLang: new URLSearchParams(location.search).get('lang'),
    portal: document.querySelector('.portal-link').textContent.trim(),
  }))()`);
  check('Language switch RU->EN without reload (URL ?lang updated)',
    switched.lang === 'en' && switched.title === 'Settings' && switched.urlLang === 'en' && switched.portal === 'Go to Universe', JSON.stringify(switched));

  // ---------- Game smoke: start level, physics moves ----------
  await ev(`(() => { document.getElementById('btn-settings-done').click(); })()`);
  await sleep(300);
  const game = await ev(`(async () => {
    const api = window.__cosmicBilliards;
    if (document.getElementById('fs-welcome') && !document.getElementById('fs-welcome').hidden) document.getElementById('fs-welcome-ok').click();
    api.startLevel(1);
    await new Promise(r => setTimeout(r, 400));
    const s = api.state.session;
    const before = { x: s.cue.x, y: s.cue.y, screen: api.state.screen };
    const aim = { x: s.cue.x + 420, y: s.cue.y - 40 };
    s.setAim(aim);
    // drive a shot through the session API: press, pull back, release
    if (typeof s.beginCharge === 'function') s.beginCharge(aim);
    if (typeof s.updateCharge === 'function') s.updateCharge({ x: aim.x - 260, y: aim.y + 25 });
    if (typeof s.releaseCharge === 'function') s.releaseCharge();
    for (let i = 0; i < 120; i++) s.update(1/60);
    return { before, state: s.state, cue: { x: Math.round(s.cue.x), y: Math.round(s.cue.y) }, shots: s.shots };
  })()`);
  check('Game starts and physics runs (cue moves after shot)', game.before.screen === 'game' && (game.cue.x !== Math.round(game.before.x) || game.shots > 0), JSON.stringify(game));

  // ---------- Portal visibility by screen (Desktop) ----------
  const portalVis = `(() => {
    const link = document.querySelector('.portal-link');
    const r = link.getBoundingClientRect();
    return {
      screen: document.querySelector('.screen.is-active')?.id ?? null,
      portalVisibleClass: document.body.classList.contains('portal-visible'),
      display: getComputedStyle(link).display,
      w: Math.round(r.width), h: Math.round(r.height),
      arrowFill: link.querySelector('.portal-arrow path')?.getAttribute('fill') ?? null,
    };
  })()`;
  const inGame = await ev(portalVis);
  check('Portal hidden during active game (desktop)',
    inGame.screen === 'screen-game' && inGame.display === 'none' && !inGame.portalVisibleClass, JSON.stringify(inGame));
  // pause via the HUD button (real click path)
  await ev(`document.getElementById('btn-pause').click()`);
  await sleep(400);
  const paused = await ev(portalVis);
  check('Portal still hidden while paused (desktop)',
    paused.screen === 'screen-game' && paused.display === 'none', JSON.stringify(paused));
  // back to the main menu (HUD button, real click path): button reappears
  await ev(`document.getElementById('btn-to-menu').click()`);
  await sleep(500);
  const backMenu = await ev(portalVis);
  check('Portal reappears back in the main menu (desktop)',
    backMenu.screen === 'screen-menu' && backMenu.portalVisibleClass && backMenu.display !== 'none' && backMenu.w >= 44 && backMenu.h >= 44 && Boolean(backMenu.arrowFill), JSON.stringify(backMenu));

  // ---------- Mobile gate EN (cardless layout, 320px minimum) ----------
  await freshLoad(APP);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(700);
  const gateProbe = `(() => {
    const gate = document.getElementById('desktop-gate');
    const link = document.querySelector('.portal-link');
    const r = link.getBoundingClientRect();
    const lines = [...document.querySelectorAll('#desktop-gate .gate-title-line')].map((n) => n.textContent.trim());
    const tr = document.querySelector('#desktop-gate h1').getBoundingClientRect();
    const badgeEl = document.querySelector('.gate-badge');
    const br = badgeEl.getBoundingClientRect();
    const text = document.querySelector('.gate-text').textContent.trim();
    const textR = document.querySelector('.gate-text').getBoundingClientRect();
    const inner = document.querySelector('.gate-inner');
    const ir = inner.getBoundingClientRect();
    const arrow = link.querySelector('.portal-arrow');
    const arrowPath = arrow?.querySelector('path');
    return {
      appDisplay: getComputedStyle(document.getElementById('app')).display,
      gateDisplay: getComputedStyle(gate).display,
      lines, titleFont: Math.round(tr.height / 2.04),
      badge: badgeEl.textContent.trim(),
      badgeGap: Math.round(br.top - (tr.bottom)),
      badgeBelowTitle: br.top >= tr.bottom - 1,
      textBelowBadge: textR.top >= br.bottom - 1,
      text, innerWidth: Math.round(ir.width),
      gateLangSwitch: Boolean(document.querySelector('#desktop-gate .lang-badge, #desktop-gate [data-lang]')),
      cardless: !document.querySelector('.gate-card') && getComputedStyle(inner).backgroundColor === 'rgba(0, 0, 0, 0)' && getComputedStyle(inner).borderTopWidth === '0px',
      portalRect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      portalDisplay: getComputedStyle(link).display,
      portalText: link.textContent.trim(),
      arrowFilled: Boolean(arrowPath && arrowPath.getAttribute('fill')),
      arrowLeftOfText: Boolean(arrow && link.querySelector('span') && arrow.getBoundingClientRect().right <= link.querySelector('span').getBoundingClientRect().left + 1),
      noHScroll: document.documentElement.scrollWidth <= window.innerWidth + 1,
      canHScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth,
      contentUnshrunk: (() => { const h=document.querySelector('#desktop-gate h1'); const r=h.getBoundingClientRect(); return r.width >= 276; })(),
      overlap: !(tr.bottom < r.top || r.bottom < tr.top) && !(tr.right < r.left || r.right < tr.left),
    };
  })()`;
  const mobEn = await ev(gateProbe);
  check('Mobile EN gate: cardless, two-line large title, badge+gap, text, portal top-left',
    mobEn.appDisplay === 'none' && mobEn.gateDisplay !== 'none'
    && mobEn.lines.join(' ') === 'Cosmic Billiards' && mobEn.titleFont >= 40
    && mobEn.badge === 'Desktop Only' && mobEn.badgeBelowTitle && mobEn.badgeGap >= 16
    && mobEn.textBelowBadge && mobEn.text.includes('keyboard and mouse')
    && mobEn.portalRect.x <= 24 && mobEn.portalRect.y <= 24 && mobEn.portalRect.w >= 44 && mobEn.portalRect.h >= 44
    && mobEn.portalDisplay !== 'none' && mobEn.portalText === 'Go to Universe'
    && mobEn.arrowFilled && mobEn.arrowLeftOfText
    && !mobEn.gateLangSwitch && mobEn.cardless
    && !mobEn.overlap && mobEn.noHScroll, JSON.stringify(mobEn));

  // At exactly 320px the gate still fits without horizontal scrolling...
  await send('Emulation.setDeviceMetricsOverride', { width: 320, height: 700, deviceScaleFactor: 2, mobile: false });
  await sleep(500);
  const w320 = await ev(gateProbe);
  check('Viewport 320px: gate intact, min-width held, no h-scroll',
    w320.innerWidth >= 320 && w320.innerWidth <= 342 && w320.noHScroll && w320.lines.join(' ') === 'Cosmic Billiards' && !w320.canHScroll && w320.innerWidth >= 320, JSON.stringify(w320));

  // ...and below 320px the 320px minimum wins: the page scrolls horizontally.
  await send('Emulation.setDeviceMetricsOverride', { width: 260, height: 600, deviceScaleFactor: 2, mobile: false });
  await sleep(500);
  const w260 = await ev(gateProbe);
  check('Viewport <320px: horizontal scroll appears, content not shrunk',
    w260.innerWidth >= 260 && w260.innerWidth <= 342 && w260.canHScroll && w260.scrollWidth >= 320 && w260.contentUnshrunk && w260.titleFont === w320.titleFont, JSON.stringify(w260));

  // ---------- Mobile gate RU ----------
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await ev(`(() => { localStorage.clear(); sessionStorage.clear(); })()`);
  await navigate(`${APP}?lang=ru`);
  await sleep(500);
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await sleep(400);
  const mobRu = await ev(`(() => {
    const link = document.querySelector('.portal-link');
    const r = link.getBoundingClientRect();
    return {
      title: document.querySelector('#desktop-gate h1').textContent.trim(),
      badge: document.querySelector('.gate-badge')?.textContent.trim(),
      text: document.querySelector('.gate-text').textContent.trim(),
      portalText: link.textContent.trim(),
      x: Math.round(r.x), y: Math.round(r.y),
      lang: document.documentElement.lang,
      gateLangSwitch: Boolean(document.querySelector('#desktop-gate [data-lang]')),
    };
  })()`);
  check('Mobile RU gate fully Russian, portal top-left, no gate lang switch',
    mobRu.lang === 'ru' && mobRu.badge === 'Только для компьютера'
    && mobRu.text.includes('клавиатуры и мыши') && mobRu.portalText === 'Во Вселенную'
    && mobRu.x <= 24 && mobRu.y <= 24 && !mobRu.gateLangSwitch, JSON.stringify(mobRu));

  await send('Emulation.clearDeviceMetricsOverride');
  check('No uncaught page exceptions during verification', errors.length === 0, errors.join(' | ').slice(0, 400));
} catch (e) {
  check('verification completed', false, e.stack ?? String(e));
} finally {
  try { ws.close(); } catch {}
  chrome.kill('SIGKILL');
}
const fails = results.filter((r) => !r.ok);
console.log(`\n${results.length - fails.length}/${results.length} verification checks passed`);
process.exitCode = fails.length ? 1 : 0;
