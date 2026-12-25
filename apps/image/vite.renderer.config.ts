import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// renderer-only dev server (embedded by shell via IMAGE_RENDERER_URL for HMR; no standalone Electron)
export default defineConfig({
  root: 'src/renderer',
  plugins: [react()],
  worker: { format: 'es' },
  server: {
    port: Number(process.env.IMAGE_DEV_PORT) || 5185,
    strictPort: true,
  },
})
