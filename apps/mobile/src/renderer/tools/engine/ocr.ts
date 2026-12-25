/**
 * Worker-side PDFium page rendering and visible-text skip judgment for mobile
 * "Scan PDF OCR". Mirrors PC `apps/pdf/src/main/ocr-pdf.ts`:
 * - skips pages with any visible Unicode character unless `reocrExisting` is true
 * - renders each target page at 200 DPI capped at 2400px on the long side
 * - extracts unrotated CropBox + /Rotate geometry for `ocr-bake.ts`
 * - streams one page at a time to the caller so memory stays bounded.
 */
import { PDFDocument } from 'pdf-lib'
import { parsePageRange, withPdfiumDocument, type BlankPagesPdfium } from '@genoffice/pdf-ops'
import type { EnginePdfium } from './core'
import type { PictureOps } from './picture'
import { isOutOfMemory } from './protocol'
import type { OcrPageGeom, OcrPageRender, OcrScanOptions, OcrScanOutcome } from './types'

/** Raster DPI matching PC `apps/pdf/src/main/ocr-pdf.ts` */
export const OCR_DEFAULT_DPI = 200
/** Maximum rendered long side in pixels matching PC `apps/pdf/src/main/ocr-pdf.ts` */
export const OCR_DEFAULT_MAX_LONG_SIDE = 2400

const OCR_JPEG_QUALITY = 92
/** FPDF_ANNOT: render annotation appearances so stamped/annotated text is seen too */
const RENDER_FLAGS = 0x01

/** Thrown by the page callback when the on-device OCR model requires an initial download. */
export class OfflineOcrError extends Error {
  constructor() {
    super('offline OCR model required')
  }
}

/** Computes rendered pixel dimensions at `dpi` capped to `maxLongSide` (same formula as PC). */
export function computeOcrRenderSize(
  widthPt: number,
  heightPt: number,
  dpi = OCR_DEFAULT_DPI,
  maxLongSide = OCR_DEFAULT_MAX_LONG_SIDE,
): { width: number; height: number } {
  const rawW = Math.max(1, Math.round((widthPt * dpi) / 72))
  const rawH = Math.max(1, Math.round((heightPt * dpi) / 72))
  const clamp = Math.min(1, maxLongSide / Math.max(rawW, rawH))
  return {
    width: Math.max(1, Math.round(rawW * clamp)),
    height: Math.max(1, Math.round(rawH * clamp)),
  }
}

/** Exact visible-character check from PC `apps/pdf/src/main/ocr-pdf.ts`. */
export function hasVisibleText(m: BlankPagesPdfium, page: number): boolean {
  const text = m._FPDFText_LoadPage(page)
  if (!text) return false
  try {
    const count = m._FPDFText_CountChars(text)
    for (let i = 0; i < count; i++) {
      const code = m._FPDFText_GetUnicode(text, i)
      if (code > 0x20 && code !== 0xa0 && code !== 0xfffe && code !== 0xfeff) return true
    }
    return false
  } finally {
    m._FPDFText_ClosePage(text)
  }
}

/** Packs a PDFium BGRA bitmap into tightly packed 3-channel RGB bytes. */
export function bgraToRgb(
  bgra: Uint8Array,
  width: number,
  height: number,
  stride: number,
): Uint8Array {
  const rgb = new Uint8Array(width * height * 3)
  let dst = 0
  for (let y = 0; y < height; y++) {
    const srcRow = y * stride
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4
      rgb[dst++] = bgra[s + 2]!
      rgb[dst++] = bgra[s + 1]!
      rgb[dst++] = bgra[s]!
    }
  }
  return rgb
}

/**
 * Renders target pages of `bytes` one at a time via PDFium and hands each
 * encoded JPEG page to `onRenderedPage`. Pages that already contain visible
 * text are skipped unless `options.reocrExisting` is true.
 */
export async function scanPdfPagesForOcr(
  m: EnginePdfium,
  bytes: Uint8Array,
  pictures: PictureOps,
  options: OcrScanOptions,
  onRenderedPage: (page: OcrPageRender) => Promise<void>,
  onProgress?: (done: number, total: number) => void,
): Promise<OcrScanOutcome> {
  const reocrExisting = options.reocrExisting === true
  try {
    const metaDoc = await PDFDocument.load(bytes, {
      updateMetadata: false,
      ignoreEncryption: true,
    })
    const geoms: OcrPageGeom[] = metaDoc.getPages().map((p) => {
      const crop = p.getCropBox()
      const rot = ((p.getRotation().angle % 360) + 360) % 360
      return { pw: crop.width, ph: crop.height, rot, x0: crop.x, y0: crop.y }
    })

    let skippedPages = 0
    await withPdfiumDocument(m, bytes, null, async (doc) => {
      const pageCount = m._FPDF_GetPageCount(doc)
      const rangeText = typeof options.applyPages === 'string' ? options.applyPages.trim() : ''
      let targetPages: number[]
      if (rangeText) {
        const parsed = parsePageRange(rangeText, pageCount)
        if (!parsed.ok) throw new Error('invalid OCR page range')
        targetPages = parsed.pages
      } else {
        targetPages = Array.from({ length: pageCount }, (_, i) => i + 1)
      }

      for (let i = 0; i < targetPages.length; i++) {
        const pageNum = targetPages[i]!
        const pageIdx = pageNum - 1
        const page = m._FPDF_LoadPage(doc, pageIdx)
        if (!page) {
          onProgress?.(i + 1, targetPages.length)
          continue
        }
        try {
          if (!reocrExisting && hasVisibleText(m, page)) {
            skippedPages++
            continue
          }
          const widthPt = m._FPDF_GetPageWidthF(page)
          const heightPt = m._FPDF_GetPageHeightF(page)
          const { width, height } = computeOcrRenderSize(widthPt, heightPt)
          const bitmap = m._FPDFBitmap_Create(width, height, 0)
          if (!bitmap) continue
          let rgb: Uint8Array
          try {
            m._FPDFBitmap_FillRect(bitmap, 0, 0, width, height, 0xffffffff)
            m._FPDF_RenderPageBitmap(bitmap, page, 0, 0, width, height, 0, RENDER_FLAGS)
            const stride = m._FPDFBitmap_GetStride(bitmap)
            const ptr = m._FPDFBitmap_GetBuffer(bitmap)
            const view = m.HEAPU8.subarray(ptr, ptr + stride * height)
            rgb = bgraToRgb(view, width, height, stride)
          } finally {
            m._FPDFBitmap_Destroy(bitmap)
          }

          const encoded = await pictures.recode(
            { kind: 'raw', samples: rgb, width, height, components: 3 },
            { longSide: Math.max(width, height), quality: OCR_JPEG_QUALITY },
          )
          if (!encoded) throw new Error('failed to encode OCR page image')

          const geom = geoms[pageIdx] ?? { pw: widthPt, ph: heightPt, rot: 0 }
          await onRenderedPage({
            pageIndex: pageIdx,
            pageNum,
            width: encoded.width,
            height: encoded.height,
            widthPt,
            heightPt,
            geom,
            imageBytes: encoded.jpeg,
          })
        } finally {
          m._FPDF_ClosePage(page)
          onProgress?.(i + 1, targetPages.length)
        }
      }
    })

    return { ok: true, skippedPages }
  } catch (err) {
    if (err instanceof OfflineOcrError) return { ok: false, reason: 'offline-ocr' }
    return { ok: false, reason: isOutOfMemory(err) ? 'too-large' : 'failed' }
  }
}
