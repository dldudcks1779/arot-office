/**
 * The Node-mode page render entry, bundled on its own into render-pages.cjs
 * (electron.vite.config.ts) together with the rhwp core's JS, and shipped in
 * Resources/render-pages. Started as
 *
 *   ELECTRON_RUN_AS_NODE=1 <app binary> --preserve-symlinks-main
 *     --preserve-symlinks render-pages.cjs <in.hwpx> <outdir>
 *
 * Same output contract as `--headless-render-pages` (headless-render-pages.ts).
 * No Electron, no node_modules at run time: the only file read besides the
 * document is the engine wasm (renderScriptWasmPath).
 */
import { dirname, resolve } from 'node:path'
import {
  renderScriptWasmPath,
  rhwpOpenForRender,
  runRenderPagesScript,
} from '../main/headless-render-pages'

const scriptDir = dirname(resolve(process.argv[1] ?? '.'))
const open = rhwpOpenForRender(() => renderScriptWasmPath(scriptDir, process.env))

void runRenderPagesScript(process.argv.slice(2), open, {
  stdout: (line) => process.stdout.write(line),
  stderr: (line) => process.stderr.write(line),
}).then((code) => {
  // no process.exit: the pipes take the line before Node ends on its own
  process.exitCode = code
})
