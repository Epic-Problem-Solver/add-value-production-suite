import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const rawBase = process.env.AVPS_BASE_PATH ?? '/'
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`
const rawLiveSync = (process.env.AVPS_ENABLE_LIVE_SYNC ?? '').trim().toLowerCase()
const liveSyncEnabled = rawLiveSync === '' ? true : rawLiveSync !== '0' && rawLiveSync !== 'false'
const defaultSyncRelayUrl = (process.env.AVPS_SYNC_RELAY_URL ?? '').trim()

export default defineConfig({
  base,
  define: {
    __BUILD_ID__: JSON.stringify(process.env.AVPS_BUILD_ID ?? 'dev'),
    __LIVE_SYNC_ENABLED__: JSON.stringify(liveSyncEnabled),
    __SYNC_RELAY_URL__: JSON.stringify(defaultSyncRelayUrl),
  },
  plugins: [
    react(),
    VitePWA({
      base,
      scope: base,
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['fonts/*.woff2', 'fonts/OFL.txt', 'favicon.ico', 'apple-touch-icon.png', 'icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Add Value Production Suite',
        short_name: 'Production Suite',
        start_url: base,
        scope: base,
        display: 'standalone',
        theme_color: '#0c0c0d',
        background_color: '#0c0c0d',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,txt,mjs,wasm,ttf}'],
        navigateFallback: `${base}index.html`,
      },
      devOptions: { enabled: false },
    }),
  ],
  server: {
    host: '127.0.0.1',
    port: 5173,
    watch: {
      // Screenshot writes during e2e must not reload the page under test.
      ignored: ['**/docs/screenshots/**'],
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
  },
})
