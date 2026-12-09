/**
 * The supplied media package must stay complete and wired correctly.
 * These checks are pure filesystem/metadata checks and need no browser.
 *
 * Everything that has to keep a stable URL (icons, logo, manifest, service
 * worker) lives in public/ and is copied to dist root by Vite.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { MUSIC_TRACKS, nextTrackIndex } from '../src/audio/musicPlayer.js';
import { MUSIC_TRACKS as TRACK_URLS } from '../src/audio/tracks.js';

const root = new URL('../', import.meta.url);
const fileSize = (relativePath) => statSync(new URL(relativePath, root)).size;

const ICONS = [
  'public/assets/icons/favicon.ico',
  'public/assets/icons/favicon-16x16.png',
  'public/assets/icons/favicon-32x32.png',
  'public/assets/icons/apple-touch-icon.png',
  'public/assets/icons/android-chrome-192x192.png',
];

test('плейлист собран из CDN-треков audio/tracks.js', () => {
  assert.equal(TRACK_URLS.length, 16, 'в исходном списке шестнадцать треков');
  assert.equal(MUSIC_TRACKS.length, TRACK_URLS.length);

  const sources = new Set();
  for (const track of MUSIC_TRACKS) {
    assert.ok(track.title, 'у трека есть название');
    assert.match(track.src, /^https:\/\/cdn\.jsdelivr\.net\/.+\/music\/track-\d{2}\.mp3$/);
    sources.add(track.src);
  }
  assert.equal(sources.size, TRACK_URLS.length, 'ссылки не повторяются');
});

test('музыкальная система использует общий список, а не свои файлы', () => {
  const player = readFileSync(new URL('src/audio/musicPlayer.js', root), 'utf8');
  const tracks = readFileSync(new URL('src/audio/tracks.js', root), 'utf8');
  assert.match(player, /import \{ MUSIC_TRACKS as TRACK_URLS \} from '\.\/tracks\.js'/);
  assert.match(player, /TRACK_URLS\.map/);
  assert.match(tracks, /export const MUSIC_TRACKS/);
  assert.doesNotMatch(player, /assets\/ogg/, 'локальный список больше не дублируется');
  assert.equal(existsSync(new URL('public/assets/ogg', root)), false, 'неиспользуемые OGG удалены');
});

test('очередь композиций зациклена на первую', () => {
  assert.equal(nextTrackIndex(0, 16), 1);
  assert.equal(nextTrackIndex(14, 16), 15);
  assert.equal(nextTrackIndex(15, 16), 0, 'после последней снова первая');
  assert.equal(nextTrackIndex(0, 0), 0, 'пустая очередь безопасна');
});

test('иконки сайта и логотип присутствуют', () => {
  for (const icon of ICONS) assert.ok(fileSize(icon) > 0, `${icon} отсутствует`);
  assert.ok(fileSize('public/assets/images/alyona-logo.png') > 100_000);
});

test('PWA manifest подключён и описывает установимое приложение', async () => {
  const html = readFileSync(new URL('index.html', root), 'utf8');
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest"/);
  assert.match(html, /name="theme-color"/);
  assert.match(html, /src="\/src\/main\.js"/, 'точка входа Vite');
  assert.doesNotMatch(html, /styles\/main\.css/, 'CSS импортируется из main.js и собирается Vite');

  const manifest = JSON.parse(readFileSync(new URL('public/manifest.webmanifest', root), 'utf8'));
  assert.equal(manifest.name, 'Cosmic Billiards');
  assert.equal(manifest.short_name, 'Billiards');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.start_url, './');
  assert.equal(manifest.scope, './');
  assert.match(manifest.background_color, /^#[0-9a-f]{6}$/i);
  assert.match(manifest.theme_color, /^#[0-9a-f]{6}$/i);

  const sizes = manifest.icons.map((icon) => icon.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'нужны иконки 192 и 512');
  for (const icon of manifest.icons) {
    assert.match(icon.type, /^image\//);
    assert.ok(icon.purpose === 'any' || icon.purpose === 'maskable' || icon.purpose === 'any maskable');
    assert.ok(statSync(new URL(`public/${icon.src}`, root)).size > 0, `${icon.src} отсутствует`);
  }
});

test('Service Worker кэширует сборку и не зависит от исходных путей', () => {
  const sw = readFileSync(new URL('sw.js', root), 'utf8');
  const main = readFileSync(new URL('src/main.js', root), 'utf8');
  assert.match(main, /import '\.\/styles\/main\.css'/, 'CSS проходит через сборщик');
  assert.match(main, /import\.meta\.env\.PROD[\s\S]{0,200}serviceWorker[\s\S]{0,200}\.register\(/);
  assert.match(main, /\.register\(`\$\{import\.meta\.env\.BASE_URL\}sw\.js`\)/);
  assert.match(sw, /const CACHE_VERSION = 'v\d+'/);
  assert.match(sw, /self\.addEventListener\('install'/);
  assert.match(sw, /self\.addEventListener\('fetch'/);
  assert.match(sw, /caches\.delete/);
  assert.match(sw, /request\.mode === 'navigate'/);
  assert.match(sw, /const PRECACHE = \['__PRECACHE__'\]/, 'список precache подставляет сборка');
});

test('Vite настроен на сборку и GitHub Pages base', () => {
  const config = readFileSync(new URL('vite.config.js', root), 'utf8');
  const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
  assert.match(config, /GITHUB_REPOSITORY/);
  assert.match(config, /VITE_BASE/);
  assert.match(config, /outDir: 'dist'/);
  assert.equal(pkg.scripts.build, 'vite build');
  assert.equal(pkg.scripts.dev, 'vite');
  assert.equal(pkg.scripts.preview, 'vite preview');
  assert.ok(pkg.devDependencies.vite, 'vite в зависимостях');
});
