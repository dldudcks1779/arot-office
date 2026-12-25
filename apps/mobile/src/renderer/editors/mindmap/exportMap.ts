/**
 * Mind map export & thumbnail generation for mobile, reusing PC's `snapshot.ts` and `render.ts`
 * directly so SVG, PNG, PDF, and Markdown outline outputs match desktop results.
 */
import { PDFDocument, rgb } from 'pdf-lib'
import type { MapController } from '../../../../../mindmap/src/renderer/map/controller'
import type { DocumentSession } from '../../../../../mindmap/src/renderer/document/session'
import {
  snapshotSheet,
  type MapSnapshot,
} from '../../../../../mindmap/src/renderer/export/snapshot'
import {
  pageFit,
  PICTURE_SCALE,
  pictureScale,
  snapshotPng,
  snapshotSvg,
  thumbnailScale,
} from '../../../../../mindmap/src/renderer/export/render'

const XML_HEADER = '<?xml version="1.0" encoding="UTF-8"?>\n'
const THUMBNAIL_TIMEOUT_MS = 4_000

/** Landscape A4 in PDF points (72 pt/in), matching PC `PAGE = { widthMm: 297, heightMm: 209.5 }`. */
const MM_TO_PT = 72 / 25.4
export const LANDSCAPE_A4_WIDTH_PT = 297 * MM_TO_PT
export const LANDSCAPE_A4_HEIGHT_PT = 209.5 * MM_TO_PT
const PX_TO_PT = 72 / 96
/** CSS px (96 dpi) to 300 dpi raster multiplier for mobile raster PDF export. */
export const PDF_DPI_SCALE = 300 / 96

/** Raster scale for embedding a sheet into landscape A4 PDF (~300 dpi), capped by PC `pictureScale`. */
export function pdfRenderScale(
  width: number,
  height: number,
  fit: { readonly scale: number } = pageFit(width, height),
): number {
  return pictureScale(width, height, fit.scale * PDF_DPI_SCALE)
}

function parseHexColor(hex: string): { r: number; g: number; b: number } | null {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex.trim())
  if (!m) return null
  return {
    r: parseInt(m[1]!, 16) / 255,
    g: parseInt(m[2]!, 16) / 255,
    b: parseInt(m[3]!, 16) / 255,
  }
}

/** Captures a still, chrome-free, app-theme-independent snapshot of the given controller's sheet. */
export async function captureSheetSnapshot(
  session: DocumentSession,
  controller: MapController,
): Promise<MapSnapshot | null> {
  return snapshotSheet({
    mind: controller.mind,
    readEntry: (name) => session.document.readEntry(name),
  })
}

/** Produces a standalone UTF-8 SVG document of the current sheet (matches PC `exportSvg`). */
export function buildSvgBytes(snapshot: MapSnapshot): Uint8Array {
  const svg = XML_HEADER + snapshotSvg(snapshot, 1)
  return new TextEncoder().encode(svg)
}

/** Produces a 2x PNG of the current sheet (capped at 16384px / 48Mpx, matching PC `snapshotPng`). */
export async function buildPngBytes(snapshot: MapSnapshot): Promise<Uint8Array> {
  const scale = pictureScale(snapshot.width, snapshot.height, PICTURE_SCALE)
  return snapshotPng(snapshot, scale)
}

/** Produces a UTF-8 Markdown outline for the whole workbook (byte-identical to PC `sheetsToOutline`). */
export function buildMarkdownOutlineBytes(session: DocumentSession): Uint8Array {
  return new TextEncoder().encode(session.outline())
}

/**
 * Builds a single-page landscape A4 raster image PDF with the map's ground colour and PC `pageFit`
 * margins/scale. The sheet is rasterised at `pageFit.scale * (300 / 96)` (~300 dpi) subject to PC
 * `pictureScale` canvas bounds.
 */
export async function buildPdfFromSnapshot(
  snapshot: MapSnapshot,
  pngBytes?: Uint8Array,
): Promise<Uint8Array> {
  const fit = pageFit(snapshot.width, snapshot.height)
  const scale = pdfRenderScale(snapshot.width, snapshot.height, fit)
  const png = pngBytes ?? (await snapshotPng(snapshot, scale))
  const pdf = await PDFDocument.create()
  const page = pdf.addPage([LANDSCAPE_A4_WIDTH_PT, LANDSCAPE_A4_HEIGHT_PT])
  const ground = snapshot.ground ? parseHexColor(snapshot.ground) : null
  if (ground) {
    page.drawRectangle({
      x: 0,
      y: 0,
      width: LANDSCAPE_A4_WIDTH_PT,
      height: LANDSCAPE_A4_HEIGHT_PT,
      color: rgb(ground.r, ground.g, ground.b),
    })
  }
  const embedded = await pdf.embedPng(png)
  const drawW = fit.width * PX_TO_PT
  const drawH = fit.height * PX_TO_PT
  const x = (LANDSCAPE_A4_WIDTH_PT - drawW) / 2
  const y = (LANDSCAPE_A4_HEIGHT_PT - drawH) / 2
  page.drawImage(embedded, { x, y, width: drawW, height: drawH })
  return pdf.save()
}

/**
 * Generates an up-to-800x600 preview PNG of the first sheet for `Thumbnails/thumbnail.png` on
 * changed saves. Times out or silently returns null on failure so saving is never blocked.
 */
export async function buildSaveThumbnail(
  session: DocumentSession,
  firstController: MapController | null,
): Promise<Uint8Array | null> {
  if (!firstController) return null
  const work = (async (): Promise<Uint8Array | null> => {
    try {
      const snap = await captureSheetSnapshot(session, firstController)
      if (!snap) return null
      const scale = thumbnailScale(snap.width, snap.height)
      return await snapshotPng(snap, scale)
    } catch {
      return null
    }
  })()
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), THUMBNAIL_TIMEOUT_MS)
  })
  try {
    return await Promise.race([work, timeout])
  } finally {
    if (timer) clearTimeout(timer)
  }
}
