/**
 * The PDF tools window's work, without Electron. The rules and the runner are
 * shared with the phone in @genoffice/pdf-ops; this file keeps every name it
 * exported for its importers, and adds what belongs to the PC: the read cap,
 * the PDF job process's work, and the page engine made of the PDF editor's
 * own functions (apps/pdf/src/main: save-pdf.ts for pages, read-text.ts), so
 * a file made here matches the same command in the editor. No AI, no network,
 * and the source bytes are only read.
 */
import { PDFDocument } from 'pdf-lib'
import { headlessModuleFor } from '@genoffice/electron-utils'
import {
  drawFieldValues,
  outputNames as sharedOutputNames,
  runPdfTool as runSharedPdfTool,
  runSplitPdfTool as runSharedSplitPdfTool,
  type FoundBlankPages,
  type InspectResult,
  type RunDeps as SharedRunDeps,
  type PdfConvertFormat,
  type PdfPickedFileKind,
  type PdfToolInputKind,
  type PageEngine,
  type PdfToolId,
  type PdfToolOptions,
} from '@genoffice/pdf-ops'
import {
  applySaveRequest,
  extractPagesBytes,
  mergePagesBytes,
  mergePdfBytes,
  setPageSizeBytes,
  splitPagesBytes,
} from '../../../../pdf/src/main/save-pdf'
import { flattenAnnotsBytes } from '../../../../pdf/src/main/annot-flatten'
import { desktopCompressionCodecs } from '../../../../pdf/src/main/compress'
import { isSupportedWebImageBytes, readImageInfo } from '../../../../pdf/src/main/images-to-pdf'
import { readPdfText } from '../../../../pdf/src/main/read-text'
import { installedFieldFont } from './field-font'
import type { StructureJob } from '../pdf-structure/protocol'

export {
  DEFAULT_ANNOT_KINDS,
  MAX_PASSWORD_BYTES,
  PdfToolRefusal,
  checkOptions,
  encryptedPageCount,
  inspectPdf,
  isPdfToolId,
  pagesToText,
  readBookmarksBytes,
  splitPlanFromOptions,
  toolAccepts,
  toolMinInputs,
} from '@genoffice/pdf-ops'
export type { CheckedOptions, FoundBlankPages, InspectResult, PageEngine } from '@genoffice/pdf-ops'

/** Bytes one run may read in total, the editor's merge cap */
export const MAX_TOOL_INPUT_BYTES = 1024 * 1024 * 1024

/** Batch-capable tools (spec 3.1): single-file tools that can also process a folder of files; `split` is excluded */
const BATCH_TOOL_SET: ReadonlySet<PdfToolId> = new Set<PdfToolId>([
  'reverse',
  'rotate',
  'nup',
  'pageSize',
  'splitPages',
  'overlay',
  'stripAnnots',
  'ocr',
  'docsToPdf',
  'pdfToImages',
  'convertFromPdf',
  'toText',
  'compress',
  'encrypt',
  'decrypt',
  'repair',
])

/** Tools eligible as a tool-chaining target (spec 3.1): `split`, `imagesToPdf`, `docsToPdf`, `decrypt` are excluded */
const CHAIN_TARGET_SET: ReadonlySet<PdfToolId> = new Set<PdfToolId>([
  'organize',
  'merge',
  'interleave',
  'extract',
  'reverse',
  'rotate',
  'blankPages',
  'duplex',
  'nup',
  'pageSize',
  'splitPages',
  'overlay',
  'stripAnnots',
  'ocr',
  'pdfToImages',
  'convertFromPdf',
  'toText',
  'compress',
  'encrypt',
  'repair',
])

export function isBatchTool(tool: PdfToolId): boolean {
  return BATCH_TOOL_SET.has(tool)
}

export function isChainTarget(tool: PdfToolId): boolean {
  return CHAIN_TARGET_SET.has(tool)
}

/** Whether a tool input requirement accepts an actual picked file kind (spec 3.2) */
export function acceptsFileKind(toolKind: PdfToolInputKind, fileKind: PdfPickedFileKind): boolean {
  return toolKind === 'mixed' ? true : toolKind === fileKind
}

/** Multi-input tools plus batch-capable tools accept picking several files (`split` stays false) */
export function toolTakesMany(tool: PdfToolId): boolean {
  return (
    tool === 'merge' ||
    tool === 'imagesToPdf' ||
    tool === 'duplex' ||
    tool === 'docsToPdf' ||
    isBatchTool(tool)
  )
}

export type JobPdfToolId =
  'encrypt' | 'decrypt' | 'repair' | 'ocr' | 'pdfToImages' | 'convertFromPdf'

/** Tools that run in the PDF job process rather than in-process pdf-lib */
export function toolRunsAsJob(tool: PdfToolId): tool is JobPdfToolId {
  return (
    tool === 'encrypt' ||
    tool === 'decrypt' ||
    tool === 'repair' ||
    tool === 'ocr' ||
    tool === 'pdfToImages' ||
    tool === 'convertFromPdf'
  )
}

/** Input kind accepted by each tool (spec 3.1) */
export function toolInputKind(tool: PdfToolId): PdfToolInputKind {
  if (tool === 'imagesToPdf') return 'image'
  if (tool === 'docsToPdf') return 'document'
  if (tool === 'merge') return 'mixed'
  return 'pdf'
}

/** The kind of file a tool writes */
export function toolOutputExtension(
  tool: PdfToolId,
  options?: PdfToolOptions,
): 'pdf' | 'txt' | 'zip' | PdfConvertFormat {
  if (tool === 'toText') return 'txt'
  if (tool === 'convertFromPdf') return options?.targetFormat ?? 'docx'
  if (tool === 'pdfToImages') return options?.imageOutMode === 'zip' ? 'zip' : 'pdf'
  return 'pdf'
}

/**
 * A picked picture counts as one page: JPEG/PNG via `readImageInfo`, or
 * WebP/BMP/GIF via magic bytes (optionally verified by Chromium `extraCheck`).
 */
export function inspectImage(
  bytes: Uint8Array,
  extraCheck?: (bytes: Uint8Array) => boolean,
): InspectResult {
  if (readImageInfo(bytes)) return { ok: true, pages: 1 }
  if (isSupportedWebImageBytes(bytes) && (!extraCheck || extraCheck(bytes))) {
    return { ok: true, pages: 1 }
  }
  return { ok: false, problem: 'not-image' }
}

/** A picked non-PDF document supported by headless PDF export (rejects `.odp` etc.) */
export function inspectDocument(filePath: string, sizeBytes: number): InspectResult {
  if (sizeBytes > MAX_TOOL_INPUT_BYTES) return { ok: false, problem: 'too-large' }
  return headlessModuleFor(filePath)
    ? { ok: true, pages: 0 }
    : { ok: false, problem: 'unsupported-document' }
}

/** The empty save request the editor's page functions take, a change added per tool */
const NO_EDITS = { path: '', markups: [], drawings: [], formValues: [], stamps: [] }

/**
 * The PC's page engine: the PDF editor's own functions. Rotation and page
 * removal are the editor's save with only that change, as they always were.
 */
export const pcPageEngine: PageEngine = {
  mergePdfBytes: (first, others) => mergePdfBytes(first, others),
  extractPagesBytes: (bytes, pages) => extractPagesBytes(bytes, pages),
  async rotateAllPages(bytes, delta) {
    const count = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount()
    const applied = await applySaveRequest(bytes, {
      ...NO_EDITS,
      rotations: Array.from({ length: count }, (_, pageIndex) => ({ pageIndex, delta })),
    })
    return applied.bytes
  },
  async removePages(bytes, deletedPages) {
    // the editor's own page removal on save, which keeps bookmarks and forms
    const applied = await applySaveRequest(bytes, { ...NO_EDITS, deletedPages })
    return applied.bytes
  },
  readText: (bytes) => readPdfText(bytes),
  mergePagesBytes: (bytes, options) => mergePagesBytes(bytes, options),
  setPageSizeBytes: (bytes, w, h) => setPageSizeBytes(bytes, w, h),
  splitPagesBytes: (bytes, perPage) => splitPagesBytes(bytes, perPage),
  flattenAnnotsBytes: async (bytes) =>
    flattenAnnotsBytes(await drawFieldValues(bytes, installedFieldFont)),
}

export type PcRunDeps = Omit<SharedRunDeps, 'engine' | 'compressionCodecs'> & {
  engine?: PageEngine
}
export type RunDeps = PcRunDeps

/** Run the split tool and return output bytes paired with computed filenames and warnings */
export function runSplitPdfTool(
  first: Uint8Array,
  sourceName: string,
  options: PdfToolOptions,
  deps: PcRunDeps = {},
): Promise<{ parts: Uint8Array[]; names: string[]; oversizedPages: number[] }> {
  return runSharedSplitPdfTool(first, sourceName, options, deps)
}

/** Run `tool` on `inputs` (already checked); one file, or one per part for split */
export function runPdfTool(
  tool: PdfToolId,
  inputs: Uint8Array[],
  options: PdfToolOptions,
  deps: PcRunDeps = {},
): Promise<Uint8Array[]> {
  return runSharedPdfTool(tool, inputs, options, {
    ...deps,
    engine: deps.engine ?? pcPageEngine,
    compressionCodecs: desktopCompressionCodecs,
  })
}

export function outputNames(
  tool: PdfToolId,
  sourceName: string,
  count: number,
  options: PdfToolOptions,
) {
  return sharedOutputNames(tool, sourceName, count, options, true)
}

/** The blank-pages job's answer, checked; null when it is not that shape */
export function foundBlankPagesOf(value: unknown): FoundBlankPages | null {
  if (!value || typeof value !== 'object') return null
  const v = value as Record<string, unknown>
  if (typeof v.pageCount !== 'number' || !Array.isArray(v.candidates)) return null
  const candidates: FoundBlankPages['candidates'] = []
  for (const raw of v.candidates as unknown[]) {
    if (!raw || typeof raw !== 'object') return null
    const c = raw as Record<string, unknown>
    if (typeof c.page !== 'number' || !Number.isInteger(c.page)) return null
    if (c.page < 1 || c.page > v.pageCount) return null
    if (c.reason !== 'empty' && c.reason !== 'nearly-white') return null
    let thumb: FoundBlankPages['candidates'][number]['thumb'] = null
    if (c.thumb) {
      const t = c.thumb as Record<string, unknown>
      const { width, height, bgra } = t
      if (typeof width !== 'number' || typeof height !== 'number') return null
      if (!(bgra instanceof Uint8Array) || bgra.length !== width * height * 4) return null
      thumb = { width, height, bgra }
    }
    candidates.push({ page: c.page, reason: c.reason, thumb })
  }
  return { pageCount: v.pageCount, candidates }
}

/** The PDF job process's work for a tool that runs there, on the file at `path` */
export function jobFor(
  tool: 'encrypt' | 'decrypt' | 'repair' | 'ocr',
  path: string,
  options: PdfToolOptions,
  password?: string,
): StructureJob {
  const pages =
    tool === 'ocr' && options.applyPages
      ? options.applyPages
          .split(',')
          .map((p) => Number(p))
          .filter((p) => Number.isInteger(p) && p >= 1)
      : undefined
  const source = {
    pdfPath: path,
    ...(password !== undefined ? { password } : {}),
    ...(pages && pages.length > 0 ? { pages } : {}),
  }
  if (tool === 'repair') return { op: 'repair', source }
  if (tool === 'decrypt') return { op: 'decrypt', source, password: options.password ?? '' }
  if (tool === 'ocr') {
    return { op: 'ocrPdf', source, reocrExisting: options.reocrExisting === true }
  }
  return {
    op: 'encrypt',
    source,
    userPassword: options.password ?? '',
    ...(options.restrict && options.permissionPassword
      ? { ownerPassword: options.permissionPassword }
      : {}),
  }
}

/** The bytes a tool job answered with; null when it is not that shape */
export function jobBytesOf(value: unknown): Uint8Array | null {
  const bytes = (value as { bytes?: unknown } | null)?.bytes
  return bytes instanceof Uint8Array && bytes.length > 0 ? bytes : null
}
