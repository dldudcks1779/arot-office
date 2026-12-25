/**
 * Node entry of `@genoffice/ink-engine`, for tests and scripts: loads the committed WASM
 * synchronously. Apps load it with `initInkEngine()` from the main entry instead.
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initInkEngineSync, isInkEngineReady } from './index'

export * from './index'

const WASM_IN_PACKAGE = join('packages', 'ink-engine', 'pkg', 'ink_engine_bg.wasm')

/** Where the committed `ink_engine_bg.wasm` is. */
export function inkEngineWasmPath(): string {
  if (import.meta.url.startsWith('file:')) {
    const beside = join(dirname(fileURLToPath(import.meta.url)), '..', 'pkg', 'ink_engine_bg.wasm')
    if (existsSync(beside)) return beside
  }
  let dir = process.cwd()
  for (let i = 0; i < 8; i++) {
    const candidate = join(dir, WASM_IN_PACKAGE)
    if (existsSync(candidate)) return candidate
    const parent = dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error('ink_engine_bg.wasm not found')
}

/** Loads the engine once; later calls and `initInkEngine()` do nothing. */
export function ensureInkEngineSync(): void {
  if (isInkEngineReady()) return
  initInkEngineSync(readFileSync(inkEngineWasmPath()))
}
