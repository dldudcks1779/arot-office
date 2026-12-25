import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

const bundled = [
  '@genoffice/i18n',
  '@genoffice/electron-utils',
  '@genoffice/image-engine',
  '@genoffice/file-parse',
  '@genoffice/print-layout',
  '@genoffice/ai-provider',
  '@genoffice/ai-search',
  '@genoffice/agent-core',
  '@genoffice/project-store',
  '@genoffice/ui',
]

export default defineConfig({
  // workspace packages ship as TS source and must be bundled
  main: {
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
  },
  renderer: {
    plugins: [react()],
    // the engine's loader finds its .wasm through import.meta.url, which only ES workers have
    worker: { format: 'es' },
    server: {
      port: Number(process.env.IMAGE_DEV_PORT) || 5185,
      strictPort: Boolean(process.env.IMAGE_DEV_PORT),
    },
  },
})
