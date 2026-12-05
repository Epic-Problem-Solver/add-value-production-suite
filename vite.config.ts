import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(process.env.AVPS_BUILD_ID ?? 'dev'),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['fonts/*.woff2', 'fonts/OFL.txt', 'icon.svg'],
      manifest: {
        name: 'Add Value Production Suite',
        short_name: 'Production Suite',
        start_url: '/',
        display: 'standalone',
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,woff2,txt,mjs,wasm,ttf}'],
        navigateFallback: 'index.html',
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
