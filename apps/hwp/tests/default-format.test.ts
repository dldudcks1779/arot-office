// Modified for arot-office from IeumOffice / GenOffice (Apache-2.0).
// @vitest-environment node
/**
 * Arot Office imports HWP, always writes HWPX and preserves previous conversions.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import init, { HwpDocument } from '@rhwp/core'
import { checkedHwpx } from '../studio-plugin/save-readback.mjs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Handler = (event: unknown, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
const showSaveDialog = vi.fn(
  async (..._args: unknown[]): Promise<{ canceled: boolean; filePath?: string }> => ({
    canceled: true,
  }),
)

interface FakeContents {
  id: number
  destroyed: boolean
  isDestroyed(): boolean
  setWindowOpenHandler(handler: unknown): void
  loadURL(url: string): Promise<void>
  send(channel: string, ...args: unknown[]): void
  on(event: string, listener: (...args: unknown[]) => void): void
  once(event: string, listener: (...args: unknown[]) => void): void
}

let nextId = 1
function fakeContents(): FakeContents {
  const contents: FakeContents = {
    id: nextId++,
    destroyed: false,
    isDestroyed: () => contents.destroyed,
    setWindowOpenHandler: () => {},
    loadURL: async () => {},
    send: () => {},
    on: () => {},
    once: () => {},
  }
  return contents
}

const userData = { dir: '' }

vi.mock('electron', () => ({
  app: {
    on: vi.fn(),
    whenReady: () => new Promise(() => {}),
    getPath: (name: string) =>
      name === 'userData' ? userData.dir : join(tmpdir(), `hwp-test-${name}`),
    getLocale: () => 'en-US',
  },
  dialog: {
    showMessageBox: vi.fn(async () => ({ response: 1 })),
    showSaveDialog: (...args: unknown[]) => showSaveDialog(...args),
  },
  shell: { openExternal: vi.fn(async () => {}), showItemInFolder: vi.fn() },
  protocol: { handle: vi.fn(), registerSchemesAsPrivileged: vi.fn() },
  net: {},
  ipcRenderer: {},
  webUtils: {},
  BrowserWindow: { fromWebContents: () => null, getFocusedWindow: () => null },
  WebContentsView: class {
    webContents = fakeContents()
  },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    on: (channel: string, fn: Handler) => handlers.set(channel, fn),
    removeHandler: vi.fn(),
  },
}))

vi.mock('@genoffice/file-parse', () => ({
  hwpToText: vi.fn(async () => ''),
  parseFileToText: vi.fn(async () => ({ kind: 'text', text: '' })),
  ATTACHABLE_EXTS: new Set<string>(),
  ATTACHABLE_IMAGE_EXTS: new Set<string>(),
  ATTACHABLE_MAX_BYTES: 25 * 1024 * 1024,
  attachableMaxBytes: () => 25 * 1024 * 1024,
  ATTACHABLE_IMAGE_MAX_BYTES: 5 * 1024 * 1024,
}))

import { createHwpView, hwpRecoveryIdentity } from '../src/main/hwp-main'
import {
  HWP_DEFAULT_FORMAT_KEY,
  normalizeHwpDefaultFormat,
  readHwpDefaultFormat,
} from '../src/main/default-format'
import { HWP_CHANNELS } from '../src/shared/ipc'
import type { BeginSaveResult, CommitSaveResult } from '../src/shared/ipc'

const call = <T>(channel: string, contents: FakeContents, ...args: unknown[]): T =>
  handlers.get(channel)!({ sender: contents }, ...args) as T

/** HWPX bytes enough for the container check (ZIP magic). */
const HWPX = Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0x21, 0x22, 0x23])

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'genoffice-hwp-default-format-'))
  userData.dir = join(dir, 'userData')
  mkdirSync(userData.dir, { recursive: true })
  showSaveDialog.mockClear()
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function storeFormat(value: unknown): void {
  writeFileSync(
    join(userData.dir, 'app-settings.json'),
    JSON.stringify({ [HWP_DEFAULT_FORMAT_KEY]: value }),
  )
}

async function beginNewDocumentSave(): Promise<{
  begin: BeginSaveResult
  options: { defaultPath: string; filters: Array<{ extensions: string[] }> }
}> {
  const contents = createHwpView().webContents as unknown as FakeContents
  const begin = await call<Promise<BeginSaveResult>>(HWP_CHANNELS.beginSave, contents, 'save')
  const options = showSaveDialog.mock.calls.at(-1)!.at(-1) as {
    defaultPath: string
    filters: Array<{ extensions: string[] }>
  }
  return { begin, options }
}

describe('the format setting', () => {
  it('normalizes all previous preferences to HWPX', () => {
    expect(normalizeHwpDefaultFormat('hwpx')).toBe('hwpx')
    expect(normalizeHwpDefaultFormat('hwp')).toBe('hwpx')
    expect(normalizeHwpDefaultFormat('odt')).toBe('hwpx')
    expect(normalizeHwpDefaultFormat(undefined)).toBe('hwpx')
  })

  it('reads the choice from app-settings.json and survives a missing or broken file', () => {
    const app = { getPath: (): string => userData.dir }
    expect(readHwpDefaultFormat(app)).toBe('hwpx')
    storeFormat('hwpx')
    expect(readHwpDefaultFormat(app)).toBe('hwpx')
    writeFileSync(join(userData.dir, 'app-settings.json'), '{not json')
    expect(readHwpDefaultFormat(app)).toBe('hwpx')
  })
})

describe('the first save of a new document', () => {
  it('offers only HWPX by default', async () => {
    const target = join(dir, 'notes')
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target })
    const { begin, options } = await beginNewDocumentSave()
    expect(options.filters.map((f) => f.extensions)).toEqual([['hwpx']])
    expect(options.defaultPath.endsWith('.hwpx')).toBe(true)
    expect(begin).toEqual({ ok: true, path: `${target}.hwpx`, format: 'hwpx' })
  })

  it('offers HWPX first when the setting says so', async () => {
    storeFormat('hwpx')
    const target = join(dir, 'notes')
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target })
    const { begin, options } = await beginNewDocumentSave()
    expect(options.filters[0]!.extensions).toEqual(['hwpx'])
    expect(options.defaultPath.endsWith('.hwpx')).toBe(true)
    expect(begin).toEqual({ ok: true, path: `${target}.hwpx`, format: 'hwpx' })
  })

  it('converts an HWP file on automatic save without overwriting either original', async () => {
    storeFormat('hwpx')
    const file = join(dir, 'doc.hwp')
    const original = readFileSync(join(__dirname, '../src/renderer/assets/blank.hwp'))
    writeFileSync(file, original)
    const previous = join(dir, 'doc.hwpx')
    const destination = join(dir, 'doc (1).hwpx')
    writeFileSync(previous, 'existing')
    const require = createRequire(import.meta.url)
    await init({ module_or_path: readFileSync(join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')) })
    const doc = new HwpDocument(original)
    doc.insertText(0, 0, 0, '한글 저장 테스트')
    const result = checkedHwpx(doc)
    doc.free()
    expect(result.contentLoss).toBe(false)
    const contents = createHwpView(file).webContents as unknown as FakeContents
    await call<Promise<Uint8Array>>(HWP_CHANNELS.readFile, contents, file)
    const begin = await call<Promise<BeginSaveResult>>(HWP_CHANNELS.beginSave, contents, 'save')
    expect(begin).toEqual({ ok: true, path: destination, format: 'hwpx' })
    const saved = await call<Promise<CommitSaveResult>>(HWP_CHANNELS.commitSave, contents, result.bytes, [], { auto: true })
    expect(saved).toEqual({ ok: true, path: destination })
    expect(readFileSync(file)).toEqual(original)
    expect(readFileSync(previous, 'utf8')).toBe('existing')
    const reopened = new HwpDocument(readFileSync(destination))
    expect(reopened.getTextFileUnicode()).toContain('한글 저장 테스트')
    reopened.free()
    expect(await call(HWP_CHANNELS.beginSave, contents, 'save')).toEqual(begin)
    expect(showSaveDialog).not.toHaveBeenCalled()
  })

  it('saves HWP templates as HWPX', async () => {
    storeFormat('hwpx')
    const copyPath = join(dir, 'template.hwp')
    writeFileSync(copyPath, HWPX)
    const contents = createHwpView(copyPath, { untitledCopy: true })
      .webContents as unknown as FakeContents
    await call<Promise<Uint8Array>>(HWP_CHANNELS.readFile, contents, copyPath)
    const begin = await call<Promise<BeginSaveResult>>(HWP_CHANNELS.beginSave, contents, 'save')
    expect(begin).toEqual({ ok: true, canceled: true })
    const options = showSaveDialog.mock.calls.at(-1)!.at(-1) as {
      defaultPath: string
      filters: Array<{ extensions: string[] }>
    }
    expect(options.filters[0]!.extensions).toEqual(['hwpx'])
    expect(options.defaultPath.endsWith('.hwpx')).toBe(true)
  })

  it('keeps a new document’s recovery copy in the configured format', () => {
    storeFormat('hwpx')
    const contents = createHwpView().webContents as unknown as FakeContents
    expect(hwpRecoveryIdentity(contents as never)).toMatchObject({ ext: '.hwpx' })
  })
})

describe('original protection', () => {
  it('keeps previous backups and writes only the first backup per tab', async () => {
    const file = join(dir, 'report.hwpx')
    writeFileSync(file, HWPX)
    writeFileSync(file + '.bak', 'previous backup')
    const contents = createHwpView(file).webContents as unknown as FakeContents
    await call(HWP_CHANNELS.readFile, contents, file)
    for (let i = 0; i < 2; i++) {
      await call(HWP_CHANNELS.beginSave, contents, 'save')
      expect(await call(HWP_CHANNELS.commitSave, contents, HWPX)).toMatchObject({ ok: true })
    }
    expect(readFileSync(file + '.bak', 'utf8')).toBe('previous backup')
    expect(readFileSync(file + '.1.bak')).toEqual(Buffer.from(HWPX))
    expect(existsSync(file + '.2.bak')).toBe(false)
  })

  it('stops on detected loss and only exports to a fresh file on explicit consent', async () => {
    const file = join(dir, 'original.hwpx')
    writeFileSync(file, HWPX)
    const contents = createHwpView(file).webContents as unknown as FakeContents
    await call(HWP_CHANNELS.readFile, contents, file)
    const changed = Uint8Array.from([...HWPX, 1])
    await call(HWP_CHANNELS.beginSave, contents, 'save')
    expect(await call(HWP_CHANNELS.commitSave, contents, changed, [], { contentLoss: true, auto: true }))
      .toMatchObject({ ok: false, reason: 'loss' })
    expect(existsSync(file + '.bak')).toBe(false)
    showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: file })
    await call(HWP_CHANNELS.beginSave, contents, 'saveAsHwpx')
    const copy = join(dir, 'original (1).hwpx')
    expect(await call(HWP_CHANNELS.commitSave, contents, changed, [], { contentLoss: true }))
      .toMatchObject({ ok: true, path: copy, copyOnly: true })
    expect(readFileSync(file)).toEqual(Buffer.from(HWPX))
    expect(readFileSync(copy)).toEqual(Buffer.from(changed))
    expect(await call(HWP_CHANNELS.beginSave, contents, 'save')).toMatchObject({ path: file })
  })
})
