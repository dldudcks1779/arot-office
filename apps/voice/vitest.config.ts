import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // An end for what never comes, not a measure: a busy computer is many times slower.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    include: ['tests/**/*.test.{ts,tsx}'],
  },
})
