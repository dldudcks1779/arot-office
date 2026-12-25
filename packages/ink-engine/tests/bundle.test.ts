// The mobile app and the desktop PDF editor bundle this package with Vite and call
// `initInkEngine()` without an argument. That only works if Vite emits the WASM file and
// points the glue code at it, so build a tiny app the same way and look at the output.
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import { afterAll, describe, expect, it } from 'vitest'

const PKG_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const work = mkdtempSync(join(tmpdir(), 'ink-engine-bundle-'))

afterAll(() => {
  rmSync(work, { recursive: true, force: true })
})

function filesUnder(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
}

describe('ink-engine under Vite', () => {
  it('emits the WASM file and loads it by URL', { timeout: 60_000 }, async () => {
    const entry = join(work, 'main.js')
    const index = join(PKG_ROOT, 'src', 'index.ts').replace(/\\/g, '/')
    writeFileSync(
      entry,
      `import { initInkEngine, recognizeShape } from '${index}'\n` +
        `initInkEngine().then(() => console.log(recognizeShape([0, 0, 1, 1])))\n`,
    )
    const outDir = join(work, 'dist')
    await build({
      configFile: false,
      logLevel: 'silent',
      root: work,
      base: './',
      build: { outDir, target: 'es2022', rollupOptions: { input: entry } },
    })

    const files = filesUnder(outDir)
    const wasm = files.filter((file) => file.endsWith('.wasm'))
    expect(wasm).toHaveLength(1)
    const sha = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')
    expect(sha(wasm[0])).toBe(sha(join(PKG_ROOT, 'pkg', 'ink_engine_bg.wasm')))
    const wasmName = wasm[0].split(/[\\/]/).pop() as string
    const js = files
      .filter((file) => file.endsWith('.js'))
      .map((file) => readFileSync(file, 'utf8'))
    expect(js.some((code) => code.includes(wasmName))).toBe(true)
  })
})
