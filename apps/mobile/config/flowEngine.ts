// The rhwp engine of the HWP flow view: the script (wasm-bindgen glue) and the WASM it drives must
// come from the same build, so both are tied to the engine package the renderer imports.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import type { Plugin } from 'vite'

/** The patched engine (vendor/rhwp-core) that `@rhwp/core` resolves to. */
export const ENGINE_DIR = dirname(createRequire(import.meta.url).resolve('@rhwp/core'))

/**
 * Name of the engine's glue next to the flow host. The studio folder has a `rhwp.js` of its own:
 * the upstream release's, left over from the studio's public files, without the calls our engine
 * patches add.
 */
export const FLOW_GLUE_FILE = 'rhwp-core.js'

/**
 * Minimal same-origin iframe entry for the HWP flow-view WASM engine so its
 * linear memory can be reclaimed by navigating and removing the iframe on close.
 */
export const FLOW_HOST_HTML = `<!doctype html>
<html><head><meta charset="utf-8"></head><body>
<script type="module">
import init, { HwpDocument } from './${FLOW_GLUE_FILE}';
window.__ieumInitRhwp = async (wasmUrl) => {
  await init({ module_or_path: wasmUrl });
  return { HwpDocument, Uint8Array };
};
window.dispatchEvent(new Event('ieum-rhwp-host-ready'));
</script>
</body></html>
`

const STUDIO_WASM = /^rhwp_bg-.*\.wasm$/

/** File name of the engine WASM in a studio bundle's assets, or null without a bundle. */
export function studioWasmFile(studioDir: string): string | null {
  const assets = join(studioDir, 'assets')
  if (!existsSync(assets)) return null
  return readdirSync(assets).find((name) => STUDIO_WASM.test(name)) ?? null
}

/** The flow host page and the glue it loads, as files of the studio folder. */
export function flowHostFiles(): Record<string, string | Buffer> {
  return {
    'flow-host.html': FLOW_HOST_HTML,
    [FLOW_GLUE_FILE]: readFileSync(join(ENGINE_DIR, 'rhwp.js')),
  }
}

export function writeFlowHost(studioDest: string): void {
  mkdirSync(studioDest, { recursive: true })
  for (const [name, content] of Object.entries(flowHostFiles())) {
    writeFileSync(join(studioDest, name), content)
  }
}

/**
 * The flow host runs on the studio's copy of the WASM (28 MB, not bundled twice). A studio bundle
 * built before an engine update still carries the older WASM, so the build stops there.
 */
export function assertStudioEngine(studioDir: string): void {
  const file = studioWasmFile(studioDir)
  const same =
    file !== null &&
    readFileSync(join(studioDir, 'assets', file)).equals(
      readFileSync(join(ENGINE_DIR, 'rhwp_bg.wasm')),
    )
  if (same) return
  throw new Error(
    `the rhwp-studio bundle at ${studioDir} does not carry the engine in ${ENGINE_DIR}; ` +
      `run "npm run studio -w @genoffice/hwp" first.`,
  )
}

/** What the dev server answers for a flow host request, from the engine folder; null for others. */
export function flowHostResponse(path: string): { type: string; body: string | Buffer } | null {
  const name = /^\/studio\/(.+)$/.exec(path)?.[1]
  if (name === 'flow-host.html') return { type: 'text/html; charset=utf-8', body: FLOW_HOST_HTML }
  if (name === FLOW_GLUE_FILE) {
    return {
      type: 'text/javascript; charset=utf-8',
      body: readFileSync(join(ENGINE_DIR, 'rhwp.js')),
    }
  }
  if (name?.startsWith('assets/') && STUDIO_WASM.test(name.slice('assets/'.length))) {
    return { type: 'application/wasm', body: readFileSync(join(ENGINE_DIR, 'rhwp_bg.wasm')) }
  }
  return null
}

/** Serves the flow host in development and writes it into dist/studio (after the studio copy). */
export function flowHostPlugin(studioSrc: string, studioDest: string): Plugin {
  let building = false
  return {
    name: 'ieum-flow-host',
    configResolved(config) {
      building = config.command === 'build'
    },
    buildStart() {
      if (building && existsSync(studioSrc)) assertStudioEngine(resolve(studioSrc))
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const found = flowHostResponse(req.url?.split('?')[0] ?? '')
        if (!found) return next()
        res.setHeader('Content-Type', found.type)
        res.end(found.body)
      })
    },
    closeBundle() {
      writeFlowHost(studioDest)
    },
  }
}
