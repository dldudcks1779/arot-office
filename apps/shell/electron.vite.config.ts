import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { build as esbuild } from 'esbuild'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'

/**
 * The Node-mode page render script (src/render-pages/render-pages-node.ts):
 * one self-contained CommonJS file with the rhwp core JS inside, which the app
 * binary runs under ELECTRON_RUN_AS_NODE where there is no `electron` module
 * and no node_modules. Built after the main bundle into out/render-pages, with
 * the engine wasm copied beside it so a dev run reads only the app folder;
 * packaged builds ship the script alone in Resources/render-pages
 * (electron-builder.cjs) and read Resources/wasm.
 */
function renderPagesScript(): Plugin {
  const outDir = resolve(__dirname, 'out/render-pages')
  const outfile = resolve(outDir, 'render-pages.cjs')
  return {
    name: 'ieum-render-pages-script',
    apply: 'build',
    async closeBundle() {
      await esbuild({
        entryPoints: [resolve(__dirname, 'src/render-pages/render-pages-node.ts')],
        outfile,
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node22',
        external: ['electron'],
        tsconfig: resolve(__dirname, 'tsconfig.json'),
        // the engine only falls back to import.meta.url when no wasm bytes are passed
        logOverride: { 'empty-import-meta': 'silent' },
        logLevel: 'warning',
      })
      if (/\brequire\((["'])electron\1\)/.test(readFileSync(outfile, 'utf-8'))) {
        throw new Error(`${outfile} requires electron, which a Node-mode run cannot load`)
      }
      mkdirSync(outDir, { recursive: true })
      const wasm = createRequire(resolve(__dirname, 'package.json')).resolve(
        '@rhwp/core/rhwp_bg.wasm',
      )
      copyFileSync(wasm, resolve(outDir, 'rhwp_bg.wasm'))
    },
  }
}

export default defineConfig({
  // Bundle everything into the shell main (same policy as apps/docs): the
  // imported docs/sheets main modules are TS source with no build artifacts,
  // so externalizing them would break Node ESM resolution at runtime.
  main: {
    plugins: [renderPagesScript()],
    // node:sqlite is a Node 22+ builtin the bundler's builtin list may predate;
    // index.js is a thin V8 compile-cache bootstrap that synchronously requires ./shell-main.js.
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/main/bootstrap.ts'),
          'shell-main': resolve(__dirname, 'src/main/index.ts'),
        },
        external: ['node:sqlite', './shell-main.js'],
      },
    },
    // the Google client for Drive (decision 0033) comes from the build's
    // environment only; without it the build offers no Drive at all
    define: {
      __GENOFFICE_GOOGLE_CLIENT_ID__: JSON.stringify(process.env.GENOFFICE_GOOGLE_CLIENT_ID ?? ''),
      __GENOFFICE_GOOGLE_CLIENT_SECRET__: JSON.stringify(
        process.env.GENOFFICE_GOOGLE_CLIENT_SECRET ?? '',
      ),
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/preload/index.ts'),
          // dedicated preload for the auto-update window
          update: resolve(__dirname, 'src/preload/update.ts'),
          // dedicated preload for the PDF password prompt window
          'pdf-password': resolve(__dirname, 'src/preload/pdf-password.ts'),
          // dedicated preload for the generate window (see src/main/generate/generate-window.ts)
          generate: resolve(__dirname, 'src/preload/generate.ts'),
          // dedicated preload for the PDF tools window (see src/main/pdf-tools/pdf-tools-window.ts)
          'pdf-tools': resolve(__dirname, 'src/preload/pdf-tools.ts'),
          // dedicated preload for the agent window (see src/main/agent/agent-window.ts)
          agent: resolve(__dirname, 'src/preload/agent.ts'),
          // dedicated preload for the attach-a-document window (see src/main/doc-picker/doc-picker-window.ts)
          'doc-picker': resolve(__dirname, 'src/preload/doc-picker.ts'),
          // dedicated preload for the Google Drive attachment picker window (see src/main/drive/drive-picker-window.ts)
          'drive-picker': resolve(__dirname, 'src/preload/drive-picker.ts'),
          // dedicated preload for the Obsidian / Notion attachment picker window
          'connector-picker': resolve(__dirname, 'src/preload/connector-picker.ts'),
          // dedicated preload for the Quick Look preview window (see src/main/quick-look/quick-look-window.ts)
          'quick-look': resolve(__dirname, 'src/preload/quick-look.ts'),
          // dedicated preload for the Global Quick Switcher popup window
          'quick-switcher': resolve(__dirname, 'src/preload/quick-switcher.ts'),
        },
      },
    },
  },
  renderer: {
    plugins: [react()],
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'src/renderer/index.html'),
          // strong-guidance update window (see src/main/update-window.ts)
          update: resolve(__dirname, 'src/renderer/update.html'),
          // PDF password prompt window (see src/main/pdf-password-dialog.ts)
          'pdf-password': resolve(__dirname, 'src/renderer/pdf-password.html'),
          // generate window (see src/main/generate/generate-window.ts)
          generate: resolve(__dirname, 'src/renderer/generate.html'),
          // PDF tools window (see src/main/pdf-tools/pdf-tools-window.ts)
          'pdf-tools': resolve(__dirname, 'src/renderer/pdf-tools.html'),
          // agent window (see src/main/agent/agent-window.ts)
          agent: resolve(__dirname, 'src/renderer/agent.html'),
          // attach-a-document window (see src/main/doc-picker/doc-picker-window.ts)
          'doc-picker': resolve(__dirname, 'src/renderer/doc-picker.html'),
          // Google Drive attachment picker window (see src/main/drive/drive-picker-window.ts)
          'drive-picker': resolve(__dirname, 'src/renderer/drive-picker.html'),
          // Obsidian / Notion attachment picker window
          'connector-picker': resolve(__dirname, 'src/renderer/connector-picker.html'),
          // Quick Look preview window (see src/main/quick-look/quick-look-window.ts)
          'quick-look': resolve(__dirname, 'src/renderer/quick-look.html'),
          // Global Quick Switcher popup window (Ctrl+Shift+P / Cmd+Shift+P)
          'quick-switcher': resolve(__dirname, 'src/renderer/quick-switcher.html'),
        },
      },
    },
    server: {
      port: Number(process.env.SHELL_DEV_PORT) || 5199,
      strictPort: Boolean(process.env.SHELL_DEV_PORT),
    },
  },
})
