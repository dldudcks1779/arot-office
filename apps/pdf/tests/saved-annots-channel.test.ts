// @vitest-environment node
/**
 * The saved-annotation read channel (spec S12): the main process reads the
 * editable pen, shape and text-box annotations of the asked pages, only for a
 * file granted to the asking view, and the preload passes the call through.
 */
import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { PDF_CHANNELS } from '../src/shared/ipc'
import type { PdfApi } from '../src/shared/ipc'

type Handler = (event: { sender: FakeContents }, ...args: unknown[]) => unknown
const handlers = new Map<string, Handler>()
let lastContents: FakeContents
let nextId = 900
class FakeContents extends EventEmitter {
  id = ++nextId
  setWindowOpenHandler = vi.fn()
  loadURL = vi.fn()
  loadFile = vi.fn()
  isDestroyed = () => false
  send = vi.fn()
}
const invoke = vi.fn()
const exposed = new Map<string, unknown>()
vi.mock('electron', () => ({
  app: { on: vi.fn(), whenReady: () => new Promise(() => {}), getPath: () => '/fake' },
  dialog: {},
  shell: {},
  BrowserWindow: { fromWebContents: () => null },
  WebContentsView: class {
    webContents = (lastContents = new FakeContents())
  },
  ipcMain: {
    handle: (channel: string, fn: Handler) => handlers.set(channel, fn),
    on: (channel: string, fn: Handler) => handlers.set(channel, fn),
    removeHandler: vi.fn(),
  },
  contextBridge: { exposeInMainWorld: (name: string, api: unknown) => exposed.set(name, api) },
  ipcRenderer: {
    invoke: (...args: unknown[]) => invoke(...args),
    send: vi.fn(),
    on: vi.fn(),
    removeListener: vi.fn(),
  },
}))
vi.mock('@genoffice/electron-utils/drop-open', () => ({ installDropOpenBridge: vi.fn() }))

import { applySaveRequest } from '../src/main/save-pdf'
import { createPdfView } from '../src/main/pdf-main'
import type { SavedPageAnnots } from '../src/shared/saved-annots'

/** a two-page file with a pen stroke on page 2 */
async function fileWithInk(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([300, 300])
  doc.addPage([300, 300])
  const blank = await doc.save({ useObjectStreams: false })
  const out = await applySaveRequest(blank, {
    path: '/x.pdf',
    markups: [],
    drawings: [
      { pageIndex: 1, kind: 'ink', color: [1, 0, 0], width: 2, paths: [[10, 10, 90, 90]] },
    ],
    formValues: [],
    stamps: [],
  })
  return out.bytes
}

function writeTemp(bytes: Uint8Array): string {
  const dir = mkdtempSync(join(tmpdir(), 'saved-annots-'))
  const path = join(dir, 'doc.pdf')
  writeFileSync(path, bytes)
  return path
}

describe('pdf:saved-annots handler', () => {
  it('reads the asked pages of the view’s own file', async () => {
    const path = writeTemp(await fileWithInk())
    createPdfView(path)
    const got = (await handlers.get(PDF_CHANNELS.savedAnnots)!(
      { sender: lastContents },
      { path, pages: [1, 0, 7] },
    )) as SavedPageAnnots[]
    expect(got.map((p) => p.pageIndex)).toEqual([1, 0])
    expect(got[0]!.annots).toHaveLength(1)
    expect(got[0]!.annots[0]).toMatchObject({ type: 'ink', pageIndex: 1, ours: false })
    expect(got[1]!.annots).toEqual([])
  })

  it('parses the file once for all pages, and again once it changed', async () => {
    const path = writeTemp(await fileWithInk())
    createPdfView(path)
    const load = vi.spyOn(PDFDocument, 'load')
    const ask = async (pages: number[]) =>
      (await handlers.get(PDF_CHANNELS.savedAnnots)!(
        { sender: lastContents },
        { path, pages },
      )) as SavedPageAnnots[]
    try {
      expect((await ask([0]))[0]!.annots).toHaveLength(0)
      expect((await ask([1]))[0]!.annots).toHaveLength(1)
      expect(load).toHaveBeenCalledTimes(1)
      const blank = await PDFDocument.create()
      blank.addPage([300, 300])
      writeFileSync(path, await blank.save({ useObjectStreams: false }))
      expect((await ask([0, 1])).map((p) => p.pageIndex)).toEqual([0])
      expect(load).toHaveBeenCalledTimes(2)
      lastContents.emit('did-start-loading')
      await ask([0])
      expect(load).toHaveBeenCalledTimes(3)
    } finally {
      load.mockRestore()
    }
  })

  it('refuses a path not granted to the view', async () => {
    const granted = writeTemp(await fileWithInk())
    const other = writeTemp(await fileWithInk())
    createPdfView(granted)
    const call = handlers.get(PDF_CHANNELS.savedAnnots)!
    await expect(call({ sender: lastContents }, { path: other, pages: [0] })).rejects.toThrow(
      /not granted/,
    )
    await expect(call({ sender: lastContents }, { path: 42, pages: [0] })).rejects.toThrow(
      /not granted/,
    )
    await expect(call({ sender: lastContents }, undefined)).rejects.toThrow(/not granted/)
  })

  it('refuses another view’s file', async () => {
    const a = writeTemp(await fileWithInk())
    createPdfView(a)
    createPdfView(null)
    await expect(
      handlers.get(PDF_CHANNELS.savedAnnots)!({ sender: lastContents }, { path: a, pages: [0] }),
    ).rejects.toThrow(/not granted/)
  })

  it('refuses a request without a page list', async () => {
    const path = writeTemp(await fileWithInk())
    createPdfView(path)
    await expect(
      handlers.get(PDF_CHANNELS.savedAnnots)!({ sender: lastContents }, { path, pages: 1 }),
    ).rejects.toThrow(/malformed/)
  })
})

describe('preload: savedAnnots', () => {
  it('passes the call to its channel', async () => {
    await import('../src/preload/index')
    const api = exposed.get('pdfApi') as PdfApi
    invoke.mockResolvedValue([])
    await api.savedAnnots({ path: 'C:\\docs\\a.pdf', pages: [0, 1] })
    expect(invoke).toHaveBeenLastCalledWith(PDF_CHANNELS.savedAnnots, {
      path: 'C:\\docs\\a.pdf',
      pages: [0, 1],
    })
  })
})
