import { deflateSync } from 'node:zlib'
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFHexString,
  PDFName,
  PDFRawStream,
  PDFString,
  StandardFonts,
  type PDFObject,
} from 'pdf-lib'
import { describe, expect, it } from 'vitest'
import {
  byteResiduals,
  scrubAnnotations,
  scrubPdfResiduals,
  verifyNoResiduals,
} from '../src/main/pii-residual'

// Every value is a plain sentinel: no real personal data, and none is a
// substring of another (otherwise "erased" could still mean "partially left").
const INFO = 'INFO-SENTINEL-A'
const XMP = 'XMP-SENTINEL-C'
const OUTLINE = 'OUTLINE-SENTINEL-D'
const ATTACH = 'ATTACH-SENTINEL-E'
const LAYER = 'LAYER-SENTINEL-H'
const LABEL = 'LABEL-SENTINEL-I'
const STRUCT = 'STRUCT-SENTINEL-J'
const OPEN_JS = 'OPENJS-SENTINEL-F'
const AA_JS = 'AAJS-SENTINEL-G'
const ANNOT_AUTHOR = 'ANNOTAUTHOR-SENTINEL-L'
const ANNOT_BODY = 'ANNOTBODY-SENTINEL-M'
const COMPRESSED = 'STREAM-SENTINEL-N'
const RAW_ONLY = 'RAWONLY-SENTINEL-O'
const HEX_ONLY = 'HEXONLY-SENTINEL-P'
const STREAM_ONLY = 'STREAMONLY-SENTINEL-Q'
const TEXT_ONLY = 'TEXTONLY-SENTINEL-R'
const PHONE = '010-1234-5678'

const LOAD = { updateMetadata: false, throwOnInvalidObject: false } as const

function dictOf(doc: PDFDocument, object: PDFObject | undefined): PDFDict | undefined {
  return doc.context.lookupMaybe(object, PDFDict)
}

function textOf(object: PDFObject | undefined): string {
  return object instanceof PDFString || object instanceof PDFHexString ? object.decodeText() : ''
}

function octal(text: string): string {
  return [...text].map((ch) => `\\${ch.charCodeAt(0).toString(8).padStart(3, '0')}`).join('')
}

/**
 * One PDF that carries a sentinel in every document-level place the redaction
 * engine cannot reach, plus the three annotation shapes that differ field-wise.
 */
async function documentFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 400])
  const ctx = doc.context

  doc.setTitle(INFO)
  doc.setAuthor('Fixture Author')
  doc.setSubject('Fixture Subject')
  doc.setKeywords(['fixture'])
  doc.setCreator('Fixture Creator')
  doc.setProducer('Fixture Producer')

  const xmp = `<?xpacket begin=""?><x:xmpmeta xmlns:x="adobe:ns:meta/">${XMP}</x:xmpmeta>`
  const metadata = ctx.register(
    PDFRawStream.of(ctx.obj({ Type: 'Metadata', Subtype: 'XML' }), Buffer.from(xmp, 'latin1')),
  )
  doc.catalog.set(PDFName.of('Metadata'), metadata)

  const outlines = ctx.nextRef()
  const outlineItem = ctx.nextRef()
  ctx.assign(
    outlines,
    ctx.obj({ Type: 'Outlines', First: outlineItem, Last: outlineItem, Count: 1 }),
  )
  ctx.assign(outlineItem, ctx.obj({ Title: PDFString.of(OUTLINE), Parent: outlines }))
  doc.catalog.set(PDFName.of('Outlines'), outlines)

  const embedded = ctx.register(
    PDFRawStream.of(ctx.obj({ Type: 'EmbeddedFile' }), Buffer.from(`${ATTACH} payload`, 'latin1')),
  )
  const filespec = ctx.register(
    ctx.obj({
      Type: 'Filespec',
      F: PDFString.of(`${ATTACH}.txt`),
      Desc: PDFString.of(ATTACH),
      EF: ctx.obj({ F: embedded }),
    }),
  )
  const names = ctx.register(
    ctx.obj({
      EmbeddedFiles: ctx.obj({ Names: [PDFString.of(`${ATTACH}.txt`), filespec] }),
    }),
  )
  doc.catalog.set(PDFName.of('Names'), names)
  doc.catalog.set(PDFName.of('AF'), ctx.obj([filespec]))

  const ocg = ctx.register(ctx.obj({ Type: 'OCG', Name: PDFString.of(LAYER) }))
  doc.catalog.set(
    PDFName.of('OCProperties'),
    ctx.obj({ OCGs: [ocg], D: ctx.obj({ Name: PDFString.of(LAYER), ON: [ocg] }) }),
  )

  doc.catalog.set(
    PDFName.of('PageLabels'),
    ctx.obj({ Nums: [0, ctx.obj({ S: 'D', P: PDFString.of(LABEL) })] }),
  )

  const structElem = ctx.register(
    ctx.obj({ Type: 'StructElem', S: 'P', Alt: PDFString.of(STRUCT) }),
  )
  const structTree = ctx.register(ctx.obj({ Type: 'StructTreeRoot', K: [structElem] }))
  doc.catalog.set(PDFName.of('StructTreeRoot'), structTree)
  doc.catalog.set(PDFName.of('MarkInfo'), ctx.obj({ Marked: true }))

  const openAction = ctx.register(
    ctx.obj({ S: 'JavaScript', JS: PDFString.of(`app.alert("${OPEN_JS}")`) }),
  )
  doc.catalog.set(PDFName.of('OpenAction'), openAction)
  page.node.set(
    PDFName.of('AA'),
    ctx.obj({ O: ctx.obj({ S: 'JavaScript', JS: PDFString.of(`app.alert("${AA_JS}")`) }) }),
  )

  const helvetica = await doc.embedFont(StandardFonts.Helvetica)
  const appearance = ctx.register(
    PDFRawStream.of(
      ctx.obj({
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 120, 20],
        Resources: ctx.obj({ Font: ctx.obj({ F1: helvetica.ref }) }),
      }),
      Buffer.from(`BT /F1 12 Tf 2 6 Td (${ANNOT_BODY}) Tj ET`, 'latin1'),
    ),
  )
  const annotAuthor = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'FreeText',
      Rect: [10, 10, 130, 30],
      T: PDFString.of(ANNOT_AUTHOR),
      Contents: PDFString.of('kept note body'),
      M: PDFString.of('D:20240101000000Z'),
      AP: ctx.obj({ N: appearance }),
    }),
  )
  const annotBody = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'FreeText',
      Rect: [10, 50, 130, 70],
      T: PDFString.of('Kept Author'),
      Contents: PDFString.of(ANNOT_BODY),
      M: PDFString.of('D:20240101000000Z'),
      AP: ctx.obj({ N: appearance }),
    }),
  )
  const annotClean = ctx.register(
    ctx.obj({
      Type: 'Annot',
      Subtype: 'Text',
      Rect: [10, 90, 30, 110],
      T: PDFString.of('Other Author'),
      Contents: PDFString.of('nothing to erase here'),
    }),
  )
  page.node.set(PDFName.of('Annots'), ctx.obj([annotAuthor, annotBody, annotClean]))

  return doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false })
}

/** A single page with no metadata at all, for "nothing to find" cases. */
async function plainFixture(): Promise<Uint8Array> {
  // `updateMetadata: false` keeps pdf-lib from writing a Producer/Creator /Info
  // dictionary of its own; otherwise "nothing to erase" would be a lie.
  const doc = await PDFDocument.create({ updateMetadata: false })
  doc.addPage([200, 200])
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false })
}

/** A document whose only retreat for a value is one of the four verifiers. */
async function rawOnlyFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  doc.catalog.set(PDFName.of('AcmeNote'), PDFString.of(RAW_ONLY))
  return doc.save({ useObjectStreams: false, addDefaultPage: false })
}

async function hexOnlyFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  doc.catalog.set(PDFName.of('AcmeHex'), PDFHexString.fromText(HEX_ONLY))
  return doc.save({ useObjectStreams: false, addDefaultPage: false })
}

async function streamOnlyFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const stream = doc.context.register(
    PDFRawStream.of(
      doc.context.obj({ Filter: 'FlateDecode' }),
      deflateSync(Buffer.from(`${STREAM_ONLY} payload`, 'latin1')),
    ),
  )
  doc.catalog.set(PDFName.of('AcmeStream'), stream)
  return doc.save({ useObjectStreams: false, addDefaultPage: false })
}

/**
 * The value exists only in the text PDFium extracts: the content stream spells
 * every character as a PDF octal escape, so no byte or inflated-stream search
 * can see it.
 */
async function textOnlyFixture(): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const page = doc.addPage([300, 200])
  const ctx = doc.context
  const helvetica = await doc.embedFont(StandardFonts.Helvetica)
  page.node.newFontDictionary('F1', helvetica.ref)
  page.node.addContentStream(
    ctx.register(
      PDFRawStream.of(
        PDFDict.withContext(ctx),
        Buffer.from(`BT /F1 12 Tf 20 100 Td (${octal(TEXT_ONLY)}) Tj ET`, 'latin1'),
      ),
    ),
  )
  return doc.save({ useObjectStreams: false, updateFieldAppearances: false, addDefaultPage: false })
}

describe('scrubPdfResiduals', () => {
  it('erases the /Info fields', async () => {
    const before = await documentFixture()
    expect(byteResiduals(before, [INFO]).hex).toEqual([INFO])

    const { bytes, counts } = await scrubPdfResiduals(before)
    // The fixture sets six fields; pdf-lib adds Creator/Producer it already had
    // plus CreationDate/ModDate when it saves with metadata enabled, so the
    // whole /Info dictionary holds eight entries.
    expect(counts.info).toBe(8)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.context.trailerInfo.Info).toBeUndefined()
    expect(byteResiduals(bytes, [INFO])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [INFO])).clean).toBe(true)
  })

  it('counts every /Info entry it discards, including non-standard keys', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    doc.addPage([200, 200])
    doc.setTitle(INFO)
    dictOf(doc, doc.context.trailerInfo.Info)!.set(PDFName.of('AcmeNote'), PDFString.of(RAW_ONLY))
    const before = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    const { bytes, counts } = await scrubPdfResiduals(before)
    expect(counts.info).toBe(2)
    expect((await verifyNoResiduals(bytes, [INFO, RAW_ONLY])).clean).toBe(true)
  })

  it('erases the XMP metadata stream', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.xmp).toBe(1)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('Metadata'))).toBe(false)
    expect(byteResiduals(bytes, [XMP])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [XMP])).clean).toBe(true)
  })

  it('erases outline titles', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.outlines).toBe(1)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('Outlines'))).toBe(false)
    expect(byteResiduals(bytes, [OUTLINE])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [OUTLINE])).clean).toBe(true)
  })

  it('erases embedded files reached through /Names and /AF', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.attachments).toBe(1)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('Names'))).toBe(false)
    expect(doc.catalog.has(PDFName.of('AF'))).toBe(false)
    expect(byteResiduals(bytes, [ATTACH])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [ATTACH])).clean).toBe(true)
  })

  it('keeps named destinations when it removes attachments', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    const page = doc.addPage([200, 200])
    const embedded = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({ Type: 'EmbeddedFile' }),
        Buffer.from(`${ATTACH} payload`, 'latin1'),
      ),
    )
    const filespec = doc.context.register(
      doc.context.obj({
        Type: 'Filespec',
        F: PDFString.of('note.txt'),
        EF: doc.context.obj({ F: embedded }),
      }),
    )
    doc.catalog.set(
      PDFName.of('Names'),
      doc.context.obj({
        Dests: doc.context.obj({ chapter1: doc.context.obj({ D: [page.ref, 'XYZ', 0, 0, 0] }) }),
        EmbeddedFiles: doc.context.obj({
          Names: [PDFString.of('note.txt'), filespec],
        }),
      }),
    )
    const before = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    const { bytes, counts } = await scrubPdfResiduals(before)
    expect(counts.attachments).toBe(1)
    const reloaded = await PDFDocument.load(bytes, LOAD)
    const names = reloaded.context.lookup(reloaded.catalog.get(PDFName.of('Names')), PDFDict)
    expect(names.has(PDFName.of('Dests'))).toBe(true)
    expect(names.has(PDFName.of('EmbeddedFiles'))).toBe(false)
    expect(byteResiduals(bytes, [ATTACH])).toEqual({ raw: [], hex: [], streams: [] })
  })

  it('erases optional-content layer names', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.layers).toBe(1)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('OCProperties'))).toBe(false)
    expect(byteResiduals(bytes, [LAYER])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [LAYER])).clean).toBe(true)
  })

  it('erases page labels', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.pageLabels).toBe(1)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('PageLabels'))).toBe(false)
    expect(byteResiduals(bytes, [LABEL])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [LABEL])).clean).toBe(true)
  })

  it('drops the whole structure tree and its MarkInfo', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.structTree).toBeGreaterThanOrEqual(1)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('StructTreeRoot'))).toBe(false)
    expect(doc.catalog.has(PDFName.of('MarkInfo'))).toBe(false)
    expect(byteResiduals(bytes, [STRUCT])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [STRUCT])).clean).toBe(true)
  })

  it('erases JavaScript reached through /OpenAction and /AA', async () => {
    const { bytes, counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts.javascript).toBe(2)
    const doc = await PDFDocument.load(bytes, LOAD)
    expect(doc.catalog.has(PDFName.of('OpenAction'))).toBe(false)
    expect(doc.getPages()[0]!.node.has(PDFName.of('AA'))).toBe(false)
    expect(byteResiduals(bytes, [OPEN_JS, AA_JS])).toEqual({ raw: [], hex: [], streams: [] })
    expect((await verifyNoResiduals(bytes, [OPEN_JS, AA_JS])).clean).toBe(true)
  })

  it('reports every count it actually removed', async () => {
    const { counts } = await scrubPdfResiduals(await documentFixture())
    expect(counts).toEqual({
      info: 8,
      xmp: 1,
      outlines: 1,
      attachments: 1,
      layers: 1,
      pageLabels: 1,
      structTree: 2,
      javascript: 2,
    })
  })

  it('leaves a document with nothing to erase byte-identical in content', async () => {
    const before = await plainFixture()
    const { bytes, counts } = await scrubPdfResiduals(before)
    expect(counts).toEqual({
      info: 0,
      xmp: 0,
      outlines: 0,
      attachments: 0,
      layers: 0,
      pageLabels: 0,
      structTree: 0,
      javascript: 0,
    })
    expect((await verifyNoResiduals(bytes, [INFO])).clean).toBe(true)
  })
})

describe('scrubAnnotations', () => {
  it('blanks only the matching fields and keeps the annotation', async () => {
    const before = await documentFixture()
    expect(byteResiduals(before, [ANNOT_AUTHOR, ANNOT_BODY]).raw.length).toBe(2)

    const { bytes, counts } = await scrubAnnotations(before, [ANNOT_AUTHOR, ANNOT_BODY])
    expect(counts.annotations).toBe(2)

    const doc = await PDFDocument.load(bytes, LOAD)
    const annots = doc.getPages()[0]!.node.Annots()
    expect(annots).toBeInstanceOf(PDFArray)
    expect(annots!.size()).toBe(3)

    // Author hit: /T goes, the note body and date stay.
    const author = dictOf(doc, annots!.get(0))
    expect(author!.has(PDFName.of('T'))).toBe(false)
    expect(textOf(author!.get(PDFName.of('Contents')))).toBe('kept note body')
    expect(textOf(author!.get(PDFName.of('M')))).toBe('D:20240101000000Z')

    // Body hit: /Contents goes, the author stays, and the appearance stream that
    // would still draw the erased text goes with it.
    const body = dictOf(doc, annots!.get(1))
    expect(body!.has(PDFName.of('Contents'))).toBe(false)
    expect(body!.has(PDFName.of('AP'))).toBe(false)
    expect(textOf(body!.get(PDFName.of('T')))).toBe('Kept Author')

    // An annotation without a chosen value is untouched.
    const untouched = dictOf(doc, annots!.get(2))
    expect(textOf(untouched!.get(PDFName.of('T')))).toBe('Other Author')
    expect(textOf(untouched!.get(PDFName.of('Contents')))).toBe('nothing to erase here')

    expect(byteResiduals(bytes, [ANNOT_AUTHOR, ANNOT_BODY])).toEqual({
      raw: [],
      hex: [],
      streams: [],
    })
    expect((await verifyNoResiduals(bytes, [ANNOT_AUTHOR, ANNOT_BODY])).clean).toBe(true)
  })

  it('does nothing when no annotation holds a chosen value', async () => {
    const before = await plainFixture()
    const { bytes, counts } = await scrubAnnotations(before, [INFO])
    expect(counts.annotations).toBe(0)
    expect(Buffer.from(bytes).equals(Buffer.from(before))).toBe(true)
  })
})

describe('verifyNoResiduals', () => {
  it('does not trust an ASCII-only scan of a UTF-16BE hex string', async () => {
    // pdf-lib writes /Info strings as UTF-16BE hex strings, so the value is in
    // the file while an ASCII scan of the raw bytes reports nothing.
    const doc = await PDFDocument.create()
    doc.addPage([200, 200])
    doc.setTitle(INFO)
    const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    const asciiOnly = Buffer.from(bytes).toString('latin1').includes(INFO)
    expect(asciiOnly).toBe(false)

    const scan = byteResiduals(bytes, [INFO])
    expect(scan.raw).toEqual([])
    expect(scan.hex).toEqual([INFO])

    const result = await verifyNoResiduals(bytes, [INFO])
    expect(result.clean).toBe(false)
    expect(result.found).toEqual([INFO])
  })

  it('finds a value inside a compressed stream', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    doc.addPage([200, 200])
    const embedded = doc.context.register(
      PDFRawStream.of(
        doc.context.obj({ Type: 'EmbeddedFile', Filter: 'FlateDecode' }),
        deflateSync(Buffer.from(`${COMPRESSED} payload`, 'latin1')),
      ),
    )
    // The file name stays neutral: the sentinel must exist only inside the
    // compressed bytes, never in a raw literal string.
    const filespec = doc.context.register(
      doc.context.obj({
        Type: 'Filespec',
        F: PDFString.of('archive.bin'),
        EF: doc.context.obj({ F: embedded }),
      }),
    )
    doc.catalog.set(
      PDFName.of('Names'),
      doc.context.obj({
        EmbeddedFiles: doc.context.obj({ Names: [PDFString.of('archive.bin'), filespec] }),
      }),
    )
    const before = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    expect(byteResiduals(before, [COMPRESSED]).raw).toEqual([])
    expect(byteResiduals(before, [COMPRESSED]).streams).toEqual([COMPRESSED])
    const unscrubbed = await verifyNoResiduals(before, [COMPRESSED])
    expect(unscrubbed.clean).toBe(false)
    expect(unscrubbed.found).toEqual([COMPRESSED])

    const { bytes, counts } = await scrubPdfResiduals(before)
    expect(counts.attachments).toBe(1)
    const scrubbed = await verifyNoResiduals(bytes, [COMPRESSED])
    expect(scrubbed).toEqual({ clean: true, found: [] })
  })

  it('needs all four methods to agree before it calls a file clean', async () => {
    const cases: Array<[string, Uint8Array, string]> = [
      ['raw bytes', await rawOnlyFixture(), RAW_ONLY],
      ['UTF-16BE hex string', await hexOnlyFixture(), HEX_ONLY],
      ['compressed stream', await streamOnlyFixture(), STREAM_ONLY],
      ['PDFium text extraction', await textOnlyFixture(), TEXT_ONLY],
    ]
    for (const [where, bytes, value] of cases) {
      const result = await verifyNoResiduals(bytes, [value])
      expect(result.clean, where).toBe(false)
      expect(result.found, where).toEqual([value])
    }

    // The text-only fixture really is invisible to the three byte methods, so
    // the fourth method has to be doing the work.
    const textOnly = await textOnlyFixture()
    expect(byteResiduals(textOnly, [TEXT_ONLY])).toEqual({ raw: [], hex: [], streams: [] })

    const clean = await verifyNoResiduals(await plainFixture(), [TEXT_ONLY])
    expect(clean).toEqual({ clean: true, found: [] })
  })

  it('matches a value that survives with whitespace or hyphens removed', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([200, 200])
    doc.setTitle('01012345678')
    const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    const result = await verifyNoResiduals(bytes, [PHONE])
    expect(result.clean).toBe(false)
    expect(result.found).toEqual([PHONE])
  })

  it('matches a hyphenated value when the caller supplied no hyphens', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false })
    doc.addPage([200, 200])
    doc.setTitle('010-1234-5678')
    const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    const result = await verifyNoResiduals(bytes, [PHONE])
    expect(result.clean).toBe(false)
    expect(result.found).toEqual([PHONE])
  })

  it('does not read a short number into the digits of the file itself', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([3215, 321])
    const bytes = await doc.save({ useObjectStreams: false })
    expect(Buffer.from(bytes).toString('latin1')).toContain('3215')
    expect(await verifyNoResiduals(bytes, ['3-2-15'])).toEqual({ clean: true, found: [] })
  })

  it('returns each found value once, in the order asked', async () => {
    const doc = await PDFDocument.create()
    doc.addPage([200, 200])
    doc.catalog.set(PDFName.of('AcmeNote'), PDFString.of(RAW_ONLY))
    const bytes = await doc.save({ useObjectStreams: false, addDefaultPage: false })

    const result = await verifyNoResiduals(bytes, [RAW_ONLY, INFO, RAW_ONLY])
    expect(result.found).toEqual([RAW_ONLY])
  })
})
