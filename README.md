# Cosmic Billiards

A browser arcade billiards game set in deep space: twenty campaign tables with hand-built
outlines, real ball physics, predictive aim guides, synthesised sound, a sixteen-track
soundtrack, a living starfield, saved progress — and installable offline play as a PWA.

The game is a static site built with [Vite](https://vite.dev/). There is no backend and
no runtime framework: rendering is Canvas 2D, physics and geometry are plain JavaScript
modules, and every sound effect is synthesised with the Web Audio API. The interface is
fully available in Russian and English, and switches language instantly.

![Cosmic Billiards gameplay](docs/screenshot.png)

## Table of Contents

- [Overview](#overview)
  - [Features](#features)
  - [Tech Stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Development](#development)
- [Controls](#controls)
- [Production Build](#production-build)
- [Previewing the Production Build](#previewing-the-production-build)
- [Deployment to GitHub Pages](#deployment-to-github-pages)
  - [Step 1: Create the repository](#step-1-create-the-repository)
  - [Step 2: Enable GitHub Pages](#step-2-enable-github-pages)
  - [Step 3: Understand the workflow](#step-3-understand-the-workflow)
  - [Step 4: Watch the deployment](#step-4-watch-the-deployment)
  - [Step 5: Understand the base path](#step-5-understand-the-base-path)
  - [Step 6: Publish updates](#step-6-publish-updates)
- [Deployment to a Regular Web Server](#deployment-to-a-regular-web-server)
  - [Option A: Upload a local build](#option-a-upload-a-local-build)
  - [Option B: Nginx](#option-b-nginx)
  - [Option C: Deploy in a subdirectory](#option-c-deploy-in-a-subdirectory)
  - [Option D: Apache and shared hosting](#option-d-apache-and-shared-hosting)
- [PWA and Offline Support](#pwa-and-offline-support)
- [NPM Scripts](#npm-scripts)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Project Structure](#project-structure)
- [Maintenance](#maintenance)
- [License](#license)

## Overview

### Features

- **Twenty campaign tables** with individual outlines — ten classic tables followed by ten
  voyager tables: a six-point star, an S-shaped serpentine, a Z-shaped transition, a
  U-shaped hall, an hourglass, a cross, twin moons, a crescent arc, a dockyard, and more.
  Each table has its own ball rack.
- **Real physics** — fixed 120 Hz timestep with adaptive substeps, mass-aware ball
  collisions, rolling friction, capsule-based cushion contacts, and no tunnelling at full
  power.
- **Predictive aim guides** computed with the same collision functions the simulation
  uses, including one cushion bounce and the predicted direction of the target ball.
- **Small pockets with jaws, funnels and throats**; the capture zone matches the drawn
  opening exactly.
- **Three-star scoring** per table, best-time and shot tracking, level unlocking, all
  persisted in `localStorage`.
- **Synthesised audio** for shots, impacts, pockets and UI, mixed through a compressor
  and limiter; sixteen supplied CDN music tracks play as a playlist with cross-fades.
- **Premium interface** — a redesigned main menu, a settings screen with switches and
  sliders, RU/EN localisation, and a fullscreen control in both settings and the HUD.
- **Living background** — twinkling, drifting stars and occasional meteors, rendered with
  a time-based animation loop.
- **Installable PWA with offline play** — a service worker precaches the built app and
  icons after the first visit (the soundtrack streams from the CDN).
- **Desktop-only layout** — at 768 px and wider the table is fitted to the real visible
  width and height without page scrolling; below 768 px a dedicated gate replaces the game.

The campaign combines both collections, numbered 1–20. The classic and voyager sets are
still registered separately in `src/game/collections.js`, so each can be enabled alone.

### Tech Stack

| Layer | Technology |
| --- | --- |
| Language | JavaScript (ES modules, no TypeScript) |
| Build tool | Vite 8 (`vite.config.js`) |
| Rendering | Canvas 2D |
| Audio | Web Audio API (synthesised effects) + `HTMLAudioElement` for music |
| Persistence | `localStorage` |
| PWA | `manifest.webmanifest` + hand-written `sw.js` |
| Tests | `node --test` (269 checks) + Chrome DevTools Protocol browser suite (125 checks) |
| CI/CD | GitHub Actions → GitHub Pages |
| Runtime dependencies | none |

## Prerequisites

| Requirement | Version / notes |
| --- | --- |
| Node.js | `^20.19.0` or `>=22.12.0` (Vite 8 requirement) |
| npm | The version bundled with a supported Node.js release |
| Git | Needed only to clone the repository and to deploy through GitHub |
| Chrome or Chromium | Needed only for the optional browser test suite |

The project is developed and tested on Linux/macOS and works on Windows; the npm scripts
use cross-platform syntax. Check your toolchain:

```bash
node --version
npm --version
git --version
```

If `node --version` prints something older than `v20.19`, upgrade Node before continuing.

## Installation

Clone the repository and enter the project directory:

```bash
git clone <REPOSITORY_URL>
cd <PROJECT_DIRECTORY>
```

Replace `<REPOSITORY_URL>` with the clone URL of your repository and
`<PROJECT_DIRECTORY>` with the folder Git creates (for example `cosmic-billiards`).

Install dependencies:

```bash
npm install
```

To reproduce the exact dependency tree from the committed lockfile, use:

```bash
npm ci
```

**`npm install` vs `npm ci`**

| Command | Behaviour |
| --- | --- |
| `npm install` | Resolves `package.json`, updates `package-lock.json` if needed, and can update packages within the allowed ranges. Use it while working on the project or when you intentionally change dependencies. |
| `npm ci` | Installs strictly from `package-lock.json`, deletes `node_modules` first, and fails if the lockfile and `package.json` disagree. Use it for clean, reproducible installs — locally and in CI. |

After installation you should have:

- `node_modules/` — installed packages (not committed);
- `package-lock.json` — the committed lockfile used by `npm ci` and GitHub Actions;
- no build output yet; `dist/` appears only after `npm run build`.

Vite is the only direct dependency, and it is declared as a development dependency in
`package.json`; the game itself ships no runtime packages.

## Development

Start the Vite development server:

```bash
npm run dev
```

`npm start` is an alias for the same command.

Vite serves the project from `index.html`, resolves ES module imports, injects the CSS
imported by `src/main.js`, and serves everything in `public/` from the site root. It
starts in a few hundred milliseconds and prints the local address:

```text
  VITE v8.4.1  ready in 238 ms
  ➜  Local:   http://localhost:5173/
```

Open <http://localhost:5173/> in your browser. The port is configured in `vite.config.js`
(`server.port: 5173`). If that port is already taken, Vite automatically tries the next
free port and prints the actual URL; add `--strictPort` if you want it to fail instead.
To choose a port explicitly:

```bash
npm run dev -- --port 3000
```

Stop the server with `Ctrl+C`.

**Hot updates.** Vite watches the source files. Changes to `src/styles/main.css` are
applied without a page reload; changes to game modules cause Vite to update or reload the
page. The game contains no custom HMR handlers, so a reload is normal and expected.

> **Development mode is not a production build.** Code is served as separate modules,
> CSS is not minified, and assets are not hashed. Performance numbers and load behaviour
> measured in dev do not represent the deployed site. Always verify with
> `npm run build` + `npm run preview` before publishing.

> **The service worker is deliberately not registered in development.** `src/main.js`
> registers it only when `import.meta.env.PROD` is true, because dev modules change on
> every edit and a precache would serve stale code. Offline behaviour and PWA checks must
> be tested against a production build (see [Previewing the Production Build](#previewing-the-production-build)).

## Controls

| Action | Result |
| --- | --- |
| Move the mouse | Free aiming; guide lines update continuously |
| Hold left mouse button | Direction locks and charging begins |
| Pull the mouse back | Shot power 0–100 % (shown as a ring around the cue ball) |
| Release the left mouse button | Shoot |
| Return the mouse to the press point | Cancel the shot |
| `Esc` | Pause |

A new shot is impossible while any ball is still moving.

## Production Build

```bash
npm run build
```

Vite then:

1. reads `index.html` as the entry point and follows the module graph from `src/main.js`;
2. bundles all game modules into an optimised, minified JavaScript file;
3. extracts the CSS imported by `src/main.js`, minifies it, and injects the stylesheet link;
4. copies `public/` (icons, logo, music, `manifest.webmanifest`) to the output root;
5. hashes bundle filenames for cache busting;
6. runs the small plugin in `vite.config.js` that writes `dist/sw.js` with a precache list
   generated from the files that actually landed in `dist`.

The result is written to `dist/`, the only directory you deploy. A real build prints
something like:

```text
dist/index.html                  14.73 kB │ gzip:  3.23 kB
dist/assets/index-AS1-j57U.css   26.51 kB │ gzip:  6.51 kB
dist/assets/index-Dtw8eqdF.js   101.30 kB │ gzip: 33.35 kB
✓ built in 286ms
```

The bundle hash changes when the code changes, so expect different names in your build.

Resulting structure (the soundtrack is streamed from the CDN, so `dist/` stays small):

```text
dist/
├── index.html
├── assets/
│   ├── index-<hash>.css
│   ├── index-<hash>.js
│   ├── icons/            favicons, apple-touch icon, PWA icons 192/512
│   └── images/           alyona-logo.png
├── manifest.webmanifest
└── sw.js
```

> **Never edit files inside `dist/` by hand.** They are generated, minified and hashed;
> `npm run build` replaces the directory on every run. Change the sources in `src/`,
> `public/`, `index.html`, `sw.js` or `vite.config.js` instead.

The `base` path is resolved at build time from the environment: `/` by default, or
`/<repository>/` when GitHub Actions runs the build for a project site. See
[Step 5](#step-5-understand-the-base-path).

## Previewing the Production Build

```bash
npm run build
npm run preview
```

`vite preview` serves the generated `dist/` over HTTP at <http://localhost:4173/>
(configured as `preview.port` in `vite.config.js`). Unlike the dev server, it applies no
transformation: what you see is the exact output that will be deployed. It never watches
files, so rebuild before previewing again.

Use it to check:

- that `npm run build` produced a working page (no blank screen, no 404s in DevTools);
- the real production JavaScript, CSS and asset URLs;
- the service worker, installation prompt and offline reload;
- behaviour and performance without dev-server overhead.

> **Limitation: `vite preview` serves the build at the site root, even when the build used
> a non-root `base`.** A build made with `VITE_BASE=/my-game/` references
> `/my-game/assets/...`, so previewing it at `/` returns 404s for those assets. To verify
> a sub-path build locally, serve `dist/` from a real subdirectory — for example, copy the
> contents of `dist` into `srv/my-game/` and serve `srv/` with any static file server, then
> open `http://localhost:<port>/my-game/`. The same rule applies to GitHub Pages:
> a project site is always served from `/<repository>/`.

A zero-dependency helper is included for root-hosted builds:

```bash
npm run build
node tools/serve.js 4173
```

It serves `dist/` at <http://localhost:4173/> and exits with a clear message if `dist/`
does not exist yet.

## Deployment to GitHub Pages

The repository contains a ready-to-use workflow at `.github/workflows/deploy.yml`. It
builds the project and publishes `dist/` through the official GitHub Pages actions. No
branch with build output is needed.

### Step 1: Create the repository

If the project is **not** a Git repository yet:

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git remote add origin <REPOSITORY_URL>
git push -u origin main
```

If it is already a Git repository, skip `git init` and simply make sure the code is pushed
to the branch the workflow watches.

The workflow triggers on pushes to `main`. If your default branch is named differently
(for example `master`), edit `on.push.branches` in `.github/workflows/deploy.yml` to match,
or rename the branch with `git branch -M main`.

### Step 2: Enable GitHub Pages

1. Open the repository on GitHub.
2. Go to **Settings**.
3. Select **Pages** in the left sidebar.
4. Find **Build and deployment**.
5. Set **Source** to **GitHub Actions**.

Do this before or right after the first push. With this source selected, GitHub Pages
expects an artifact uploaded by a workflow and does not build anything itself.

### Step 3: Understand the workflow

`.github/workflows/deploy.yml` runs two jobs:

| Stage | What happens |
| --- | --- |
| Checkout | `actions/checkout@v7` fetches the repository. |
| Set up Node.js | `actions/setup-node@v7` installs Node.js 22 and enables npm caching. |
| Install dependencies | `npm ci` installs exactly what `package-lock.json` pins. |
| Build | `npm run build` produces `dist/`. `base` is derived from `GITHUB_REPOSITORY`. |
| Configure Pages | `actions/configure-pages@v6` prepares the Pages environment. |
| Upload artifact | `actions/upload-pages-artifact@v5` uploads `dist/` as the Pages artifact. |
| Deploy | `actions/deploy-pages@v5` publishes the artifact and exposes the site URL. |

It requests the permissions the Pages deployment needs:

```yaml
permissions:
  contents: read
  pages: write
  id-token: write
```

and uses a `concurrency` group (`pages`, `cancel-in-progress: false`) so two deployments
never publish at the same time. The workflow runs automatically on every push to `main`
and can also be started manually via **workflow_dispatch** (Actions → Deploy to GitHub
Pages → Run workflow).

### Step 4: Watch the deployment

1. Push to `main` (or start the workflow manually).
2. Open the **Actions** tab and select the **Deploy to GitHub Pages** run.
3. Wait for the **Build** and **Deploy** jobs to turn green.
4. Open the **Deploy** job — its `github-pages` environment shows the published URL.
5. You can also find it under **Settings → Pages → Your site is live at …**.

The URL depends on the repository type:

| Repository | Published URL |
| --- | --- |
| Project repository, e.g. `cosmic-billiards` | `https://<username>.github.io/cosmic-billiards/` |
| User or organisation site, e.g. `<username>.github.io` | `https://<username>.github.io/` |

Replace `<username>` and the repository name with your own. Always open the project-site
URL with the trailing slash.

The first deployment can take a minute; GitHub Pages needs a moment to provision the
environment before the URL responds.

### Step 5: Understand the base path

GitHub Pages serves a project repository from a sub-path of the user's domain:

- `https://<username>.github.io/<repository>/` — so the site's root is `/<repository>/`;
- `https://<username>.github.io/` — a user/org site whose repository is named
  `<username>.github.io`, served from `/`.

Vite must know that prefix, otherwise every generated URL (`/assets/index-….js`, the
stylesheet, the manifest, icons, music and the service worker) points at the domain root
and returns 404 on Pages.

This project resolves `base` automatically in `vite.config.js`:

```js
function resolveBase() {
  if (process.env.VITE_BASE) return normalizeBase(process.env.VITE_BASE);
  const repository = process.env.GITHUB_REPOSITORY ?? '';
  const repo = repository.split('/')[1];
  if (!repo || repo.endsWith('.github.io')) return '/';
  return normalizeBase(repo);
}
```

- In GitHub Actions, `GITHUB_REPOSITORY` (for example `octocat/cosmic-billiards`) is
  available, so the build gets `base: '/cosmic-billiards/'`.
- A repository named `<username>.github.io` gets `base: '/'`.
- Locally (no `GITHUB_REPOSITORY`), the default is `base: '/'`, which is what
  `npm run preview` expects.
- `VITE_BASE` overrides everything, which is what you want for a custom domain or a
  custom subdirectory.

To build with a manual base path:

```bash
# macOS / Linux / Git Bash
VITE_BASE=/repository-name/ npm run build
```

```powershell
# Windows PowerShell
$env:VITE_BASE="/repository-name/"; npm run build
```

```bat
:: Windows Command Prompt
set VITE_BASE=/repository-name/ && npm run build
```

The value must start and end with `/`. After such a build, `dist/index.html` references
`/repository-name/assets/...` and `dist/sw.js` precaches URLs under the same prefix.

The game has no client-side routing: it is a single page whose screens are toggled in the
DOM. That means GitHub Pages needs no SPA fallback and no `404.html`; deep links do not
exist.

### Step 6: Publish updates

```bash
git add .
git commit -m "Update project"
git push origin main
```

The push starts the workflow again. It installs dependencies, rebuilds `dist/` with the
correct base path, uploads a fresh artifact and deploys it. `concurrency` guarantees the
newer run is not published on top of an older one still in flight. Track the result on the
**Actions** tab.

## Deployment to a Regular Web Server

The build output is a plain folder of static files, so no Node.js is required on the
server when you build locally. Any web server or static host that can serve files works:
a VPS, Nginx, Apache, shared hosting, or a static hosting provider with file uploads.

The only hard requirements are:

- serve `dist/index.html` as the document at the intended URL;
- serve `.js` as `text/javascript`, `.css` as `text/css`, `.webmanifest` as
  `application/manifest+json`;
- allow the site over `https://` (or `localhost`) if you want installable PWA/offline
  features, because service workers require a secure context.

### Option A: Upload a local build

```bash
npm ci
npm run build
```

Then:

1. Open the generated `dist/` directory.
2. Upload the **contents** of `dist/` — `index.html`, `assets/`, `manifest.webmanifest`,
   `sw.js` — not the whole source repository.
3. Put the files in the site root (or the subdirectory that matches `base`).
4. Open the site URL and confirm `index.html` loads.
5. Check DevTools → **Network** for failed `.js`, `.css` or image requests.
6. Reload once with DevTools open to confirm the service worker installs without errors.

> Uploading the project root instead of `dist/` will not work: browsers cannot load the
> unbundled entry point from a deployed server the way Vite does, and `src/` is not part
> of the published build.

### Option B: Nginx

Place the contents of `dist/` in a directory such as `/var/www/cosmic-billiards/` and
serve it from the domain root:

```nginx
server {
    listen 80;
    server_name example.com;               # your domain

    root /var/www/cosmic-billiards;        # contents of dist/
    index index.html;

    location / {
        try_files $uri $uri/ =404;
    }

    # The service worker must never be cached for long, otherwise updates stall.
    location = /sw.js {
        add_header Cache-Control "no-cache";
        try_files $uri =404;
    }

    # Hashed bundles and media can be cached aggressively.
    location /assets/ {
        add_header Cache-Control "public, max-age=2592000, immutable";
        try_files $uri =404;
    }

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;
}
```

Notes:

- `try_files` with `=404` is enough — there is no client-side router that needs an
  `index.html` fallback for unknown paths. The offline HTML fallback is handled by the
  service worker inside the browser.
- Save the file as `/etc/nginx/sites-available/cosmic-billiards` and enable it with
  `sudo ln -s /etc/nginx/sites-available/cosmic-billiards /etc/nginx/sites-enabled/`.
- Test and reload:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

- Add TLS (for example with Certbot) before treating the site as production; installable
  PWA features require HTTPS.

### Option C: Deploy in a subdirectory

To serve the game at `https://example.com/my-game/`, build with that exact prefix:

```bash
# macOS / Linux / Git Bash
VITE_BASE=/my-game/ npm run build
```

```powershell
# Windows PowerShell
$env:VITE_BASE="/my-game/"; npm run build
```

Then upload the contents of `dist/` into the `my-game/` directory on the server, so that
`https://example.com/my-game/index.html` and `https://example.com/my-game/assets/...`
resolve. With Nginx the server block can stay the same:

```nginx
server {
    listen 80;
    server_name example.com;

    root /var/www;                    # the parent that contains my-game/
    index index.html;

    location /my-game/ {
        try_files $uri $uri/ =404;
    }
}
```

The base value and the directory name must match, including case and the trailing slash.
If they do not, the page loads but all assets return 404.

### Option D: Apache and shared hosting

1. Run `npm run build` locally (with `VITE_BASE` if the site lives in a subdirectory).
2. Upload the contents of `dist/` into `public_html/`, `www/`, or the subfolder matching
   the base path.
3. Keep the directory layout intact (`index.html` next to `assets/`, `sw.js` and
   `manifest.webmanifest`).

Apache serves these file types with correct MIME types out of the box, and the project
uses no `mod_rewrite` rules: there is no client-side routing to rewrite, and the app is a
single HTML document. No `.htaccess` file is required. If you serve the game over HTTPS,
PWA installation and offline caching work the same way as on GitHub Pages.

## PWA and Offline Support

The game is installable and playable offline after the first visit.

**Manifest.** `public/manifest.webmanifest` describes the app: name, short name,
`display: standalone`, `orientation: landscape`, theme and background colours, and icons
(192×192, 512×512, 180×180, 32×32, 16×16). It uses relative `start_url: "./"` and
`scope: "./"`, so it follows whatever base path the deployment uses. Vite copies it to the
build root unchanged. `index.html` links it and adds `theme-color` and Apple mobile
meta tags.

**Service Worker.** `sw.js` is a hand-written worker. Its precache list is **generated at
build time**: the source contains the marker

```js
const PRECACHE = ['__PRECACHE__'];
```

and the `serviceWorkerPrecache()` plugin in `vite.config.js` replaces it with every file
written to `dist/` (except `sw.js` and source maps), prefixed with the resolved base path.
This is necessary because bundling hashes filenames — a hand-maintained list would go
stale on the first build.

**Runtime behaviour.**

- `install` downloads the whole precache into a versioned cache and calls `skipWaiting()`,
  so a new version takes over immediately.
- `activate` deletes caches from older versions and calls `clients.claim()`.
- Navigation requests are **network-first**: the newest HTML is fetched and stored, and the
  cached `index.html` is the offline fallback.
- All other same-origin GET requests are **cache-first**, with a background cache fill on
  miss. Bundle URLs change with every build, so this cannot serve stale code.

**Registration.** `src/main.js` registers the worker only in a production build:

```js
if (import.meta.env.PROD && 'serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
```

The `BASE_URL` prefix keeps the worker inside the deployment sub-path; its scope is the
directory it is served from. Registration is skipped in dev on purpose, and `file://`
opening does not work at all — service workers need `https://` or `localhost`.

**Updates.** When a new worker activates while the page is already controlled, the page
reloads itself once (guarded so the very first install cannot loop). Because HTML is
network-first, a new deployment is normally picked up on the next navigation.

**Cache versioning.** The cache is named `cosmic-billiards-<CACHE_VERSION>`
(currently `v3`). Bump `CACHE_VERSION` in `sw.js` if you change the precached static
files or want to force every client to drop its old cache. Hashed JS/CSS filenames change
automatically on every build.

**Checking the PWA in a browser.**

1. Build and preview (`npm run build && npm run preview`), or open the deployed site.
2. Chrome DevTools → **Application → Manifest** — the manifest must load with no errors.
3. **Application → Service Workers** — the worker should be `activated and is running`,
   and the scope should match the deployment path.
4. **Application → Cache Storage** — `cosmic-billiards-v3` contains `index.html`, the
   hashed JS/CSS and the supplied icons and logo.
5. Use the browser's install button (address bar) to confirm the app installs.
6. In DevTools → **Network**, switch to **Offline** and reload: the game must start from
   the cache.

> **Browsers may keep serving cached resources for a while after a deployment.** This is
> expected for offline-first apps. If a page seems outdated: reload with DevTools open
> (the network-first navigation should fetch fresh HTML), use a hard reload
> (`Ctrl+Shift+R` / `Cmd+Shift+R`), or in **Application → Service Workers** press
> **Update**, **Unregister**, or use **Clear storage**. If the problem affects every
> visitor, bump `CACHE_VERSION` and redeploy.

## NPM Scripts

All scripts are defined in `package.json`:

| Script | Command | Purpose |
| --- | --- | --- |
| `npm run dev` | `vite` | Start the development server with hot updates at <http://localhost:5173/>. |
| `npm start` | `vite` | Alias of `npm run dev`, kept for convenience. |
| `npm run build` | `vite build` | Production build into `dist/`, including the generated service worker precache. |
| `npm run preview` | `vite preview` | Serve the existing `dist/` locally at <http://localhost:4173/>. |
| `npm test` | `node --test 'tests/*.test.js'` | Run the Node.js unit/integration suite (269 checks, no browser required). |
| `npm run test:browser` | `node tools/browser-check.mjs` | Run the 125-check Chrome suite against a running production build. |

Additional standalone tools that are **not** npm scripts:

| Command | Purpose |
| --- | --- |
| `node tools/serve.js [port]` | Minimal static server for `dist/` (default port 4173). |
| `node tools/screenshot.mjs` | Captures screenshots into `docs/` from a server on port 4173. |

## Testing

### Unit and integration tests

```bash
npm test
```

This runs the suite with the built-in Node.js test runner — no browser, no server, no
network. It currently performs **269 checks** across:

| File | Covers |
| --- | --- |
| `tests/geometry.test.js` | Rounded polygons, pocket clipping, closest surface point, capsule ray casting. |
| `tests/physics.test.js` | Collision impulses, restitution, friction, cushions, no tunnelling at maximum power, frame-rate independence. |
| `tests/pockets.test.js` | Every pocket of every table at several speeds and entry angles; lobe geometry and capture zone. |
| `tests/prediction.test.js` | Guide length, ball radius handling, single bounce, no geometry penetration, agreement with the simulation. |
| `tests/levels.test.js` | Classic table validation, uniqueness, reachability, ball placement, time budgets. |
| `tests/voyager.test.js` | Campaign registry, voyager outline and rack uniqueness, pocket sizes, jaws, capture tests, break, guides, cue respawn. |
| `tests/assets.test.js` | CDN playlist wiring, supplied icons/logo, manifest, service worker and Vite configuration. |
| `tests/i18n.test.js` | RU/EN key parity, every `data-i18n` key, translated table subtitles and no untranslated UI literals. |
| `tests/session.test.js` | Aiming, charging, cancelling, shooting, turn blocking, timer, pause, win/lose, stars, respawn. |
| `tests/progress.test.js` | Saved data, corrupted data repair, clamping, missing `localStorage`. |
| `tests/assets.test.js` | Music files, icons, logo, manifest, service worker marker and production-only registration, Vite configuration. |

### Browser tests

The browser suite drives real Chrome through the DevTools Protocol: it clicks DOM
buttons, dispatches mouse events on the canvas, checks HUD updates, verifies the service
worker and cache, reloads offline, and fails on any uncaught exception or console error.

Requirements:

1. A production build served over HTTP — start one in another terminal:

   ```bash
   npm run build
   npm run preview
   ```

2. Chrome installed and available as `google-chrome`. If your binary has another name or
   path, set `CHROME_BIN`:

   ```bash
   CHROME_BIN=/path/to/chrome npm run test:browser
   ```

Run:

```bash
npm run test:browser
```

The suite currently performs **125 checks** and prints `125/125 checks passed` on success,
exiting non-zero on failure. It targets `http://localhost:4173/` by default.

Useful environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_URL` | `http://localhost:4173/` | Page to test. Point it at a sub-path to check a base-path deployment: `APP_URL=http://localhost:8080/my-game/ npm run test:browser`. |
| `CHROME_BIN` | `google-chrome` | Chrome/Chromium executable. |
| `CDP_PORT` | `9333` | DevTools Protocol port used by the launched browser. |
| `VERBOSE` | unset | Print the tail of Chrome's stderr when a check fails. |

### Checking a production build before deploying

A reliable pre-deploy routine:

```bash
npm ci
npm test
npm run build
npm run preview          # in one terminal
npm run test:browser     # in another
```

Then confirm in the browser that the menu, level select and a table all work, that audio
starts after a click, and that DevTools reports no failed requests. If you deploy under a
sub-path, repeat the asset check against a build made with `VITE_BASE` served from that
sub-path (see [Previewing the Production Build](#previewing-the-production-build)).

## Troubleshooting

### `npm install` fails

- Check the Node.js version first: Vite 8 needs `^20.19.0` or `>=22.12.0`.
- Delete the partial install and retry: `rm -rf node_modules package-lock.json`, then
  `npm install`. Commit the regenerated `package-lock.json`.
- Behind a proxy or a private registry, configure npm (`npm config get registry`) before
  retrying.
- In CI, prefer `npm ci`; it gives a clearer error if `package.json` and the lockfile
  disagree.

### `npm run dev` does not start

- `vite: not found` means dependencies are missing — run `npm install`.
- A Node.js version error confirms the engine requirement above; upgrade Node.
- If Vite exits with an error about another Vite process already running for this
  project, stop that process or run the command with `--bypass-lock`.
- Run `npm run dev` from the repository root, where `package.json` and `vite.config.js`
  live.

### Port already in use

Vite automatically selects the next free port and prints the real URL — use that URL.
To force a specific port, pass `--port`:

```bash
npm run dev -- --port 3000
npm run preview -- --port 4000
```

Add `--strictPort` to make Vite fail instead of switching ports. Note that
`node tools/serve.js` uses 4173 by default, the same as `npm run preview`, so do not run
both at once.

### `npm run build` fails

- Re-run and read the first error: Vite reports the file and line that broke.
- Remove the previous output and rebuild: `rm -rf dist && npm run build`.
- Reinstall dependencies (`npm ci`) if the error mentions missing packages or a broken
  `node_modules`.
- Errors from `vite.config.js` usually point at the service worker step; make sure `sw.js`
  still contains the exact marker `['__PRECACHE__']`, because the plugin replaces it after
  the bundle is written.
- A build can succeed while the page is broken; always preview the result.

### Blank page on GitHub Pages

1. Open DevTools → **Console** and **Network**. A blank screen with 404s for
   `/assets/...` almost always means a wrong base path.
2. View the page source of the deployed site: the `<script src="...">` should start with
   `/<repository>/assets/` for a project site.
3. Check **Settings → Pages**: the source must be **GitHub Actions**, and the latest
   deployment must be green.
4. Confirm the artifact contains `index.html` at its root — the workflow uploads
   `dist/`, where `index.html` sits at the top level.
5. If you built locally with `VITE_BASE` that does not match the deployment path, rebuild
   through Actions instead of uploading a local `dist`.

### JavaScript or CSS fail to load after deployment

- Compare the URL in the error with the path where the file exists. A build made for `/`
  deployed under `/<repository>/` produces exactly this mismatch.
- Rebuild without any `VITE_BASE` in GitHub Actions (the workflow derives the base from
  `GITHUB_REPOSITORY`), or set the correct prefix for manual hosting.
- Check that the hosting root really contains `assets/` next to `index.html`; uploading
  the project folder instead of the contents of `dist/` breaks it.

### Images or music do not appear after deployment

- Icons, logo and tracks live in `public/` and must be uploaded as
  `assets/icons/...`, `assets/images/...` and `assets/ogg/...` next to `index.html`.
- Verify the request URL includes the deployment prefix, for example
  `/cosmic-billiards/assets/images/alyona-logo.png`.
- Music requires a user gesture to start and a working `audio/ogg` MIME type; check the
  response status in DevTools → Network.
- A `404` for the manifest or icons usually indicates the same base-path problem as above.

### GitHub Actions fails

1. Open the failed run and expand the failing step.
2. **Install dependencies** failing with `npm ci` usually means `package-lock.json` is out
   of sync: run `npm install` locally, commit the lockfile, push again.
3. **Build** failing with a Node engine error means the configured `node-version` is too
   old for Vite; the workflow pins Node 22, which is supported.
4. **Deploy** failing with a permissions error means the workflow `permissions` block or
   the repository Pages settings are wrong — `pages: write` and `id-token: write` are
   required, and the Pages source must be **GitHub Actions**.
5. Workflow runs for pushes to a different branch than the one configured are simply not
   triggered; check `on.push.branches`.
6. A run listed as **`startup_failure`** with zero jobs and no steps never reached a
   runner: nothing in the project was executed. This is normally a GitHub-side problem —
   check [githubstatus.com](https://www.githubstatus.com/) for an Actions or Pages
   incident and re-run the workflow (**Re-run all jobs**) once it is resolved. Long
   `Queued` periods before the failure point to the same cause.
7. `Deploy` failing immediately with a Pages error means the repository has no Pages
   site yet: set **Settings → Pages → Build and deployment → Source** to
   **GitHub Actions** before the first run.

### GitHub Pages returns 404

- The first deployment may not have finished; wait for the run to complete.
- The project-site URL needs the trailing slash:
  `https://<username>.github.io/<repository>/`.
- A user site (`<username>.github.io`) lives at the domain root, not under a sub-path.
- If Pages reports "No artifact was found", the upload step did not run or `dist/` was
  empty — check the Build job logs.
- Custom domains need their own DNS and Pages configuration; if the custom domain maps to
  the root, build with `base: '/'` (or the domain's path) and redeploy.

### Service Worker keeps using old files

- In DevTools → **Application → Service Workers**, use **Update** then reload, or
  **Unregister** and reload to reinstall from scratch.
- Clear the site data (**Application → Storage → Clear site data**) if the cache is
  corrupted.
- The page normally reloads once when a new worker activates; if it does not, a hard
  reload forces navigation.
- For a change that must reach every visitor immediately, bump `CACHE_VERSION` in `sw.js`,
  rebuild and redeploy.

### Site content does not update after a deployment

- Confirm the new run deployed successfully and that the URL you open is the one from the
  Pages settings.
- Browsers may still hold cached resources. Hard reload, or test in a private window.
- Remember that navigation is network-first but assets are cache-first: a stale HTML page
  can reference old hashed bundles, which is why a normal reload is usually enough to pick
  up the new deployment.
- Check a response header or file content from the server (for example with `curl -I`) to
  see which version is actually deployed.

### Works locally but not on GitHub Pages

- Base path is the usual cause; see the sections above.
- File names are case-sensitive on GitHub's Linux servers. A path that works on a
  case-insensitive filesystem but has the wrong case will 404 after deployment.
- Paths must be resolved through Vite (imports from `src/`, and files in `public/`
  referenced from the site root), not through absolute local filesystem paths.
- Serve and test the exact production build, not the dev server.

### Base path problems in a subdirectory

- `VITE_BASE` must match the deployed directory exactly, with a leading and trailing
  slash, for example `/my-game/`.
- Rebuild after changing it — the value is baked into the HTML, bundle and precache list
  at build time.
- Upload the contents of `dist/` into that directory, and open the URL with the trailing
  slash.
- Remember that `npm run preview` always serves from the root; it cannot validate a
  sub-path build on its own.

## Project Structure

```text
.
├── .github/
│   └── workflows/
│       └── deploy.yml          GitHub Pages build and deployment workflow
├── docs/
│   ├── ARCHITECTURE.md         Detailed technical description (in Russian)
│   └── screenshot.png          README screenshot
├── public/                     Copied to dist root unchanged (stable URLs)
│   ├── assets/
│   │   ├── icons/              favicons, Apple touch icon, PWA icons
│   │   └── images/             alyona-logo.png
│   └── manifest.webmanifest    PWA manifest
├── src/                        Application source (bundled by Vite)
│   ├── main.js                 Entry point: wires audio, UI, input, renderer, session
│   ├── i18n.js                 Russian/English dictionaries and DOM translation
│   ├── styles/main.css         Interface styles, imported from main.js
│   ├── core/                   Math, vectors, constants
│   ├── geometry/               Polygons, pocket clipping, table construction
│   ├── physics/                Balls, collisions, world, shot prediction
│   ├── game/                   Collections, levels, racks, validation, session, input, progress
│   ├── render/                 Starfield, table, balls, aim guides, thumbnails
│   ├── audio/                  Synthesised effects, CDN playlist, music player
│   └── ui/                     Screens, settings, gate and HUD
├── tests/                      Node.js test suite (geometry, physics, levels, ...)
├── tools/
│   ├── serve.js                Zero-dependency static server for dist/
│   ├── browser-check.mjs       Chrome DevTools Protocol test suite
│   └── screenshot.mjs          Screenshot helper
├── index.html                  HTML entry point (Vite)
├── sw.js                       Service Worker source; precache list injected at build
├── vite.config.js              base resolution and service worker precache plugin
├── package.json                Scripts and the Vite dev dependency
├── package-lock.json           Lockfile used by npm ci and CI
└── .gitignore                  Ignores node_modules/ and dist/
```

The following are generated or local-only and are **not** part of the repository:

- `node_modules/` — installed packages;
- `dist/` — production build output, recreated by `npm run build`.

Source files live in `src/`; files that need a stable public URL live in `public/`; the
bundler configuration is `vite.config.js`; CI/CD is `.github/workflows/deploy.yml`;
automated checks live in `tests/` and `tools/`; the deployable artifact is `dist/`.

## Maintenance

### Updating dependencies

The project has a single development dependency (Vite), pinned by a caret range in
`package.json` and locked in `package-lock.json`.

```bash
npm outdated                          # see what is behind
npm update vite                       # update within the allowed range
npm install --save-dev vite@latest    # move to a new major/minor after checking notes
```

After any dependency change:

```bash
npm test
npm run build
npm run preview
npm run test:browser
```

Commit both `package.json` and `package-lock.json`. Do not update packages blindly before
a release; verify the build and the browser suite first, and read Vite's release notes
for breaking changes when crossing major versions.

### Updating the project

1. Edit source files in `src/`, `public/`, `index.html` or `sw.js` — never `dist/`.
2. Run `npm run dev` and check the change in the browser.
3. Run `npm test`.
4. Run `npm run build` and `npm run preview`, then `npm run test:browser`.
5. If you changed precached static media, bump `CACHE_VERSION` in `sw.js`.

### Publishing updates

```bash
git add .
git commit -m "Describe the change"
git push origin main
```

Then open the **Actions** tab, confirm the **Deploy to GitHub Pages** run is green, and
reload the published URL (hard reload if the old service worker is still active). Manual
runs are available through **workflow_dispatch** for redeploying without a new commit.

## License

This is an educational project. All game graphics are drawn on Canvas 2D (plus the
supplied logo) and all sound effects are synthesised. The soundtrack uses the supplied
track list in `src/audio/tracks.js`, streamed from the project CDN. The repository does
not include a separate license file.
