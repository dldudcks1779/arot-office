/**
 * Window-less page rendering of a Hangul document with the app's own engine:
 *
 *   <app binary> --headless-render-pages <in.hwpx> <outdir>
 *
 * Writes one SVG per page into <outdir> as r00.svg, r01.svg, … (zero-based,
 * at least two digits), prints exactly one stdout line `pages N` and exits 0.
 * Any failure prints nothing on stdout, one short line on stderr and exits
 * non-zero (1 bad arguments, 2 input file problem, 3 render failure: the
 * `--headless-export` codes). External tools (the hangeul-gosu skill's
 * render.py) depend on this contract byte for byte. (Electron itself writes
 * one empty CRLF line to stdout at startup on Windows, before any app code;
 * readers skip empty lines.)
 *
 * The renderer is the vendored rhwp core the HWP editor and file reading use;
 * nothing here changes the engine. This file has no Electron import so the
 * whole run is testable; index.ts supplies the engine and does the exit.
 *
 * The same run also ships as a plain Node script (render-pages-node.ts, built
 * to render-pages.cjs) that the app binary runs with ELECTRON_RUN_AS_NODE=1:
 *
 *   ELECTRON_RUN_AS_NODE=1 <app binary> --preserve-symlinks-main
 *     --preserve-symlinks <render-pages.cjs> <in.hwpx> <outdir>
 *
 * with the same output contract. Electron in app mode cannot start inside
 * Codex's Windows sandbox (the agent window), Node mode can; the two symlink
 * flags stop Node from resolving the script's real path, which would lstat the
 * drive root the sandbox denies. That script bundles this file, so nothing
 * imported here may import Electron or a package barrel that does.
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { HEADLESS_EXIT } from '@genoffice/electron-utils/headless-export'

export const HEADLESS_RENDER_PAGES_FLAG = '--headless-render-pages'

export type RenderPagesArgv =
  | { kind: 'none' }
  | { kind: 'error'; message: string }
  | { kind: 'run'; input: string; outDir: string }

/**
 * Finds the flag anywhere in argv (a packaged binary has it at [1], a dev
 * electron at [2] after the app path) and takes exactly the two arguments
 * after it. Paths are taken as given: they may hold spaces, the caller passes
 * argv without a shell.
 */
export function parseHeadlessRenderPagesArgv(argv: readonly string[]): RenderPagesArgv {
  const at = argv.indexOf(HEADLESS_RENDER_PAGES_FLAG)
  if (at < 0) return { kind: 'none' }
  return parseRenderPagesOperands(argv.slice(at + 1))
}

/** The two operands `<in.hwpx> <outdir>`, shared by the app flag and the Node script. */
export function parseRenderPagesOperands(
  rest: readonly string[],
): Exclude<RenderPagesArgv, { kind: 'none' }> {
  const usage = `usage: ${HEADLESS_RENDER_PAGES_FLAG} <input.hwpx> <outdir>`
  if (rest.length !== 2) {
    return { kind: 'error', message: `expected 2 arguments, got ${rest.length}; ${usage}` }
  }
  const [input, outDir] = rest
  if (!input || !outDir || input.startsWith('--') || outDir.startsWith('--')) {
    return { kind: 'error', message: usage }
  }
  return { kind: 'run', input, outDir }
}

/** The file name of page `index` (zero-based): r00.svg, r01.svg, … r100.svg. */
export function renderedPageName(index: number): string {
  return `r${String(index).padStart(2, '0')}.svg`
}

const PAGE_FILE = /^r\d{2,}\.svg$/

/** One opened document, as much of the engine as this run needs. */
export interface RenderablePages {
  pageCount(): number
  renderPageSvg(index: number): string
  free?(): void
}

/** Opens document bytes with the engine (loaded on first call). */
export type OpenForRender = (bytes: Uint8Array) => Promise<RenderablePages>

/**
 * The real opener: the vendored rhwp core with its wasm at `wasmPath()` (the app
 * passes file reading's `rhwpWasmPath`, the Node script `renderScriptWasmPath`).
 */
export function rhwpOpenForRender(wasmPath: () => string): OpenForRender {
  let ready: Promise<typeof import('@rhwp/core')> | null = null
  return async (bytes) => {
    ready ??= (async () => {
      const mod = await import('@rhwp/core')
      // the bytes are handed over: left to itself the engine fetches its wasm by URL
      await mod.default({ module_or_path: readFileSync(wasmPath()) })
      return mod
    })()
    const mod = await ready
    return new mod.HwpDocument(bytes)
  }
}

/** Disk access, injected so the run is testable without touching the filesystem. */
export interface RenderPagesFs {
  isFile(path: string): boolean
  isDirectory(path: string): boolean
  exists(path: string): boolean
  read(path: string): Uint8Array
  mkdirp(path: string): void
  list(dir: string): string[]
  remove(path: string): void
  write(path: string, text: string): void
}

const realFs: RenderPagesFs = {
  isFile: (path) => existsSync(path) && statSync(path).isFile(),
  isDirectory: (path) => existsSync(path) && statSync(path).isDirectory(),
  exists: existsSync,
  read: (path) => new Uint8Array(readFileSync(path)),
  mkdirp: (path) => mkdirSync(path, { recursive: true }),
  list: (dir) => readdirSync(dir),
  remove: (path) => unlinkSync(path),
  write: (path, text) => writeFileSync(path, text, 'utf-8'),
}

export type RenderPagesOutcome =
  | { ok: true; pages: number; outDir: string; files: string[] }
  | { ok: false; code: number; message: string }

/** The engine throws plain strings (some in Korean); the caller gets one short line. */
function engineMessage(thrown: unknown): string {
  const message = thrown instanceof Error ? thrown.message : String(thrown)
  return message.replace(/\s+/g, ' ').trim() || 'unknown engine error'
}

/**
 * Renders every page of `input` into `outDir`. Page files left there by an
 * earlier run (r??.svg) are removed first so the folder holds exactly N pages;
 * nothing else in the folder is touched.
 */
export async function runHeadlessRenderPages(
  args: { input: string; outDir: string },
  open: OpenForRender,
  fs: RenderPagesFs = realFs,
): Promise<RenderPagesOutcome> {
  const input = resolve(args.input)
  const outDir = resolve(args.outDir)
  if (!fs.exists(input)) {
    return { ok: false, code: HEADLESS_EXIT.inputError, message: `input file not found: ${input}` }
  }
  if (!fs.isFile(input)) {
    return { ok: false, code: HEADLESS_EXIT.inputError, message: `input is not a file: ${input}` }
  }
  if (fs.exists(outDir) && !fs.isDirectory(outDir)) {
    return {
      ok: false,
      code: HEADLESS_EXIT.badArgs,
      message: `output path is not a directory: ${outDir}`,
    }
  }
  let bytes: Uint8Array
  try {
    bytes = fs.read(input)
  } catch (err) {
    return {
      ok: false,
      code: HEADLESS_EXIT.inputError,
      message: `cannot read input: ${engineMessage(err)}`,
    }
  }
  let doc: RenderablePages
  try {
    doc = await open(bytes)
  } catch (err) {
    return {
      ok: false,
      code: HEADLESS_EXIT.conversionFailure,
      message: `cannot open document: ${engineMessage(err)}`,
    }
  }
  try {
    const pages = doc.pageCount()
    if (!Number.isInteger(pages) || pages < 1) {
      return {
        ok: false,
        code: HEADLESS_EXIT.conversionFailure,
        message: `document has no pages to render`,
      }
    }
    const svgs: string[] = []
    for (let i = 0; i < pages; i++) svgs.push(doc.renderPageSvg(i))
    fs.mkdirp(outDir)
    for (const name of fs.list(outDir)) {
      if (PAGE_FILE.test(name)) fs.remove(join(outDir, name))
    }
    const files = svgs.map((svg, i) => {
      const path = join(outDir, renderedPageName(i))
      fs.write(path, svg)
      return path
    })
    return { ok: true, pages, outDir, files }
  } catch (err) {
    return {
      ok: false,
      code: HEADLESS_EXIT.conversionFailure,
      message: `render failed: ${engineMessage(err)}`,
    }
  } finally {
    try {
      doc.free?.()
    } catch {
      /* the process exits next */
    }
  }
}

/** The single stdout line of a successful run. */
export function renderPagesStdoutLine(pages: number): string {
  return `pages ${pages}\n`
}

/** The single stderr line of a failed run. */
export function renderPagesStderrLine(message: string): string {
  return `${HEADLESS_RENDER_PAGES_FLAG}: ${message.replace(/\s+/g, ' ').trim()}\n`
}

export interface RenderCommandHost {
  isPackaged: boolean
  /** process.execPath */
  execPath: string
  /** app.getAppPath(): the folder a dev electron was launched with */
  appPath: string
}

/**
 * The argv prefix that starts this mode from outside (what the env var
 * GOSU_RENDER_CMD holds as JSON); the caller appends `<in.hwpx> <outdir>` and
 * runs it without a shell. A packaged app is its own binary; an unpacked dev
 * run is the electron binary plus the app folder (as `electron <dir>` starts it).
 */
export function headlessRenderPagesCommand(host: RenderCommandHost): {
  argv: string[]
  json: string
} {
  const argv = host.isPackaged
    ? [host.execPath, HEADLESS_RENDER_PAGES_FLAG]
    : [host.execPath, host.appPath, HEADLESS_RENDER_PAGES_FLAG]
  return { argv, json: JSON.stringify(argv) }
}

/** The Node-mode render script's file name, and its folder under Resources when packaged */
export const RENDER_PAGES_SCRIPT = 'render-pages.cjs'
export const RENDER_PAGES_SCRIPT_DIR = 'render-pages'
/** where a dev build writes the script, relative to the app folder (electron.vite.config.ts) */
export const RENDER_PAGES_SCRIPT_DEV_DIR = join('out', RENDER_PAGES_SCRIPT_DIR)
/** the engine's wasm file name: copied beside the script in a dev build, Resources/wasm when packaged */
export const RENDER_WASM_FILE = 'rhwp_bg.wasm'

export interface NodeRenderCommandHost extends RenderCommandHost {
  /** process.resourcesPath */
  resourcesPath: string
}

/** Where the Node-mode render script lives: Resources/render-pages when packaged, the build output in dev. */
export function renderPagesScriptPath(host: NodeRenderCommandHost): string {
  return host.isPackaged
    ? join(host.resourcesPath, RENDER_PAGES_SCRIPT_DIR, RENDER_PAGES_SCRIPT)
    : join(host.appPath, RENDER_PAGES_SCRIPT_DEV_DIR, RENDER_PAGES_SCRIPT)
}

/** The object form of GOSU_RENDER_CMD: argv prefix plus the variables to add to the environment. */
export interface RenderCommandSpec {
  cmd: string[]
  env: Record<string, string>
}

/**
 * The command GOSU_RENDER_CMD holds for agent sessions: the app binary run as
 * Node on the render script, so it starts inside Codex's sandbox where the app
 * mode cannot. The caller appends `<in.hwpx> <outdir>`, adds `env` to its own
 * environment and runs it without a shell.
 */
export function nodeRenderPagesCommand(host: NodeRenderCommandHost): {
  spec: RenderCommandSpec
  json: string
} {
  const spec: RenderCommandSpec = {
    cmd: [
      host.execPath,
      '--preserve-symlinks-main',
      '--preserve-symlinks',
      renderPagesScriptPath(host),
    ],
    env: { ELECTRON_RUN_AS_NODE: '1' },
  }
  return { spec, json: JSON.stringify(spec) }
}

/**
 * The wasm the Node script loads: GENOFFICE_RHWP_WASM if set (as file reading
 * honours it), else beside the script (a dev build), else Resources/wasm
 * (the script sits in Resources/render-pages when packaged).
 */
export function renderScriptWasmPath(
  scriptDir: string,
  env: NodeJS.ProcessEnv,
  exists: (path: string) => boolean = existsSync,
): string {
  const fromEnv = env.GENOFFICE_RHWP_WASM
  if (fromEnv) return fromEnv
  const beside = join(scriptDir, RENDER_WASM_FILE)
  if (exists(beside)) return beside
  return join(dirname(scriptDir), 'wasm', RENDER_WASM_FILE)
}

/**
 * The whole Node-script run: operands in, one stdout line or one stderr line
 * out, and the exit code to end with.
 */
export async function runRenderPagesScript(
  operands: readonly string[],
  open: OpenForRender,
  write: { stdout(line: string): void; stderr(line: string): void },
  fs: RenderPagesFs = realFs,
): Promise<number> {
  const parsed = parseRenderPagesOperands(operands)
  if (parsed.kind === 'error') {
    write.stderr(renderPagesStderrLine(parsed.message))
    return HEADLESS_EXIT.badArgs
  }
  let outcome: RenderPagesOutcome
  try {
    outcome = await runHeadlessRenderPages(parsed, open, fs)
  } catch (err) {
    outcome = { ok: false, code: HEADLESS_EXIT.conversionFailure, message: engineMessage(err) }
  }
  if (outcome.ok) {
    write.stdout(renderPagesStdoutLine(outcome.pages))
    return 0
  }
  write.stderr(renderPagesStderrLine(outcome.message))
  return outcome.code
}

/** Name prefix of the throwaway Chromium profile each run makes in temp. */
export const RENDER_PROFILE_PREFIX = 'ieumoffice-render-'

/** Profiles younger than this may belong to a run still going and are left alone. */
const STALE_PROFILE_MS = 10 * 60_000

/**
 * Chromium writes its profile again while the process shuts down, after any
 * app code could delete it, so a run cannot remove its own. Each run removes
 * the ones earlier runs left in `tempDir` instead; at most a few recent ones
 * stay. Returns the folders removed.
 */
export function sweepStaleRenderProfiles(
  tempDir: string,
  keep: string | null,
  now: number = Date.now(),
): string[] {
  const removed: string[] = []
  let names: string[]
  try {
    names = readdirSync(tempDir)
  } catch {
    return removed
  }
  for (const name of names) {
    if (!name.startsWith(RENDER_PROFILE_PREFIX)) continue
    const path = join(tempDir, name)
    if (keep && resolve(path) === resolve(keep)) continue
    try {
      const info = statSync(path)
      if (!info.isDirectory() || now - info.mtimeMs < STALE_PROFILE_MS) continue
      rmSync(path, { recursive: true, force: true })
      removed.push(path)
    } catch {
      // held by a live process or already gone: the next run tries again
    }
  }
  return removed
}
