import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // listing processes takes long on a busy Windows
    hookTimeout: 60_000,
  },
})
