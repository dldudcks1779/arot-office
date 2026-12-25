import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // whole jobs start real processes, which takes a busy computer its time
    testTimeout: 30_000,
  },
})
