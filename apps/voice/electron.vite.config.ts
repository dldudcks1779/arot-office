import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

const bundled = [
  '@genoffice/i18n',
  '@genoffice/electron-utils',
  '@genoffice/voice-note',
  '@genoffice/voice-recorder',
  '@genoffice/speech',
  '@genoffice/zip-gate',
  '@genoffice/file-parse',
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
    server: {
      port: Number(process.env.VOICE_DEV_PORT) || 5187,
      strictPort: Boolean(process.env.VOICE_DEV_PORT),
    },
  },
})
