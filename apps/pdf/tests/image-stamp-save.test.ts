// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync, inflateSync } from 'node:zlib'
import forge from 'node-forge'
import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyImageEdits, listPageImages } from '../src/main/image-edit'
import { decryptDocument, encryptDocument } from '../src/main/pdf-crypt'
import { signPdf } from '../src/main/pdf-sign'
import { applySaveRequest, savePdfToPath } from '../src/main/save-pdf'
import { loadPdfium, withDocument } from '../src/main/text-edit'

/** Decode uncompressed/deflated 8-bit RGB/RGBA PNGs into Electron's premultiplied BGRA format */
function decodeTestPng(buf: Buffer): { width: number; height: number; bgra: Buffer } {
  const width = buf.readUInt32BE(16)
  const height = buf.readUInt32BE(20)
  const colorType = buf[25]! // 6 = RGBA, 2 = RGB
  const idatChunks: Buffer[] = []
  let off = 8
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32BE(off)
    const type = buf.subarray(off + 4, off + 8).toString('ascii')
    if (type === 'IDAT') idatChunks.push(buf.subarray(off + 8, off + 8 + len))
    off += 12 + len
  }
  const raw = inflateSync(Buffer.concat(idatChunks))
  const bpp = colorType === 6 ? 4 : 3
  const stride = 1 + width * bpp
  const bgra = Buffer.alloc(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const si = y * stride + 1 + x * bpp
      const di = (y * width + x) * 4
      const r = raw[si]!
      const g = raw[si + 1]!
      const b = raw[si + 2]!
      const a = colorType === 6 ? raw[si + 3]! : 255
      bgra[di] = Math.round((b * a) / 255)
      bgra[di + 1] = Math.round((g * a) / 255)
      bgra[di + 2] = Math.round((r * a) / 255)
      bgra[di + 3] = a
    }
  }
  return { width, height, bgra }
}

vi.mock('electron', () => ({
  nativeImage: {
    createFromBuffer: (buf: Buffer) => {
      const decoded = decodeTestPng(buf)
      return {
        isEmpty: () => false,
        getSize: () => ({ width: decoded.width, height: decoded.height }),
        toBitmap: () => decoded.bgra,
      }
    },
  },
}))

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
function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

/** Generate an 8-bit RGBA PNG: a red stamp ring with transparent center and corners */
function makeRedStampPngBase64(width: number, height: number): string {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const stride = 1 + width * 4
  const raw = Buffer.alloc(height * stride)
  const cx = width / 2
  const cy = height / 2
  const rOuter = Math.min(width, height) * 0.45
  const rInner = Math.min(width, height) * 0.25
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0
    for (let x = 0; x < width; x++) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy)
      const di = y * stride + 1 + x * 4
      if (d <= rOuter && d >= rInner) {
        raw[di] = 220
        raw[di + 1] = 20
        raw[di + 2] = 20
        raw[di + 3] = 255
      }
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}

/** Generate an opaque RGBA PNG filled with one RGB color */
function makeSolidPngBase64(
  width: number,
  height: number,
  r: number,
  g: number,
  b: number,
): string {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  const row = Buffer.alloc(1 + width * 4)
  row[0] = 0
  for (let x = 0; x < width; x++) {
    row[1 + x * 4] = r
    row[1 + x * 4 + 1] = g
    row[1 + x * 4 + 2] = b
    row[1 + x * 4 + 3] = 255
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]).toString('base64')
}

/** Render page 0 via PDFium at 144 DPI and count red stamp pixels and dark text pixels in a rect */
async function measureRegionColors(
  bytes: Uint8Array,
  rect: readonly [number, number, number, number],
  password?: string,
  pageW = 595,
  pageH = 842,
): Promise<{ redPx: number; darkPx: number }> {
  const m = await loadPdfium()
  const scale = 2
  const w = Math.round(pageW * scale)
  const h = Math.round(pageH * scale)
  const bgra = await withDocument(
    m,
    bytes,
    async (doc) => {
      const page = m._FPDF_LoadPage(doc, 0)
      const buf = m._malloc(w * h * 4)
      const bmp = m._FPDFBitmap_CreateEx(w, h, 4, buf, w * 4)
      m._FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff)
      m._FPDF_RenderPageBitmap(bmp, page, 0, 0, w, h, 0, 0)
      const copy = new Uint8Array(w * h * 4)
      copy.set(m.HEAPU8.subarray(buf, buf + w * h * 4))
      m._FPDFBitmap_Destroy(bmp)
      m._free(buf)
      m._FPDF_ClosePage(page)
      return copy
    },
    password,
  )
  const pxLeft = Math.max(0, Math.floor(rect[0] * scale))
  const pxRight = Math.min(w, Math.ceil(rect[2] * scale))
  const pxTop = Math.max(0, Math.floor((pageH - rect[3]) * scale))
  const pxBottom = Math.min(h, Math.ceil((pageH - rect[1]) * scale))
  let redPx = 0
  let darkPx = 0
  for (let y = pxTop; y < pxBottom; y++) {
    for (let x = pxLeft; x < pxRight; x++) {
      const i = (y * w + x) * 4
      const b = bgra[i]!
      const g = bgra[i + 1]!
      const r = bgra[i + 2]!
      if (r > 180 && g < 80 && b < 80) redPx++
      if (r < 80 && g < 80 && b < 80) darkPx++
    }
  }
  return { redPx, darkPx }
}

/** Form PDF like HWP/Word output: header text first, then white-filled stamp cell, then "(Seal)" */
async function makeTableCellStampPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([595, 842])
  page.drawText('Official Document Header', {
    x: 50,
    y: 780,
    size: 16,
    font,
    color: rgb(0, 0, 0),
  })
  page.drawRectangle({
    x: 400,
    y: 100,
    width: 100,
    height: 80,
    color: rgb(1, 1, 1),
    borderColor: rgb(0, 0, 0),
    borderWidth: 1,
  })
  page.drawText('(Seal)', {
    x: 432,
    y: 134,
    size: 14,
    font,
    color: rgb(0, 0, 0),
  })
  return doc.save({ useObjectStreams: false })
}

let tempDir: string | null = null
afterEach(() => {
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
  tempDir = null
})

describe('belowText stamp image z-order on save', () => {
  const STAMP_RECT: [number, number, number, number] = [415, 110, 485, 170]
  const SEAL_TEXT_RECT: [number, number, number, number] = [430, 130, 475, 150]

  it('keeps a belowText stamp visible over a white table-cell fill drawn after header text, and below cell text', async () => {
    const src = await makeTableCellStampPdf()
    const stampPng = makeRedStampPngBase64(64, 64)
    const { bytes, skippedImageEdits } = await applySaveRequest(src, {
      path: 'test.pdf',
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      imageEdits: [
        {
          kind: 'insertImage',
          pageIndex: 0,
          image: stampPng,
          rect: STAMP_RECT,
          layer: 'belowText',
          rotate: 0,
        },
      ],
    })
    expect(skippedImageEdits).toEqual([])
    const stampColors = await measureRegionColors(bytes, STAMP_RECT)
    const textColors = await measureRegionColors(bytes, SEAL_TEXT_RECT)
    expect(stampColors.redPx).toBeGreaterThan(2000)
    expect(textColors.darkPx).toBeGreaterThan(200)

    // Solid red fill verifies "(Seal)" is truly painted ON TOP of the inserted belowText image
    const solidRed = makeSolidPngBase64(32, 32, 220, 20, 20)
    const solidSaved = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: solidRed,
        rect: STAMP_RECT,
        layer: 'belowText',
        rotate: 0,
      },
    ])
    expect(solidSaved.skipped).toEqual([])
    const solidTextColors = await measureRegionColors(solidSaved.bytes, SEAL_TEXT_RECT)
    expect(solidTextColors.redPx).toBeGreaterThan(1000)
    expect(solidTextColors.darkPx).toBeGreaterThan(200)

    const listed = await listPageImages(solidSaved.bytes)
    expect(listed).toHaveLength(1)
    expect(listed[0]!.aboveText).toBe(false)
  })

  it('does not push belowText above text when stroke-only borders or hairline rules follow the text', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([595, 842])
    page.drawText('Header', { x: 50, y: 780, size: 16, font, color: rgb(0, 0, 0) })
    // White cell fill before text
    page.drawRectangle({ x: 400, y: 100, width: 100, height: 80, color: rgb(1, 1, 1) })
    // Cell label text
    page.drawText('(Seal)', { x: 432, y: 134, size: 14, font, color: rgb(0, 0, 0) })
    // Stroke-only cell border drawn AFTER text (overlapping the whole stamp rect)
    page.drawRectangle({
      x: 400,
      y: 100,
      width: 100,
      height: 80,
      borderColor: rgb(0, 0, 0),
      borderWidth: 1,
    })
    // Thin 1pt filled horizontal rule drawn AFTER text overlapping the stamp rect
    page.drawRectangle({ x: 400, y: 120, width: 100, height: 1, color: rgb(0, 0, 0) })
    const src = await doc.save({ useObjectStreams: false })

    const solidRed = makeSolidPngBase64(32, 32, 220, 20, 20)
    const { bytes, skipped } = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: solidRed,
        rect: STAMP_RECT,
        layer: 'belowText',
        rotate: 0,
      },
    ])
    expect(skipped).toEqual([])
    const textColors = await measureRegionColors(bytes, SEAL_TEXT_RECT)
    // Stamp is visible over the white fill AND "(Seal)" stays on top of the solid red stamp
    expect(textColors.redPx).toBeGreaterThan(1000)
    expect(textColors.darkPx).toBeGreaterThan(200)
  })

  it('applies the same belowText rule when toggling layer with moveToLayer', async () => {
    const src = await makeTableCellStampPdf()
    const solidRed = makeSolidPngBase64(32, 32, 220, 20, 20)
    // Insert aboveText first -> covers "(Seal)"
    const above = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: solidRed,
        rect: STAMP_RECT,
        layer: 'aboveText',
        rotate: 0,
      },
    ])
    expect(above.skipped).toEqual([])
    const aboveColors = await measureRegionColors(above.bytes, SEAL_TEXT_RECT)
    expect(aboveColors.redPx).toBeGreaterThan(1000)
    expect(aboveColors.darkPx).toBe(0)
    expect((await listPageImages(above.bytes))[0]!.aboveText).toBe(true)

    // Move back to belowText -> visible over white cell fill AND "(Seal)" reappears on top
    const movedBack = await applyImageEdits(above.bytes, [
      {
        kind: 'transformImage',
        pageIndex: 0,
        oldRect: STAMP_RECT,
        rect: STAMP_RECT,
        layer: 'belowText',
      },
    ])
    expect(movedBack.skipped).toEqual([])
    const belowColors = await measureRegionColors(movedBack.bytes, SEAL_TEXT_RECT)
    expect(belowColors.redPx).toBeGreaterThan(1000)
    expect(belowColors.darkPx).toBeGreaterThan(200)
    expect((await listPageImages(movedBack.bytes))[0]!.aboveText).toBe(false)
  })

  it('places belowText stamp above a white cell wrapped in a Form XObject and below text', async () => {
    const cellDoc = await PDFDocument.create()
    const cellPage = cellDoc.addPage([100, 80])
    cellPage.drawRectangle({ x: 0, y: 0, width: 100, height: 80, color: rgb(1, 1, 1) })
    const loadedCell = await PDFDocument.load(await cellDoc.save({ useObjectStreams: false }))

    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([595, 842])
    page.drawText('Header', { x: 50, y: 780, size: 16, font, color: rgb(0, 0, 0) })
    page.drawPage(await doc.embedPage(loadedCell.getPage(0)), { x: 400, y: 100 })
    page.drawText('(Seal)', { x: 432, y: 134, size: 14, font, color: rgb(0, 0, 0) })
    const src = await doc.save({ useObjectStreams: false })

    const solidRed = makeSolidPngBase64(32, 32, 220, 20, 20)
    const { bytes, skipped } = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: solidRed,
        rect: STAMP_RECT,
        layer: 'belowText',
        rotate: 0,
      },
    ])
    expect(skipped).toEqual([])
    const textColors = await measureRegionColors(bytes, SEAL_TEXT_RECT)
    expect(textColors.redPx).toBeGreaterThan(1000)
    expect(textColors.darkPx).toBeGreaterThan(200)
  })

  it('places belowText stamp above a scanned page image even when OCR text precedes the scan', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([595, 842])
    page.drawText('OCR layer first', { x: 50, y: 780, size: 12, font })
    const whiteScan = await doc.embedPng(makeSolidPngBase64(8, 8, 255, 255, 255))
    page.drawImage(whiteScan, { x: 0, y: 0, width: 595, height: 842 })
    const src = await doc.save({ useObjectStreams: false })

    const stampPng = makeRedStampPngBase64(64, 64)
    const { bytes, skipped } = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: stampPng,
        rect: STAMP_RECT,
        layer: 'belowText',
        rotate: 0,
      },
    ])
    expect(skipped).toEqual([])
    const colors = await measureRegionColors(bytes, STAMP_RECT)
    expect(colors.redPx).toBeGreaterThan(2000)
  })

  it('preserves belowText under text on a plain text-only page', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([595, 842])
    page.drawText('(Seal)', { x: 432, y: 134, size: 14, font, color: rgb(0, 0, 0) })
    const src = await doc.save({ useObjectStreams: false })

    const solidRed = makeSolidPngBase64(32, 32, 220, 20, 20)
    const { bytes, skipped } = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: solidRed,
        rect: STAMP_RECT,
        layer: 'belowText',
        rotate: 0,
      },
    ])
    expect(skipped).toEqual([])
    const colors = await measureRegionColors(bytes, SEAL_TEXT_RECT)
    expect(colors.redPx).toBeGreaterThan(1000)
    expect(colors.darkPx).toBeGreaterThan(200)
  })
})

describe('stamp image save edge cases', () => {
  it('saves and verifies a belowText stamp on an owner-password-only PDF (modifying allowed)', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([595, 842])
    page.drawText('Owner protected', { x: 50, y: 780, size: 14, font })
    await doc.flush()
    encryptDocument(doc, {
      userPassword: '',
      ownerPassword: 'owner-secret',
      permissions: {
        printing: true,
        modifying: true,
        copying: false,
        annotating: true,
        fillingForms: true,
      },
    })
    const encrypted = await doc.save({ useObjectStreams: false })
    const opened = await decryptDocument(encrypted, '')
    expect(opened.unlockedAs).toBe('user')
    expect(opened.permissions.modifying).toBe(true)

    tempDir = mkdtempSync(join(tmpdir(), 'pdf-stamp-edge-'))
    const srcPath = join(tempDir, 'owner.pdf')
    const outPath = join(tempDir, 'owner-saved.pdf')
    writeFileSync(srcPath, encrypted)

    const stampPng = makeRedStampPngBase64(64, 64)
    const skips = await savePdfToPath(srcPath, outPath, {
      path: srcPath,
      targetPath: outPath,
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      protectionDirty: false,
      decryption: { userPassword: '' },
      encryption: {
        userPassword: '',
        ownerPassword: '',
        permissions: opened.permissions,
      },
      imageEdits: [
        {
          kind: 'insertImage',
          pageIndex: 0,
          image: stampPng,
          rect: [200, 300, 280, 380],
          layer: 'belowText',
          rotate: 0,
        },
      ],
    })
    expect(skips.skippedImageEdits).toEqual([])
    const colors = await measureRegionColors(
      new Uint8Array(readFileSync(outPath)),
      [200, 300, 280, 380],
      '',
    )
    expect(colors.redPx).toBeGreaterThan(2000)
  })

  it('saves a max-size 2400x2400 image through PDFium without failing', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([595, 842])
    page.drawText('Large image', { x: 50, y: 780, size: 14 })
    const src = await doc.save({ useObjectStreams: false })

    const bigPng = makeSolidPngBase64(2400, 2400, 220, 20, 20)
    const { bytes, skipped } = await applyImageEdits(src, [
      {
        kind: 'insertImage',
        pageIndex: 0,
        image: bigPng,
        rect: [100, 200, 200, 300],
        layer: 'belowText',
        rotate: 0,
      },
    ])
    expect(skipped).toEqual([])
    const colors = await measureRegionColors(bytes, [100, 200, 200, 300])
    expect(colors.redPx).toBeGreaterThan(2000)
  })

  it('saves and verifies a belowText stamp on a rotated 90-degree page', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)
    const page = doc.addPage([595, 842])
    page.setRotation(degrees(90))
    page.drawText('Rotated page', { x: 50, y: 780, size: 14, font })
    const src = await doc.save({ useObjectStreams: false })

    tempDir = mkdtempSync(join(tmpdir(), 'pdf-stamp-edge-'))
    const srcPath = join(tempDir, 'rot.pdf')
    const outPath = join(tempDir, 'rot-saved.pdf')
    writeFileSync(srcPath, src)

    const skips = await savePdfToPath(srcPath, outPath, {
      path: srcPath,
      targetPath: outPath,
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      imageEdits: [
        {
          kind: 'insertImage',
          pageIndex: 0,
          image: makeRedStampPngBase64(64, 64),
          rect: [200, 300, 280, 380],
          layer: 'belowText',
          rotate: 90,
        },
      ],
    })
    expect(skips.skippedImageEdits).toEqual([])
    expect(await listPageImages(new Uint8Array(readFileSync(outPath)))).toHaveLength(1)
  })

  it('saves a belowText stamp onto a digitally signed PDF copy', async () => {
    const keys = forge.pki.rsa.generateKeyPair(1024)
    const cert = forge.pki.createCertificate()
    cert.publicKey = keys.publicKey
    cert.serialNumber = '01'
    cert.validity.notBefore = new Date(Date.now() - 86_400_000)
    cert.validity.notAfter = new Date(Date.now() + 86_400_000)
    const attrs = [{ name: 'commonName', value: 'Test Signer' }]
    cert.setSubject(attrs)
    cert.setIssuer(attrs)
    cert.sign(keys.privateKey, forge.md.sha256.create())
    const asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'pw', { algorithm: '3des' })
    const p12 = Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary')

    const baseDoc = await PDFDocument.create()
    const page = baseDoc.addPage([595, 842])
    page.drawText('Signed document', { x: 50, y: 780, size: 14 })
    const signed = await signPdf(await baseDoc.save({ useObjectStreams: true }), {
      p12,
      password: 'pw',
    })

    tempDir = mkdtempSync(join(tmpdir(), 'pdf-stamp-edge-'))
    const srcPath = join(tempDir, 'signed.pdf')
    const outPath = join(tempDir, 'signed-saved.pdf')
    writeFileSync(srcPath, signed)

    const skips = await savePdfToPath(srcPath, outPath, {
      path: srcPath,
      targetPath: outPath,
      markups: [],
      drawings: [],
      formValues: [],
      stamps: [],
      imageEdits: [
        {
          kind: 'insertImage',
          pageIndex: 0,
          image: makeRedStampPngBase64(64, 64),
          rect: [200, 300, 280, 380],
          layer: 'belowText',
          rotate: 0,
        },
      ],
    })
    expect(skips.skippedImageEdits).toEqual([])
    const colors = await measureRegionColors(
      new Uint8Array(readFileSync(outPath)),
      [200, 300, 280, 380],
    )
    expect(colors.redPx).toBeGreaterThan(2000)
  })
})
