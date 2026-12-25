/**
 * --headless-render-pages: argument parsing, page file naming, the one stdout
 * line, failure codes, and the command prefix external tools put in
 * GOSU_RENDER_CMD. One round trip runs the real rhwp engine.
 */
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  utimesSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'
import { HEADLESS_EXIT } from '@genoffice/electron-utils'
import {
  HEADLESS_RENDER_PAGES_FLAG,
  headlessRenderPagesCommand,
  nodeRenderPagesCommand,
  parseHeadlessRenderPagesArgv,
  parseRenderPagesOperands,
  renderPagesScriptPath,
  renderScriptWasmPath,
  runRenderPagesScript,
  renderPagesStderrLine,
  renderPagesStdoutLine,
  renderedPageName,
  rhwpOpenForRender,
  runHeadlessRenderPages,
  sweepStaleRenderProfiles,
  type RenderPagesFs,
  type RenderablePages,
} from '../src/main/headless-render-pages'

describe('parseHeadlessRenderPagesArgv', () => {
  it('ignores argv without the flag', () => {
    expect(parseHeadlessRenderPagesArgv(['app.exe', '--headless-export', 'a.hwpx'])).toEqual({
      kind: 'none',
    })
  })

  it('takes the two paths after the flag, packaged and dev', () => {
    expect(
      parseHeadlessRenderPagesArgv([
        'IeumOffice.exe',
        HEADLESS_RENDER_PAGES_FLAG,
        'C:/My Docs/a.hwpx',
        'C:/out dir',
      ]),
    ).toEqual({ kind: 'run', input: 'C:/My Docs/a.hwpx', outDir: 'C:/out dir' })
    expect(
      parseHeadlessRenderPagesArgv([
        'electron.exe',
        'E:/repo/apps/shell',
        HEADLESS_RENDER_PAGES_FLAG,
        'a.hwpx',
        'out',
      ]),
    ).toEqual({ kind: 'run', input: 'a.hwpx', outDir: 'out' })
  })

  it('rejects a missing, extra or switch-like argument', () => {
    for (const rest of [
      [],
      ['a.hwpx'],
      ['a.hwpx', 'out', 'more'],
      ['a.hwpx', '--json'],
      ['', 'out'],
    ]) {
      const parsed = parseHeadlessRenderPagesArgv(['app', HEADLESS_RENDER_PAGES_FLAG, ...rest])
      expect(parsed.kind).toBe('error')
    }
  })
})

describe('output naming and lines', () => {
  it('names pages zero-based with two digits', () => {
    expect([0, 1, 9, 10, 99, 100].map(renderedPageName)).toEqual([
      'r00.svg',
      'r01.svg',
      'r09.svg',
      'r10.svg',
      'r99.svg',
      'r100.svg',
    ])
  })

  it('prints exactly `pages N` on success and one folded stderr line on failure', () => {
    expect(renderPagesStdoutLine(12)).toBe('pages 12\n')
    expect(renderPagesStderrLine('bad\n  thing')).toBe(`${HEADLESS_RENDER_PAGES_FLAG}: bad thing\n`)
  })
})

/** An in-memory disk: `files` maps resolved paths to contents, `dirs` lists folders. */
function memoryFs(files: Record<string, string>, dirs: string[] = []) {
  const store = new Map(Object.entries(files).map(([k, v]) => [resolve(k), v]))
  const folders = new Set(dirs.map((d) => resolve(d)))
  const fs: RenderPagesFs = {
    exists: (p) => store.has(p) || folders.has(p),
    isFile: (p) => store.has(p),
    isDirectory: (p) => folders.has(p),
    read: (p) => new TextEncoder().encode(store.get(p) ?? ''),
    mkdirp: (p) => void folders.add(p),
    list: (d) =>
      [...store.keys()].filter((k) => resolve(k, '..') === d).map((k) => k.slice(d.length + 1)),
    remove: (p) => void store.delete(p),
    write: (p, text) => void store.set(p, text),
  }
  return { fs, store }
}

const fakeDoc = (pages: number, failAt = -1): RenderablePages => ({
  pageCount: () => pages,
  renderPageSvg: (i) => {
    if (i === failAt) throw '렌더 오류'
    return `<svg data-page="${i}"/>`
  },
})

describe('runHeadlessRenderPages', () => {
  it('writes r00.svg… for every page and reports the count', async () => {
    const { fs, store } = memoryFs({ 'in/a.hwpx': 'x' }, ['in'])
    const outcome = await runHeadlessRenderPages(
      { input: 'in/a.hwpx', outDir: 'out' },
      async () => fakeDoc(3),
      fs,
    )
    expect(outcome).toMatchObject({ ok: true, pages: 3 })
    expect(store.get(resolve('out/r00.svg'))).toBe('<svg data-page="0"/>')
    expect(store.get(resolve('out/r02.svg'))).toBe('<svg data-page="2"/>')
    expect(store.has(resolve('out/r03.svg'))).toBe(false)
  })

  it('removes stale page files from an earlier, longer run but nothing else', async () => {
    const { fs, store } = memoryFs(
      {
        'a.hwpx': 'x',
        'out/r00.svg': 'old',
        'out/r05.svg': 'old',
        'out/r05.png': 'keep',
        'out/notes.txt': 'keep',
      },
      ['out'],
    )
    await runHeadlessRenderPages({ input: 'a.hwpx', outDir: 'out' }, async () => fakeDoc(1), fs)
    expect(store.has(resolve('out/r05.svg'))).toBe(false)
    expect(store.get(resolve('out/r00.svg'))).toBe('<svg data-page="0"/>')
    expect(store.get(resolve('out/r05.png'))).toBe('keep')
    expect(store.get(resolve('out/notes.txt'))).toBe('keep')
  })

  it('fails with the input code for a missing input or a folder given as input', async () => {
    const { fs } = memoryFs({}, ['somedir'])
    const missing = await runHeadlessRenderPages(
      { input: 'nope.hwpx', outDir: 'o' },
      async () => fakeDoc(1),
      fs,
    )
    expect(missing).toMatchObject({ ok: false, code: HEADLESS_EXIT.inputError })
    const folder = await runHeadlessRenderPages(
      { input: 'somedir', outDir: 'o' },
      async () => fakeDoc(1),
      fs,
    )
    expect(folder).toMatchObject({ ok: false, code: HEADLESS_EXIT.inputError })
  })

  it('fails with the argument code when the output path is a file', async () => {
    const { fs } = memoryFs({ 'a.hwpx': 'x', out: 'file' })
    const outcome = await runHeadlessRenderPages(
      { input: 'a.hwpx', outDir: 'out' },
      async () => fakeDoc(1),
      fs,
    )
    expect(outcome).toMatchObject({ ok: false, code: HEADLESS_EXIT.badArgs })
  })

  it('fails with the render code when the engine cannot open or draw, writing nothing', async () => {
    const { fs, store } = memoryFs({ 'a.hwpx': 'x' })
    const unopenable = await runHeadlessRenderPages(
      { input: 'a.hwpx', outDir: 'out' },
      async () => {
        throw 'UNSUPPORTED_FILE_FORMAT'
      },
      fs,
    )
    expect(unopenable).toMatchObject({ ok: false, code: HEADLESS_EXIT.conversionFailure })
    const broken = await runHeadlessRenderPages(
      { input: 'a.hwpx', outDir: 'out' },
      async () => fakeDoc(3, 1),
      fs,
    )
    expect(broken).toMatchObject({ ok: false, code: HEADLESS_EXIT.conversionFailure })
    expect([...store.keys()].some((k) => k.endsWith('.svg'))).toBe(false)
    const empty = await runHeadlessRenderPages(
      { input: 'a.hwpx', outDir: 'out' },
      async () => fakeDoc(0),
      fs,
    )
    expect(empty).toMatchObject({ ok: false, code: HEADLESS_EXIT.conversionFailure })
  })
})

describe('headlessRenderPagesCommand', () => {
  it('is the binary and the flag when packaged', () => {
    const cmd = headlessRenderPagesCommand({
      isPackaged: true,
      execPath: 'C:\\Program Files\\IeumOffice\\IeumOffice.exe',
      appPath: 'C:\\Program Files\\IeumOffice\\resources\\app.asar',
    })
    expect(cmd.argv).toEqual([
      'C:\\Program Files\\IeumOffice\\IeumOffice.exe',
      '--headless-render-pages',
    ])
    expect(JSON.parse(cmd.json)).toEqual(cmd.argv)
  })

  it('adds the app folder for an unpacked dev electron', () => {
    const cmd = headlessRenderPagesCommand({
      isPackaged: false,
      execPath: 'E:\\repo\\node_modules\\electron\\dist\\electron.exe',
      appPath: 'E:\\repo\\apps\\shell',
    })
    expect(cmd.argv).toEqual([
      'E:\\repo\\node_modules\\electron\\dist\\electron.exe',
      'E:\\repo\\apps\\shell',
      '--headless-render-pages',
    ])
    expect(JSON.parse(cmd.json)).toEqual(cmd.argv)
  })
})

describe('nodeRenderPagesCommand (GOSU_RENDER_CMD for agent sessions)', () => {
  const NODE_FLAGS = ['--preserve-symlinks-main', '--preserve-symlinks']

  it('runs the packaged binary as Node on Resources/render-pages', () => {
    const host = {
      isPackaged: true,
      execPath: 'C:\\Program Files\\IeumOffice\\IeumOffice.exe',
      appPath: 'C:\\Program Files\\IeumOffice\\resources\\app.asar',
      resourcesPath: 'C:\\Program Files\\IeumOffice\\resources',
    }
    const script = join(host.resourcesPath, 'render-pages', 'render-pages.cjs')
    expect(renderPagesScriptPath(host)).toBe(script)
    const { spec, json } = nodeRenderPagesCommand(host)
    expect(spec).toEqual({
      cmd: [host.execPath, ...NODE_FLAGS, script],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    })
    expect(JSON.parse(json)).toEqual(spec)
    expect(Object.keys(JSON.parse(json))).toEqual(['cmd', 'env'])
  })

  it('uses the build output under the app folder in a dev run', () => {
    const host = {
      isPackaged: false,
      execPath: 'E:\\repo\\node_modules\\electron\\dist\\electron.exe',
      appPath: 'E:\\repo\\apps\\shell',
      resourcesPath: 'E:\\repo\\node_modules\\electron\\dist\\resources',
    }
    const script = join(host.appPath, 'out', 'render-pages', 'render-pages.cjs')
    expect(nodeRenderPagesCommand(host).spec).toEqual({
      cmd: [host.execPath, ...NODE_FLAGS, script],
      env: { ELECTRON_RUN_AS_NODE: '1' },
    })
  })

  it('finds the wasm from the env, beside the script, then in Resources/wasm', () => {
    const packaged = join('/app', 'resources', 'render-pages')
    expect(renderScriptWasmPath(packaged, {}, () => false)).toBe(
      join('/app', 'resources', 'wasm', 'rhwp_bg.wasm'),
    )
    const dev = join('/repo', 'apps', 'shell', 'out', 'render-pages')
    expect(renderScriptWasmPath(dev, {}, (p) => p === join(dev, 'rhwp_bg.wasm'))).toBe(
      join(dev, 'rhwp_bg.wasm'),
    )
    expect(renderScriptWasmPath(dev, { GENOFFICE_RHWP_WASM: '/x/r.wasm' }, () => true)).toBe(
      '/x/r.wasm',
    )
  })
})

describe('runRenderPagesScript (the Node-mode entry)', () => {
  const lines = () => {
    const out: string[] = []
    const err: string[] = []
    return {
      out,
      err,
      write: { stdout: (l: string) => out.push(l), stderr: (l: string) => err.push(l) },
    }
  }

  it('takes exactly two operands, like the app flag', () => {
    expect(parseRenderPagesOperands(['a.hwpx', 'out'])).toEqual({
      kind: 'run',
      input: 'a.hwpx',
      outDir: 'out',
    })
    expect(parseRenderPagesOperands(['a.hwpx']).kind).toBe('error')
    expect(parseRenderPagesOperands(['a.hwpx', '--x']).kind).toBe('error')
  })

  it('prints one stdout line and returns 0 on success', async () => {
    const { fs, store } = memoryFs({ 'in/a.hwpx': 'x', 'out/r07.svg': 'old' }, ['in', 'out'])
    const io = lines()
    const code = await runRenderPagesScript(
      ['in/a.hwpx', 'out'],
      async () => fakeDoc(2),
      io.write,
      fs,
    )
    expect(code).toBe(0)
    expect(io.out).toEqual(['pages 2\n'])
    expect(io.err).toEqual([])
    expect([...store.keys()].filter((k) => k.endsWith('.svg')).sort()).toEqual([
      resolve('out/r00.svg'),
      resolve('out/r01.svg'),
    ])
  })

  it('prints one stderr line and returns the headless codes on failure', async () => {
    const run = async (operands: string[], open = async () => fakeDoc(1)) => {
      const { fs } = memoryFs({ 'in/a.hwpx': 'x' }, ['in'])
      const io = lines()
      const code = await runRenderPagesScript(operands, open, io.write, fs)
      expect(io.out).toEqual([])
      expect(io.err).toHaveLength(1)
      expect(io.err[0]).toMatch(/^--headless-render-pages: .+\n$/)
      return code
    }
    expect(await run(['in/a.hwpx'])).toBe(HEADLESS_EXIT.badArgs)
    expect(await run(['in/missing.hwpx', 'out'])).toBe(HEADLESS_EXIT.inputError)
    expect(
      await run(['in/a.hwpx', 'out'], async () => {
        throw 'broken'
      }),
    ).toBe(HEADLESS_EXIT.conversionFailure)
  })
})

describe('with the real engine', () => {
  const dir = mkdtempSync(join(tmpdir(), 'render-pages-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('renders a two-page document to r00.svg and r01.svg', async () => {
    const wasm = createRequire(import.meta.url).resolve('@rhwp/core/rhwp_bg.wasm')
    await init({ module_or_path: readFileSync(wasm) })
    const doc = HwpDocument.createEmpty()
    doc.createBlankDocument()
    doc.insertText(0, 0, 0, '첫 쪽')
    doc.splitParagraph(0, 0, doc.getParagraphLength(0, 0))
    doc.insertText(0, 1, 0, '둘째 쪽')
    doc.insertPageBreak(0, 1, 0)
    const input = join(dir, 'two pages.hwpx')
    writeFileSync(input, doc.exportHwpx())
    const expected = new HwpDocument(new Uint8Array(readFileSync(input))).pageCount()
    const out = join(dir, 'out dir')
    const outcome = await runHeadlessRenderPages(
      { input, outDir: out },
      rhwpOpenForRender(() => wasm),
    )
    expect(outcome).toMatchObject({ ok: true, pages: expected })
    expect(expected).toBeGreaterThanOrEqual(2)
    expect(readdirSync(out).sort()).toEqual(
      Array.from({ length: expected }, (_, i) => renderedPageName(i)),
    )
    expect(readFileSync(join(out, 'r00.svg'), 'utf-8')).toContain('<svg')
    expect(existsSync(join(out, `r${String(expected).padStart(2, '0')}.svg`))).toBe(false)
  })
})

describe('sweepStaleRenderProfiles', () => {
  it('removes old render profiles only, never the current one or other folders', () => {
    const temp = mkdtempSync(join(tmpdir(), 'render-sweep-'))
    try {
      const old = join(temp, 'ieumoffice-render-old')
      const fresh = join(temp, 'ieumoffice-render-fresh')
      const mine = join(temp, 'ieumoffice-render-mine')
      const other = join(temp, 'something-else')
      for (const dir of [old, fresh, mine, other]) mkdirSync(dir)
      const hourAgo = new Date(Date.now() - 60 * 60_000)
      for (const dir of [old, mine, other]) utimesSync(dir, hourAgo, hourAgo)
      expect(sweepStaleRenderProfiles(temp, mine)).toEqual([old])
      expect([fresh, mine, other].every((dir) => existsSync(dir))).toBe(true)
      expect(existsSync(old)).toBe(false)
    } finally {
      rmSync(temp, { recursive: true, force: true })
    }
  })
})
