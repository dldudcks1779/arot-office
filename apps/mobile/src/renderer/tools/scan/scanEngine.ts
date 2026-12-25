/**
 * Document scan output builder (track V2).
 *
 * Reuses the PC `@genoffice/pdf-ops` `imagesToPdfFrom` builder, PC `ocr-bake.ts`
 * (`ocrLinesToWords` + `buildOcrBakeInserts`), and the mobile PDF engine worker
 * (`getPdfEngine().applyEdits`, which executes PC `applyTextInserts` with PDFium
 * render mode 3) so searchable scanned PDFs match the PC OCR layer byte-for-byte
 * in structure and behavior.
 */
import type { ScanQuality } from '@genoffice/mobile-bridge/scan'
import { isMobileCommandError } from '@genoffice/mobile-bridge/transport'
import type { SavePdfRequest, TextInsertInput } from '../../../../../pdf/src/shared/ipc'
import {
  buildOcrBakeInserts,
  ocrLinesToWords,
  type NormalizedOcrLine,
} from '../../../../../pdf/src/shared/ocr-bake'
import type { PageGeom } from '../../../../../pdf/src/shared/page-geom'
import { getPdfEngine } from '../../editors/pdf/engine'
import {
  SCAN_PDF_PAPERS,
  buildScanImagePdf,
  computeA4ImagePlacement,
  computeScanImagePlacement,
  readScanImageInfo,
  zipScanResultBytes,
  type ImageRotation,
  type PageImagePlacement,
  type ScanPdfPaper,
} from '../engine/scanOps'

export {
  SCAN_PDF_PAPERS,
  computeA4ImagePlacement,
  computeScanImagePlacement,
  type PageImagePlacement,
  type ScanPdfPaper,
}

export type ScanOutputFormat = 'pdf' | 'jpeg' | 'txt' | 'md'
export type ScanRotation = ImageRotation

export interface ScanReviewPage {
  readonly id: string
  readonly pageId: string
  readonly width: number
  readonly height: number
  readonly rotation: ScanRotation
  readonly thumbBase64: string
  /** In-memory image bytes when imported without a native session (ML Kit bypass path). */
  readonly inlineBytes?: Uint8Array
}

export interface ScanResultFile {
  readonly name: string
  readonly mime:
    'application/pdf' | 'image/jpeg' | 'text/plain' | 'text/markdown' | 'application/zip'
  readonly bytes: Uint8Array
  /** Byte size for display when bytes live on disk (`stagedPageId`) instead of WebView RAM. */
  readonly sizeBytes?: number
  /** Active scan session page id holding this file on disk. */
  readonly stagedPageId?: string
  /** Active scan staging session id owning `stagedPageId` on disk. */
  readonly stagedSessionId?: string
}

export type ScanBuildOutcome =
  | { readonly ok: true; readonly files: readonly ScanResultFile[] }
  | {
      readonly ok: false
      readonly reason:
        'cancelled' | 'no-text' | 'offline-ocr' | 'too-large' | 'storage-full' | 'failed'
    }

export interface ScanBuildOptions {
  readonly baseName: string
  readonly format: ScanOutputFormat
  /** Target PDF paper size (defaults to `'A4'` to preserve existing output). */
  readonly paper?: ScanPdfPaper
  /** Target image quality passed to page rendering (defaults to `'original'`). */
  readonly quality?: ScanQuality
  readonly ocrEnabled: boolean
  readonly pages: readonly ScanReviewPage[]
  readonly preferredLangs?: readonly string[]
  readonly readPageBytes: (page: ScanReviewPage) => Promise<Uint8Array>
  readonly recognizePage: (
    page: ScanReviewPage,
    preferredLangs?: readonly string[],
  ) => Promise<readonly NormalizedOcrLine[]>
  readonly bakePdfText?: (pdfBytes: Uint8Array, inserts: TextInsertInput[]) => Promise<Uint8Array>
  readonly rotateJpeg?: (bytes: Uint8Array, rotation: ScanRotation) => Promise<Uint8Array>
  /**
   * Stages a JPEG page on disk so multi-page JPEG exports avoid keeping all JPEGs in RAM.
   * Rotation is applied solely by `scan-engine` via persisted page settings, so `stageJpeg`
   * takes only the page descriptor without reading or re-rotating bytes in JS.
   */
  readonly stageJpeg?: (page: ScanReviewPage) => Promise<{
    readonly pageId: string
    readonly sizeBytes: number
    readonly sessionId?: string
  }>
  readonly isOfflineOcrError?: (err: unknown) => boolean
  readonly isStorageFullError?: (err: unknown) => boolean
  readonly onProgress?: (stage: 'ocr' | 'build', done: number, total: number) => void
  readonly signal?: AbortSignal
}

export function defaultScanBaseName(prefix: string, now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const y = now.getFullYear()
  const mo = pad(now.getMonth() + 1)
  const d = pad(now.getDate())
  const h = pad(now.getHours())
  const mi = pad(now.getMinutes())
  const cleanPrefix = prefix.trim() || 'Scan'
  return `${cleanPrefix} ${y}-${mo}-${d} ${h}-${mi}`
}

export function sanitizeBaseName(raw: string, fallback: string): string {
  const withoutControl = Array.from(raw, (ch) => (ch.charCodeAt(0) < 0x20 ? ' ' : ch)).join('')
  const cleaned = withoutControl
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .trim()
  return cleaned.length > 0 ? cleaned : fallback
}

/** Rotates a normalized bottom-left [0..1] OCR box clockwise by 0/90/180/270 degrees. */
export function rotateOcrLineClockwise(
  line: NormalizedOcrLine,
  rotation: ScanRotation,
): NormalizedOcrLine {
  const { x0, y0, x1, y1 } = line.box
  let box: NormalizedOcrLine['box']
  switch (rotation) {
    case 90:
      box = { x0: y0, y0: 1 - x1, x1: y1, y1: 1 - x0 }
      break
    case 180:
      box = { x0: 1 - x1, y0: 1 - y1, x1: 1 - x0, y1: 1 - y0 }
      break
    case 270:
      box = { x0: 1 - y1, y0: x0, x1: 1 - y0, y1: x1 }
      break
    default:
      box = { x0, y0, x1, y1 }
      break
  }
  return {
    text: line.text,
    box,
    ...(line.confidence !== undefined ? { confidence: line.confidence } : {}),
  }
}

/** Maps a normalized image-space bottom-left box onto the PDF page [0..1] box. */
export function mapImageLineToPage(
  line: NormalizedOcrLine,
  placement: PageImagePlacement,
): NormalizedOcrLine {
  const { pageW, pageH, boxX, boxY, boxW, boxH } = placement
  const clamp = (v: number) => Math.max(0, Math.min(1, v))
  return {
    text: line.text,
    box: {
      x0: clamp((boxX + line.box.x0 * boxW) / pageW),
      y0: clamp((boxY + line.box.y0 * boxH) / pageH),
      x1: clamp((boxX + line.box.x1 * boxW) / pageW),
      y1: clamp((boxY + line.box.y1 * boxH) / pageH),
    },
    ...(line.confidence !== undefined ? { confidence: line.confidence } : {}),
  }
}

/** Builds PC-identical invisible text inserts (render mode 3) for all scanned pages. */
export function buildScanOcrTextInserts(
  placements: readonly PageImagePlacement[],
  rotations: readonly ScanRotation[],
  ocrLinesPerPage: readonly (readonly NormalizedOcrLine[])[],
): TextInsertInput[] {
  const allInserts: TextInsertInput[] = []
  for (let i = 0; i < placements.length; i++) {
    const placement = placements[i]!
    const rot = rotations[i] ?? 0
    const rawLines = ocrLinesPerPage[i] ?? []
    if (rawLines.length === 0) continue
    const mapped = rawLines.map((line) =>
      mapImageLineToPage(rotateOcrLineClockwise(line, rot), placement),
    )
    const geom: PageGeom = {
      pw: placement.pageW,
      ph: placement.pageH,
      rot: 0,
    }
    const words = ocrLinesToWords(mapped, geom)
    if (words.length === 0) continue
    allInserts.push(...buildOcrBakeInserts(i, words, geom))
  }
  return allInserts
}

function sortLinesTopToBottom(lines: readonly NormalizedOcrLine[]): NormalizedOcrLine[] {
  const nonEmpty = lines.filter((l) => l.text.trim().length > 0)
  return [...nonEmpty].sort((a, b) => {
    const ha = Math.max(0.001, a.box.y1 - a.box.y0)
    const hb = Math.max(0.001, b.box.y1 - b.box.y0)
    const ca = (a.box.y0 + a.box.y1) / 2
    const cb = (b.box.y0 + b.box.y1) / 2
    if (Math.abs(ca - cb) > Math.min(ha, hb) / 2) {
      return cb - ca
    }
    return a.box.x0 - b.box.x0
  })
}

export function formatOcrPagesText(
  ocrLinesPerPage: readonly (readonly NormalizedOcrLine[])[],
  rotations: readonly ScanRotation[],
  format: 'txt' | 'md',
): string {
  const pageTexts: string[] = []
  for (let i = 0; i < ocrLinesPerPage.length; i++) {
    const rot = rotations[i] ?? 0
    const rotated = (ocrLinesPerPage[i] ?? []).map((line) => rotateOcrLineClockwise(line, rot))
    const sorted = sortLinesTopToBottom(rotated)
    const body = sorted
      .map((line) => line.text.trim())
      .join('\n')
      .trim()
    pageTexts.push(body)
  }
  const hasAny = pageTexts.some((t) => t.length > 0)
  if (!hasAny) return ''
  if (format === 'txt') {
    return pageTexts.filter((t) => t.length > 0).join('\n\n')
  }
  if (pageTexts.length === 1) {
    return pageTexts[0]!
  }
  return pageTexts
    .map((body, idx) => (body.length > 0 ? `## ${idx + 1}\n\n${body}` : ''))
    .filter((section) => section.length > 0)
    .join('\n\n---\n\n')
}

async function defaultBakePdfText(
  pdfBytes: Uint8Array,
  inserts: TextInsertInput[],
): Promise<Uint8Array> {
  if (inserts.length === 0) return pdfBytes
  const request: SavePdfRequest = {
    path: '',
    markups: [],
    drawings: [],
    formValues: [],
    stamps: [],
    textInserts: inserts,
  }
  return getPdfEngine().applyEdits(pdfBytes, request)
}

async function defaultRotateJpeg(bytes: Uint8Array, rotation: ScanRotation): Promise<Uint8Array> {
  if (
    rotation === 0 ||
    typeof document === 'undefined' ||
    typeof createImageBitmap === 'undefined'
  ) {
    return bytes
  }
  try {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const blob = new Blob([copy], { type: 'image/jpeg' })
    const bitmap = await createImageBitmap(blob)
    try {
      const swap = rotation === 90 || rotation === 270
      const w = swap ? bitmap.height : bitmap.width
      const h = swap ? bitmap.width : bitmap.height
      const canvas = document.createElement('canvas')
      canvas.width = w
      canvas.height = h
      const ctx = canvas.getContext('2d')
      if (!ctx) return bytes
      ctx.translate(w / 2, h / 2)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.drawImage(bitmap, -bitmap.width / 2, -bitmap.height / 2)
      const outBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.9),
      )
      if (!outBlob) return bytes
      return new Uint8Array(await outBlob.arrayBuffer())
    } finally {
      bitmap.close()
    }
  } catch {
    return bytes
  }
}

export async function zipScanFiles(
  files: readonly ScanResultFile[],
  baseName: string,
): Promise<ScanResultFile> {
  const bytes = await zipScanResultBytes(files)
  return {
    name: `${sanitizeBaseName(baseName, 'Scan')}.zip`,
    mime: 'application/zip',
    bytes,
  }
}

const STORAGE_FULL_RE =
  /no space left|enospc|disk full|storage full|insufficient storage|quotaexceeded|not enough space/i

/** Detects disk / storage exhaustion errors from native commands or browser APIs (spec §11). */
export function isScanStorageFullError(err: unknown): boolean {
  if (isMobileCommandError(err)) {
    if (err.messageKey === 'mobile.scan.storageFull' || err.messageKey === 'mobile.fs.noSpace') {
      return true
    }
    if (STORAGE_FULL_RE.test(err.detail ?? '')) return true
  }
  const msg = err instanceof Error ? err.message : String(err)
  return STORAGE_FULL_RE.test(msg)
}

/** Detects out-of-memory or payload-too-large errors (spec §11). */
export function isScanOutOfMemoryError(err: unknown): boolean {
  if (isMobileCommandError(err) && err.code === 'FILE_TOO_LARGE') return true
  const msg = err instanceof Error ? err.message : String(err)
  return /out of memory|memory|allocation|oom/i.test(msg)
}

/** Builds the requested scan output (PDF, per-page JPEG, .txt, or .md). */
export async function buildScanOutput(options: ScanBuildOptions): Promise<ScanBuildOutcome> {
  const { pages, format, signal } = options
  if (pages.length === 0) return { ok: false, reason: 'failed' }
  const paper: ScanPdfPaper = options.paper ?? 'A4'
  const baseName = sanitizeBaseName(options.baseName, 'Scan')
  const needsOcr = format === 'txt' || format === 'md' || (format === 'pdf' && options.ocrEnabled)
  const checkCancelled = () => Boolean(signal?.aborted)
  const checkStorageFull = options.isStorageFullError ?? isScanStorageFullError

  try {
    const ocrLinesPerPage: (readonly NormalizedOcrLine[])[] = []
    if (needsOcr) {
      for (let i = 0; i < pages.length; i++) {
        if (checkCancelled()) return { ok: false, reason: 'cancelled' }
        options.onProgress?.('ocr', i, pages.length)
        try {
          const lines = await options.recognizePage(pages[i]!, options.preferredLangs)
          ocrLinesPerPage.push(lines)
        } catch (err) {
          if (checkCancelled()) return { ok: false, reason: 'cancelled' }
          if (options.isOfflineOcrError?.(err)) return { ok: false, reason: 'offline-ocr' }
          throw err
        }
        options.onProgress?.('ocr', i + 1, pages.length)
      }
    }

    if (checkCancelled()) return { ok: false, reason: 'cancelled' }

    if (format === 'txt' || format === 'md') {
      options.onProgress?.('build', 0, 1)
      const text = formatOcrPagesText(
        ocrLinesPerPage,
        pages.map((p) => p.rotation),
        format,
      )
      if (!text.trim()) {
        return { ok: false, reason: 'no-text' }
      }
      const bytes = new TextEncoder().encode(text)
      options.onProgress?.('build', 1, 1)
      return {
        ok: true,
        files: [
          {
            name: `${baseName}.${format}`,
            mime: format === 'md' ? 'text/markdown' : 'text/plain',
            bytes,
          },
        ],
      }
    }

    if (format === 'jpeg') {
      const rotate = options.rotateJpeg ?? defaultRotateJpeg
      const files: ScanResultFile[] = []
      const padWidth = Math.max(2, String(pages.length).length)
      for (let i = 0; i < pages.length; i++) {
        if (checkCancelled()) return { ok: false, reason: 'cancelled' }
        options.onProgress?.('build', i, pages.length)
        const page = pages[i]!
        const name =
          pages.length === 1
            ? `${baseName}.jpg`
            : `${baseName}-${String(i + 1).padStart(padWidth, '0')}.jpg`
        if (options.stageJpeg && !page.inlineBytes) {
          const staged = await options.stageJpeg(page)
          files.push({
            name,
            mime: 'image/jpeg',
            bytes: new Uint8Array(0),
            sizeBytes: staged.sizeBytes,
            stagedPageId: staged.pageId,
            ...(staged.sessionId ? { stagedSessionId: staged.sessionId } : {}),
          })
        } else {
          const raw = await options.readPageBytes(page)
          const bytes = page.rotation === 0 ? raw : await rotate(raw, page.rotation)
          files.push({ name, mime: 'image/jpeg', bytes })
        }
        options.onProgress?.('build', i + 1, pages.length)
      }
      return { ok: true, files }
    }

    // format === 'pdf'
    options.onProgress?.('build', 0, pages.length)
    const placements: PageImagePlacement[] = []
    const rotations = pages.map((p) => p.rotation)

    async function* streamImages(): AsyncGenerator<Uint8Array> {
      for (let i = 0; i < pages.length; i++) {
        if (checkCancelled()) return
        const bytes = await options.readPageBytes(pages[i]!)
        const info = readScanImageInfo(bytes) ?? {
          kind: 'jpg' as const,
          width: pages[i]!.width || 1240,
          height: pages[i]!.height || 1754,
          orientation: 1,
        }
        placements.push(computeScanImagePlacement(info, rotations[i]!, paper))
        options.onProgress?.('build', i + 1, pages.length)
        yield bytes
      }
    }

    const imagePdf = await buildScanImagePdf(streamImages(), rotations, paper)

    if (checkCancelled()) return { ok: false, reason: 'cancelled' }

    let finalPdf = imagePdf
    if (options.ocrEnabled && ocrLinesPerPage.some((lines) => lines.length > 0)) {
      const inserts = buildScanOcrTextInserts(placements, rotations, ocrLinesPerPage)
      if (inserts.length > 0) {
        const bake = options.bakePdfText ?? defaultBakePdfText
        finalPdf = await bake(imagePdf, inserts)
      }
    }

    if (checkCancelled()) return { ok: false, reason: 'cancelled' }

    return {
      ok: true,
      files: [
        {
          name: `${baseName}.pdf`,
          mime: 'application/pdf',
          bytes: finalPdf,
        },
      ],
    }
  } catch (err) {
    if (checkCancelled()) return { ok: false, reason: 'cancelled' }
    if (options.isOfflineOcrError?.(err)) return { ok: false, reason: 'offline-ocr' }
    if (checkStorageFull(err)) return { ok: false, reason: 'storage-full' }
    return { ok: false, reason: isScanOutOfMemoryError(err) ? 'too-large' : 'failed' }
  }
}
