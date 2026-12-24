import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: {
    __LIVE_SYNC_ENABLED__: JSON.stringify(true),
    __SYNC_RELAY_URL__: JSON.stringify(''),
  },
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/pdf/**/*.test.ts'],
    environment: 'node',
  },
})
