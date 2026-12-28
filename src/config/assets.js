const BASE_PATH = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
const LOCAL_ASSET_BASE = `${BASE_PATH}/game-assets`
const RAW_REMOTE_BASE = import.meta.env.VITE_ASSET_BASE_URL?.trim() || ''

export const ASSET_BASE_URL = (RAW_REMOTE_BASE || LOCAL_ASSET_BASE).replace(/\/+$/, '')
export const DRACO_DECODER_PATH = `${BASE_PATH}/draco/`

/**
 * Resolve a relative asset path inside `public/game-assets/` to either:
 * - `/game-assets/<path>` during local development (when `VITE_ASSET_BASE_URL` is unset), or
 * - `<VITE_ASSET_BASE_URL>/<path>` in production (e.g. your Cloudflare R2 custom domain).
 *
 * @param {string} path - Relative path inside `public/game-assets/` (e.g. `'models/santa.glb'`)
 * @returns {string} Resolved URL for Three.js / Drei loaders (`useGLTF`, `useTexture`, etc.)
 */
export function getAssetUrl(path) {
  const cleanPath = path.replace(/^\/+/, '')
  return `${ASSET_BASE_URL}/${cleanPath}`
}

/**
 * Central registry of game asset URLs.
 * Switching from local `public/game-assets/` files to Cloudflare R2 only
 * requires setting `VITE_ASSET_BASE_URL` in Vercel Environment Variables.
 */
export const ASSETS = {
  models: {
    santa: getAssetUrl('models/santa.glb'),
    grinch: getAssetUrl('models/grinch.glb'),
    reindeerSleigh: getAssetUrl('models/reindeer-sleigh.glb'),
    environment: getAssetUrl('models/environments/city.glb'),
    gift: getAssetUrl('models/gift.glb'),
    metroTrain: getAssetUrl('models/metro-train.glb'),
    railwayCrossing: getAssetUrl('models/railway-crossing.glb'),
    canalBoats: getAssetUrl('models/canal-boats.glb'),
    vehicles: getAssetUrl('models/vehicles.glb'),
  },
  environments: {
    city: getAssetUrl('models/environments/city.glb'),
    bamboo: getAssetUrl('models/environments/bamboo.glb'),
    river: getAssetUrl('models/environments/river.glb'),
    canal: getAssetUrl('models/environments/canal.glb'),
    park: getAssetUrl('models/environments/park.glb'),
    shrine: getAssetUrl('models/environments/shrine.glb'),
    metro: getAssetUrl('models/environments/metro.glb'),
    crossing: getAssetUrl('models/environments/crossing.glb'),
  },
  textures: {},
  hdri: {},
  audio: {},
}
