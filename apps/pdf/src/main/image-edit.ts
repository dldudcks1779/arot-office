import { nativeImage } from 'electron'
import { PDFDocument } from 'pdf-lib'
import {
  FPDF_PAGEOBJ_TEXT,
  chainPdfium,
  eraseTextRuns,
  loadPdfium,
  saveDoc,
  withDocument,
} from './text-edit'
import type { Pdfium } from './text-edit'
import { createStrokeCtmFixer } from './stroke-ctm'
import type { StrokeCtmFixer } from './stroke-ctm'
import {
  SHARED_TEMPLATE_IMAGE_REASON,
  chainIsExclusive,
  formDrawTree,
  liftOutOfForms,
  transformRect,
  walkPageText,
} from './form-text'
import type { FormChain, FormDrawTree } from './form-text'
import type {
  ImageEditFailure,
  ImageEditInput,
  PageImageRef,
  PagePreviewRequest,
  PagePreviewResult,
} from '../shared/ipc'

const FPDF_PAGEOBJ_PATH = 2
const FPDF_PAGEOBJ_IMAGE = 3
const FPDF_PAGEOBJ_SHADING = 4
const FPDF_PAGEOBJ_FORM = 5
const FPDF_BITMAP_BGRA = 4
/** Minimum width and height (pt) for a filled path to count as an opaque cover rather than a rule */
const MIN_COVER_PT = 3

type PdfiumWithPathMode = Pdfium & {
  _FPDFPath_GetDrawMode?(path: number, fillMode: number, stroke: number): number
}

type Rect = readonly [number, number, number, number]

interface PageObj {
  obj: number
  index: number
  type: number
  bounds: [number, number, number, number]
}

/** An image object, page-owned or drawn inside a Form XObject (bounds in page space) */
interface ImageObj {
  obj: number
  /** Page object index; for template images, their top-level ancestor's */
  index: number
  bounds: [number, number, number, number]
  chain: FormChain
  ordinals: readonly number[]
}

function collectObjects(m: Pdfium, page: number): PageObj[] {
  const out: PageObj[] = []
  const bl = m._malloc(4)
  const bb = m._malloc(4)
  const br = m._malloc(4)
  const bt = m._malloc(4)
  const count = m._FPDFPage_CountObjects(page)
  for (let i = 0; i < count; i++) {
    const obj = m._FPDFPage_GetObject(page, i)
    if (!m._FPDFPageObj_GetBounds(obj, bl, bb, br, bt)) continue
    out.push({
      obj,
      index: i,
      type: m._FPDFPageObj_GetType(obj),
      bounds: [m.HEAPF32[bl >> 2]!, m.HEAPF32[bb >> 2]!, m.HEAPF32[br >> 2]!, m.HEAPF32[bt >> 2]!],
    })
  }
  for (const p of [bl, bb, br, bt]) m._free(p)
  return out
}

function collectImages(m: Pdfium, page: number): ImageObj[] {
  const out: ImageObj[] = []
  const bl = m._malloc(4)
  const bb = m._malloc(4)
  const br = m._malloc(4)
  const bt = m._malloc(4)
  walkPageText(m, page, FPDF_PAGEOBJ_IMAGE, ({ obj, chain, ordinals, topIndex, toPage }) => {
    if (!m._FPDFPageObj_GetBounds(obj, bl, bb, br, bt)) return
    const local: [number, number, number, number] = [
      m.HEAPF32[bl >> 2]!,
      m.HEAPF32[bb >> 2]!,
      m.HEAPF32[br >> 2]!,
      m.HEAPF32[bt >> 2]!,
    ]
    out.push({
      obj,
      index: topIndex,
      bounds: chain.length > 0 ? transformRect(local, toPage) : local,
      chain,
      ordinals,
    })
  })
  for (const p of [bl, bb, br, bt]) m._free(p)
  return out
}

/** Bounds travel renderer→main unchanged, so matching is tight; the tolerance only
    absorbs float32 round-trips. Closest candidate within tolerance wins. */
const MATCH_TOL = 2

function matchImage(objects: ImageObj[], rect: Rect): ImageObj | null {
  let best: ImageObj | null = null
  let bestD = Infinity
  for (const o of objects) {
    const d = Math.max(
      Math.abs(o.bounds[0] - rect[0]),
      Math.abs(o.bounds[1] - rect[1]),
      Math.abs(o.bounds[2] - rect[2]),
      Math.abs(o.bounds[3] - rect[3]),
    )
    if (d <= MATCH_TOL && d < bestD) {
      best = o
      bestD = d
    }
  }
  return best
}

const rectsOverlap = (a: Rect, b: Rect): boolean =>
  a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/** Index just above the topmost picture (an image, or a Form XObject a scanner
    wrapped it in) under `rect`: where a patch over a scan's ink belongs. Undefined
    when no picture lies under it. */
const abovePictureIndex = (objects: PageObj[], rect: Rect): number | undefined => {
  let top: number | undefined
  for (const o of objects) {
    if (o.type !== FPDF_PAGEOBJ_IMAGE && o.type !== FPDF_PAGEOBJ_FORM) continue
    if (!rectsOverlap(o.bounds, rect)) continue
    if (top === undefined || o.index > top) top = o.index
  }
  return top === undefined ? undefined : top + 1
}

const firstTextIndex = (objects: PageObj[]): number | undefined =>
  objects.find((o) => o.type === FPDF_PAGEOBJ_TEXT)?.index

interface CoverScratch {
  fillMode: number
  stroke: number
  r: number
  g: number
  b: number
  a: number
}

function allocCoverScratch(m: Pdfium): CoverScratch {
  return {
    fillMode: m._malloc(4),
    stroke: m._malloc(4),
    r: m._malloc(4),
    g: m._malloc(4),
    b: m._malloc(4),
    a: m._malloc(4),
  }
}

function freeCoverScratch(m: Pdfium, s: CoverScratch): void {
  for (const p of [s.fillMode, s.stroke, s.r, s.g, s.b, s.a]) m._free(p)
}

function isFilledVisiblePath(m: Pdfium, obj: number, s: CoverScratch, bounds?: Rect): boolean {
  if (bounds && (bounds[2] - bounds[0] < MIN_COVER_PT || bounds[3] - bounds[1] < MIN_COVER_PT)) {
    return false
  }
  const getDrawMode = (m as PdfiumWithPathMode)._FPDFPath_GetDrawMode
  if (getDrawMode && getDrawMode(obj, s.fillMode, s.stroke)) {
    if (m.HEAP32[s.fillMode >> 2] === 0) return false
  }
  if (m._FPDFPageObj_GetFillColor(obj, s.r, s.g, s.b, s.a)) {
    if (m.HEAP32[s.a >> 2] === 0) return false
  }
  return true
}

function formHasCover(m: Pdfium, formObj: number, s: CoverScratch, depth = 0): boolean {
  if (depth > 8) return true
  const count = m._FPDFFormObj_CountObjects(formObj)
  for (let i = 0; i < count; i++) {
    const child = m._FPDFFormObj_GetObject(formObj, i)
    const type = m._FPDFPageObj_GetType(child)
    if (type === FPDF_PAGEOBJ_IMAGE || type === FPDF_PAGEOBJ_SHADING) return true
    if (type === FPDF_PAGEOBJ_PATH && isFilledVisiblePath(m, child, s)) return true
    if (type === FPDF_PAGEOBJ_FORM && formHasCover(m, child, s, depth + 1)) return true
  }
  return false
}

function isCoverObject(m: Pdfium, o: PageObj, s: CoverScratch): boolean {
  if (o.type === FPDF_PAGEOBJ_IMAGE || o.type === FPDF_PAGEOBJ_SHADING) return true
  if (o.type === FPDF_PAGEOBJ_PATH) return isFilledVisiblePath(m, o.obj, s, o.bounds)
  if (o.type === FPDF_PAGEOBJ_FORM) return formHasCover(m, o.obj, s)
  return false
}

/**
 * Target index for an image placed "below text" at `rect`: never earlier than the
 * page's first text object, and above the last non-text cover (filled path, picture,
 * shading, or graphics Form XObject) overlapping `rect`. This keeps stamps visible
 * over table-cell fills drawn after header text while remaining below text painted
 * on top of those fills. Returns undefined when the page has no text (plain append).
 */
function belowTextIndex(m: Pdfium, objects: PageObj[], rect: Rect): number | undefined {
  const textIdx = firstTextIndex(objects)
  if (textIdx === undefined) return undefined
  const s = allocCoverScratch(m)
  try {
    let lastCover: number | undefined
    for (const o of objects) {
      if (o.type === FPDF_PAGEOBJ_TEXT) continue
      if (!rectsOverlap(o.bounds, rect)) continue
      if (isCoverObject(m, o, s)) lastCover = o.index
    }
    return lastCover === undefined ? textIdx : Math.max(textIdx, lastCover + 1)
  } finally {
    freeCoverScratch(m, s)
  }
}

/** Lazy per-document census of how often each Form XObject is painted */
type FormExclusive = (pageIndex: number, img: ImageObj) => Promise<boolean>

function formExclusivity(bytes: Uint8Array): FormExclusive {
  let tree: Promise<FormDrawTree> | null = null
  return async (pageIndex, img) => {
    if (img.chain.length === 0) return true
    tree ??= formDrawTree(bytes)
    return chainIsExclusive(await tree, pageIndex, img.ordinals)
  }
}

interface EditGuard {
  exclusive: FormExclusive
  pageIndex: number
  strokeFixer: StrokeCtmFixer
}

/** Locate the image under `rect`; a template image is lifted to page level first (as
    the text path does) so the page-owned ops below apply unchanged. Without an
    exclusivity check (preview/render on an in-memory copy) the lift is unconditional. */
async function resolveImage(
  m: Pdfium,
  page: number,
  rect: Rect,
  guard?: EditGuard,
): Promise<ImageObj> {
  const target = matchImage(collectImages(m, page), rect)
  if (!target) throw new Error('the image could not be located on the page')
  if (target.chain.length > 0) {
    if (guard && !(await guard.exclusive(guard.pageIndex, target))) {
      throw new Error(SHARED_TEMPLATE_IMAGE_REASON)
    }
    if (guard) {
      await guard.strokeFixer.prepareFormChain(m, guard.pageIndex, target.chain, target.ordinals)
    }
    liftOutOfForms(m, page, target.obj, target.chain)
    target.chain = []
  }
  return target
}

/** Decode a PNG/JPEG into straight-alpha BGRA (pdfium splits alpha into an SMask itself) */
function decodeImage(b64: string): { width: number; height: number; bgra: Buffer } {
  const img = nativeImage.createFromBuffer(Buffer.from(b64, 'base64'))
  if (img.isEmpty()) throw new Error('could not decode the image data')
  const { width, height } = img.getSize()
  // toBitmap() hands back premultiplied BGRA; un-premultiply so translucent pixels
  // keep their color once pdfium separates them into image + SMask
  const bgra = Buffer.from(img.toBitmap())
  for (let i = 0; i < bgra.length; i += 4) {
    const a = bgra[i + 3]!
    if (a > 0 && a < 255) {
      bgra[i] = Math.min(255, Math.round((bgra[i]! * 255) / a))
      bgra[i + 1] = Math.min(255, Math.round((bgra[i + 1]! * 255) / a))
      bgra[i + 2] = Math.min(255, Math.round((bgra[i + 2]! * 255) / a))
    }
  }
  return { width, height, bgra }
}

/** Content matrix for a footprint rect, counter-rotated against the page's display
    rotation so the image shows upright (same table as save-pdf's addImageStamp) */
function imageMatrix(rect: Rect, rotate: number): number[] {
  const [x1, y1, x2, y2] = rect
  const w = x2 - x1
  const h = y2 - y1
  switch (((rotate % 360) + 360) % 360) {
    case 90:
      return [0, h, -w, 0, x2, y1]
    case 180:
      return [-w, 0, 0, -h, x2, y2]
    case 270:
      return [0, -h, w, 0, x1, y2]
    default:
      return [w, 0, 0, h, x1, y1]
  }
}

function insertImage(m: Pdfium, doc: number, page: number, edit: ImageEditInput): void {
  if (edit.kind !== 'insertImage') return
  const { width, height, bgra } = decodeImage(edit.image)
  const bufPtr = m._malloc(bgra.length)
  m.HEAPU8.set(bgra, bufPtr)
  const bmp = m._FPDFBitmap_CreateEx(width, height, FPDF_BITMAP_BGRA, bufPtr, width * 4)
  if (!bmp) {
    m._free(bufPtr)
    throw new Error('FPDFBitmap_CreateEx failed')
  }
  const imgObj = m._FPDFPageObj_NewImageObj(doc)
  const ok = imgObj && m._FPDFImageObj_SetBitmap(0, 0, imgObj, bmp)
  m._FPDFBitmap_Destroy(bmp)
  m._free(bufPtr)
  if (!ok) {
    if (imgObj) m._FPDFPageObj_Destroy(imgObj)
    throw new Error('FPDFImageObj_SetBitmap failed')
  }
  const matPtr = m._malloc(24)
  m.HEAPF32.set(imageMatrix(edit.rect, edit.rotate ?? 0), matPtr >> 2)
  m._FPDFPageObj_SetMatrix(imgObj, matPtr)
  m._free(matPtr)
  const objects = edit.overPicture || edit.layer === 'belowText' ? collectObjects(m, page) : []
  const insertAt =
    (edit.overPicture ? abovePictureIndex(objects, edit.rect) : undefined) ??
    (edit.layer === 'belowText' ? belowTextIndex(m, objects, edit.rect) : undefined)
  // index === count means "on top of everything": a plain append
  const atEnd = insertAt !== undefined && insertAt >= m._FPDFPage_CountObjects(page)
  if (insertAt !== undefined && !atEnd && m._FPDFPage_InsertObjectAtIndex) {
    if (!m._FPDFPage_InsertObjectAtIndex(page, imgObj, insertAt)) {
      m._FPDFPageObj_Destroy(imgObj)
      throw new Error('FPDFPage_InsertObjectAtIndex failed')
    }
  } else {
    m._FPDFPage_InsertObject(page, imgObj)
  }
}

/** Move an object to the requested z-band (remove + reinsert; the page owns it again after) */
function moveToLayer(
  m: Pdfium,
  page: number,
  obj: number,
  layer: 'belowText' | 'aboveText',
  rect: Rect,
): void {
  if (!m._FPDFPage_RemoveObject(page, obj)) throw new Error('FPDFPage_RemoveObject failed')
  const insertAt =
    layer === 'belowText' ? belowTextIndex(m, collectObjects(m, page), rect) : undefined
  const atEnd = insertAt !== undefined && insertAt >= m._FPDFPage_CountObjects(page)
  if (insertAt !== undefined && !atEnd && m._FPDFPage_InsertObjectAtIndex) {
    if (!m._FPDFPage_InsertObjectAtIndex(page, obj, insertAt)) {
      // The object is already off the page here — re-attach it (topmost) instead of
      // destroying it, or a skipped layer change would silently delete page content
      m._FPDFPage_InsertObject(page, obj)
      throw new Error('FPDFPage_InsertObjectAtIndex failed')
    }
  } else {
    m._FPDFPage_InsertObject(page, obj)
  }
}

/** Screen-clockwise quarter turns as PDF user-space matrices (y-up flips handedness) */
const QUARTER_TURN_MATS: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, 0, 0, 1],
  [0, -1, 1, 0],
  [-1, 0, 0, -1],
  [0, 1, -1, 0],
]

/** Optional center rotation, then the axis-aligned map old bounds → final rect
    (content orientation otherwise survives, as before) */
function applyImageGeometry(
  m: Pdfium,
  obj: number,
  bounds: Rect,
  rect: Rect,
  quarterTurns?: number,
): void {
  let [ox1, oy1, ox2, oy2] = bounds
  const turns = (((quarterTurns ?? 0) % 4) + 4) % 4
  if (turns) {
    const cx = (ox1 + ox2) / 2
    const cy = (oy1 + oy2) / 2
    const [a, b, c, d] = QUARTER_TURN_MATS[turns]!
    m._FPDFPageObj_Transform(obj, a, b, c, d, cx - a * cx - c * cy, cy - b * cx - d * cy)
    if (turns % 2 === 1) {
      const w = ox2 - ox1
      const h = oy2 - oy1
      ;[ox1, oy1, ox2, oy2] = [cx - h / 2, cy - w / 2, cx + h / 2, cy + w / 2]
    }
  }
  const [nx1, ny1, nx2, ny2] = rect
  const ow = ox2 - ox1
  const oh = oy2 - oy1
  if (ow > 1e-6 && oh > 1e-6 && (nx1 !== ox1 || ny1 !== oy1 || nx2 !== ox2 || ny2 !== oy2)) {
    const sx = (nx2 - nx1) / ow
    const sy = (ny2 - ny1) / oh
    // Post-multiplied axis-aligned map old bounds → new rect
    m._FPDFPageObj_Transform(obj, sx, 0, 0, sy, nx1 - sx * ox1, ny1 - sy * oy1)
  }
}

async function transformImage(
  m: Pdfium,
  page: number,
  edit: ImageEditInput,
  guard: EditGuard,
): Promise<void> {
  if (edit.kind !== 'transformImage') return
  const target = await resolveImage(m, page, edit.oldRect, guard)
  // Layer move first: it is the only part that can fail, so a skipped edit is
  // reported before any geometry has been touched
  if (edit.layer) moveToLayer(m, page, target.obj, edit.layer, edit.rect)
  applyImageGeometry(m, target.obj, target.bounds, edit.rect, edit.quarterTurns)
}

/** Swap the image object's pixels for a new bitmap (matrix untouched: the footprint,
    z-order and any original rotation stay), then apply the shared geometry pass */
async function replaceImage(
  m: Pdfium,
  page: number,
  edit: ImageEditInput,
  guard: EditGuard,
): Promise<void> {
  if (edit.kind !== 'replaceImage') return
  const target = await resolveImage(m, page, edit.oldRect, guard)
  if (edit.layer) moveToLayer(m, page, target.obj, edit.layer, edit.rect)
  const { width, height, bgra } = decodeImage(edit.image)
  const bufPtr = m._malloc(bgra.length)
  m.HEAPU8.set(bgra, bufPtr)
  const bmp = m._FPDFBitmap_CreateEx(width, height, FPDF_BITMAP_BGRA, bufPtr, width * 4)
  if (!bmp) {
    m._free(bufPtr)
    throw new Error('FPDFBitmap_CreateEx failed')
  }
  // Pass the owning page so pdfium drops its cached render of the old pixels
  const pagesPtr = m._malloc(4)
  m.HEAP32[pagesPtr >> 2] = page
  const ok = m._FPDFImageObj_SetBitmap(pagesPtr, 1, target.obj, bmp)
  m._free(pagesPtr)
  m._FPDFBitmap_Destroy(bmp)
  m._free(bufPtr)
  if (!ok) throw new Error('FPDFImageObj_SetBitmap failed')
  applyImageGeometry(m, target.obj, target.bounds, edit.rect, edit.quarterTurns)
}

async function deleteImage(
  m: Pdfium,
  page: number,
  edit: ImageEditInput,
  guard: EditGuard,
): Promise<void> {
  if (edit.kind !== 'deleteImage') return
  const target = await resolveImage(m, page, edit.oldRect, guard)
  if (!m._FPDFPage_RemoveObject(page, target.obj)) throw new Error('FPDFPage_RemoveObject failed')
  m._FPDFPageObj_Destroy(target.obj)
}

export interface ImageEditsResult {
  bytes: Uint8Array
  skipped: ImageEditFailure[]
}

const num = (v: number): number => Math.round(v * 10000) / 10000

const isPngBytes = (b: Uint8Array): boolean =>
  b.length >= 8 &&
  b[0] === 0x89 &&
  b[1] === 0x50 &&
  b[2] === 0x4e &&
  b[3] === 0x47 &&
  b[4] === 0x0d &&
  b[5] === 0x0a &&
  b[6] === 0x1a &&
  b[7] === 0x0a

const isJpegBytes = (b: Uint8Array): boolean =>
  b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff

/**
 * Append top-layer inserted images (including static form fills: text, check, cross)
 * directly via pdf-lib content-stream wrapping, leaving every original page content
 * stream byte-for-byte untouched without invoking PDFium's full-page regeneration.
 */
async function appendTopLayerImages(
  bytes: Uint8Array,
  pagesToAppend: Map<
    number,
    { edit: Extract<ImageEditInput, { kind: 'insertImage' }>; editIndex: number }[]
  >,
  skipped: ImageEditFailure[],
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false })
  const pageCount = pdfDoc.getPageCount()
  let appliedTotal = 0

  for (const [pageIndex, pageEdits] of pagesToAppend) {
    if (pageIndex < 0 || pageIndex >= pageCount) {
      for (const { editIndex } of pageEdits) {
        skipped.push({ editIndex, pageIndex, reason: 'page does not exist' })
      }
      continue
    }
    const page = pdfDoc.getPage(pageIndex)
    const ops: string[] = []
    for (const { edit, editIndex } of pageEdits) {
      try {
        const raw = Buffer.from(edit.image, 'base64')
        let embedded
        if (isPngBytes(raw)) {
          // Pass base64 string: avoids cross-realm Uint8Array checks under jsdom tests
          embedded = await pdfDoc.embedPng(edit.image)
        } else if (isJpegBytes(raw)) {
          embedded = await pdfDoc.embedJpg(edit.image)
        } else {
          const img = nativeImage.createFromBuffer(raw)
          if (img.isEmpty()) throw new Error('could not decode the image data')
          embedded = await pdfDoc.embedPng(img.toPNG().toString('base64'))
        }
        const key = page.node.newXObject('Im', embedded.ref)
        const mat = imageMatrix(edit.rect, edit.rotate ?? 0)
          .map(num)
          .join(' ')
        ops.push(`q ${mat} cm ${key.asString()} Do Q`)
        appliedTotal++
      } catch (err) {
        skipped.push({
          editIndex,
          pageIndex,
          reason: err instanceof Error ? err.message : String(err),
        })
      }
    }
    if (ops.length > 0) {
      // addContentStream normalizes the page first, wrapping existing streams in q/Q
      const overlayRef = pdfDoc.context.register(pdfDoc.context.stream(`${ops.join('\n')}\n`))
      page.node.addContentStream(overlayRef)
    }
  }
  return appliedTotal > 0 ? pdfDoc.save({ useObjectStreams: false }) : bytes
}

/** Apply content-stream image ops, fail-soft per edit (mirrors applyTextEdits) */
export async function applyImageEdits(
  bytes: Uint8Array,
  edits: ImageEditInput[],
): Promise<ImageEditsResult> {
  const skipped: ImageEditFailure[] = []
  const byPage = new Map<number, { edit: ImageEditInput; editIndex: number }[]>()
  for (const [editIndex, edit] of edits.entries()) {
    byPage.set(edit.pageIndex, [...(byPage.get(edit.pageIndex) ?? []), { edit, editIndex }])
  }

  // Pages that only insert images above text (static form fills, standard image
  // inserts) can append a clean overlay stream without rewriting existing content.
  const appendPages = new Map<
    number,
    { edit: Extract<ImageEditInput, { kind: 'insertImage' }>; editIndex: number }[]
  >()
  const pdfiumPages = new Map<number, { edit: ImageEditInput; editIndex: number }[]>()
  for (const [pageIndex, pageEdits] of byPage) {
    if (
      pageEdits.every(
        ({ edit }) =>
          edit.kind === 'insertImage' && edit.layer !== 'belowText' && !edit.overPicture,
      )
    ) {
      appendPages.set(
        pageIndex,
        pageEdits as {
          edit: Extract<ImageEditInput, { kind: 'insertImage' }>
          editIndex: number
        }[],
      )
    } else {
      pdfiumPages.set(pageIndex, pageEdits)
    }
  }

  let current = bytes
  if (appendPages.size > 0) {
    current = await appendTopLayerImages(current, appendPages, skipped)
  }
  if (pdfiumPages.size === 0) {
    return { bytes: current, skipped }
  }

  return chainPdfium(async () => {
    const m = await loadPdfium()
    const exclusive = formExclusivity(current)
    const strokeFixer = createStrokeCtmFixer(current)
    return withDocument(m, current, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      let appliedTotal = 0
      for (const [pageIndex, pageEdits] of pdfiumPages) {
        if (pageIndex < 0 || pageIndex >= pageCount) {
          for (const { editIndex } of pageEdits) {
            skipped.push({ editIndex, pageIndex, reason: 'page does not exist' })
          }
          continue
        }
        const page = m._FPDF_LoadPage(doc, pageIndex)
        if (!page) throw new Error(`could not load page ${pageIndex + 1}`)
        try {
          await strokeFixer.preparePage(m, page, pageIndex)
          let applied = 0
          const guard: EditGuard = { exclusive, pageIndex, strokeFixer }
          // Objects are re-collected inside each op: every mutation shifts indices
          for (const { edit, editIndex } of pageEdits) {
            try {
              if (edit.kind === 'insertImage') insertImage(m, doc, page, edit)
              else if (edit.kind === 'transformImage') await transformImage(m, page, edit, guard)
              else if (edit.kind === 'replaceImage') await replaceImage(m, page, edit, guard)
              else await deleteImage(m, page, edit, guard)
              applied++
            } catch (err) {
              skipped.push({
                editIndex,
                pageIndex,
                reason: err instanceof Error ? err.message : String(err),
              })
            }
          }
          if (applied > 0 && !m._FPDFPage_GenerateContent(page)) {
            throw new Error(`could not regenerate page ${pageIndex + 1}`)
          }
          appliedTotal += applied
        } finally {
          m._FPDF_ClosePage(page)
        }
      }
      if (appliedTotal === 0) return { bytes: current, skipped }
      const saved = await strokeFixer.fixSavedBytes(saveDoc(m, doc))
      return { bytes: saved, skipped }
    })
  })
}

/** Enumerate every page's content-stream images (rect + z-band relative to text) */
export function listPageImages(bytes: Uint8Array): Promise<PageImageRef[]> {
  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, bytes, async (doc) => {
      const out: PageImageRef[] = []
      const pageCount = m._FPDF_GetPageCount(doc)
      for (let pageIndex = 0; pageIndex < pageCount; pageIndex++) {
        const page = m._FPDF_LoadPage(doc, pageIndex)
        if (!page) continue
        try {
          const objects = collectObjects(m, page)
          const textIdx = firstTextIndex(objects)
          for (const o of collectImages(m, page)) {
            // Sub-3pt objects are decoration/artifacts; not worth an edit target
            if (o.bounds[2] - o.bounds[0] < 3 || o.bounds[3] - o.bounds[1] < 3) continue
            const overlappingText = objects.filter(
              (other) => other.type === FPDF_PAGEOBJ_TEXT && rectsOverlap(other.bounds, o.bounds),
            )
            const aboveText =
              overlappingText.length > 0
                ? overlappingText.every((other) => o.index > other.index)
                : textIdx !== undefined && o.index > textIdx
            out.push({
              pageIndex,
              rect: o.bounds,
              aboveText,
            })
          }
        } finally {
          m._FPDF_ClosePage(page)
        }
      }
      return out
    })
  })
}

/** Longest raster side (px) an upscaled render may reach; keeps bitmap memory bounded */
const RENDER_MAX_PX = 2400

/** Render one existing image object to PNG (base64) for the renderer's ghost preview.
    GetRenderedBitmap rasterizes at the object's on-page size (~1px per pt), so pixel
    edits pass scale > 1: the object matrix is enlarged before rendering (in-memory
    document only — nothing is written back) to keep the baked source sharp. */
export function renderImagePng(
  bytes: Uint8Array,
  pageIndex: number,
  rect: Rect,
  scale = 1,
): Promise<string | null> {
  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, bytes, async (doc) => {
      const page = m._FPDF_LoadPage(doc, pageIndex)
      if (!page) return null
      try {
        const target = await resolveImage(m, page, rect).catch(() => null)
        if (!target) return null
        const side = Math.max(
          target.bounds[2] - target.bounds[0],
          target.bounds[3] - target.bounds[1],
        )
        const k = Math.min(Math.max(1, scale), side > 0 ? RENDER_MAX_PX / side : 1)
        if (k > 1) m._FPDFPageObj_Transform(target.obj, k, 0, 0, k, 0, 0)
        const bmp = m._FPDFImageObj_GetRenderedBitmap(doc, page, target.obj)
        if (!bmp) return null
        try {
          const w = m._FPDFBitmap_GetWidth(bmp)
          const h = m._FPDFBitmap_GetHeight(bmp)
          const stride = m._FPDFBitmap_GetStride(bmp)
          const buf = m._FPDFBitmap_GetBuffer(bmp)
          if (!w || !h || !buf) return null
          const tight = Buffer.alloc(w * h * 4)
          for (let row = 0; row < h; row++) {
            tight.set(
              m.HEAPU8.subarray(buf + row * stride, buf + row * stride + w * 4),
              row * w * 4,
            )
          }
          const png = nativeImage.createFromBitmap(tight, { width: w, height: h }).toPNG()
          return png.toString('base64')
        } finally {
          m._FPDFBitmap_Destroy(bmp)
        }
      } finally {
        m._FPDF_ClosePage(page)
      }
    })
  })
}

/**
 * Live-preview render: rasterize a page region with the given image objects removed
 * (in memory only — the file is untouched). The renderer patches the region over its
 * PDF.js canvas so a moved/resized/deleted image disappears immediately instead of
 * lingering until save. Unmatched rects are skipped fail-soft.
 */
export function renderPagePreviewPng(
  bytes: Uint8Array,
  request: Omit<PagePreviewRequest, 'path'>,
): Promise<PagePreviewResult | null> {
  const { pageIndex, excludeRects, excludeAnnots, excludeText, clip, pxWidth, rotate } = request
  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(m, bytes, async (doc) => {
      const page = m._FPDF_LoadPage(doc, pageIndex)
      if (!page) return null
      try {
        for (const rect of excludeRects) {
          const target = await resolveImage(m, page, rect).catch(() => null)
          if (target && m._FPDFPage_RemoveObject(page, target.obj)) {
            m._FPDFPageObj_Destroy(target.obj)
          }
        }
        if (excludeAnnots && excludeAnnots.length > 0) {
          const { removeMatchingAnnots } = await import('./annot-delete')
          removeMatchingAnnots(m, page, excludeAnnots)
        }
        const textErased =
          excludeText && excludeText.length > 0
            ? await eraseTextRuns(m, doc, page, pageIndex, bytes, excludeText)
            : []
        // Page size in display orientation (pdfium already applies /Rotate; the
        // unsaved delta passed as quarter turns swaps the axes again when odd)
        const baseW = m._FPDF_GetPageWidthF(page)
        const baseH = m._FPDF_GetPageHeightF(page)
        const turns = ((rotate % 4) + 4) % 4
        const dispW = turns % 2 === 1 ? baseH : baseW
        const dispH = turns % 2 === 1 ? baseW : baseH
        if (clip.width <= 0 || clip.height <= 0 || pxWidth <= 0) return null
        const k = pxWidth / clip.width
        const w = Math.max(1, Math.round(pxWidth))
        const h = Math.max(1, Math.round(clip.height * k))
        const bufPtr = m._malloc(w * h * 4)
        const bmp = m._FPDFBitmap_CreateEx(w, h, FPDF_BITMAP_BGRA, bufPtr, w * 4)
        if (!bmp) {
          m._free(bufPtr)
          return null
        }
        try {
          m._FPDFBitmap_FillRect(bmp, 0, 0, w, h, 0xffffffff)
          // With annots excluded the clip must keep drawing the surviving annotations
          // (FPDF_ANNOT); image-only previews keep the historical annotation-free render
          const flags = excludeAnnots && excludeAnnots.length > 0 ? 1 /* FPDF_ANNOT */ : 0
          m._FPDF_RenderPageBitmap(
            bmp,
            page,
            Math.round(-clip.x * k),
            Math.round(-clip.y * k),
            Math.round(dispW * k),
            Math.round(dispH * k),
            turns,
            flags,
          )
          const tight = Buffer.from(m.HEAPU8.subarray(bufPtr, bufPtr + w * h * 4))
          const png = nativeImage.createFromBitmap(tight, { width: w, height: h }).toPNG()
          return { png: png.toString('base64'), textErased }
        } finally {
          m._FPDFBitmap_Destroy(bmp)
          m._free(bufPtr)
        }
      } finally {
        m._FPDF_ClosePage(page)
      }
    })
  })
}

/**
 * Read-back verification on the final saved bytes (pageIndex already remapped to the
 * final document): inserts and transforms must be findable at their target rect.
 * Deletes are not re-checked — RemoveObject's status is verified at apply time, and a
 * second identical image at the same bounds would read as a false failure.
 */
export function verifyImageEdits(
  bytes: Uint8Array,
  edits: { pageIndex: number; rect: Rect }[],
  /** the password when the saved output is encrypted again */
  password?: string,
): Promise<{ pageIndex: number; reason: string }[]> {
  return chainPdfium(async () => {
    const m = await loadPdfium()
    return withDocument(
      m,
      bytes,
      async (doc) => {
        const failures: { pageIndex: number; reason: string }[] = []
        const pageCount = m._FPDF_GetPageCount(doc)
        const byPage = new Map<number, Rect[]>()
        for (const e of edits) {
          if (e.pageIndex < 0 || e.pageIndex >= pageCount) {
            failures.push({ pageIndex: e.pageIndex, reason: 'page missing from saved output' })
            continue
          }
          byPage.set(e.pageIndex, [...(byPage.get(e.pageIndex) ?? []), e.rect])
        }
        for (const [pageIndex, rects] of byPage) {
          const page = m._FPDF_LoadPage(doc, pageIndex)
          if (!page) {
            for (const _ of rects)
              failures.push({ pageIndex, reason: 'page unreadable in saved output' })
            continue
          }
          try {
            const objects = collectImages(m, page)
            for (const rect of rects) {
              if (!matchImage(objects, rect)) {
                failures.push({ pageIndex, reason: 'image missing from saved output' })
              }
            }
          } finally {
            m._FPDF_ClosePage(page)
          }
        }
        return failures
      },
      password,
    )
  })
}
