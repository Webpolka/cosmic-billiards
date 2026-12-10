/**
 * The soundtrack is served from the shared Cosmic Games asset repository.
 * The playlist itself lives remotely as the `CDN_TRACKS` export; locally we
 * only verify the wiring (URL, import, injection into MusicPlayer) and that
 * no duplicate track list was left behind.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { normalizeTracks, nextTrackIndex } from '../src/audio/musicPlayer.js';

const root = new URL('../', import.meta.url);
const fileSize = (relativePath) => statSync(new URL(relativePath, root)).size;

const ICONS = [
  'public/assets/icons/favicon.ico',
  'public/assets/icons/favicon-16x16.png',
  'public/assets/icons/favicon-32x32.png',
  'public/assets/icons/apple-touch-icon.png',
  'public/assets/icons/android-chrome-192x192.png',
];

const CDN_URL = 'https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/exports/cdn-tracks.js';

test('плейлист загружается из централизованного CDN_TRACKS (v2.0.0)', () => {
  const tracks = readFileSync(new URL('src/audio/tracks.js', root), 'utf8');
  assert.match(tracks, new RegExp(CDN_URL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.match(tracks, /mod\??\.CDN_TRACKS|CDN_TRACKS/);
  assert.match(tracks, /loadCdnTracks/);
  // No local duplicate list of mp3 URLs may remain in the shim.
  assert.doesNotMatch(tracks, /track-\d{2}\.mp3/);

  const main = readFileSync(new URL('src/main.js', root), 'utf8');
  assert.match(main, /loadCdnTracks\(\)\.then/);
  assert.match(main, /music\.setTracks\(tracks\)/);
});

test('MusicPlayer нормализует CDN-ссылки и играет в порядке очереди', () => {
  const player = readFileSync(new URL('src/audio/musicPlayer.js', root), 'utf8');
  assert.match(player, /setTracks\(tracks\)/);
  assert.doesNotMatch(player, /from '\.\/tracks\.js'/, 'плеер больше не импортирует локальный список');

  const urls = [
    'https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/tracks/track-02.mp3',
    'https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/tracks/track-03.mp3',
  ];
  const normalized = normalizeTracks(urls);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0].src, urls[0]);
  assert.equal(normalized[0].title, 'track-02');
  assert.deepEqual(normalizeTracks(null), []);
  assert.deepEqual(normalizeTracks([{ src: urls[1], title: 'Custom' }])[0].title, 'Custom');

  assert.equal(nextTrackIndex(0, 15), 1);
  assert.equal(nextTrackIndex(14, 15), 0, 'после последней снова первая');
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
