/**
 * Engine-side PDF & ZIP operations for V2 Document Scan.
 *
 * Lives under `tools/engine/` so `tools/scan/` screen modules stay free of direct
 * `pdf-lib`, `@genoffice/pdf-ops` (full entry), and `jszip` imports.
 */
import {
  MARGIN_POINTS,
  PAPER_POINTS,
  composeRotationWithExif,
  imagesToPdfFrom,
  readImageInfo,
  type ImageInfo,
  type ImageRotation,
  type PdfToolPaper,
} from '@genoffice/pdf-ops'

export type { ImageInfo, ImageRotation, PdfToolPaper }

/** PDF paper choices for Document Scan (spec section 6.5). */
export type ScanPdfPaper = 'image' | PdfToolPaper

/** Ordered paper options offered in scan output settings. */
export const SCAN_PDF_PAPERS: readonly ScanPdfPaper[] = [
  'image',
  'A4',
  'A3',
  'A5',
  'B5',
  'Letter',
  'Legal',
]

export interface PageImagePlacement {
  readonly pageW: number
  readonly pageH: number
  readonly boxX: number
  readonly boxY: number
  readonly boxW: number
  readonly boxH: number
}

const SCAN_MARGIN_PT = MARGIN_POINTS.none
/** Matches `packages/pdf-ops/src/images.ts` (96 dpi = 0.75 pt/px, max 14,400 pt). */
const PT_PER_PX = 0.75
const MAX_PAGE_PT = 14_400

export function readScanImageInfo(bytes: Uint8Array): ImageInfo | null {
  return readImageInfo(bytes)
}

function paperPointsFor(paper: ScanPdfPaper): { w: number; h: number } | null {
  if (paper === 'image') return null
  return PAPER_POINTS[paper]
}

/**
 * Computes the exact PDF page size and centered image box that `@genoffice/pdf-ops`
 * `imagesToPdfFrom` produces for the selected paper (or image size when `paper === 'image'`),
 * zero margin, and `orientation: 'auto'`.
 */
export function computeScanImagePlacement(
  info: ImageInfo,
  extraRotation: ImageRotation,
  paper: ScanPdfPaper = 'A4',
): PageImagePlacement {
  const effectiveOrientation = composeRotationWithExif(info.orientation, extraRotation)
  const quarter = effectiveOrientation >= 5
  const shownW = quarter ? info.height : info.width
  const shownH = quarter ? info.width : info.height
  const paperPts = paperPointsFor(paper)

  if (!paperPts) {
    const scale = Math.min(PT_PER_PX, MAX_PAGE_PT / shownW, MAX_PAGE_PT / shownH)
    const pageW = shownW * scale
    const pageH = shownH * scale
    return { pageW, pageH, boxX: 0, boxY: 0, boxW: pageW, boxH: pageH }
  }

  const useLandscape = shownW > shownH
  const pageW = useLandscape ? paperPts.h : paperPts.w
  const pageH = useLandscape ? paperPts.w : paperPts.h
  const margin = Math.max(0, Math.min(SCAN_MARGIN_PT, pageW / 4, pageH / 4))
  const roomW = pageW - margin * 2
  const roomH = pageH - margin * 2
  const scale = Math.min(roomW / shownW, roomH / shownH)
  const boxW = shownW * scale
  const boxH = shownH * scale
  const boxX = (pageW - boxW) / 2
  const boxY = (pageH - boxH) / 2
  return { pageW, pageH, boxX, boxY, boxW, boxH }
}

/**
 * Computes the exact A4 page size and centered image box that `@genoffice/pdf-ops`
 * `imagesToPdfFrom` produces for `paper: PAPER_POINTS.A4, marginPt: 0, orientation: 'auto'`.
 */
export function computeA4ImagePlacement(
  info: ImageInfo,
  extraRotation: ImageRotation,
): PageImagePlacement {
  return computeScanImagePlacement(info, extraRotation, 'A4')
}

/** Streams JPEG/PNG pages into a zero-margin PDF identical to PC `imagesToPdfBytes`. */
export function buildScanImagePdf(
  images: AsyncIterable<Uint8Array>,
  rotations: readonly ImageRotation[],
  paper: ScanPdfPaper = 'A4',
): Promise<Uint8Array> {
  return imagesToPdfFrom(images, {
    paper: paperPointsFor(paper),
    marginPt: SCAN_MARGIN_PT,
    orientation: 'auto',
    rotations,
  })
}

/** Bundles scan output files into a single DEFLATE-6 ZIP archive. */
export async function zipScanResultBytes(
  files: ReadonlyArray<{ readonly name: string; readonly bytes: Uint8Array }>,
): Promise<Uint8Array> {
  const { default: JSZip } = await import('jszip')
  const zip = new JSZip()
  const taken = new Set<string>()
  for (const file of files) {
    let candidate = file.name
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) {
      const dot = file.name.lastIndexOf('.')
      candidate =
        dot > 0 ? `${file.name.slice(0, dot)} (${n})${file.name.slice(dot)}` : `${file.name} (${n})`
    }
    taken.add(candidate.toLowerCase())
    zip.file(candidate, file.bytes, { binary: true })
  }
  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  })
}
