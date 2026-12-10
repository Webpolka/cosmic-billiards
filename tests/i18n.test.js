/**
 * Localisation audit.
 *
 * These checks make "the interface is fully translated" a property of the
 * repository rather than a claim: dictionaries must match key for key, every
 * `data-i18n` key used by index.html must exist, every active table must carry
 * an English subtitle, and UI modules may not contain Russian literals.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { LANGUAGES, TRANSLATIONS, t, translationKeys } from '../src/i18n.js';
import { ACTIVE_LEVELS } from '../src/game/collections.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

test('русский и английский словари содержат одинаковый набор ключей', () => {
  const ru = Object.keys(TRANSLATIONS.ru).sort();
  const en = Object.keys(TRANSLATIONS.en).sort();
  assert.deepEqual(en, ru);
  assert.ok(ru.length > 80, `словарь слишком мал: ${ru.length} ключей`);
});

test('каждый перевод непустой и сохраняет плейсхолдеры', () => {
  const placeholders = (value) =>
    [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

  for (const key of translationKeys()) {
    for (const lang of LANGUAGES) {
      const value = TRANSLATIONS[lang][key];
      assert.equal(typeof value, 'string', `${lang}.${key} должен быть строкой`);
      assert.ok(value.trim().length > 0, `${lang}.${key} пуст`);
    }
    assert.deepEqual(
      placeholders(TRANSLATIONS.en[key]),
      placeholders(TRANSLATIONS.ru[key]),
      `плейсхолдеры ${key} не совпадают`,
    );
  }
});

test('все ключи разметки объявлены на обоих языках', () => {
  const html = read('index.html');
  const keys = [...html.matchAll(/data-i18n(?:-title|-aria|-placeholder|-content)?="([^"]+)"/g)]
    .map((match) => match[1]);

  assert.ok(keys.length >= 60, `в разметке найдено только ${keys.length} ключей`);
  for (const key of keys) {
    for (const lang of LANGUAGES) {
      assert.ok(TRANSLATIONS[lang][key], `${lang}: ключ разметки «${key}» отсутствует`);
    }
  }
});

test('заглушка, настройки и игровая панель переведены', () => {
  const html = read('index.html');
  for (const id of ['desktop-gate', 'screen-settings', 'hud', 'screen-levels']) {
    assert.match(html, new RegExp(`id="${id}"`));
  }
  // Gate title is authored text (Cosmic / Billiards in two rows), not an
  // i18n key: the game name is identical in both languages.
  assert.match(html, /class="gate-title-line">Cosmic</);
  assert.match(html, /class="gate-title-line">Billiards</);
  assert.match(html, /data-i18n="gateText"/);
  assert.match(html, /data-i18n="gateBadge"/);
  assert.match(html, /class="portal-link"/);
  assert.match(html, /data-i18n="goToUniverse"/);
  // Portal arrow is an inline filled SVG (not a text arrow character), and
  // the button starts visible only on the main menu.
  assert.match(html, /class="portal-arrow"[^>]*>[\s\S]*?<path fill="url\(#portalArrowGrad\)"/);
  assert.match(html, /<body class="portal-visible">/);
  // The mobile gate carries no language switcher of its own.
  const gateSection = html.match(/<section id="desktop-gate"[\s\S]*?<\/section>/)[0];
  assert.doesNotMatch(gateSection, /lang-badge|data-lang=/);
  assert.doesNotMatch(gateSection, /gate-card|gate-width/);
  assert.match(html, /id="fs-welcome"/);
  assert.match(html, /data-i18n="fullscreenTitle"/);
  assert.match(html, /data-i18n="fullscreenText"/);
  assert.match(html, /id="fs-welcome-ok"/);
  assert.match(html, /data-lang-boot|langBoot/);
  assert.match(html, /data-i18n="sound"/);
  assert.match(html, /data-i18n="music"/);
  assert.match(html, /data-i18n="fullscreen"/);
  assert.match(html, /data-i18n="hudTime"/);
  assert.match(html, /data-i18n="hudBalls"/);
});

test('у каждого стола есть русский и английский подзаголовок', () => {
  assert.ok(ACTIVE_LEVELS.length >= 10);
  for (const level of ACTIVE_LEVELS) {
    assert.ok(level.subtitle, `стол ${level.id} без русского описания`);
    assert.ok(level.subtitleEn, `стол ${level.id} без английского описания`);
    assert.doesNotMatch(level.subtitleEn, /[А-Яа-яЁё]/, `стол ${level.id}: английский текст содержит кириллицу`);
  }
});

test('интерфейсные модули не содержат русских литералов в обход словаря', () => {
  const files = [
    'src/main.js',
    'src/ui/screens.js',
    'src/audio/musicPlayer.js',
    'src/audio/audioEngine.js',
    'src/game/progress.js',
  ];
  for (const file of files) {
    const source = read(file);
    const hits = [...source.matchAll(/'[^'\n]*[А-Яа-яЁё][^'\n]*'|"[^"\n]*[А-Яа-яЁё][^"\n]*"/g)]
      .map((match) => match[0]);
    assert.deepEqual(hits, [], `${file}: непереведённые строки — ${hits.join(', ')}`);
  }
});

test('t подставляет параметры и откатывается на русский', () => {
  assert.equal(t('en', 'progressSub', { done: 3, total: 20 }), '3 of 20 tables');
  assert.equal(t('ru', 'progressSub', { done: 3, total: 20 }), '3 из 20 столов');
  assert.equal(t('en', 'retry'), 'Retry');
  assert.equal(t('de', 'retry'), 'Retry', 'неизвестный язык получает английский запасной вариант (язык по умолчанию)');
  assert.equal(t('en', 'missing.key'), 'missing.key', 'неизвестный ключ не ломает интерфейс');
});
