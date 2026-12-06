const LOCAL_ASSET_BASE = `${(import.meta.env.BASE_URL || '/').replace(/\/+$/, '')}/game-assets`
const RAW_REMOTE_BASE = import.meta.env.VITE_ASSET_BASE_URL?.trim() || ''

export const ASSET_BASE_URL = (RAW_REMOTE_BASE || LOCAL_ASSET_BASE).replace(/\/+$/, '')

/**
 * Resolve a relative asset path inside `public/game-assets/` to either:
 * - `/game-assets/<path>` during local development (when `VITE_ASSET_BASE_URL` is unset), or
 * - `<VITE_ASSET_BASE_URL>/<path>` in production (e.g. your Cloudflare R2 custom domain).
 *
 * @param {string} path - Relative path inside `public/game-assets/` (e.g. `'models/reindeer.glb'`)
 * @returns {string} Resolved URL for Three.js / Drei loaders (`useGLTF`, `useTexture`, etc.)
 */
export function getAssetUrl(path) {
  const cleanPath = path.replace(/^\/+/, '')
  return `${ASSET_BASE_URL}/${cleanPath}`
}

/**
 * Central registry of game asset URLs.
 * Register 3D models, textures, HDRIs, and audio here so switching from local
 * `public/game-assets/` files to Cloudflare R2 only requires setting `VITE_ASSET_BASE_URL`.
 */
export const ASSETS = {
  models: {
    // reindeer: getAssetUrl('models/reindeer.glb'),
    // pineTree: getAssetUrl('models/pine-tree.glb'),
  },
  textures: {
    // snow: getAssetUrl('textures/snow-albedo.webp'),
  },
  hdri: {
    // winterSky: getAssetUrl('hdri/winter-sky.hdr'),
  },
  audio: {
    // bgm: getAssetUrl('audio/winter-theme.mp3'),
  },
}
