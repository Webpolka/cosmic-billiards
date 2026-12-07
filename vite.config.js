import { defineConfig } from 'vite';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));

/** Ensures a leading and trailing slash so URL joining is unambiguous. */
function normalizeBase(value) {
  if (!value) return '/';
  const base = value.trim();
  if (base === './') return './';
  if (/^[a-z]+:\/\//i.test(base)) return base.endsWith('/') ? base : `${base}/`;
  const withLeading = base.startsWith('/') ? base : `/${base}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

/**
 * GitHub Pages project sites live at https://USER.github.io/REPOSITORY/, so the
 * build has to be prefixed with the repository name. Actions expose that name
 * in GITHUB_REPOSITORY; user/organisation sites (*.github.io) stay at the root.
 * VITE_BASE overrides everything (e.g. a custom domain or a manual repo name).
 */
function resolveBase() {
  if (process.env.VITE_BASE) return normalizeBase(process.env.VITE_BASE);
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const repo = repository.split('/')[1];
  if (!repo || repo.endsWith('.github.io')) return '/';
  return normalizeBase(repo);
}

const base = resolveBase();

/**
 * The game ships a service worker for offline play. A bundler renames and
 * hashes every emitted file, so the precache list cannot be written by hand
 * anymore: after the build this plugin lists everything that actually landed in
 * dist and injects it into sw.js.
 */
function serviceWorkerPrecache() {
  return {
    name: 'cosmic-billiards-service-worker',
    apply: 'build',
    closeBundle() {
      const outDir = join(root, 'dist');
      const files = [];
      const walk = (dir) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
            continue;
          }
          const file = relative(outDir, full).split(sep).join('/');
          if (file === 'sw.js' || file.endsWith('.map')) continue;
          files.push(file);
        }
      };
      walk(outDir);

      // index.html first: it is the offline navigation fallback.
      files.sort((a, b) => {
        if (a === 'index.html') return -1;
        if (b === 'index.html') return 1;
        return a.localeCompare(b);
      });

      const urls = files.map((file) => `${base}${file}`);
      const template = readFileSync(join(root, 'sw.js'), 'utf8');
      const marker = "['__PRECACHE__']";
      if (!template.includes(marker)) {
        throw new Error(`sw.js is missing the ${marker} precache marker`);
      }
      writeFileSync(join(outDir, 'sw.js'), template.replace(marker, JSON.stringify(urls, null, 2)));
    },
  };
}

export default defineConfig({
  base,
  plugins: [serviceWorkerPrecache()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
  },
});
