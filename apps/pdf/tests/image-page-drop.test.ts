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

vi.mock('electron', () => ({
  app: { on: vi.fn(), whenReady: vi.fn(() => new Promise(() => {})) },
  dialog: {},
  shell: {},
  BrowserWindow: class {},
  WebContentsView: class {
    webContents = {
      id: (lastWcId = nextWcId++),
      once: vi.fn(),
      on: vi.fn(),
      setWindowOpenHandler: vi.fn(),
      loadURL: vi.fn(),
    }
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

import { createPdfView } from '../src/main/pdf-main'
import { PDF_CHANNELS } from '../src/shared/ipc'
import type { InsertImagePagesResult } from '../src/shared/ipc'
import { dropSlotAt, isPictureFile } from '../src/renderer/image-drop'

let dir: string | null = null

afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = null
})

async function openPdf(name: string, widths: number[]): Promise<{ path: string; wcId: number }> {
  dir ??= mkdtempSync(join(tmpdir(), 'pdf-image-pages-'))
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

const insert = (wcId: number, request: Record<string, unknown>) =>
  Promise.resolve(
    handlers.get(PDF_CHANNELS.insertImagePages)!({ sender: { id: wcId } }, request),
  ) as Promise<InsertImagePagesResult>

describe('pictures dropped as pages', () => {
  it('inserts one page per picture after the given page, sized like that page', async () => {
    const a = await openPdf('a.pdf', [600, 610, 620])
    const result = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      images: [png(30, 40), png(20, 50)],
      paper: { w: 600, h: 800 },
    })
    expect(result).toEqual({ ok: true, insertedCount: 2 })
    expect(await pageSizes(a.path)).toEqual([
      [600, 800],
      [600, 800],
      [600, 800],
      [610, 800],
      [620, 800],
    ])
  })

  it('turns the page landscape for a wide picture and inserts at the front', async () => {
    const a = await openPdf('a.pdf', [600])
    expect(
      await insert(a.wcId, {
        path: a.path,
        afterPageIndex: -1,
        images: [png(80, 20)],
        paper: { w: 600, h: 800 },
      }),
    ).toEqual({ ok: true, insertedCount: 1 })
    expect(await pageSizes(a.path)).toEqual([
      [800, 600],
      [600, 800],
    ])
  })

  it('refuses bytes that are not JPEG or PNG and a path the view was not given', async () => {
    const a = await openPdf('a.pdf', [600])
    const before = readFileSync(a.path)
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0])
    const bad = await insert(a.wcId, {
      path: a.path,
      afterPageIndex: 0,
      images: [gif],
      paper: { w: 600, h: 800 },
    })
    expect(bad.ok).toBe(false)
    const other = await insert(a.wcId, {
      path: join(dir!, 'elsewhere.pdf'),
      afterPageIndex: 0,
      images: [png(10, 10)],
      paper: { w: 600, h: 800 },
    })
    expect(other.ok).toBe(false)
    expect(readFileSync(a.path)).toEqual(before)
  })
})

describe('drop helpers', () => {
  it('knows pictures by type, or by name when the type is missing', () => {
    expect(isPictureFile({ name: 'a.bin', type: 'image/png' })).toBe(true)
    expect(isPictureFile({ name: 'a.svg', type: 'image/svg+xml' })).toBe(false)
    expect(isPictureFile({ name: 'scan.JPG', type: '' })).toBe(true)
    expect(isPictureFile({ name: 'doc.pdf', type: 'application/pdf' })).toBe(false)
  })

  it('puts a drop before the box whose upper half it is over', () => {
    const boxes = [
      { top: 0, bottom: 100 },
      { top: 110, bottom: 210 },
    ]
    expect(dropSlotAt(boxes, 10)).toBe(0)
    expect(dropSlotAt(boxes, 60)).toBe(1)
    expect(dropSlotAt(boxes, 150)).toBe(1)
    expect(dropSlotAt(boxes, 190)).toBe(2)
    expect(dropSlotAt([], 5)).toBe(0)
  })
})
