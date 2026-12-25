/**
 * The PDF tools' rules and runner, shared by the PC tools window
 * (apps/shell/src/main/pdf-tools) and the phone's tools screen: what each
 * tool takes, what a picked file is, which options a tool reads, the names of
 * what it writes, and running it on bytes. No AI, no network, and the source
 * bytes are only read.
 *
 * Page work that the PDF editor's own code does (merge, extract, rotate,
 * remove pages, read text) goes through a PageEngine the caller fills: the PC
 * with apps/pdf/src/main/save-pdf.ts and read-text.ts, which are shared with
 * upstream GenOffice and stay where they are; the phone with the mirrors in
 * mirror-pages.ts and mirror-text.ts, which tests hold to the same bytes.
 */
import { PDFDocument } from 'pdf-lib'
import { hasDrawnAnnots } from './annot-flatten'
import { stripAnnotsBytes } from './annot-strip'
import {
  compressPdfBytes,
  compressPdfV2Bytes,
  type ImageRecoder,
  type PdfCompressionCodecs,
} from './compress'
import { imagesToPdfBytes, readImageInfo } from './images'
import { interleavePdfBytes } from './interleave'
import { mergePdfV2Bytes } from './merge-v2'
import { organizePdfBytes, type OrganizePageSpec } from './organize-pages'
import { overlayPdfBytes } from './overlay'
import { parsePageRange } from './page-range'
import { duplexMergeBytes } from './print-prep'
import { executeSplitPlan, readPdfBookmarks } from './split'
import type { CompressMode, PdfToolId, PdfToolOptions } from './tool-ids'
import {
  PAPER_POINTS,
  MARGIN_POINTS,
  PdfToolRefusal,
  type InspectResult,
  DEFAULT_ANNOT_KINDS,
  splitPlanFromOptions,
  pagesToText,
} from './tool-rules'
import { type SplitBookmarkEntry, type SplitOutputOptions } from './split-plan'

/** Read document bookmarks (/Outlines) from PDF bytes */
export async function readBookmarksBytes(bytes: Uint8Array): Promise<SplitBookmarkEntry[]> {
  return readPdfBookmarks(bytes)
}

/** A picked picture counts as one page, or is not a JPEG or PNG */
export function inspectImage(bytes: Uint8Array): InspectResult {
  return readImageInfo(bytes) ? { ok: true, pages: 1 } : { ok: false, problem: 'not-image' }
}

/** Page count of a password-protected PDF (the page tree itself is not encrypted); 0 if unknown */
export async function encryptedPageCount(bytes: Uint8Array): Promise<number> {
  try {
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true })
    return doc.getPageCount()
  } catch {
    return 0
  }
}

/** Page count of a PDF, or why the tools cannot use it */
export async function inspectPdf(bytes: Uint8Array): Promise<InspectResult> {
  try {
    // read past the encryption check only to learn that the file is encrypted:
    // the page functions refuse such a file, so the tools never run on it
    const doc = await PDFDocument.load(bytes, { updateMetadata: false, ignoreEncryption: true })
    if (doc.isEncrypted) return { ok: false, problem: 'encrypted' }
    const pages = doc.getPageCount()
    return pages > 0 ? { ok: true, pages } : { ok: false, problem: 'unreadable' }
  } catch {
    return { ok: false, problem: 'unreadable' }
  }
}

// ---------------------------------------------------------------------------
// Running a tool

/**
 * The page work the PDF editor's own code does. The PC fills this with
 * apps/pdf/src/main/save-pdf.ts and read-text.ts; the phone with
 * mirrorPageEngine. The optional ones are for tools the phone does not offer
 * yet: a tool whose function is missing refuses with "unsupported".
 */
export interface PageEngine {
  mergePdfBytes(
    first: Uint8Array,
    others: Uint8Array[],
  ): Promise<{ merged: Uint8Array; appended: number }>
  extractPagesBytes(bytes: Uint8Array, pages: number[]): Promise<Uint8Array>
  rotateAllPages(bytes: Uint8Array, delta: 90 | 180 | 270): Promise<Uint8Array>
  removePages(bytes: Uint8Array, pages: number[]): Promise<Uint8Array>
  readText(bytes: Uint8Array): Promise<{ pages: { text: string }[] }>
  mergePagesBytes?(
    bytes: Uint8Array,
    o: { perSheet: number; direction: 'horizontal' | 'vertical'; separator: boolean },
  ): Promise<Uint8Array>
  setPageSizeBytes?(bytes: Uint8Array, w: number, h: number): Promise<Uint8Array>
  splitPagesBytes?(bytes: Uint8Array, perPage: 2 | 4 | 9): Promise<Uint8Array>
  /** Annotations and filled fields drawn into the pages; N-up loses them without this */
  flattenAnnotsBytes?(bytes: Uint8Array): Promise<Uint8Array>
}

/** What a tool needs from its caller: the page engine, picture code, progress, a stop */
export interface RunDeps {
  engine: PageEngine
  recode?: ImageRecoder
  onProgress?: (done: number, total: number) => void
  /** stripAnnots: how many annotations of the chosen kinds stayed because they are locked */
  onLockedKept?: (count: number) => void
  signal?: AbortSignal
  compressionCodecs?: PdfCompressionCodecs
  /** merge v2: display filenames aligned with `inputs` */
  sourceNames?: string[]
  /** merge v2 / imagesToPdf: inputIds aligned with `inputs` */
  inputIds?: string[]
  /** organize: map of sourceId -> PDF bytes and the ordered page plan */
  sourceMap?: ReadonlyMap<string, Uint8Array>
  organizePlan?: readonly OrganizePageSpec[]
}

/** Run the split tool and return output bytes paired with computed filenames and warnings */
export async function runSplitPdfTool(
  first: Uint8Array,
  sourceName: string,
  options: PdfToolOptions,
  deps: Omit<RunDeps, 'engine'> & { engine?: PageEngine } = {},
): Promise<{ parts: Uint8Array[]; names: string[]; oversizedPages: number[] }> {
  const doc = await PDFDocument.load(first, { updateMetadata: false })
  const plan = splitPlanFromOptions(options, doc.getPageCount())
  const output: SplitOutputOptions = {
    ...(options.splitPrefix ? { prefix: options.splitPrefix } : {}),
    ...(options.splitPattern ? { pattern: options.splitPattern } : {}),
    ...(options.splitCreateSubfolder !== undefined
      ? { createSubfolder: options.splitCreateSubfolder }
      : {}),
  }
  try {
    const result = await executeSplitPlan(first, plan, {
      sourceName,
      output,
      ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
      ...(deps.signal ? { signal: deps.signal } : {}),
    })
    return {
      parts: result.parts.map((p) => p.bytes),
      names: result.parts.map((p) => p.name),
      oversizedPages: result.oversizedPages,
    }
  } catch (err) {
    if (err instanceof Error && err.message === 'split: no-bookmarks') {
      throw new PdfToolRefusal('no-bookmarks')
    }
    throw err
  }
}

/** The engine's function for a later tool, or a refusal when this engine has none */
function needs<T>(fn: T | undefined, tool: PdfToolId): T {
  if (!fn) throw new Error(`unsupported: ${tool}`)
  return fn
}

/** Run `tool` on `inputs` (already checked); one file, or one per part for split */
export async function runPdfTool(
  tool: PdfToolId,
  inputs: Uint8Array[],
  options: PdfToolOptions,
  deps: RunDeps,
): Promise<Uint8Array[]> {
  if (tool === 'organize') {
    if (!deps.sourceMap || !deps.organizePlan || deps.organizePlan.length === 0) {
      throw new Error('empty-organize')
    }
    return [await organizePdfBytes(deps.sourceMap, deps.organizePlan)]
  }
  const [first, ...rest] = inputs
  if (!first) throw new Error('no input')
  const { engine } = deps
  switch (tool) {
    case 'merge': {
      const wantsV2 =
        options.addBookmarks !== undefined ||
        (options.unifyPaper !== undefined && options.unifyPaper !== 'keep') ||
        (options.mergeRanges !== undefined && Object.keys(options.mergeRanges).length > 0)
      if (!wantsV2) {
        return [(await engine.mergePdfBytes(first, rest)).merged]
      }
      const mergeInputs = await Promise.all(
        inputs.map(async (bytes, idx) => {
          const id = deps.inputIds?.[idx]
          const rangeText = id ? options.mergeRanges?.[id]?.trim() : ''
          let pages: number[] | undefined
          if (rangeText) {
            const count = (await PDFDocument.load(bytes, { updateMetadata: false })).getPageCount()
            const parsed = parsePageRange(rangeText, count)
            if (!parsed.ok) throw new Error('range')
            pages = parsed.pages.map((p) => p - 1)
          }
          return {
            bytes,
            name: deps.sourceNames?.[idx] ?? `document-${idx + 1}.pdf`,
            ...(pages ? { pages } : {}),
          }
        }),
      )
      const paper =
        options.unifyPaper && options.unifyPaper !== 'keep'
          ? PAPER_POINTS[options.unifyPaper]
          : null
      const merged = await mergePdfV2Bytes(mergeInputs, {
        addBookmarks: options.addBookmarks !== false,
        unifyPaper: paper,
      })
      return [merged.bytes]
    }
    case 'interleave': {
      const even = inputs[1]
      if (!even) throw new Error('need even')
      return [
        (await interleavePdfBytes(first, even, { reverseEven: options.reverseEven !== false }))
          .bytes,
      ]
    }
    case 'split':
      return (await runSplitPdfTool(first, 'document.pdf', options, deps)).parts
    case 'extract': {
      const pages = (options.pages ?? '').split(',').map((p) => Number(p) - 1)
      return [await engine.extractPagesBytes(first, pages)]
    }
    case 'reverse': {
      const count = (await PDFDocument.load(first, { updateMetadata: false })).getPageCount()
      return [
        await engine.extractPagesBytes(
          first,
          Array.from({ length: count }, (_, i) => count - 1 - i),
        ),
      ]
    }
    case 'nup': {
      const mergePages = needs(engine.mergePagesBytes, tool)
      // a page placed on a sheet keeps its content only, not what is laid over it
      const pages =
        engine.flattenAnnotsBytes && (await hasDrawnAnnots(first))
          ? await engine.flattenAnnotsBytes(first)
          : first
      return [
        await mergePages.call(engine, pages, {
          perSheet: options.perSheet ?? 2,
          direction: options.direction ?? 'horizontal',
          separator: options.separator ?? false,
        }),
      ]
    }
    case 'rotate':
      return [await engine.rotateAllPages(first, options.rotation ?? 90)]
    case 'pageSize': {
      const setPageSize = needs(engine.setPageSizeBytes, tool)
      const paper = PAPER_POINTS[options.paper ?? 'A4']
      return [await setPageSize.call(engine, first, paper.w, paper.h)]
    }
    case 'splitPages': {
      const splitPages = needs(engine.splitPagesBytes, tool)
      return [await splitPages.call(engine, first, options.perPage ?? 2)]
    }
    case 'imagesToPdf': {
      const paper = options.imagePaper ?? 'A4'
      const rotations =
        options.itemRotations && deps.inputIds
          ? deps.inputIds.map((id) => options.itemRotations?.[id] ?? 0)
          : undefined
      return [
        await imagesToPdfBytes(inputs, {
          paper: paper === 'image' ? null : PAPER_POINTS[paper],
          marginPt: MARGIN_POINTS[options.margin ?? 'small'],
          ...(options.imageOrientation ? { orientation: options.imageOrientation } : {}),
          ...(rotations ? { rotations } : {}),
        }),
      ]
    }
    case 'duplex':
      // both sides of every sheet: two pages, or two times what N-up puts on a side
      return [await duplexMergeBytes(inputs, 2 * (options.sheetPages ?? 1))]
    case 'overlay': {
      const background = inputs[1]
      if (!background) throw new Error('no background')
      const pages = options.applyPages
        ? options.applyPages.split(',').map((p) => Number(p) - 1)
        : null
      return [
        await overlayPdfBytes(first, background, {
          behind: options.layer !== 'front',
          backgroundPage: (options.backgroundPage ?? 1) - 1,
          pages,
        }),
      ]
    }
    case 'encrypt':
    case 'decrypt':
    case 'repair':
    case 'ocr':
    case 'pdfToImages':
    case 'convertFromPdf':
    case 'docsToPdf':
    case 'piiMask':
      // the window runs these in the PDF job process or headless runner
      throw new Error(`${tool} runs as a job`)
    case 'compress': {
      const mode: CompressMode = options.compressMode ?? options.compressLevel ?? 'medium'
      if (mode !== 'lossless' && !deps.recode) throw new Error('no picture code')
      const useV2 =
        options.compressMode !== undefined ||
        options.grayscaleImages === true ||
        options.stripMetadata === true ||
        options.targetSizeMb !== undefined
      if (!useV2) {
        const made = await compressPdfBytes(
          first,
          options.compressLevel ?? 'medium',
          deps.recode!,
          {
            ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
            ...(deps.signal ? { signal: deps.signal } : {}),
          },
        )
        // a file that did not get smaller is not worth a copy
        if (made.bytes.length >= first.length) throw new PdfToolRefusal('not-smaller')
        return [made.bytes]
      }
      const made = await compressPdfV2Bytes(
        first,
        {
          mode,
          ...(options.targetSizeMb !== undefined
            ? { targetBytes: Math.round(options.targetSizeMb * 1024 * 1024) }
            : {}),
          grayscaleImages: options.grayscaleImages === true,
          stripMetadata: options.stripMetadata === true,
        },
        deps.recode ?? (async () => null),
        needs(deps.compressionCodecs, tool),
        {
          ...(deps.onProgress ? { onProgress: deps.onProgress } : {}),
          ...(deps.signal ? { signal: deps.signal } : {}),
        },
      )
      if (made.bytes.length >= first.length) throw new PdfToolRefusal('not-smaller')
      return [made.bytes]
    }
    case 'blankPages': {
      // the editor's own page removal on save, which keeps bookmarks and forms
      const deletedPages = (options.removePages ?? '').split(',').map((p) => Number(p) - 1)
      return [await engine.removePages(first, deletedPages)]
    }
    case 'stripAnnots': {
      const pages = options.applyPages
        ? options.applyPages.split(',').map((p) => Number(p) - 1)
        : null
      const stripped = await stripAnnotsBytes(first, {
        kinds: options.annotKinds ?? DEFAULT_ANNOT_KINDS,
        pages,
        keepLocked: true,
      })
      if (stripped.removed === 0)
        throw new PdfToolRefusal(stripped.lockedKept > 0 ? 'annots-locked' : 'no-annots')
      if (stripped.lockedKept > 0) deps.onLockedKept?.(stripped.lockedKept)
      return [stripped.bytes]
    }
    case 'toText': {
      const doc = await engine.readText(first)
      if (!doc.pages.some((page) => page.text.trim() !== '')) throw new PdfToolRefusal('no-text')
      return [new TextEncoder().encode(pagesToText(doc.pages))]
    }
  }
}

/** Blank pages found in a PDF: 1-based candidates, a BGRA thumbnail for the first ones */
export interface FoundBlankPages {
  pageCount: number
  candidates: {
    page: number
    reason: 'empty' | 'nearly-white'
    thumb: { width: number; height: number; bgra: Uint8Array } | null
  }[]
}
