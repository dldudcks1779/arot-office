import react from '@vitejs/plugin-react'
import { cpSync, existsSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import { rhwpPatches } from '../hwp/scripts/rhwp-patches.mjs'
import { flowHostPlugin, studioWasmFile } from './config/flowEngine'
import { inlineStartupSplash } from './config/startupSplash'
import { trackAlias, trackDefine, trackPlugins, trackWorkerPlugins } from './config/tracks'

const studioSrc = resolve(__dirname, '../hwp/public/studio')
const studioDest = resolve(__dirname, 'dist/studio')

const startupSplash: Plugin = {
  name: 'ieum-mobile-startup-splash',
  transformIndexHtml: {
    order: 'pre',
    handler: inlineStartupSplash,
  },
}

/**
 * Copies the prebuilt rhwp-studio bundle from apps/hwp/public/studio into
 * dist/studio so mobile WebView loads the HWP editor locally without network.
 */
function copyHwpStudioPlugin(): Plugin {
  return {
    name: 'copy-hwp-studio',
    closeBundle() {
      if (!existsSync(studioSrc)) {
        throw new Error(
          `rhwp-studio bundle missing at ${studioSrc}; run "npm run studio -w @genoffice/hwp" first.`,
        )
      }
      mkdirSync(studioDest, { recursive: true })
      cpSync(studioSrc, studioDest, { recursive: true })
    },
  }
}

/**
 * The HWP flow view (editors/hwpFlow.ts) runs the same rhwp engine the studio
 * ships. Point it at the studio's WASM file instead of bundling a second 28 MB
 * copy: stop Vite from emitting rhwp_bg.wasm for @rhwp/core, and hand the
 * studio asset's path to the renderer as __IEUM_RHWP_WASM__.
 */
function sharedRhwpWasmPlugin(): Plugin {
  return {
    name: 'ieum-shared-rhwp-wasm',
    enforce: 'pre',
    transform(code, id) {
      // Vite module ids use forward slashes on every platform.
      if (!/\/rhwp-core\/rhwp\.js$/.test(id)) return null
      const next = code.replace("new URL('rhwp_bg.wasm', import.meta.url)", 'undefined')
      return next === code ? null : { code: next, map: null }
    },
  }
}

function studioRhwpWasmPath(): string {
  const file = studioWasmFile(studioSrc)
  return file ? `./studio/assets/${file}` : ''
}

export default defineConfig({
  root: resolve(__dirname, 'src/renderer'),
  base: './',
  plugins: [
    startupSplash,
    react(),
    rhwpPatches('sdk-scheme') as Plugin,
    sharedRhwpWasmPlugin(),
    copyHwpStudioPlugin(),
    // after the studio copy: both write dist/studio when the bundle closes
    flowHostPlugin(studioSrc, studioDest),
    // each v1 track's own plugins (config/tracks/<track>.ts)
    ...trackPlugins,
  ],
  resolve: {
    alias: trackAlias,
  },
  define: {
    __IEUM_RHWP_WASM__: JSON.stringify(studioRhwpWasmPath()),
    ...trackDefine,
  },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
  },
  worker: {
    format: 'es',
    plugins: trackWorkerPlugins,
  },
  server: {
    port: 5185,
    strictPort: true,
  },
})
