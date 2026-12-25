import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

const bundled = ['@genoffice/i18n', '@genoffice/electron-utils']

// the main-process part is bundled into the shell's main; only the page and its preload are built here
export default defineConfig({
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: bundled })],
  },
  renderer: {
    plugins: [react()],
    server: {
      port: Number(process.env.VIDEO_DEV_PORT) || 5186,
      strictPort: Boolean(process.env.VIDEO_DEV_PORT),
    },
  },
})
