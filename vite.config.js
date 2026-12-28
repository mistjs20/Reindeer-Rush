import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const assetBaseUrl = (process.env.VITE_ASSET_BASE_URL ?? env.VITE_ASSET_BASE_URL ?? '').trim()
  const useExternalAssets = Boolean(assetBaseUrl)
  let outDir = 'dist'

  return {
    plugins: [
      react(),
      {
        name: 'exclude-external-game-assets',
        apply: 'build',
        configResolved(config) {
          outDir = config.build.outDir
        },
        closeBundle() {
          // When large assets are hosted on Cloudflare R2 (VITE_ASSET_BASE_URL is set),
          // avoid shipping duplicate copies of public/game-assets inside the Vercel build output.
          if (useExternalAssets) {
            rmSync(resolve(process.cwd(), outDir, 'game-assets'), {
              recursive: true,
              force: true,
            })
          }
        },
      },
    ],
    build: {
      chunkSizeWarningLimit: 750,
      rolldownOptions: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: 'vendor-three',
                test: /node_modules[\\/]three[\\/]/,
                priority: 30,
              },
              {
                name: 'vendor-r3f-postfx',
                test: /node_modules[\\/](@react-three|postprocessing|three-stdlib|maath|troika|suspend-react|zustand)/,
                priority: 20,
              },
              {
                name: 'vendor-react',
                test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 10,
              },
            ],
          },
        },
      },
    },
  }
})
