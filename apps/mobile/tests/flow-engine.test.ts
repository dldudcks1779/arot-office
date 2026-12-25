import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import ts from 'typescript'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  ENGINE_DIR,
  assertStudioEngine,
  flowHostFiles,
  flowHostPlugin,
  flowHostResponse,
  studioWasmFile,
  writeFlowHost,
} from '../config/flowEngine'

const EDITORS = resolve(__dirname, '../src/renderer/editors')
const ENGINE_TYPES: Record<string, readonly string[]> = {
  'hwpFlow.ts': ['FlowSourceDocument'],
  'flowEditing.ts': ['FlowEditDocument'],
  'pageNumbers.ts': ['PageNumberDocument'],
  'rhwpEngine.ts': ['FlowEngineDocument'],
  'hwpKind.tsx': ['WholeDocument'],
}

/** Every engine method (required or optional) the mobile code declares and calls through. */
function methodsMobileUses(): string[] {
  const names = new Set<string>()
  for (const [file, types] of Object.entries(ENGINE_TYPES)) {
    const source = ts.createSourceFile(
      file,
      readFileSync(join(EDITORS, file), 'utf8'),
      ts.ScriptTarget.ES2022,
      true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    )
    const found = new Set<string>()
    const collect = (node: ts.Node) => {
      if (ts.isMethodSignature(node)) names.add(node.name.getText(source))
      ts.forEachChild(node, collect)
    }
    for (const statement of source.statements) {
      const declares = ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
      if (!declares || !types.includes(statement.name.text)) continue
      found.add(statement.name.text)
      collect(statement)
    }
    expect([...found], file).toEqual([...types])
  }
  return [...names]
}

/** Methods of the glue's `HwpDocument` class. */
function glueMethods(glue: string): Set<string> {
  const body = /^export class HwpDocument \{([\s\S]*?)^\}/m.exec(glue)?.[1] ?? ''
  return new Set([...body.matchAll(/^ {4}(?:static )?(\w+)\(/gm)].map((m) => m[1]))
}

/** The glue file the given flow host page imports, as the app ships it. */
function servedGlue(files: Record<string, string | Buffer>): Buffer {
  const name = /from '\.\/([\w.-]+)'/.exec(String(files['flow-host.html']))?.[1] ?? ''
  return Buffer.from(files[name] ?? '')
}

const engineFile = (name: string) => readFileSync(join(ENGINE_DIR, name))

describe('flow view engine', () => {
  let wasm: WebAssembly.Module
  beforeAll(async () => {
    wasm = await WebAssembly.compile(engineFile('rhwp_bg.wasm'))
  })

  it('takes the glue and the WASM from the engine folder the renderer imports', () => {
    expect(ENGINE_DIR).toBe(dirname(createRequire(import.meta.url).resolve('@rhwp/core')))
    expect(ENGINE_DIR.replace(/\\/g, '/')).toMatch(/\/vendor\/rhwp-core$/)
    expect(servedGlue(flowHostFiles()).equals(engineFile('rhwp.js'))).toBe(true)
  })

  it('serves the same pair in development', () => {
    const page = String(flowHostResponse('/studio/flow-host.html')?.body)
    const name = /from '\.\/([\w.-]+)'/.exec(page)?.[1]
    const glue = flowHostResponse(`/studio/${name}`)
    expect(glue?.type).toMatch(/^text\/javascript/)
    expect(Buffer.from(glue?.body ?? '').equals(engineFile('rhwp.js'))).toBe(true)
    const served = flowHostResponse('/studio/assets/rhwp_bg-F0TthfyV.wasm')
    expect(served?.type).toBe('application/wasm')
    expect(Buffer.from(served?.body ?? '').equals(engineFile('rhwp_bg.wasm'))).toBe(true)
    expect(flowHostResponse('/studio/index.html')).toBeNull()
    expect(flowHostResponse('/src/main.tsx')).toBeNull()
  })

  it('has every engine method the mobile code calls', () => {
    const used = methodsMobileUses()
    expect(used).toContain('setPageNumberPos')
    // optional in the interface: a missing one fails silently (no paragraph numbers)
    expect(used).toContain('getParagraphHeadText')
    const has = glueMethods(servedGlue(flowHostFiles()).toString('utf8'))
    expect(used.filter((name) => !has.has(name))).toEqual([])
  })

  it('fits the WASM: no import the glue lacks, no export the glue expects in vain', () => {
    const glue = servedGlue(flowHostFiles()).toString('utf8')
    const given = new Set([...glue.matchAll(/^ {8}(\w+): function\(/gm)].map((m) => m[1]))
    const imports = WebAssembly.Module.imports(wasm)
    expect(imports.length).toBeGreaterThan(0)
    expect(imports.filter((i) => !given.has(i.name)).map((i) => i.name)).toEqual([])
    const exported = new Set(WebAssembly.Module.exports(wasm).map((e) => e.name))
    const called = new Set([...glue.matchAll(/\bwasm\.(\w+)/g)].map((m) => m[1]))
    expect([...called].filter((name) => !exported.has(name))).toEqual([])
  })
})

describe('flow host in the bundle', () => {
  const folders: string[] = []
  const folder = () => {
    const dir = mkdtempSync(join(tmpdir(), 'ieum-flow-host-'))
    folders.push(dir)
    return dir
  }
  afterEach(() => {
    for (const dir of folders.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  /** A studio bundle with the given engine WASM. */
  const studio = (bytes: Uint8Array) => {
    const dir = folder()
    mkdirSync(join(dir, 'assets'))
    writeFileSync(join(dir, 'assets', 'rhwp_bg-AbCdEfGh.wasm'), bytes)
    return dir
  }

  it('is written beside the studio without touching the studio files', () => {
    const dest = folder()
    writeFileSync(join(dest, 'rhwp.js'), 'upstream glue')
    writeFlowHost(dest)
    expect(readFileSync(join(dest, 'rhwp.js'), 'utf8')).toBe('upstream glue')
    expect(readFileSync(join(dest, 'rhwp-core.js')).equals(engineFile('rhwp.js'))).toBe(true)
    expect(readFileSync(join(dest, 'flow-host.html'), 'utf8')).toContain("'./rhwp-core.js'")
  })

  it('stops a build whose studio bundle carries another engine', () => {
    const current = studio(engineFile('rhwp_bg.wasm'))
    expect(studioWasmFile(current)).toBe('rhwp_bg-AbCdEfGh.wasm')
    expect(() => assertStudioEngine(current)).not.toThrow()
    const stale = studio(Buffer.from([0, 0x61, 0x73, 0x6d]))
    expect(() => assertStudioEngine(stale)).toThrow('npm run studio')
    expect(() => assertStudioEngine(folder())).toThrow('npm run studio')

    const start = (command: string) => {
      const plugin = flowHostPlugin(stale, folder()) as unknown as {
        configResolved(config: { command: string }): void
        buildStart(): void
      }
      plugin.configResolved({ command })
      return () => plugin.buildStart()
    }
    expect(start('build')).toThrow('npm run studio')
    // the dev server answers with the engine's own WASM instead
    expect(start('serve')).not.toThrow()
  })
})
