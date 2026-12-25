import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { deflateSync } from 'node:zlib'
import { join } from 'node:path'
import { PDFDocument } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'

type IpcHandler = (event: { sender: { id: number } }, ...args: unknown[]) => unknown
const handlers = new Map<string, IpcHandler>()

let nextWcId = 1
let lastWcId = 0
let lastWebContents: {
  id: number
  once: ReturnType<typeof vi.fn>
  on: ReturnType<typeof vi.fn>
  isDestroyed: ReturnType<typeof vi.fn>
  send: ReturnType<typeof vi.fn>
  setWindowOpenHandler: ReturnType<typeof vi.fn>
  loadURL: ReturnType<typeof vi.fn>
}

vi.mock('electron', () => ({
  app: { on: vi.fn(), whenReady: vi.fn(() => new Promise(() => {})) },
  dialog: {},
  shell: {},
  BrowserWindow: class {},
  WebContentsView: class {
    webContents = (lastWebContents = {
      id: (lastWcId = nextWcId++),
      once: vi.fn(),
      on: vi.fn(),
      isDestroyed: vi.fn(() => false),
      send: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(),
    })
  },
  ipcMain: {
    handle: vi.fn((channel: string, handler: IpcHandler) => {
      handlers.set(channel, handler)
    }),
    on: vi.fn((channel: string, handler: IpcHandler) => {
      handlers.set(channel, handler)
    }),
    removeHandler: vi.fn(),
  },
}))

import { createPdfView, requestPdfSaveAs } from '../src/main/pdf-main'
import { PDF_CHANNELS } from '../src/shared/ipc'
import type { InsertDroppedPagesResult, SavePdfResult } from '../src/shared/ipc'

let dir: string | null = null

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = null
})

async function openPdf(name: string, widths: number[]): Promise<{ path: string; wcId: number }> {
  dir ??= mkdtempSync(join(tmpdir(), 'pdf-dropped-pages-'))
  const path = join(dir, name)
  const doc = await PDFDocument.create()
  for (const width of widths) doc.addPage([width, 800])
  writeFileSync(path, await doc.save({ useObjectStreams: false }))
  createPdfView(path)
  return { path, wcId: lastWcId }
}

async function pageSizes(path: string): Promise<Array<[number, number]>> {
  const doc = await PDFDocument.load(new Uint8Array(readFileSync(path)))
  return doc.getPages().map((page) => [Math.round(page.getWidth()), Math.round(page.getHeight())])
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes: Buffer): number {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
/** A plain gray RGB PNG of the given size */
function png(width: number, height: number): Uint8Array {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)])
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('IDAT', deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]),
  )
}

async function pdfBytes(widths: number[], height = 800): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const width of widths) doc.addPage([width, height])
  return doc.save({ useObjectStreams: false })
}

const insert = (wcId: number, request: Record<string, unknown>) =>
  Promise.resolve(
    handlers.get(PDF_CHANNELS.insertDroppedPages)!({ sender: { id: wcId } }, request),
  ) as Promise<InsertDroppedPagesResult>

describe('PDFs and pictures dropped on the thumbnails', () => {
  it('inserts every page of each PDF and one page per picture, in drop order', async () => {
    const a = await openPdf('a.pdf', [600, 610])
    const result = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      items: [
        { kind: 'pdf', bytes: await pdfBytes([300, 310], 400) },
        { kind: 'image', bytes: png(30, 40) },
        { kind: 'pdf', bytes: await pdfBytes([500], 700) },
      ],
      paper: { w: 600, h: 800 },
    })
    expect(result).toEqual({ ok: true, insertedCount: 4, skippedCount: 0 })
    expect(await pageSizes(a.path)).toEqual([
      [600, 800],
      [300, 400],
      [310, 400],
      [600, 800],
      [500, 700],
      [610, 800],
    ])
  })

  it('inserts at the front for -1', async () => {
    const a = await openPdf('a.pdf', [600])
    expect(
      await insert(a.wcId, {
        path: a.path,
        afterPageIndex: -1,
        items: [{ kind: 'pdf', bytes: await pdfBytes([200], 300) }],
        paper: { w: 600, h: 800 },
      }),
    ).toEqual({ ok: true, insertedCount: 1, skippedCount: 0 })
    expect(await pageSizes(a.path)).toEqual([
      [200, 300],
      [600, 800],
    ])
  })

  it('skips only the items it cannot read and counts them', async () => {
    const a = await openPdf('a.pdf', [600])
    const locked = new Uint8Array(
      Buffer.concat([
        Buffer.from(await pdfBytes([200], 300)),
        Buffer.from('\ntrailer\n<< /Encrypt 9 0 R >>\n'),
      ]),
    )
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0])
    const result = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      items: [
        { kind: 'pdf', bytes: new Uint8Array(Buffer.from('not a pdf at all')) },
        { kind: 'pdf', bytes: locked },
        { kind: 'image', bytes: gif },
        { kind: 'doc', bytes: new Uint8Array(4) },
        { kind: 'pdf', bytes: await pdfBytes([400], 500) },
      ],
      paper: { w: 600, h: 800 },
    })
    expect(result).toEqual({ ok: true, insertedCount: 1, skippedCount: 4 })
    expect(await pageSizes(a.path)).toEqual([
      [600, 800],
      [400, 500],
    ])
  })

  it('writes nothing when no item can be read', async () => {
    const a = await openPdf('a.pdf', [600])
    const before = readFileSync(a.path)
    const result = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      items: [{ kind: 'pdf', bytes: new Uint8Array(Buffer.from('garbage')) }],
      paper: { w: 600, h: 800 },
    })
    expect(result).toEqual({ ok: true, insertedCount: 0, skippedCount: 1 })
    expect(readFileSync(a.path)).toEqual(before)
  })

  it('refuses a path the view was not given and an encrypted target', async () => {
    const a = await openPdf('a.pdf', [600])
    const other = await insert(a.wcId, {
      path: join(dir!, 'elsewhere.pdf'),
      afterPageIndex: 0,
      items: [{ kind: 'pdf', bytes: await pdfBytes([200]) }],
      paper: { w: 600, h: 800 },
    })
    expect(other.ok).toBe(false)
    writeFileSync(
      a.path,
      Buffer.concat([readFileSync(a.path), Buffer.from('\ntrailer\n<< /Encrypt 9 0 R >>\n')]),
    )
    const before = readFileSync(a.path)
    const locked = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      items: [{ kind: 'pdf', bytes: await pdfBytes([200]) }],
      paper: { w: 600, h: 800 },
    })
    expect(locked).toEqual({ ok: false, error: 'pdf: protected', protected: true })
    expect(readFileSync(a.path)).toEqual(before)
  })

  it('persists dropped pages immediately so a clean Save As copy includes them', async () => {
    const a = await openPdf('a.pdf', [600])
    const wc = lastWebContents
    const dropped = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      items: [{ kind: 'pdf', bytes: await pdfBytes([420, 430], 500) }],
      paper: { w: 600, h: 800 },
    })
    expect(dropped).toEqual({ ok: true, insertedCount: 2, skippedCount: 0 })

    // Re-reading from disk shows the merged pages are already saved without clicking Save
    expect(await pageSizes(a.path)).toEqual([
      [600, 800],
      [420, 500],
      [430, 500],
    ])

    // Save As with no pending edits (copyOnly: true) copies the updated file to the new target
    const copyPath = join(dir!, 'copy.pdf')
    const saveAsPromise = requestPdfSaveAs(wc as unknown as Electron.WebContents, copyPath)
    const copyRes = (await handlers.get(PDF_CHANNELS.save)!(
      { sender: { id: a.wcId } },
      {
        path: a.path,
        targetPath: copyPath,
        markups: [],
        drawings: [],
        formValues: [],
        stamps: [],
        copyOnly: true,
      },
    )) as SavePdfResult
    expect(copyRes).toEqual({ ok: true })
    handlers.get(PDF_CHANNELS.saveAsResult)!({ sender: { id: a.wcId } }, true)
    expect(await saveAsPromise).toBe(true)
    expect(await pageSizes(copyPath)).toEqual([
      [600, 800],
      [420, 500],
      [430, 500],
    ])
  })
})
