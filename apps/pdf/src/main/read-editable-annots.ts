/**
 * Saved annotations in an editable shape (spec S12, S11, S13 "margins"): the
 * pen, shape and text-box annotations of the asked pages, plus each page's
 * margin record, as the read model in ../shared/saved-annots.ts.
 *
 * Reading only; the bytes are not changed. Runs on pdf-lib alone, so the PC
 * main process (`pdf:saved-annots`) and the phone's engine worker
 * (`readSavedAnnots`) call the same code.
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
  decodePDFRawStream,
  type PDFObject,
  type PDFPage,
} from 'pdf-lib'
import { isLockedAnnot } from '../shared/saved-annots'
import type {
  PdfRect,
  Rgb,
  SavedEditableAnnot,
  SavedFreeTextRead,
  SavedInkRead,
  SavedMarginAnnot,
  SavedPageAnnots,
  SavedShapeRead,
  SavedShapeSubtype,
} from '../shared/saved-annots'
import { annotsOf, drawsMeasureLabel, pdfTextOf } from './annot-write'
import { readFreeTextAnnots } from './freetext-annot'
import { readInkAnnots } from './ink-annot'
import { marginBoxChanged, marginTest, readOriginalBox } from './page-margin'
import { decryptDocument } from './pdf-crypt'
import { hasSignatureMark } from './signature-mark'

const SHAPE_SUBTYPES: Readonly<Record<string, SavedShapeSubtype>> = {
  Square: 'square',
  Circle: 'circle',
  Line: 'line',
  Polygon: 'polygon',
  PolyLine: 'polyline',
}

export interface ReadEditableAnnotsOptions {
  /** The session's user password of a protected file */
  password?: string
}

/**
 * The asked pages that exist, each once, in the asked order. A protected file
 * answers none without `password` (its strings cannot be read without the key);
 * a wrong password throws like the save does. A file pdf-lib cannot read
 * answers none.
 */
export async function readEditableAnnots(
  bytes: Uint8Array,
  pages: readonly number[],
  options: ReadEditableAnnotsOptions = {},
): Promise<SavedPageAnnots[]> {
  const doc = await openForReading(bytes, options)
  return doc ? readEditableAnnotsOf(doc, pages) : []
}

/** The document in its plain form; null when it cannot be read (see readEditableAnnots) */
async function openForReading(
  bytes: Uint8Array,
  options: ReadEditableAnnotsOptions,
): Promise<PDFDocument | null> {
  let doc: PDFDocument
  try {
    doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })
  } catch {
    return null
  }
  if (doc.isEncrypted) {
    if (options.password === undefined) return null
    const opened = await decryptDocument(bytes, options.password)
    try {
      doc = await PDFDocument.load(opened.bytes, { updateMetadata: false })
    } catch {
      return null
    }
  }
  return doc
}

/** How long reading every page may hold the process before it lets others run */
const READ_ALL_SLICE_MS = 12

/**
 * readEditableAnnots for every page of the file, keyed by page index: one parse answers
 * all later questions about it (saved-annots-cache.ts).
 */
export async function readAllEditableAnnots(
  bytes: Uint8Array,
  options: ReadEditableAnnotsOptions = {},
): Promise<Map<number, SavedPageAnnots>> {
  const out = new Map<number, SavedPageAnnots>()
  const doc = await openForReading(bytes, options)
  if (!doc) return out
  let since = Date.now()
  for (let pageIndex = 0; pageIndex < doc.getPageCount(); pageIndex++) {
    out.set(pageIndex, readPage(doc, pageIndex))
    if (Date.now() - since < READ_ALL_SLICE_MS) continue
    await new Promise((resolve) => setTimeout(resolve))
    since = Date.now()
  }
  return out
}

/** readEditableAnnots on an already loaded (plain) document */
export function readEditableAnnotsOf(
  doc: PDFDocument,
  pages: readonly number[],
): SavedPageAnnots[] {
  const count = doc.getPageCount()
  const seen = new Set<number>()
  const out: SavedPageAnnots[] = []
  for (const pageIndex of pages) {
    if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= count) continue
    if (seen.has(pageIndex)) continue
    seen.add(pageIndex)
    out.push(readPage(doc, pageIndex))
  }
  return out
}

interface AnnotEntry {
  ref: PDFRef | null
  dict: PDFDict
}

function pageEntries(doc: PDFDocument, page: PDFPage): AnnotEntry[] {
  const annots = annotsOf(page)
  if (!annots) return []
  const out: AnnotEntry[] = []
  for (let i = 0; i < annots.size(); i++) {
    const raw = annots.get(i)
    const dict = doc.context.lookup(raw)
    if (dict instanceof PDFDict) out.push({ ref: raw instanceof PDFRef ? raw : null, dict })
  }
  return out
}

/** A page too malformed to read answers nothing of its own and leaves the others readable */
function readPage(doc: PDFDocument, pageIndex: number): SavedPageAnnots {
  try {
    return readWholePage(doc, pageIndex)
  } catch (err) {
    console.warn(`[pdf] saved annotations of page ${pageIndex + 1} could not be read:`, err)
    return { pageIndex, annots: [], originalBox: null, marginBoxChanged: false, marginAnnots: [] }
  }
}

function subtypeOf(dict: PDFDict): string | undefined {
  const subtype = dict.lookup(PDFName.of('Subtype'))
  return subtype instanceof PDFName ? subtype.decodeText() : undefined
}

function readWholePage(doc: PDFDocument, pageIndex: number): SavedPageAnnots {
  const page = doc.getPage(pageIndex)
  const entries = pageEntries(doc, page)
  const repliedTo = new Set<number>()
  for (const { dict } of entries) {
    const irt = dict.get(PDFName.of('IRT'))
    if (irt instanceof PDFRef) repliedTo.add(irt.objectNumber)
  }

  const inks = new Map(readInkAnnots(doc, pageIndex).map((a) => [a.objNum, a]))
  const texts = new Map(readFreeTextAnnots(doc, pageIndex).map((a) => [a.objNum, a]))

  const annots: SavedEditableAnnot[] = []
  for (const { ref, dict } of entries) {
    if (!ref || isInvisible(doc, dict)) continue
    const objNum = ref.objectNumber
    const ink = inks.get(objNum)
    if (ink) {
      const { inkHighlight, ...rest } = ink
      const opacity = opacityOf(doc, dict)
      annots.push({
        ...rest,
        type: 'ink',
        pageIndex,
        inkHighlight,
        ...lockOf(doc, dict),
        ...(opacity !== undefined ? { opacity } : appearanceSeeThrough(doc, dict)),
      })
      continue
    }
    const text = texts.get(objNum)
    if (text) {
      annots.push({
        ...text,
        type: 'freetext',
        signature: signatureOf(dict),
        ...lockOf(doc, dict),
        ...textRotationOf(doc, dict),
      })
      continue
    }
    const shape = readShape(doc, dict, pageIndex, objNum, repliedTo.has(objNum))
    if (shape) annots.push(shape)
  }

  const original = readOriginalBox(page)
  const marginAnnots: SavedMarginAnnot[] = []
  if (original) {
    const inMargin = marginTest(page, original)
    for (const { ref, dict } of entries) {
      const subtype = subtypeOf(dict)
      if (!subtype || subtype === 'Popup') continue
      const rect = numbersOf(doc, dict.get(PDFName.of('Rect')))
      if (!rect || rect.length !== 4) continue
      const box = normalized(rect as PdfRect)
      if (!inMargin(box)) continue
      const objNum = ref ? ref.objectNumber : null
      marginAnnots.push({ objNum, subtype, rect: box, ...lockOf(doc, dict) })
    }
  }

  return {
    pageIndex,
    annots,
    originalBox: original
      ? { mediaBox: original.mediaBox, cropBox: original.cropBox, expanded: original.expanded }
      : null,
    marginBoxChanged: marginBoxChanged(page),
    marginAnnots,
  }
}

function readShape(
  doc: PDFDocument,
  dict: PDFDict,
  pageIndex: number,
  objNum: number,
  hasReplies: boolean,
): SavedShapeRead | null {
  const subtypeName = subtypeOf(dict)
  const type = subtypeName ? SHAPE_SUBTYPES[subtypeName] : undefined
  if (!type) return null
  const rawRect = numbersOf(doc, dict.get(PDFName.of('Rect')))
  if (!rawRect || rawRect.length !== 4) return null
  const rect = normalized(rawRect as PdfRect)
  const width = widthOf(doc, dict)

  let points: number[] | undefined
  if (type === 'square' || type === 'circle') {
    // /RD says where the shape sits; without it the appearance does (this app's
    // writer pads /Rect by width + 2 and writes no /RD), and failing both the
    // border is taken to lie inside /Rect
    const read = numbersOf(doc, dict.get(PDFName.of('RD')))
    const rd = read?.length === 4 ? read : undefined
    // /RD runs left, top, right, bottom, but some writers put the bottom second: when the
    // two differ, what the appearance draws settles it
    const drawn = rd && rd[1] === rd[3] ? null : appearanceShapeBox(doc, dict, rect)
    const [l, t, r, b] = rd ?? [width / 2, width / 2, width / 2, width / 2]
    const inset: PdfRect = [rect[0] + l!, rect[1] + b!, rect[2] - r!, rect[3] - t!]
    // an inset wider than the rect leaves the rect itself
    points = drawn ?? (inset[0] <= inset[2] && inset[1] <= inset[3] ? inset : [...rect])
  } else if (type === 'line') {
    const l = numbersOf(doc, dict.get(PDFName.of('L')))
    if (l && l.length === 4) points = l
  } else {
    const v = numbersOf(doc, dict.get(PDFName.of('Vertices')))
    if (v && v.length >= 4 && v.length % 2 === 0) points = v
  }
  if (!points) return null

  const out: SavedShapeRead = {
    type,
    pageIndex,
    objNum,
    rect,
    hasReplies,
    signature: signatureOf(dict),
    ...lockOf(doc, dict),
    color: colorOf(numbersOf(doc, dict.get(PDFName.of('C')))),
    interiorColor: colorOf(numbersOf(doc, dict.get(PDFName.of('IC')))),
    width,
    points,
  }
  if (type === 'line' || type === 'polyline') {
    const value = dict.lookup(PDFName.of('LE'))
    const le = value instanceof PDFArray ? value : undefined
    const names = le?.asArray().map((n) => (n instanceof PDFName ? n.decodeText() : null))
    if (names && names.length === 2 && names[0] && names[1]) out.lineEndings = [names[0], names[1]]
    else if (type === 'line' && !le && drawsOwnArrow(doc, dict))
      out.lineEndings = ['None', 'OpenArrow']
  }
  const opacity = opacityOf(doc, dict)
  if (opacity !== undefined) out.opacity = opacity
  const contents = textOf(doc, dict.get(PDFName.of('Contents')))
  if (contents) out.contents = contents
  if (
    type === 'line' &&
    contents &&
    drawsMeasureLabel(normalAppearance(doc, dict)?.content ?? '', contents)
  )
    out.measure = true
  const author = textOf(doc, dict.get(PDFName.of('T')))
  if (author !== undefined) out.authorRaw = author
  const created = textOf(doc, dict.get(PDFName.of('CreationDate')))
  if (created !== undefined) out.creationDateRaw = created
  return out
}

type Matrix = [number, number, number, number, number, number]

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0]

/** m × n: first m, then n (PDF row-vector order) */
function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ]
}

const apply = (m: Matrix, x: number, y: number): [number, number] => [
  m[0] * x + m[2] * y + m[4],
  m[1] * x + m[3] * y + m[5],
]

const PATH_TOKEN =
  /\/[^\s/[\]()<>{}%]+|\((?:\\.|[^\\)])*\)|<<|>>|<[^>]*>|\[|\]|[+-]?(?:\d+\.?\d*|\.\d+)|[A-Za-z'"*]+|%[^\r\n]*/g

/**
 * The bounds of the path points an appearance content stream draws, in its own
 * space (form space): rectangle corners (re) and on-curve points (m, l, c, v, y),
 * through q/Q and cm. On-curve points are the extremes of a four-curve ellipse,
 * which is how ellipses are written. Null when it draws no path or holds an
 * inline image.
 */
function pathBounds(content: string): PdfRect | null {
  let ctm: Matrix = IDENTITY
  const stack: Matrix[] = []
  let nums: number[] = []
  let box: PdfRect | null = null
  const add = (x: number, y: number) => {
    const [px, py] = apply(ctm, x, y)
    if (!Number.isFinite(px) || !Number.isFinite(py)) return
    box = box
      ? [Math.min(box[0], px), Math.min(box[1], py), Math.max(box[2], px), Math.max(box[3], py)]
      : [px, py, px, py]
  }
  for (const [token] of content.matchAll(PATH_TOKEN)) {
    const n = Number(token)
    if (token !== '' && !Number.isNaN(n) && /^[-+.\d]/.test(token)) {
      nums.push(n)
      continue
    }
    const at = (k: number) => nums.slice(nums.length - k)
    switch (token) {
      case 'BI':
        return null
      case 'q':
        stack.push(ctm)
        break
      case 'Q':
        ctm = stack.pop() ?? IDENTITY
        break
      case 'cm':
        if (nums.length >= 6) ctm = multiply(at(6) as Matrix, ctm)
        break
      case 're':
        if (nums.length >= 4) {
          const [x, y, w, h] = at(4) as [number, number, number, number]
          add(x, y)
          add(x + w, y)
          add(x, y + h)
          add(x + w, y + h)
        }
        break
      case 'm':
      case 'l':
        if (nums.length >= 2) add(...(at(2) as [number, number]))
        break
      case 'c':
        if (nums.length >= 6) add(...(at(2) as [number, number]))
        break
      case 'v':
      case 'y':
        if (nums.length >= 4) add(...(at(2) as [number, number]))
        break
    }
    nums = []
  }
  return box
}

/** The normal appearance stream and its content; null when there is no readable one */
function normalAppearance(
  doc: PDFDocument,
  dict: PDFDict,
): { stream: PDFRawStream; content: string } | null {
  const ap = dictOf(doc, dict.get(PDFName.of('AP')))
  const stream = resolved(doc, ap?.get(PDFName.of('N')))
  if (!(stream instanceof PDFRawStream)) return null
  const content = decoded(stream)
  return content === undefined ? null : { stream, content }
}

/** The stream's data as text; undefined when its filters cannot be undone */
function decoded(stream: PDFRawStream): string | undefined {
  try {
    return new TextDecoder('latin1').decode(decodePDFRawStream(stream).decode())
  } catch {
    return undefined
  }
}

/**
 * The line's appearance is the arrow this app's writer draws (save-pdf.ts addDrawing): a
 * shaft and two equal head strokes going back from its end, and nothing else. That writer
 * names no /LE, so the drawing is all that tells its arrows from plain lines. Only the
 * stream is looked at: an in-place move shifts /L and leaves the stream where it was.
 */
function drawsOwnArrow(doc: PDFDocument, dict: PDFDict): boolean {
  const content = normalAppearance(doc, dict)?.content
  if (!content) return false
  const N = String.raw`(-?[\d.]+)`
  const segment = new RegExp(`^${N} ${N} m ${N} ${N} l S$`)
  const [style, ...rows] = content.trim().split(/\s*[\r\n]+\s*/)
  if (!/ RG$/.test(style!) || rows.length !== 3) return false
  const segments = rows.map((row) => segment.exec(row)?.slice(1).map(Number))
  const [shaft, left, right] = segments
  if (!shaft || !left || !right) return false
  const [fx, fy, tx, ty] = shaft as [number, number, number, number]
  const heads = [left, right].map(([ax, ay, bx, by]) => ({
    atTip: ax === tx && ay === ty,
    length: Math.hypot(bx! - tx, by! - ty),
    back: (bx! - tx) * (fx - tx) + (by! - ty) * (fy - ty) > 0,
  }))
  return (
    heads.every((h) => h.atTip && h.back) && Math.abs(heads[0]!.length - heads[1]!.length) < 0.1
  )
}

const round2 = (v: number): number => Math.round(v * 100) / 100

/**
 * The square's or circle's box from its normal appearance: the path bounds mapped
 * through the form's /Matrix and then onto /Rect the way viewers place an
 * appearance (its transformed /BBox stretched to /Rect). Null when there is no
 * usable appearance stream.
 */
function appearanceShapeBox(doc: PDFDocument, dict: PDFDict, rect: PdfRect): PdfRect | null {
  const appearance = normalAppearance(doc, dict)
  if (!appearance) return null
  const { stream, content } = appearance
  const bounds = pathBounds(content)
  if (!bounds) return null
  const bbox = numbersOf(doc, stream.dict.get(PDFName.of('BBox')))
  if (!bbox || bbox.length !== 4) return null
  const m = numbersOf(doc, stream.dict.get(PDFName.of('Matrix')))
  const matrix: Matrix = m && m.length === 6 ? (m as Matrix) : IDENTITY
  const corners = (b: PdfRect): PdfRect => {
    const pts = [
      apply(matrix, b[0], b[1]),
      apply(matrix, b[2], b[1]),
      apply(matrix, b[0], b[3]),
      apply(matrix, b[2], b[3]),
    ]
    const xs = pts.map((p) => p[0])
    const ys = pts.map((p) => p[1])
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
  }
  const shown = corners(bbox as PdfRect)
  const drawn = corners(bounds)
  const sw = shown[2] - shown[0]
  const sh = shown[3] - shown[1]
  if (!(sw > 0) || !(sh > 0)) return null
  const sx = (rect[2] - rect[0]) / sw
  const sy = (rect[3] - rect[1]) / sh
  const box: PdfRect = [
    round2(rect[0] + (drawn[0] - shown[0]) * sx),
    round2(rect[1] + (drawn[1] - shown[1]) * sy),
    round2(rect[0] + (drawn[2] - shown[0]) * sx),
    round2(rect[1] + (drawn[3] - shown[1]) * sy),
  ]
  return box[0] < box[2] && box[1] < box[3] ? box : null
}

/**
 * /F has Hidden or NoView: nothing of it shows on the page, so the eraser and the lasso
 * must not reach it. (Remove margin still lists it: it lies in the margin all the same.)
 */
function isInvisible(doc: PDFDocument, dict: PDFDict): boolean {
  return ((numberOf(doc, dict.get(PDFName.of('F'))) ?? 0) & (2 | 32)) !== 0
}

function lockOf(doc: PDFDocument, dict: PDFDict): { locked?: true } {
  return isLockedAnnot(numberOf(doc, dict.get(PDFName.of('F')))) ? { locked: true } : {}
}

/** SavedFreeTextRead.textRotation; a slanted text counts as the nearest quarter turn */
function textRotationOf(doc: PDFDocument, dict: PDFDict): Pick<SavedFreeTextRead, 'textRotation'> {
  const stream = resolved(doc, dictOf(doc, dict.get(PDFName.of('AP')))?.get(PDFName.of('N')))
  const m =
    stream instanceof PDFStream ? numbersOf(doc, stream.dict.get(PDFName.of('Matrix'))) : undefined
  const quarter = (degrees: number) => (((Math.round(degrees / 90) * 90) % 360) + 360) % 360
  // pdf.js turns the text inside the stream: its /Matrix only shifts, and /Rotate has the turn
  const turn =
    (m?.length === 6 ? quarter((Math.atan2(m[1]!, m[0]!) * 180) / Math.PI) : 0) ||
    quarter(numberOf(doc, dict.get(PDFName.of('Rotate'))) ?? 0)
  return turn === 90 || turn === 180 || turn === 270 ? { textRotation: turn } : {}
}

function signatureOf(dict: PDFDict): boolean {
  return hasSignatureMark(dict) || dict.get(PDFName.of('GenOfficeFormField')) !== undefined
}

function resolved(doc: PDFDocument, value: PDFObject | undefined): PDFObject | undefined {
  return value instanceof PDFRef ? doc.context.lookup(value) : value
}

function dictOf(doc: PDFDocument, value: PDFObject | undefined): PDFDict | undefined {
  const dict = resolved(doc, value)
  return dict instanceof PDFDict ? dict : undefined
}

function numberOf(doc: PDFDocument, value: PDFObject | undefined): number | undefined {
  const v = resolved(doc, value)
  return v instanceof PDFNumber && Number.isFinite(v.asNumber()) ? v.asNumber() : undefined
}

/** A numeric array, or undefined when it is missing or any entry is not a number */
function numbersOf(doc: PDFDocument, value: PDFObject | undefined): number[] | undefined {
  const array = resolved(doc, value)
  if (!(array instanceof PDFArray)) return undefined
  const out: number[] = []
  for (const entry of array.asArray()) {
    const n = numberOf(doc, entry)
    if (n === undefined) return undefined
    out.push(n)
  }
  return out
}

function textOf(doc: PDFDocument, value: PDFObject | undefined): string | undefined {
  return pdfTextOf(resolved(doc, value))
}

/** /C or /IC as RGB (gray and CMYK converted); null when absent or empty */
function colorOf(components: number[] | undefined): Rgb | null {
  if (components?.length === 3) return [components[0]!, components[1]!, components[2]!]
  if (components?.length === 1) return [components[0]!, components[0]!, components[0]!]
  if (components?.length === 4) {
    const [c, m, y, k] = components as [number, number, number, number]
    return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]
  }
  return null
}

function widthOf(doc: PDFDocument, dict: PDFDict): number {
  const bs = resolved(doc, dict.get(PDFName.of('BS')))
  const bsWidth = bs instanceof PDFDict ? numberOf(doc, bs.get(PDFName.of('W'))) : undefined
  if (bsWidth !== undefined) return bsWidth
  const border = numbersOf(doc, dict.get(PDFName.of('Border')))
  if (border && border.length >= 3) return border[2]!
  return 1
}

/** /CA when it is a number below 1 (and not below 0) */
function opacityOf(doc: PDFDocument, dict: PDFDict): number | undefined {
  const ca = numberOf(doc, dict.get(PDFName.of('CA')))
  return ca !== undefined && ca >= 0 && ca < 1 ? ca : undefined
}

/**
 * What the graphics states the ink's appearance uses say about the text below it. Not every
 * app repeats in /CA how it drew the stroke, and viewers go by the appearance.
 */
function appearanceSeeThrough(
  doc: PDFDocument,
  dict: PDFDict,
): Pick<SavedInkRead, 'opacity' | 'blended'> {
  let opacity = 1
  let blended = false
  const seen = new Set<PDFRawStream>()
  // some writers put the strokes in a form of their own
  const look = (stream: PDFRawStream): void => {
    seen.add(stream)
    const resources = dictOf(doc, stream.dict.get(PDFName.of('Resources')))
    const states = dictOf(doc, resources?.get(PDFName.of('ExtGState')))
    const forms = dictOf(doc, resources?.get(PDFName.of('XObject')))
    if (!states && !forms) return
    for (const [, name, op] of (decoded(stream) ?? '').matchAll(
      /\/([^\s/[\]()<>{}%]+)\s+(gs|Do)\b/g,
    )) {
      const used = resolved(doc, (op === 'gs' ? states : forms)?.get(PDFName.of(name!)))
      if (used instanceof PDFRawStream) {
        if (!seen.has(used)) look(used)
      } else if (used instanceof PDFDict) {
        for (const key of ['ca', 'CA']) {
          const alpha = numberOf(doc, used.get(PDFName.of(key)))
          if (alpha !== undefined && alpha >= 0) opacity = Math.min(opacity, alpha)
        }
        const mode = resolved(doc, used.get(PDFName.of('BM')))
        const modes = mode instanceof PDFArray ? mode.asArray() : [mode]
        blended ||= modes.some((m) => m === PDFName.of('Multiply') || m === PDFName.of('Darken'))
      }
    }
  }
  const stream = resolved(doc, dictOf(doc, dict.get(PDFName.of('AP')))?.get(PDFName.of('N')))
  if (stream instanceof PDFRawStream) look(stream)
  return { ...(opacity < 1 ? { opacity } : {}), ...(blended ? { blended: true } : {}) }
}

function normalized([x1, y1, x2, y2]: PdfRect): PdfRect {
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)]
}
