/**
 * Page-size matching and PDF building for PDF editor "Scan to insert" (spec §8).
 *
 * Lives under `editors/pdf/features/pages/` (outside `tools/`) so `@genoffice/pdf-ops`
 * `imagesToPdfFrom` can build pages at exact neighbor-page dimensions while reusing
 * the scan OCR invisible text-layer pipeline (`buildScanOcrTextInserts` + PDFium render mode 3).
 */
import type { ScanDraftPage } from '@genoffice/mobile-bridge/scan'
import {
  MARGIN_POINTS,
  composeRotationWithExif,
  imagesToPdfFrom,
  readImageInfo,
  type ImageInfo,
  type ImageRotation,
} from '@genoffice/pdf-ops'
import type { TextInsertInput } from '../../../../../../../pdf/src/shared/ipc'
import type { NormalizedOcrLine } from '../../../../../../../pdf/src/shared/ocr-bake'
import {
  buildScanOcrTextInserts,
  isScanOutOfMemoryError,
  isScanStorageFullError,
  type PageImagePlacement,
} from '../../../../tools/scan/scanEngine'
import type { EditSnapshot } from '../../edit/types'
import type { PageGeom } from '../../view'
import { pageDisplaySize, type ImportPlace } from './pageOps'

export interface TargetPageSize {
  readonly width: number
  readonly height: number
}

const FALLBACK_A4_SIZE: TargetPageSize = { width: 595.28, height: 841.89 }

/**
 * Determines the target PDF page size (in points) for scanned pages inserted at `place`
 * (spec §8): the displayed size of the page immediately preceding the insertion point,
 * or the following page when inserting at the very front.
 */
export function scanInsertTargetSize(
  edits: EditSnapshot,
  documentPages: number,
  pageGeom: (pageIndex: number) => PageGeom,
  visible: readonly number[],
  place: ImportPlace,
): TargetPageSize {
  if (visible.length === 0) return FALLBACK_A4_SIZE
  let refPage: number
  if (place.kind === 'front') {
    refPage = visible[0]!
  } else if (place.kind === 'after' && visible.includes(place.page)) {
    refPage = place.page
  } else {
    refPage = visible[visible.length - 1]!
  }
  const size = pageDisplaySize(edits, documentPages, pageGeom, refPage)
  if (
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    return FALLBACK_A4_SIZE
  }
  return size
}

/**
 * Computes the centered, aspect-ratio-preserving, zero-margin placement of an image
 * inside a fixed `[targetSize.width, targetSize.height]` page without swapping target
 * width and height.
 */
export function computeFixedPageImagePlacement(
  info: ImageInfo,
  targetSize: TargetPageSize,
  extraRotation: ImageRotation = 0,
): PageImagePlacement {
  const effectiveOrientation = composeRotationWithExif(info.orientation, extraRotation)
  const quarter = effectiveOrientation >= 5
  const shownW = quarter ? info.height : info.width
  const shownH = quarter ? info.width : info.height
  const pageW = targetSize.width
  const pageH = targetSize.height
  const scale = Math.min(pageW / shownW, pageH / shownH)
  const boxW = shownW * scale
  const boxH = shownH * scale
  const boxX = (pageW - boxW) / 2
  const boxY = (pageH - boxH) / 2
  return { pageW, pageH, boxX, boxY, boxW, boxH }
}

export type BuildScanInsertPdfOutcome =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly pageCount: number }
  | {
      readonly ok: false
      readonly reason: 'cancelled' | 'offline-ocr' | 'too-large' | 'storage-full' | 'failed'
    }

export interface BuildScanInsertPdfOptions {
  readonly pages: readonly ScanDraftPage[]
  readonly targetSize: TargetPageSize
  readonly ocrEnabled: boolean
  readonly preferredLangs?: readonly string[]
  readonly readPageBytes: (page: ScanDraftPage) => Promise<Uint8Array>
  readonly recognizePage: (
    page: ScanDraftPage,
    preferredLangs?: readonly string[],
  ) => Promise<readonly NormalizedOcrLine[]>
  readonly bakePdfText: (pdfBytes: Uint8Array, inserts: TextInsertInput[]) => Promise<Uint8Array>
  readonly isOfflineOcrError?: (err: unknown) => boolean
  readonly signal?: AbortSignal
}

/**
 * Builds a zero-margin PDF of scanned pages sized to `targetSize`, optionally baking an
 * invisible OCR text layer (render mode 3) using the shared scan OCR pipeline.
 */
export async function buildScanInsertPdf(
  options: BuildScanInsertPdfOptions,
): Promise<BuildScanInsertPdfOutcome> {
  const { targetSize, ocrEnabled, signal } = options
  const readable = options.pages.filter((p) => !p.damaged)
  if (readable.length === 0) return { ok: false, reason: 'failed' }
  const checkCancelled = () => Boolean(signal?.aborted)

  try {
    const ocrLinesPerPage: (readonly NormalizedOcrLine[])[] = []
    if (ocrEnabled) {
      for (const page of readable) {
        if (checkCancelled()) return { ok: false, reason: 'cancelled' }
        try {
          const lines = await options.recognizePage(page, options.preferredLangs)
          ocrLinesPerPage.push(lines)
        } catch (err) {
          if (checkCancelled()) return { ok: false, reason: 'cancelled' }
          if (options.isOfflineOcrError?.(err)) return { ok: false, reason: 'offline-ocr' }
          throw err
        }
      }
    }

    if (checkCancelled()) return { ok: false, reason: 'cancelled' }

    // Rendered draft pages already apply quad, fine rotation, 90-degree rotation, and look.
    const rotations: ImageRotation[] = readable.map(() => 0)
    const placements: PageImagePlacement[] = []

    async function* streamImages(): AsyncGenerator<Uint8Array> {
      for (let i = 0; i < readable.length; i++) {
        if (checkCancelled()) return
        const page = readable[i]!
        const bytes = await options.readPageBytes(page)
        const info = readImageInfo(bytes) ?? {
          kind: 'jpg' as const,
          width: page.width || 1240,
          height: page.height || 1754,
          orientation: 1,
        }
        placements.push(computeFixedPageImagePlacement(info, targetSize, 0))
        yield bytes
      }
    }

    // Pass canonical portrait `{ w <= h }` paired with explicit orientation so
    // `imagesToPdfFrom` always outputs exact `[targetSize.width, targetSize.height]`.
    const portraitPaper = {
      w: Math.min(targetSize.width, targetSize.height),
      h: Math.max(targetSize.width, targetSize.height),
    }
    const orientation = targetSize.width > targetSize.height ? 'landscape' : 'portrait'
    const imagePdf = await imagesToPdfFrom(streamImages(), {
      paper: portraitPaper,
      marginPt: MARGIN_POINTS.none,
      orientation,
      rotations,
    })

    if (checkCancelled()) return { ok: false, reason: 'cancelled' }

    let finalPdf = imagePdf
    if (ocrEnabled && ocrLinesPerPage.some((lines) => lines.length > 0)) {
      const inserts = buildScanOcrTextInserts(placements, rotations, ocrLinesPerPage)
      if (inserts.length > 0) {
        finalPdf = await options.bakePdfText(imagePdf, inserts)
      }
    }

    if (checkCancelled()) return { ok: false, reason: 'cancelled' }

    return { ok: true, bytes: finalPdf, pageCount: readable.length }
  } catch (err) {
    if (checkCancelled()) return { ok: false, reason: 'cancelled' }
    if (options.isOfflineOcrError?.(err)) return { ok: false, reason: 'offline-ocr' }
    if (isScanStorageFullError(err)) return { ok: false, reason: 'storage-full' }
    return { ok: false, reason: isScanOutOfMemoryError(err) ? 'too-large' : 'failed' }
  }
}
