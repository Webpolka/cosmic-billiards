/**
 * Centralised soundtrack playlist.
 *
 * The single source of truth is the shared Cosmic Games asset repository:
 *   https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/exports/cdn-tracks.js
 * It exports `CDN_TRACKS`. This module loads that export at runtime and hands
 * the URLs to MusicPlayer via `loadCdnTracks()`; there is deliberately no
 * local copy of the track list here. If the CDN module cannot be loaded the
 * game continues silently (no music) rather than masking the failure with
 * substitute URLs.
 */

export const CDN_TRACKS_URL =
  'https://cdn.jsdelivr.net/gh/Webpolka/cosmic-game-assets@v2.0.0/exports/cdn-tracks.js';

let cached = null;

/**
 * Loads and caches the `CDN_TRACKS` export from the shared asset repository.
 * Resolves to an empty array when the module is unavailable.
 */
export async function loadCdnTracks(url = CDN_TRACKS_URL) {
  if (cached) return cached;
  try {
    const mod = await import(/* @vite-ignore */ url);
    const tracks = Array.isArray(mod?.CDN_TRACKS) ? mod.CDN_TRACKS : [];
    cached = Object.freeze(
      tracks.filter((src) => typeof src === 'string' && src.length > 0),
    );
  } catch (error) {
    console.warn('[CosmicBilliards] CDN_TRACKS failed to load:', error?.message ?? error);
    cached = Object.freeze([]);
  }
  return cached;
}
