/**
 * Localisation for the whole game.
 *
 * Every visible string lives here, in both languages, and the DOM is declared
 * with `data-i18n` attributes. `applyTranslations()` walks those attributes, so
 * adding a label to the page cannot silently skip translation: a missing key
 * simply keeps its English fallback and is caught by tests/i18n.test.js.
 *
 * Dynamic messages use `{name}` placeholders.
 */

export const LANGUAGES = ['ru', 'en'];

export const DEFAULT_LANGUAGE = 'en';

export const PORTAL_URL = 'https://webpolka.github.io/cosmic-games/';

/** Portal URL carrying the active locale when the portal accepts it. */
export function portalHref(lang) {
  const base = PORTAL_URL;
  return lang === 'ru' || lang === 'en' ? `${base}?lang=${lang}` : base;
}

/**
 * Resolves the boot language: an explicit `?lang=` wins, then the saved
 * preference, then English. Kept pure so it can run before first paint and
 * be unit-tested without a DOM.
 */
export function resolveLanguage(urlLang, savedLang) {
  if (urlLang === 'ru' || urlLang === 'en') return urlLang;
  if (savedLang === 'ru' || savedLang === 'en') return savedLang;
  return DEFAULT_LANGUAGE;
}

/** Reads a valid `?lang=` value from a URL search string, else null. */
export function languageFromSearch(search) {
  try {
    const value = new URLSearchParams(search ?? '').get('lang');
    return value === 'ru' || value === 'en' ? value : null;
  } catch {
    return null;
  }
}

export const TRANSLATIONS = {
  ru: {
    // --- Main menu --------------------------------------------------------
    metaDescription: 'Cosmic Billiards — бильярдная игра с настоящей физикой, кампанией из двадцати столов и космическим оформлением.',
    menuAria: 'Главное меню',
    menuEyebrow: 'Бильярд в глубоком космосе',
    tagline: 'Двадцать столов, настоящая физика и точный прицел. Одна ошибка — и стол забирает победу.',
    play: 'Быстрая игра',
    campaign: 'Кампания',
    settings: 'Настройки',
    progressTitle: 'Прогресс кампании',
    progressLevel: 'Текущий стол',
    progressCompleted: 'Пройдено',
    progressStars: 'Звёзды',
    progressSub: '{done} из {total} столов',
    nextTable: 'Следующий стол',
    campaignComplete: 'Кампания пройдена',
    mouseButton: 'ЛКМ',
    menuHintMouse: 'Прицел и удар',
    brandSub: 'Кампания · 20 столов',

    // --- Language ---------------------------------------------------------
    language: 'Язык',
    languageRu: 'Русский',
    languageEn: 'English',
    languageSwitch: 'Переключить язык',

    // --- Level select -----------------------------------------------------
    levelsAria: 'Выбор стола',
    levelsTitle: 'Выбор стола',
    levelsBack: 'В меню',
    levelsSub: '{collection} · {count} столов',
    totalStars: 'Всего звёзд: {stars}',
    locked: 'Заблокировано',
    levelCardLabel: 'Стол {id}: {name}',
    levelLockedLabel: 'Стол {id} закрыт',
    starsEarned: '{stars} из 3 звёзд',
    collectionCampaign: 'Кампания',
    collectionVoyager: 'Дальний рубеж',
    collectionClassic: 'Классическая орбита',

    // --- Settings ---------------------------------------------------------
    settingsAria: 'Настройки',
    settingsTitle: 'Настройки',
    settingsSub: 'Звук, экран и язык',
    audioSection: 'Аудио',
    sound: 'Звуковые эффекты',
    soundDesc: 'Удары, лузы и интерфейс',
    sfxVolume: 'Громкость эффектов',
    music: 'Фоновая музыка',
    musicDesc: 'Плейлист в фоновом режиме',
    musicVolume: 'Громкость музыки',
    displaySection: 'Экран',
    fullscreen: 'Полноэкранный режим',
    fullscreenDesc: 'Игра на весь экран',
    languageSection: 'Язык',
    languageDesc: 'Применяется сразу',
    on: 'Вкл',
    off: 'Выкл',
    back: 'Назад',
    settingsSaved: 'Настройки сохраняются автоматически',

    // --- HUD --------------------------------------------------------------
    gameAria: 'Игровой стол',
    gameTable: 'Игровое поле',
    hudLevel: 'Стол',
    hudTime: 'Осталось',
    hudBalls: 'Шары',
    pause: 'Пауза',
    resume: 'Продолжить',
    restart: 'Заново',
    toMenu: 'В главное меню',
    levelSelect: 'Выбор стола',
    fullscreenEnter: 'На весь экран',
    fullscreenExit: 'Выйти из полноэкранного режима',
    ballLabel: 'Шар {number}',
    ballPocketed: 'Шар {number} в лузе',

    // --- Overlays ---------------------------------------------------------
    pauseTitle: 'Пауза',
    pauseSubtitle: 'Стол {id} · {name}',
    winTitle: 'Стол пройден',
    winBest: 'Новый лучший результат!',
    loseTitle: 'Время вышло',
    loseSubtitle: 'Осталось шаров: {count}',
    statStars: 'Звёзды',
    statTime: 'Время',
    statShots: 'Удары',
    statBalls: 'Шары',
    statTotalStars: 'Всего звёзд',
    starsOfThree: '{stars} / 3',
    campaignDoneTitle: 'Кампания пройдена',
    campaignDoneSubtitle: 'Все {count} столов покорены. Отличная работа, пилот.',
    levelUnavailableTitle: 'Стол недоступен',
    levelUnavailableText: 'Геометрия уровня повреждена. Выберите другой стол.',
    retry: 'Повторить',
    nextLevel: 'Следующий стол',

    // --- Portal & fullscreen welcome -------------------------------------
    goToUniverse: 'Во Вселенную',
    fullscreenTitle: 'ПОЛНОЭКРАННЫЙ РЕЖИМ',
    fullscreenText: 'Для наилучшего игрового опыта рекомендуем играть в полноэкранном режиме. Так ничто не будет отвлекать от игры, и вы сможете полностью погрузиться в игровой процесс.',
    ok: 'ОК',

    // --- Desktop-only gate ------------------------------------------------
    gateAria: 'Игра предназначена для компьютеров',
    gateTitle: 'Cosmic Billiards',
    gateBadge: 'Только для компьютера',
    gateText: 'Эта игра предназначена для компьютеров и требует управления с помощью клавиатуры и мыши.',
    gateWidth: 'Минимальная ширина — 768 px',
  },

  en: {
    // --- Main menu --------------------------------------------------------
    metaDescription: 'Cosmic Billiards — a billiards game with real physics, a twenty-table campaign and a cosmic look.',
    menuAria: 'Main menu',
    menuEyebrow: 'Billiards in deep space',
    tagline: 'Twenty tables, real physics and a precise aim. One mistake and the table takes the win.',
    play: 'Quick play',
    campaign: 'Campaign',
    settings: 'Settings',
    progressTitle: 'Campaign progress',
    progressLevel: 'Current table',
    progressCompleted: 'Cleared',
    progressStars: 'Stars',
    progressSub: '{done} of {total} tables',
    nextTable: 'Next table',
    campaignComplete: 'Campaign complete',
    mouseButton: 'LMB',
    menuHintMouse: 'Aim & shoot',
    brandSub: 'Campaign · 20 tables',

    // --- Language ---------------------------------------------------------
    language: 'Language',
    languageRu: 'Russian',
    languageEn: 'English',
    languageSwitch: 'Switch language',

    // --- Level select -----------------------------------------------------
    levelsAria: 'Select table',
    levelsTitle: 'Select table',
    levelsBack: 'Back to menu',
    levelsSub: '{collection} · {count} tables',
    totalStars: 'Total stars: {stars}',
    locked: 'Locked',
    levelCardLabel: 'Table {id}: {name}',
    levelLockedLabel: 'Table {id} is locked',
    starsEarned: '{stars} of 3 stars',
    collectionCampaign: 'Campaign',
    collectionVoyager: 'Far Frontier',
    collectionClassic: 'Classic Orbit',

    // --- Settings ---------------------------------------------------------
    settingsAria: 'Settings',
    settingsTitle: 'Settings',
    settingsSub: 'Sound, display and language',
    audioSection: 'Audio',
    sound: 'Sound effects',
    soundDesc: 'Shots, pockets and interface',
    sfxVolume: 'Effects volume',
    music: 'Background music',
    musicDesc: 'Background playlist',
    musicVolume: 'Music volume',
    displaySection: 'Display',
    fullscreen: 'Fullscreen mode',
    fullscreenDesc: 'Play on the whole screen',
    languageSection: 'Language',
    languageDesc: 'Applies instantly',
    on: 'On',
    off: 'Off',
    back: 'Back',
    settingsSaved: 'Settings are saved automatically',

    // --- HUD --------------------------------------------------------------
    gameAria: 'Game table',
    gameTable: 'Playing field',
    hudLevel: 'Table',
    hudTime: 'Time left',
    hudBalls: 'Balls',
    pause: 'Pause',
    resume: 'Resume',
    restart: 'Restart',
    toMenu: 'Main menu',
    levelSelect: 'Select table',
    fullscreenEnter: 'Enter fullscreen',
    fullscreenExit: 'Exit fullscreen',
    ballLabel: 'Ball {number}',
    ballPocketed: 'Ball {number} pocketed',

    // --- Overlays ---------------------------------------------------------
    pauseTitle: 'Paused',
    pauseSubtitle: 'Table {id} · {name}',
    winTitle: 'Table cleared',
    winBest: 'New best result!',
    loseTitle: 'Time is up',
    loseSubtitle: 'Balls left: {count}',
    statStars: 'Stars',
    statTime: 'Time',
    statShots: 'Shots',
    statBalls: 'Balls',
    statTotalStars: 'Total stars',
    starsOfThree: '{stars} / 3',
    campaignDoneTitle: 'Campaign complete',
    campaignDoneSubtitle: 'All {count} tables conquered. Excellent work, pilot.',
    levelUnavailableTitle: 'Table unavailable',
    levelUnavailableText: 'This table’s geometry is damaged. Choose another table.',
    retry: 'Retry',
    nextLevel: 'Next table',

    // --- Desktop-only gate ------------------------------------------------
    gateAria: 'This game is designed for desktop',
    gateTitle: 'Cosmic Billiards',
    gateText: 'This game is designed for desktop computers and requires a keyboard and mouse.',
    gateWidth: 'Minimum width — 768 px',
    gateBadge: 'Desktop Only',
    goToUniverse: 'Go to Universe',
    fullscreenTitle: 'FULLSCREEN MODE',
    fullscreenText: 'For the best gaming experience, we recommend playing in fullscreen mode. It helps you focus on the game and enjoy the experience without distractions.',
    ok: 'OK',
  },
};

/** Replaces `{name}` placeholders in a translated string. */
export function formatMessage(message, params) {
  if (!params) return message;
  return String(message).replace(/\{(\w+)\}/g, (match, key) =>
    Object.prototype.hasOwnProperty.call(params, key) ? String(params[key]) : match,
  );
}

/** Translation lookup: active language, then English (default), then the key itself. */
export function t(lang, key, params) {
  const table = TRANSLATIONS[lang] ?? TRANSLATIONS[DEFAULT_LANGUAGE];
  const message = table?.[key] ?? TRANSLATIONS[DEFAULT_LANGUAGE][key] ?? key;
  return formatMessage(message, params);
}

/** Languages whose dictionaries contain exactly the same keys. */
export function translationKeys() {
  return [...new Set(LANGUAGES.flatMap((lang) => Object.keys(TRANSLATIONS[lang] ?? {})))];
}

const ATTR_BINDINGS = [
  ['data-i18n-title', 'title'],
  ['data-i18n-aria', 'aria-label'],
  ['data-i18n-placeholder', 'placeholder'],
  ['data-i18n-content', 'content'],
];

/**
 * Applies `data-i18n` text and bound attributes inside `root`.
 * Text content only — no untrusted HTML is ever injected.
 */
export function applyTranslations(lang, root = document) {
  if (!root) return;
  if (root === document || root === document.documentElement) {
    document.documentElement.lang = lang;
  }
  for (const node of root.querySelectorAll('[data-i18n]')) {
    node.textContent = t(lang, node.getAttribute('data-i18n'));
  }
  for (const [dataAttribute, attribute] of ATTR_BINDINGS) {
    for (const node of root.querySelectorAll(`[${dataAttribute}]`)) {
      node.setAttribute(attribute, t(lang, node.getAttribute(dataAttribute)));
    }
  }
}
