/**
 * Screen-side orchestrator for the mobile PDF tool "Scan PDF OCR".
 *
 * Bridges the three layers without breaking module boundaries:
 * 1. `PdfToolsEngine.scanForOcr` (tools worker): renders target pages at 200 DPI
 *    capped at 2400px via PDFium and skips pages that already have visible text
 *    unless `reocrExisting` is true.
 * 2. `@genoffice/mobile-bridge/scan`: sends each rendered page to the on-device
 *    OCR bridge (`mobile_scan_import_image` -> `mobile_scan_recognize_page`) and
 *    always discards the temporary session in `finally`.
 * 3. PC `apps/pdf/src/shared/ocr-bake.ts` + `getPdfEngine().applyEdits`: bakes
 *    invisible searchable text objects (render mode 3) into a new PDF copy.
 */
import {
  discardScanSession,
  importScanImage,
  isScanOfflineModelError,
  recognizeScanPageText,
} from '@genoffice/mobile-bridge/scan'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { PdfToolOptions } from '@genoffice/pdf-ops/tool-ids'
import { outputNames } from '@genoffice/pdf-ops/tool-rules'
import type { SavePdfRequest, TextInsertInput } from '../../../../../pdf/src/shared/ipc'
import {
  buildOcrBakeInserts,
  ocrLinesToWords,
  type NormalizedOcrLine,
} from '../../../../../pdf/src/shared/ocr-bake'
import { getPdfEngine } from '../../editors/pdf/engine'
import type {
  OcrPageCallbackResult,
  OcrPageRender,
  PdfToolsEngine,
  ToolFile,
  ToolRunOutcome,
} from '../engine/types'

export interface OcrToolDeps {
  readonly importImage: (payload: {
    readonly sessionId?: string
    readonly bytes: Uint8Array
    readonly width: number
    readonly height: number
    readonly thumbBase64: string
  }) => Promise<{ readonly sessionId: string; readonly page: { readonly pageId: string } }>
  readonly recognizePage: (
    sessionId: string,
    pageId: string,
    preferredLangs?: readonly string[],
  ) => Promise<readonly NormalizedOcrLine[]>
  readonly discardSession: (sessionId: string) => Promise<{ ok: boolean }>
  readonly bakePdfText: (pdfBytes: Uint8Array, inserts: TextInsertInput[]) => Promise<Uint8Array>
  readonly isOfflineOcrError: (err: unknown) => boolean
}

const OCR_LANG_MAP: Readonly<Record<string, string>> = {
  ko: 'ko-KR',
  en: 'en-US',
  ja: 'ja-JP',
  zh: 'zh-Hans',
  'zh-TW': 'zh-Hant',
  de: 'de-DE',
  fr: 'fr-FR',
  es: 'es-ES',
  it: 'it-IT',
  pt: 'pt-BR',
  ru: 'ru-RU',
  vi: 'vi-VN',
}

/** Maps the app UI language to ordered on-device OCR language hints (matches Document Scan). */
export function preferredOcrLangsFor(uiLang: string): string[] {
  const langs: string[] = []
  const primary = OCR_LANG_MAP[uiLang]
  if (primary) langs.push(primary)
  for (const fallback of ['ko-KR', 'en-US']) {
    if (!langs.includes(fallback)) langs.push(fallback)
  }
  return langs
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

/** Builds default production dependencies backed by the scan bridge and mobile PDF engine. */
export function createClientOcrDeps(client: MobileClient): OcrToolDeps {
  return {
    importImage: (payload) => importScanImage(client, payload),
    recognizePage: (sessionId, pageId, preferredLangs) =>
      recognizeScanPageText(client, sessionId, pageId, preferredLangs),
    discardSession: (sessionId) => discardScanSession(client, sessionId),
    bakePdfText: defaultBakePdfText,
    isOfflineOcrError: isScanOfflineModelError,
  }
}

function isOutOfMemory(err: unknown): boolean {
  if (err instanceof RangeError) return true
  const msg = err instanceof Error ? err.message : String(err)
  return /out of memory|\bOOM\b|cannot enlarge memory|allocation failed/i.test(msg)
}

/**
 * Runs on-device OCR across target pages of `file` and produces a new PDF with
 * an invisible (render mode 3) text layer. Leaves the source untouched.
 */
export async function runOcrPdfTool(
  engine: PdfToolsEngine,
  file: ToolFile,
  options: PdfToolOptions,
  preferredLangs: readonly string[],
  deps: Partial<OcrToolDeps>,
  onProgress?: (done: number, total: number) => void,
  signal?: AbortSignal,
): Promise<ToolRunOutcome> {
  const importFn = deps.importImage
  const recognizeFn = deps.recognizePage
  const discardFn = deps.discardSession
  const bakeFn = deps.bakePdfText ?? defaultBakePdfText
  const isOffline = deps.isOfflineOcrError ?? isScanOfflineModelError

  if (!importFn || !recognizeFn || !discardFn) {
    return { ok: false, reason: 'failed' }
  }

  let sessionId: string | null = null
  const inserts: TextInsertInput[] = []
  let ocredPages = 0

  const cleanupSession = (sid: string | null) => {
    if (!sid) return
    void discardFn(sid).catch(() => undefined)
  }

  const onPage = async (rendered: OcrPageRender): Promise<OcrPageCallbackResult> => {
    if (signal?.aborted) return { ok: false, reason: 'failed' }
    try {
      const imported = await importFn({
        ...(sessionId ? { sessionId } : {}),
        bytes: rendered.imageBytes,
        width: rendered.width,
        height: rendered.height,
        thumbBase64: '',
      })
      if (signal?.aborted) {
        if (!sessionId) cleanupSession(imported.sessionId)
        return { ok: false, reason: 'failed' }
      }
      sessionId = imported.sessionId

      const lines = await recognizeFn(sessionId, imported.page.pageId, preferredLangs)
      if (signal?.aborted) return { ok: false, reason: 'failed' }

      if (lines.length > 0) {
        const words = ocrLinesToWords(lines, rendered.geom)
        if (words.length > 0) {
          const pageInserts = buildOcrBakeInserts(rendered.pageIndex, words, rendered.geom)
          if (pageInserts.length > 0) {
            inserts.push(...pageInserts)
            ocredPages++
          }
        }
      }
      return { ok: true }
    } catch (err) {
      if (signal?.aborted) return { ok: false, reason: 'failed' }
      if (isOffline(err)) return { ok: false, reason: 'offline-ocr' }
      return { ok: false, reason: 'failed' }
    }
  }

  try {
    const scanOutcome = await engine.scanForOcr(
      file,
      {
        ...(options.applyPages !== undefined ? { applyPages: options.applyPages } : {}),
        reocrExisting: options.reocrExisting === true,
      },
      onPage,
      onProgress,
    )

    if (signal?.aborted || (!scanOutcome.ok && scanOutcome.reason === 'stopped')) {
      return { ok: false, reason: 'stopped' }
    }
    if (!scanOutcome.ok) {
      return { ok: false, reason: scanOutcome.reason }
    }
    if (ocredPages === 0 || inserts.length === 0) {
      return { ok: false, reason: 'no-ocr-changes' }
    }

    const sourceBytes = await file.readBytes()
    if (signal?.aborted) return { ok: false, reason: 'stopped' }

    const bakedBytes = await bakeFn(sourceBytes, inserts)
    if (signal?.aborted) return { ok: false, reason: 'stopped' }

    const [outputName] = outputNames('ocr', file.name, 1, options)
    return {
      ok: true,
      files: [{ name: outputName!, mime: 'application/pdf', bytes: bakedBytes }],
      ocrSummary: { ocredPages, skippedPages: scanOutcome.skippedPages },
    }
  } catch (err) {
    if (signal?.aborted) return { ok: false, reason: 'stopped' }
    if (isOffline(err)) return { ok: false, reason: 'offline-ocr' }
    return { ok: false, reason: isOutOfMemory(err) ? 'too-large' : 'failed' }
  } finally {
    const sid = sessionId
    sessionId = null
    cleanupSession(sid)
  }
}
