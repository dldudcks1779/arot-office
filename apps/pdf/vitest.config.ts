import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'jsdom',
    // the handwriting engine's WASM, which jsdom cannot fetch (tests/ink-engine.setup.ts)
    setupFiles: ['tests/ink-engine.setup.ts'],
    testTimeout: 20000,
  },
})
