/**
 * Mirrors of the PDF editor's page work in apps/pdf/src/main/save-pdf.ts, for
 * the phone's tools engine. That file is shared with upstream GenOffice and
 * leans on Node, so it stays where it is and the PC keeps calling it; these
 * copies take the same steps and write the same bytes for the same input:
 * - mergePdfInOrder = mergePdfBytes(first, others), reading one file at a time
 * - extractPdfPages = extractPagesBytes
 * - rotateAllPdfPages = applySaveRequest with only a rotation for every page
 * - removePdfPages = applySaveRequest with only deletedPages
 * - mergePagesPdf = mergePagesBytes
 * - setPdfPageSize = setPageSizeBytes
 * - splitPdfPages = splitPagesBytes
 * tests/mirror-pages.test.ts runs each next to its original: when upstream
 * changes one, that test fails and the copy here is changed to match.
 */
import { PDFBool, PDFDocument, PDFName, degrees, rgb } from 'pdf-lib'
import {
  drawFieldValues,
  flattenAnnotsWith,
  type FieldTextFont,
  type FlattenPdfium,
} from './annot-flatten'
import { readPdfTextWith, type PdfTextPdfium } from './mirror-text'
import type { PageEngine } from './tools'

/**
 * Append the pages of every input after the first's, in order, as
 * mergePdfBytes(first, others) does. Inputs are asked for one at a time, so
 * the caller can read each file only when it is its turn.
 */
export async function mergePdfInOrder(
  inputs: AsyncIterable<Uint8Array> | Iterable<Uint8Array>,
): Promise<{ merged: Uint8Array; appended: number }> {
  let dst: PDFDocument | null = null
  let appended = 0
  for await (const bytes of inputs) {
    if (!dst) {
      dst = await PDFDocument.load(bytes, { updateMetadata: false })
      continue
    }
    const src = await PDFDocument.load(bytes, { updateMetadata: false })
    const copied = await dst.copyPages(src, src.getPageIndices())
    for (const p of copied) dst.addPage(p)
    appended += copied.length
  }
  if (!dst) throw new Error('no input')
  return { merged: await dst.save({ useObjectStreams: false }), appended }
}

/** Extract the given pages (original indices) into bytes of a new PDF, as extractPagesBytes does */
export async function extractPdfPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { updateMetadata: false })
  const out = await PDFDocument.create()
  // a repeated index is one page, as in extractPagesBytes
  const valid = [...new Set(pages.filter((p) => p >= 0 && p < src.getPageCount()))]
  const copied = await out.copyPages(src, valid)
  for (const p of copied) out.addPage(p)
  return out.save({ useObjectStreams: false })
}

/**
 * Turn every page clockwise by `delta`: the steps applySaveRequest takes for
 * a request whose only change is a rotation of each page.
 */
export async function rotateAllPdfPages(
  bytes: Uint8Array,
  delta: 90 | 180 | 270,
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false })
  const pages = pdfDoc.getPages()
  for (const page of pages) {
    page.setRotation(degrees((page.getRotation().angle + delta) % 360))
  }
  refreshFieldAppearances(pdfDoc)
  return pdfDoc.save({ useObjectStreams: false, updateFieldAppearances: false })
}

/**
 * Remove the given pages (original indices), always keeping one: the steps
 * applySaveRequest takes for a request whose only change is deletedPages.
 */
export async function removePdfPages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false })
  // applySaveRequest reads the page list before its stages; kept for the same steps
  pdfDoc.getPages()
  // descending, so the indices still name the original pages
  for (const idx of [...new Set(pages)].sort((a, b) => b - a)) {
    if (idx >= 0 && idx < pdfDoc.getPageCount() && pdfDoc.getPageCount() > 1) pdfDoc.removePage(idx)
  }
  refreshFieldAppearances(pdfDoc)
  return pdfDoc.save({ useObjectStreams: false, updateFieldAppearances: false })
}

/**
 * Copied from save-pdf.ts: pdf-lib's save-time appearance pass aborts on the
 * first field whose text Helvetica cannot encode (CJK values), leaving every
 * other dirty field without /AP. Regenerate per field instead and only set
 * NeedAppearances for the ones that fail, so viewers rebuild those alone.
 */
function refreshFieldAppearances(pdfDoc: PDFDocument): void {
  if (!pdfDoc.catalog.has(PDFName.of('AcroForm'))) return
  const form = pdfDoc.getForm()
  const font = form.getDefaultFont()
  let needAppearances = false
  for (const field of form.getFields()) {
    if (!field.needsAppearancesUpdate()) continue
    // Same per-type dispatch pdf-lib's own save pass uses (check boxes and radios ignore the font)
    try {
      field.defaultUpdateAppearances(font)
    } catch {
      needAppearances = true
    }
  }
  if (needAppearances) form.acroForm.dict.set(PDFName.of('NeedAppearances'), PDFBool.True)
}

/** Grid shape for an N-up sheet: 2-up is a side-by-side pair, otherwise near-square */
function mergeGrid(perSheet: number): { cols: number; rows: number } {
  const n = Math.min(Math.max(Math.floor(perSheet), 2), 16)
  if (n === 2) return { cols: 2, rows: 1 }
  const cols = Math.ceil(Math.sqrt(n))
  return { cols, rows: Math.ceil(n / cols) }
}

/**
 * N-up imposition: mirrors mergePagesBytes in apps/pdf/src/main/save-pdf.ts.
 * Places every perSheet consecutive pages onto one sheet, each scaled to fit
 * its cell and centered.
 */
export async function mergePagesPdf(
  bytes: Uint8Array,
  options: { perSheet: number; direction: 'horizontal' | 'vertical'; separator: boolean },
): Promise<Uint8Array> {
  const perSheet = Math.min(Math.max(Math.floor(options.perSheet), 2), 16)
  const src = await PDFDocument.load(bytes, { updateMetadata: false })
  const out = await PDFDocument.create()
  const total = src.getPageCount()
  const first = src.getPage(0)
  const { cols, rows } = mergeGrid(perSheet)
  const normalizeRotation = (angle: number): number =>
    (((Math.round(angle / 90) * 90) % 360) + 360) % 360
  const firstRotation = normalizeRotation(first.getRotation().angle)
  const firstTurns = firstRotation === 90 || firstRotation === 270
  const firstDisplayW = firstTurns ? first.getHeight() : first.getWidth()
  const firstDisplayH = firstTurns ? first.getWidth() : first.getHeight()
  const sheetW = perSheet === 2 ? firstDisplayH : firstDisplayW
  const sheetH = perSheet === 2 ? firstDisplayW : firstDisplayH
  // embedPages throws on pages without a content stream (e.g. inserted blank pages)
  for (const p of src.getPages()) {
    if (!p.node.Contents()) {
      p.node.set(PDFName.of('Contents'), src.context.register(src.context.stream('')))
    }
  }
  const embedded = await out.embedPages(src.getPages())
  const cellW = sheetW / cols
  const cellH = sheetH / rows
  for (let start = 0; start < total; start += perSheet) {
    const sheet = out.addPage([sheetW, sheetH])
    for (let i = 0; i < perSheet && start + i < total; i++) {
      const ep = embedded[start + i]!
      const sourcePage = src.getPage(start + i)
      const rotation = normalizeRotation(sourcePage.getRotation().angle)
      const turns = rotation === 90 || rotation === 270
      const displayW = turns ? ep.height : ep.width
      const displayH = turns ? ep.width : ep.height
      const scale = Math.min(cellW / displayW, cellH / displayH)
      const w = ep.width * scale
      const h = ep.height * scale
      const col = options.direction === 'vertical' ? Math.floor(i / rows) : i % cols
      const row = options.direction === 'vertical' ? i % rows : Math.floor(i / cols)
      const cellX = col * cellW
      const cellY = sheetH - (row + 1) * cellH
      const x =
        rotation === 90
          ? cellX + (cellW - h) / 2
          : rotation === 180
            ? cellX + (cellW + w) / 2
            : rotation === 270
              ? cellX + (cellW + h) / 2
              : cellX + (cellW - w) / 2
      const y =
        rotation === 90
          ? cellY + (cellH + w) / 2
          : rotation === 180
            ? cellY + (cellH + h) / 2
            : rotation === 270
              ? cellY + (cellH - w) / 2
              : cellY + (cellH - h) / 2
      sheet.drawPage(ep, {
        x,
        y,
        xScale: scale,
        yScale: scale,
        rotate: degrees((360 - rotation) % 360),
      })
    }
    if (options.separator) {
      // Document content (not UI chrome) — fixed light gray cell hairline
      const line = { thickness: 0.75, color: rgb(0.62, 0.62, 0.62) }
      for (let c = 1; c < cols; c++) {
        sheet.drawLine({
          start: { x: c * cellW, y: 0 },
          end: { x: c * cellW, y: sheetH },
          ...line,
        })
      }
      for (let r = 1; r < rows; r++) {
        sheet.drawLine({
          start: { x: 0, y: r * cellH },
          end: { x: sheetW, y: r * cellH },
          ...line,
        })
      }
    }
  }
  return out.save({ useObjectStreams: false })
}

/**
 * Resize every page to the target paper size (points): mirrors setPageSizeBytes
 * in apps/pdf/src/main/save-pdf.ts.
 */
export async function setPdfPageSize(
  bytes: Uint8Array,
  targetW: number,
  targetH: number,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  for (const page of doc.getPages()) {
    const rot = ((page.getRotation().angle % 360) + 360) % 360
    const tw = rot === 90 || rot === 270 ? targetH : targetW
    const th = rot === 90 || rot === 270 ? targetW : targetH
    const { x, y, width: w, height: h } = page.getMediaBox()
    if (w === tw && h === th) continue
    const k = Math.min(tw / w, th / h)
    page.scaleContent(k, k)
    page.scaleAnnotations(k, k)
    const bx = x * k - (tw - w * k) / 2
    const by = y * k - (th - h * k) / 2
    page.setMediaBox(bx, by, tw, th)
    page.setCropBox(bx, by, tw, th)
  }
  return doc.save({ useObjectStreams: false })
}

/** Map a fractional rect of the displayed page (after /Rotate, y down from the top) to user space */
function displayFracToUserRect(
  rot: number,
  box: { x: number; y: number; width: number; height: number },
  l: number,
  t: number,
  r: number,
  b: number,
): { x: number; y: number; w: number; h: number } {
  const { x: x0, y: y0, width: W, height: H } = box
  if (rot === 90) {
    return { x: x0 + t * W, y: y0 + l * H, w: (b - t) * W, h: (r - l) * H }
  }
  if (rot === 180) {
    return { x: x0 + (1 - r) * W, y: y0 + t * H, w: (r - l) * W, h: (b - t) * H }
  }
  if (rot === 270) {
    return { x: x0 + (1 - b) * W, y: y0 + (1 - r) * H, w: (b - t) * W, h: (r - l) * H }
  }
  return { x: x0 + l * W, y: y0 + (1 - b) * H, w: (r - l) * W, h: (b - t) * H }
}

/**
 * Split every page into a perPage grid of pages (left->right, top->bottom as
 * displayed): mirrors splitPagesBytes in apps/pdf/src/main/save-pdf.ts.
 */
export async function splitPdfPages(bytes: Uint8Array, perPage: 2 | 4 | 9): Promise<Uint8Array> {
  const src = await PDFDocument.load(bytes, { updateMetadata: false })
  const out = await PDFDocument.create()
  const { cols, rows } = mergeGrid(perPage)
  const total = src.getPageCount()
  for (let i = 0; i < total; i++) {
    const copies = await out.copyPages(
      src,
      Array.from({ length: perPage }, () => i),
    )
    for (let c = 0; c < perPage; c++) {
      const page = copies[c]!
      const rot = ((page.getRotation().angle % 360) + 360) % 360
      const col = c % cols
      const row = Math.floor(c / cols)
      const rect = displayFracToUserRect(
        rot,
        page.getCropBox(),
        col / cols,
        row / rows,
        (col + 1) / cols,
        (row + 1) / rows,
      )
      page.setMediaBox(rect.x, rect.y, rect.w, rect.h)
      page.setCropBox(rect.x, rect.y, rect.w, rect.h)
      out.addPage(page)
    }
  }
  return out.save({ useObjectStreams: false })
}

/**
 * A page engine made of the mirrors, for the phone. PDFium is loaded by the
 * caller and only when text is read or annotations are drawn in, `textFont`
 * only when a field's value has to be drawn first.
 */
export function mirrorPageEngine(
  loadPdfium: () => Promise<PdfTextPdfium & FlattenPdfium>,
  textFont: FieldTextFont,
): PageEngine {
  return {
    mergePdfBytes: (first, others) => mergePdfInOrder([first, ...others]),
    extractPagesBytes: extractPdfPages,
    rotateAllPages: rotateAllPdfPages,
    removePages: removePdfPages,
    readText: async (bytes) => readPdfTextWith(await loadPdfium(), bytes),
    mergePagesBytes: mergePagesPdf,
    setPageSizeBytes: setPdfPageSize,
    splitPagesBytes: splitPdfPages,
    flattenAnnotsBytes: async (bytes) =>
      flattenAnnotsWith(await loadPdfium(), await drawFieldValues(bytes, textFont)),
  }
}
