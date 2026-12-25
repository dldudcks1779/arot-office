/**
 * V7 PDF permanent redaction zero-residual verification tests:
 * Proves that after running redaction through the mobile PDF engine, original
 * content is irreversibly removed across every redaction channel (not merely
 * visually covered):
 *   1. Body text & content streams (PDF.js getTextContent + decoded streams + raw bytes)
 *   2. Marked Content /ActualText
 *   3. Embedded image pixels ([255,255,255] overwritten, no orphaned original stream)
 *   4. Vector paths (original coordinates/color removed, blackout path inserted)
 *   5. Intersecting non-widget annotations (Text, Highlight, Link /Contents /Subj /URI)
 *   6. Page /Thumb, /PieceInfo, and /GenOfficeStaticFormFills cache
 *   7. Fail-closed rejections: AcroForm Widget, shared image, image Form XObject
 *   8. Encrypted PDF preserves /Encrypt and leaves no secret text after unlock
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
  degrees,
} from 'pdf-lib'
import { pdfRectToCss } from '../../pdf/src/renderer/annotations'
import type { RedactionInput, SavePdfRequest } from '../../pdf/src/shared/ipc'
import { buildRedactionSaveRequest } from '../src/renderer/editors/pdf/edit'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { dragPointsToPdfRect } from '../src/renderer/editors/pdf/features/redact/redactModel'
import { pdfPageGeom } from '../src/renderer/editors/pdf/view/model'
import { openPdfModel } from '../src/renderer/editors/pdf/view/openPdf'
import { pcUnlockProbe } from '../src/renderer/editors/pdf/view/pcEngineHooks'

const MOBILE_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(MOBILE_ROOT, '../..')
const PC_FIXTURES = resolve(REPO_ROOT, 'apps/pdf/tests/fixtures')
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))

const engine = createInThreadPdfEngine()

async function runRedact(
  bytes: Uint8Array,
  regions: readonly RedactionInput[],
  over: {
    encrypted?: boolean
    password?: string | null
    savedStaticFormFills?: SavePdfRequest['staticFormFills']
  } = {},
): Promise<Uint8Array> {
  const req = buildRedactionSaveRequest(
    regions,
    { encrypted: over.encrypted ?? false, password: over.password ?? null },
    over.savedStaticFormFills ? { savedStaticFormFills: over.savedStaticFormFills } : {},
  )
  return (await engine.saveBytes(bytes, req)).bytes
}

async function pdfjsText(bytes: Uint8Array, password?: string): Promise<string[]> {
  const model = await openPdfModel({
    bytes,
    fileName: 'verify.pdf',
    writable: true,
    isUntitled: false,
    fromRecovery: false,
    askPassword: async ({ wrong }) => (wrong ? null : (password ?? null)),
    unlockProbe: pcUnlockProbe,
  })
  try {
    const pages: string[] = []
    for (let i = 1; i <= model.proxy.numPages; i++) {
      const page = await model.proxy.getPage(i)
      const content = await page.getTextContent()
      pages.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '))
    }
    return pages
  } finally {
    await model.destroy()
  }
}

async function decodedStreams(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  let out = ''
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      out += Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1')
    }
  }
  return out
}

function extractPdfValueText(value: unknown, out: string[]): void {
  if (value instanceof PDFHexString || value instanceof PDFString) {
    out.push(value.decodeText())
    return
  }
  if (value instanceof PDFRawStream) {
    out.push(Buffer.from(decodePDFRawStream(value).decode()).toString('latin1'))
    extractPdfValueText(value.dict, out)
    return
  }
  if (value instanceof PDFDict) {
    for (const [k, v] of value.entries()) {
      out.push(k.toString())
      extractPdfValueText(v, out)
    }
    return
  }
  if (value instanceof PDFArray) {
    for (let i = 0; i < value.size(); i++) extractPdfValueText(value.get(i), out)
    return
  }
  if (value != null) out.push(String(value))
}

async function decodedObjectText(bytes: Uint8Array): Promise<string> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const out: string[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    extractPdfValueText(obj, out)
  }
  return out.join('\n')
}

async function embeddedImages(bytes: Uint8Array): Promise<Uint8Array[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  const out: Uint8Array[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (
      obj instanceof PDFRawStream &&
      obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image'
    ) {
      out.push(decodePDFRawStream(obj).decode())
    }
  }
  return out
}

beforeAll(() => {
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    throw new Error(`unexpected asset: ${asset}`)
  })
})

afterAll(() => {
  setEngineAssetLoader(null)
})

describe('V7 PDF redaction zero-residual verification', () => {
  it('removes body text and stream sentinels from extraction, decoded streams, and raw bytes', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 200])
    const font = await doc.embedFont(StandardFonts.Helvetica)
    page.drawText('PUBLIC SECRET PUBLIC', { x: 20, y: 90, size: 18, font })
    page.node.addContentStream(
      doc.context.register(
        PDFRawStream.of(
          PDFDict.withContext(doc.context),
          Buffer.from('% SECRET-STREAM-SENTINEL\n'),
        ),
      ),
    )
    const before = await doc.save({ useObjectStreams: false })
    expect(await decodedStreams(before)).toContain('SECRET-STREAM-SENTINEL')

    const after = await runRedact(before, [{ pageIndex: 0, rect: [78, 84, 145, 112] }])

    const extracted = (await pdfjsText(after))[0] ?? ''
    expect(extracted).toContain('PUBLIC')
    expect(extracted).not.toContain('SECRET')
    expect(await decodedStreams(after)).not.toContain('SECRET')
    expect(Buffer.from(after).toString('latin1')).not.toContain('SECRET')
  })

  it('removes Marked Content /ActualText from extraction and decoded streams', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 200])
    const font = await doc.embedFont(StandardFonts.Helvetica)
    page.drawText('PUBLIC', { x: 20, y: 40, size: 18, font })
    page.node.addContentStream(
      doc.context.register(
        PDFRawStream.of(
          PDFDict.withContext(doc.context),
          Buffer.from(
            `/Span << /ActualText (SECRET-ACTUAL) >> BDC\nBT /${font.name} 18 Tf 1 0 0 1 20 100 Tm (SECRET-ACTUAL) Tj ET\nEMC\n`,
          ),
        ),
      ),
    )
    const before = await doc.save({ useObjectStreams: false })
    expect((await pdfjsText(before))[0]).toContain('SECRET-ACTUAL')
    expect(await decodedStreams(before)).toContain('SECRET-ACTUAL')

    const after = await runRedact(before, [{ pageIndex: 0, rect: [18, 95, 180, 125] }])
    expect((await pdfjsText(after))[0]).not.toContain('SECRET-ACTUAL')
    expect(await decodedStreams(after)).not.toContain('SECRET-ACTUAL')
  })

  it('destroys covered RGB image pixels and leaves no orphaned original image stream', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([100, 100])
    const pixels = new Uint8Array(8 * 8 * 3)
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        pixels.set(x < 4 ? [255, 0, 0] : [0, 0, 255], (y * 8 + x) * 3)
      }
    }
    const image = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({
          Type: 'XObject',
          Subtype: 'Image',
          Width: 8,
          Height: 8,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
        }),
        pixels,
      ),
    )
    const name = page.node.newXObject('Image', image)
    page.node.addContentStream(
      doc.context.register(
        PDFRawStream.of(
          PDFDict.withContext(doc.context),
          Buffer.from(`q\n80 0 0 80 10 10 cm\n${name.toString()} Do\nQ\n`),
        ),
      ),
    )
    const before = await doc.save({ useObjectStreams: false })

    const after = await runRedact(before, [{ pageIndex: 0, rect: [10, 10, 50, 90] }])
    const imgs = await embeddedImages(after)
    expect(imgs).toHaveLength(1)
    expect(imgs[0]).toHaveLength(8 * 8 * 3)
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const rgb = [...imgs[0]!.slice((y * 8 + x) * 3, (y * 8 + x + 1) * 3)]
        expect(rgb).toEqual(x < 4 ? [255, 255, 255] : [0, 0, 255])
      }
    }
  })

  it('removes covered vector path geometry and color from content streams', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([200, 200])
    // Unique vector triangle in distinctive orange-magenta inside [40, 40, 90, 90]
    page.node.addContentStream(
      doc.context.register(
        PDFRawStream.of(
          PDFDict.withContext(doc.context),
          Buffer.from(
            'q\n0.731 0.219 0.847 rg\n45.125 45.25 m 85.75 45.25 l 65.5 85.75 l h f\nQ\n',
          ),
        ),
      ),
    )
    const before = await doc.save({ useObjectStreams: false })
    expect(await decodedStreams(before)).toContain('45.125')

    const after = await runRedact(before, [{ pageIndex: 0, rect: [40, 40, 90, 90] }])
    const streamText = await decodedStreams(after)
    expect(streamText).not.toContain('45.125')
    expect(streamText).not.toContain('0.731')
  })

  it('removes intersecting Text, Highlight, and Link annotations while keeping distant annotations', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([320, 220])
    const hitNote = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [20, 80, 160, 110],
        Contents: PDFString.of('SECRET-NOTE-BODY'),
        Subj: PDFString.of('SECRET-SUBJECT'),
      }),
    )
    const hitHighlight = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Highlight',
        Rect: [20, 80, 160, 110],
        QuadPoints: [20, 110, 160, 110, 20, 80, 160, 80],
        Contents: PDFString.of('SECRET-HIGHLIGHT'),
      }),
    )
    const hitLink = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [20, 80, 160, 110],
        A: { S: 'URI', URI: PDFString.of('https://secret.invalid/private-id') },
      }),
    )
    const safeNote = doc.context.register(
      doc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Rect: [240, 170, 270, 200],
        Contents: PDFString.of('SAFE-DISTANT-NOTE'),
      }),
    )
    page.node.set(PDFName.of('Annots'), doc.context.obj([hitNote, hitHighlight, hitLink, safeNote]))
    const before = await doc.save({ useObjectStreams: false })
    expect(await decodedObjectText(before)).toContain('SECRET-NOTE-BODY')
    expect(await decodedObjectText(before)).toContain('private-id')

    const after = await runRedact(before, [{ pageIndex: 0, rect: [20, 80, 160, 110] }])
    const objects = await decodedObjectText(after)
    expect(objects).not.toContain('SECRET-NOTE-BODY')
    expect(objects).not.toContain('SECRET-SUBJECT')
    expect(objects).not.toContain('SECRET-HIGHLIGHT')
    expect(objects).not.toContain('private-id')
    expect(objects).toContain('SAFE-DISTANT-NOTE')
  })

  it('drops /Thumb, /PieceInfo, and intersecting /GenOfficeStaticFormFills records', async () => {
    const doc = await PDFDocument.create()
    const page = doc.addPage([300, 200])
    page.node.set(
      PDFName.of('Thumb'),
      doc.context.register(
        PDFRawStream.of(
          doc.context.obj({
            Type: 'XObject',
            Subtype: 'Image',
            Width: 1,
            Height: 1,
            ColorSpace: 'DeviceRGB',
            BitsPerComponent: 8,
          }),
          new Uint8Array([10, 20, 30]),
        ),
      ),
    )
    page.node.set(
      PDFName.of('PieceInfo'),
      doc.context.obj({ Producer: { Private: PDFString.of('SECRET-PIECE') } }),
    )
    const before = await doc.save({ useObjectStreams: false })

    const after = await runRedact(before, [{ pageIndex: 0, rect: [20, 80, 150, 110] }], {
      savedStaticFormFills: [
        {
          id: 'hit',
          kind: 'text',
          pageIndex: 0,
          rect: [30, 85, 120, 105],
          text: 'SECRET-STATIC-FILL',
          fontSize: 12,
        },
        {
          id: 'safe',
          kind: 'text',
          pageIndex: 0,
          rect: [200, 20, 280, 40],
          text: 'SAFE-STATIC-FILL',
          fontSize: 12,
        },
      ],
    })

    const reloaded = await PDFDocument.load(after, { updateMetadata: false })
    const p0 = reloaded.getPage(0)
    expect(p0.node.get(PDFName.of('Thumb'))).toBeUndefined()
    expect(p0.node.get(PDFName.of('PieceInfo'))).toBeUndefined()
    const objects = await decodedObjectText(after)
    expect(objects).not.toContain('SECRET-PIECE')
    expect(objects).not.toContain('SECRET-STATIC-FILL')
    expect(objects).toContain('SAFE-STATIC-FILL')
  })

  it('fails closed on AcroForm Widget, shared image, and image Form XObject', async () => {
    // AcroForm Widget
    const widgetDoc = await PDFDocument.create()
    const wp = widgetDoc.addPage([300, 200])
    const widget = widgetDoc.context.register(
      widgetDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        Rect: [20, 80, 180, 110],
        FT: 'Tx',
        T: 'ssn',
        V: '123-45-6789',
      }),
    )
    wp.node.set(PDFName.of('Annots'), widgetDoc.context.obj([widget]))
    widgetDoc.catalog.set(
      PDFName.of('AcroForm'),
      widgetDoc.context.register(widgetDoc.context.obj({ Fields: [widget] })),
    )
    await expect(
      runRedact(await widgetDoc.save({ useObjectStreams: false }), [
        { pageIndex: 0, rect: [20, 80, 180, 110] },
      ]),
    ).rejects.toThrow(/form field/i)

    // Shared image
    const sharedDoc = await PDFDocument.create()
    const png = await sharedDoc.embedPng(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    )
    const sp = sharedDoc.addPage([120, 120])
    sp.drawImage(png, { x: 20, y: 20, width: 30, height: 30 })
    sp.drawImage(png, { x: 20, y: 70, width: 30, height: 30 })
    await expect(
      runRedact(await sharedDoc.save({ useObjectStreams: false }), [
        { pageIndex: 0, rect: [20, 20, 50, 50] },
      ]),
    ).rejects.toThrow(/shared image/i)

    // Image Form XObject
    const fxDoc = await PDFDocument.create()
    const fp = fxDoc.addPage([120, 120])
    const img = fxDoc.context.register(
      PDFRawStream.of(
        fxDoc.context.obj({
          Type: 'XObject',
          Subtype: 'Image',
          Width: 2,
          Height: 2,
          ColorSpace: 'DeviceRGB',
          BitsPerComponent: 8,
        }),
        new Uint8Array(2 * 2 * 3).fill(120),
      ),
    )
    const form = fxDoc.context.register(
      PDFRawStream.of(
        fxDoc.context.obj({
          Type: 'XObject',
          Subtype: 'Form',
          BBox: [0, 0, 40, 40],
          Resources: { XObject: { Im0: img } },
        }),
        Buffer.from('q 40 0 0 40 0 0 cm /Im0 Do Q'),
      ),
    )
    const fname = fp.node.newXObject('Form', form)
    fp.node.addContentStream(
      fxDoc.context.register(
        PDFRawStream.of(
          PDFDict.withContext(fxDoc.context),
          Buffer.from(`q 1 0 0 1 20 20 cm ${fname.toString()} Do Q`),
        ),
      ),
    )
    await expect(
      runRedact(await fxDoc.save({ useObjectStreams: false }), [
        { pageIndex: 0, rect: [20, 20, 50, 50] },
      ]),
    ).rejects.toThrow(/image Form XObject/i)
  })

  it('redacts an encrypted PDF while keeping encryption intact and removing the text', async () => {
    const encBytes = new Uint8Array(readFileSync(join(PC_FIXTURES, 'enc256.pdf')))
    const beforeText = (await pdfjsText(encBytes, 'user123')).join(' ')
    expect(beforeText.trim().length).toBeGreaterThan(0)

    // Redact the entire page 0 area of enc256.pdf.
    const after = await runRedact(encBytes, [{ pageIndex: 0, rect: [0, 0, 612, 792] }], {
      encrypted: true,
      password: 'user123',
    })
    // Still encrypted
    expect(Buffer.from(after).toString('latin1')).toContain('/Encrypt')
    // Unlocked text is empty on page 0
    const afterText = (await pdfjsText(after, 'user123'))[0] ?? ''
    expect(afterText.trim()).toBe('')
  })

  it('erases text end-to-end on /Rotate 90 and /Rotate 270 pages from visual box drag through PDFium engine', async () => {
    const doc = await PDFDocument.create()
    const font = await doc.embedFont(StandardFonts.Helvetica)

    const p0 = doc.addPage([400, 600])
    p0.setRotation(degrees(90))
    p0.drawText('KEEP-ROT90', { x: 40, y: 500, size: 16, font })
    p0.drawText('SECRET-ROT90', { x: 40, y: 200, size: 16, font })

    const p1 = doc.addPage([400, 600])
    p1.setRotation(degrees(270))
    p1.drawText('KEEP-ROT270', { x: 40, y: 500, size: 16, font })
    p1.drawText('SECRET-ROT270', { x: 40, y: 200, size: 16, font })

    const bytes = await doc.save({ useObjectStreams: false })
    const model = await openPdfModel({
      bytes,
      fileName: 'rotated-pages.pdf',
      writable: true,
      isUntitled: false,
      fromRecovery: false,
      askPassword: async () => null,
      unlockProbe: pcUnlockProbe,
    })

    const regions: RedactionInput[] = []
    try {
      const scale = 1.5
      for (const pageIndex of [0, 1]) {
        const geom = pdfPageGeom(model, pageIndex, 0)
        expect(geom.rot).toBe(pageIndex === 0 ? 90 : 270)
        // Project the PDF-space box of SECRET-ROT* into rotated visual CSS pixels,
        // then feed those visual drag points back through dragPointsToPdfRect.
        const visualBox = pdfRectToCss(geom, [34, 192, 200, 224], scale)
        const dragged = dragPointsToPdfRect(
          geom,
          scale,
          [visualBox.left, visualBox.top],
          [visualBox.left + visualBox.width, visualBox.top + visualBox.height],
        )
        expect(dragged.ok).toBe(true)
        if (!dragged.ok) return
        regions.push({ pageIndex, rect: dragged.rect })
      }
    } finally {
      await model.destroy()
    }

    const out = await runRedact(bytes, regions)
    const texts = await pdfjsText(out)
    expect(texts[0]).toContain('KEEP-ROT90')
    expect(texts[0]).not.toContain('SECRET-ROT90')
    expect(texts[1]).toContain('KEEP-ROT270')
    expect(texts[1]).not.toContain('SECRET-ROT270')

    const streams = await decodedStreams(out)
    expect(streams).not.toContain('SECRET-ROT90')
    expect(streams).not.toContain('SECRET-ROT270')

    const loaded = await PDFDocument.load(out, { updateMetadata: false })
    expect(loaded.getPage(0).getRotation().angle).toBe(90)
    expect(loaded.getPage(1).getRotation().angle).toBe(270)
  })
})
