import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/pdf/**/*.test.ts'],
    environment: 'node',
  },
})
