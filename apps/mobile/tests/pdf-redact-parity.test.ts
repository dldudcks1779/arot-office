/**
 * V7 PDF permanent redaction parity test:
 * Runs the real PC Node code (`apps/pdf/src/main/save-pdf.ts` + `redaction.ts` via
 * `tests/pdf-engine/pc-reference.mts`, no mobile stand-ins) against the mobile engine
 * (`createInThreadPdfEngine()` on mobile Node shims) with identical inputs, fixed clock,
 * seeded randomBytes, and identical `pdfium.wasm`.
 *
 * Verifies BOTH:
 * 1. Byte-for-byte SHA-256 identity of every redacted PDF output (and exact error match on
 *    all 6 fail-closed / validation rejections).
 * 2. Identical removal verdict (extracted text, decoded streams, decoded indirect objects,
 *    embedded image pixels, and remaining annotation subtypes) on PC vs mobile outputs.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  decodePDFRawStream,
} from 'pdf-lib'
import type { RedactionInput, SavePdfRequest } from '../../pdf/src/shared/ipc'
import { buildRedactionSaveRequest } from '../src/renderer/editors/pdf/edit/saveRequest'
import { setEngineAssetLoader } from '../src/renderer/editors/pdf/engine/assets'
import { createInThreadPdfEngine } from '../src/renderer/editors/pdf/engine/inThread'
import { setRandomSource } from '../src/renderer/editors/pdf/engine/node-shims/crypto'
import {
  MANIFEST_FILE,
  PC_RESULTS_FILE,
  seedOf,
  type ParityCase,
  type ParityOutcome,
} from './pdf-engine/cases'
import { deterministicRandom, installFixedClock } from './pdf-engine/deterministic'

const MOBILE_ROOT = resolve(__dirname, '..')
const REPO_ROOT = resolve(MOBILE_ROOT, '../..')
const PC_FIXTURES = resolve(REPO_ROOT, 'apps/pdf/tests/fixtures')
const FIXTURE_PASSWORD = 'user123'
const mobileRequire = createRequire(join(MOBILE_ROOT, 'package.json'))
const pcRequire = createRequire(resolve(REPO_ROOT, 'apps/pdf/src/main/wasm-path.ts'))

const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

const redactReq = (
  redactions: RedactionInput[],
  over: Partial<SavePdfRequest> = {},
): SavePdfRequest => ({
  path: 'source.pdf',
  markups: [],
  drawings: [],
  formValues: [],
  stamps: [],
  redactions,
  protectionDirty: false,
  ...over,
})

// ── Fixtures ────────────────────────────────────────────────────────────────

async function textWithSentinelPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  for (let p = 0; p < 3; p++) {
    const page = doc.addPage([320, 220])
    page.drawText(`PUBLIC SECRET-P${p + 1} KEEP`, { x: 20, y: 150, size: 16, font })
    page.drawText(`SECOND-SECRET-${p + 1}`, { x: 20, y: 80, size: 16, font })
    page.node.addContentStream(
      doc.context.register(
        PDFRawStream.of(
          PDFDict.withContext(doc.context),
          Buffer.from(`% SECRET-SENTINEL-P${p + 1}\n`),
        ),
      ),
    )
  }
  return doc.save({ useObjectStreams: false })
}

async function pixelGridPdf(): Promise<Uint8Array> {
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
  return doc.save({ useObjectStreams: false })
}

async function annotThumbPieceInfoPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([320, 220])
  page.drawText('PUBLIC', { x: 20, y: 20, size: 14, font })

  const note = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [20, 100, 160, 130],
      Contents: PDFString.of('SECRET-NOTE'),
      Subj: PDFString.of('SECRET-SUBJ'),
    }),
  )
  const highlight = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Highlight',
      Rect: [20, 100, 160, 130],
      QuadPoints: [20, 130, 160, 130, 20, 100, 160, 100],
      Contents: PDFString.of('SECRET-HL'),
    }),
  )
  const link = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [20, 100, 160, 130],
      A: { S: 'URI', URI: PDFString.of('https://secret.example.invalid/token') },
    }),
  )
  const keptNote = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [240, 170, 270, 200],
      Contents: PDFString.of('KEEP-NOTE'),
    }),
  )
  page.node.set(PDFName.of('Annots'), doc.context.obj([note, highlight, link, keptNote]))
  // Add /Thumb and /PieceInfo on page 0.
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
        new Uint8Array([255, 0, 0]),
      ),
    ),
  )
  page.node.set(
    PDFName.of('PieceInfo'),
    doc.context.obj({ GenOffice: { Private: PDFString.of('SECRET-PIECE') } }),
  )
  return doc.save({ useObjectStreams: false })
}

async function sharedImagePdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const png = await doc.embedPng(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  )
  const page = doc.addPage([120, 120])
  page.drawImage(png, { x: 20, y: 20, width: 30, height: 30 })
  page.drawImage(png, { x: 20, y: 70, width: 30, height: 30 })
  return doc.save({ useObjectStreams: false })
}

async function imageFormXObjectPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([120, 120])
  const img = doc.context.register(
    PDFRawStream.of(
      doc.context.obj({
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
  const form = doc.context.register(
    PDFRawStream.of(
      doc.context.obj({
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 40, 40],
        Resources: { XObject: { Im0: img } },
      }),
      Buffer.from('q 40 0 0 40 0 0 cm /Im0 Do Q'),
    ),
  )
  const formName = page.node.newXObject('Form', form)
  page.node.addContentStream(
    doc.context.register(
      PDFRawStream.of(
        PDFDict.withContext(doc.context),
        Buffer.from(`q 1 0 0 1 20 20 cm ${formName.toString()} Do Q`),
      ),
    ),
  )
  return doc.save({ useObjectStreams: false })
}

async function widgetFormPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 200])
  const widget = doc.context.register(
    doc.context.obj({
      Type: 'Annot',
      Subtype: 'Widget',
      Rect: [20, 80, 180, 110],
      FT: 'Tx',
      T: 'secret-field',
      V: 'SECRET-FORM-VALUE',
    }),
  )
  page.node.set(PDFName.of('Annots'), doc.context.obj([widget]))
  doc.catalog.set(
    PDFName.of('AcroForm'),
    doc.context.register(doc.context.obj({ Fields: [widget] })),
  )
  return doc.save({ useObjectStreams: false })
}

// ── Inspection helpers (same removal verdict check) ─────────────────────────

async function inspectOutput(bytes: Uint8Array, encrypted = false) {
  const doc = await PDFDocument.load(bytes, {
    ignoreEncryption: encrypted,
    updateMetadata: false,
  })
  let streams = ''
  let objects = ''
  const images: number[][] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFRawStream) {
      if (!encrypted) {
        const decoded = decodePDFRawStream(obj).decode()
        streams += Buffer.from(decoded).toString('latin1')
        if (obj.dict.get(PDFName.of('Subtype'))?.toString() === '/Image') {
          images.push([...decoded])
        }
      }
    } else {
      objects += obj.toString()
    }
  }
  const annotSubtypes: string[] = []
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray)
    if (!annots) continue
    for (let i = 0; i < annots.size(); i++) {
      const a = annots.lookup(i, PDFDict)
      annotSubtypes.push(String(a.get(PDFName.of('Subtype'))))
    }
  }
  return {
    pageCount: doc.getPageCount(),
    streams,
    objects,
    images,
    annotSubtypes,
  }
}

// ── Runner ──────────────────────────────────────────────────────────────────

const runDir = join(
  process.env.PDF_ENGINE_PARITY_DIR ?? tmpdir(),
  `pdf-redact-parity-${process.pid}-${Date.now()}`,
)

let cases: ParityCase[] = []
let pcResults: Record<string, ParityOutcome> = {}
const mobileResults = new Map<
  string,
  { ok: true; bytes?: Uint8Array; value?: unknown } | { ok: false; message: string }
>()
let restoreClock: () => void = () => {}

const PASS_CASES = [
  'single text region redaction',
  'multiple regions on same page',
  'multi-page redaction',
  'embedded image partial pixel redaction',
  'annotations, Thumb, PieceInfo and staticFormFills redaction',
  'encrypted enc256.pdf redaction keeps protection',
  'encrypted enc128.pdf redaction keeps protection',
  'encrypted encrc4.pdf redaction keeps protection',
  'second sequential redaction on redacted copy',
  'buildRedactionSaveRequest request parity',
] as const

const REJECT_CASES = [
  'reject shared image',
  'reject image Form XObject',
  'reject AcroForm widget',
  'reject out-of-range page index',
  'reject empty rectangle',
  'reject over 500 regions',
] as const

beforeAll(async () => {
  restoreClock = installFixedClock()
  mkdirSync(runDir, { recursive: true })

  const textDoc = await textWithSentinelPdf()
  const pixelDoc = await pixelGridPdf()
  const annotDoc = await annotThumbPieceInfoPdf()
  const sharedDoc = await sharedImagePdf()
  const formXObjDoc = await imageFormXObjectPdf()
  const widgetDoc = await widgetFormPdf()

  // Build a first-pass redacted copy to test sequential 2nd redaction parity.
  setEngineAssetLoader(async (asset) => {
    if (asset === 'pdfium.wasm') {
      return new Uint8Array(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    }
    throw new Error(`unexpected asset: ${asset}`)
  })
  const engine = createInThreadPdfEngine()
  setRandomSource(deterministicRandom(0x1111))
  const firstCopy = (
    await engine.saveBytes(textDoc, redactReq([{ pageIndex: 0, rect: [82, 144, 185, 172] }]))
  ).bytes

  const files: Record<string, Uint8Array> = {
    'text.pdf': textDoc,
    'first-redacted.pdf': firstCopy,
    'pixels.pdf': pixelDoc,
    'annot.pdf': annotDoc,
    'shared.pdf': sharedDoc,
    'form-xobj.pdf': formXObjDoc,
    'widget.pdf': widgetDoc,
    'enc256.pdf': new Uint8Array(readFileSync(join(PC_FIXTURES, 'enc256.pdf'))),
    'enc128.pdf': new Uint8Array(readFileSync(join(PC_FIXTURES, 'enc128.pdf'))),
    'encrc4.pdf': new Uint8Array(readFileSync(join(PC_FIXTURES, 'encrc4.pdf'))),
  }

  for (const [name, bytes] of Object.entries(files)) {
    writeFileSync(join(runDir, name), bytes)
  }

  const tooMany: RedactionInput[] = Array.from({ length: 501 }, (_, i) => ({
    pageIndex: 0,
    rect: [
      10 + (i % 20) * 5,
      10 + Math.floor(i / 20) * 5,
      14 + (i % 20) * 5,
      14 + Math.floor(i / 20) * 5,
    ],
  }))

  cases = [
    {
      name: 'single text region redaction',
      kind: 'save',
      source: 'text.pdf',
      request: redactReq([{ pageIndex: 0, rect: [82, 144, 185, 172] }]),
    },
    {
      name: 'multiple regions on same page',
      kind: 'save',
      source: 'text.pdf',
      request: redactReq([
        { pageIndex: 0, rect: [82, 144, 185, 172] },
        { pageIndex: 0, rect: [18, 74, 210, 102] },
      ]),
    },
    {
      name: 'multi-page redaction',
      kind: 'save',
      source: 'text.pdf',
      request: redactReq([
        { pageIndex: 0, rect: [82, 144, 185, 172] },
        { pageIndex: 2, rect: [82, 144, 185, 172] },
      ]),
    },
    {
      name: 'embedded image partial pixel redaction',
      kind: 'save',
      source: 'pixels.pdf',
      request: redactReq([{ pageIndex: 0, rect: [10, 10, 50, 90] }]),
    },
    {
      name: 'annotations, Thumb, PieceInfo and staticFormFills redaction',
      kind: 'save',
      source: 'annot.pdf',
      request: redactReq([{ pageIndex: 0, rect: [20, 100, 160, 130] }], {
        staticFormFills: [
          {
            id: 'hit',
            kind: 'text',
            pageIndex: 0,
            rect: [30, 105, 120, 125],
            text: 'SECRET-FILL',
            fontSize: 12,
          },
          {
            id: 'keep',
            kind: 'text',
            pageIndex: 0,
            rect: [220, 20, 290, 40],
            text: 'KEEP-FILL',
            fontSize: 12,
          },
        ],
      }),
    },
    ...(['enc256.pdf', 'enc128.pdf', 'encrc4.pdf'] as const).map((name): ParityCase => ({
      name: `encrypted ${name} redaction keeps protection`,
      kind: 'save',
      source: name,
      request: redactReq([{ pageIndex: 0, rect: [60, 690, 220, 730] }], {
        decryption: { userPassword: FIXTURE_PASSWORD },
      }),
    })),
    {
      name: 'second sequential redaction on redacted copy',
      kind: 'save',
      source: 'first-redacted.pdf',
      request: redactReq([{ pageIndex: 1, rect: [18, 74, 210, 102] }]),
    },
    {
      name: 'buildRedactionSaveRequest request parity',
      kind: 'save',
      source: 'annot.pdf',
      request: buildRedactionSaveRequest(
        [{ pageIndex: 0, rect: [20, 100, 160, 130] }],
        { encrypted: false, password: null },
        {
          savedStaticFormFills: [
            {
              id: 'hit',
              kind: 'text',
              pageIndex: 0,
              rect: [30, 105, 120, 125],
              text: 'SECRET-FILL',
              fontSize: 12,
            },
            {
              id: 'keep',
              kind: 'text',
              pageIndex: 0,
              rect: [220, 20, 290, 40],
              text: 'KEEP-FILL',
              fontSize: 12,
            },
          ],
        },
      ),
    },
    // ── 6 rejection cases ──
    {
      name: 'reject shared image',
      kind: 'save',
      source: 'shared.pdf',
      request: redactReq([{ pageIndex: 0, rect: [20, 20, 50, 50] }]),
    },
    {
      name: 'reject image Form XObject',
      kind: 'save',
      source: 'form-xobj.pdf',
      request: redactReq([{ pageIndex: 0, rect: [20, 20, 50, 50] }]),
    },
    {
      name: 'reject AcroForm widget',
      kind: 'save',
      source: 'widget.pdf',
      request: redactReq([{ pageIndex: 0, rect: [20, 80, 180, 110] }]),
    },
    {
      name: 'reject out-of-range page index',
      kind: 'save',
      source: 'text.pdf',
      request: redactReq([{ pageIndex: 9, rect: [10, 10, 40, 40] }]),
    },
    {
      name: 'reject empty rectangle',
      kind: 'save',
      source: 'text.pdf',
      request: redactReq([{ pageIndex: 0, rect: [10, 10, 10, 40] }]),
    },
    {
      name: 'reject over 500 regions',
      kind: 'save',
      source: 'text.pdf',
      request: redactReq(tooMany),
    },
  ]

  writeFileSync(join(runDir, MANIFEST_FILE), JSON.stringify({ cases }))

  const child = spawnSync(
    process.execPath,
    ['--import', 'tsx', join(__dirname, 'pdf-engine/pc-reference.mts'), runDir],
    { cwd: REPO_ROOT, encoding: 'utf8', timeout: 240_000 },
  )
  if (child.status !== 0) {
    throw new Error(`PC reference run failed (${child.status}):\n${child.stderr}\n${child.stdout}`)
  }
  pcResults = JSON.parse(readFileSync(join(runDir, PC_RESULTS_FILE), 'utf8')) as typeof pcResults

  for (const [index, c] of cases.entries()) {
    setRandomSource(deterministicRandom(seedOf(index)))
    try {
      if (c.kind !== 'save') throw new Error(`unexpected kind ${c.kind}`)
      const src = new Uint8Array(readFileSync(join(runDir, c.source)))
      const { bytes, ...skips } = await engine.saveBytes(src, c.request)
      mobileResults.set(c.name, { ok: true, bytes, value: skips })
    } catch (error) {
      mobileResults.set(c.name, { ok: false, message: (error as Error).message })
    }
  }
}, 240_000)

afterAll(() => {
  restoreClock()
  setRandomSource(null)
  setEngineAssetLoader(null)
  rmSync(runDir, { recursive: true, force: true })
})

describe('V7 PDF redaction PC parity (byte SHA-256 + removal verdict)', () => {
  it('uses the exact same pdfium.wasm binary as PC', () => {
    const pcHash = sha(readFileSync(pcRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    const mobileHash = sha(readFileSync(mobileRequire.resolve('@embedpdf/pdfium/pdfium.wasm')))
    expect(mobileHash).toBe(pcHash)
  })

  it.each(PASS_CASES)('matches PC SHA-256 and removal verdict: %s', async (name) => {
    const pc = pcResults[name]
    const mobile = mobileResults.get(name)
    expect(pc?.ok, `PC failed: ${pc && !pc.ok ? pc.message : ''}`).toBe(true)
    expect(mobile?.ok, `Mobile failed: ${mobile && !mobile.ok ? mobile.message : ''}`).toBe(true)
    if (!pc?.ok || !mobile?.ok || !pc.bytesFile || !mobile.bytes) return

    const pcBytes = new Uint8Array(readFileSync(join(runDir, pc.bytesFile)))
    expect(mobile.bytes.byteLength).toBe(pcBytes.byteLength)
    expect(sha(mobile.bytes)).toBe(sha(pcBytes))

    const encrypted = name.startsWith('encrypted ')
    const pcVerdict = await inspectOutput(pcBytes, encrypted)
    const mobileVerdict = await inspectOutput(mobile.bytes, encrypted)
    expect(mobileVerdict).toEqual(pcVerdict)
  })

  it.each(REJECT_CASES)('matches PC fail-closed rejection message: %s', (name) => {
    const pc = pcResults[name]
    const mobile = mobileResults.get(name)
    expect(pc?.ok).toBe(false)
    expect(mobile?.ok).toBe(false)
    expect(mobile).toEqual(pc)
  })
})
