/**
 * Helper actions for the Document Scan result stage:
 * clipboard copying (with lazy OCR + draft OCR cache reuse), lazy OCR baking for
 * [Ask AI] on image-only PDFs, and storage-full / out-of-memory error classification.
 */
import {
  isScanOfflineModelError,
  recognizeScanDraftPage,
  renderScanDraftPage,
  type ScanDraftDetail,
  type ScanOcrLine,
  type ScanQuality,
} from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../../home/homeHost'
import type { MobileStringKey } from '../../i18n'
import {
  buildScanOutput,
  formatOcrPagesText,
  isScanOutOfMemoryError,
  isScanStorageFullError,
  type ScanPdfPaper,
  type ScanReviewPage,
} from './scanEngine'
import type { ScanEnv } from './scanEnv'

export interface LastBuildMeta {
  readonly draftId: string
  readonly pagesSig: string
  readonly paper: ScanPdfPaper
  readonly quality: ScanQuality
  readonly ocrEnabled: boolean
  readonly ocrLinesByPage: Readonly<Record<string, readonly ScanOcrLine[]>>
}

export type ScanBuildFailureReason =
  'cancelled' | 'no-text' | 'offline-ocr' | 'too-large' | 'storage-full' | 'failed'

/** Maps a scan/insert build failure reason to its localized user-facing message key. */
export function scanBuildFailureErrorKey(
  reason: ScanBuildFailureReason,
  fallback: MobileStringKey = 'scanErrFailed',
): MobileStringKey {
  switch (reason) {
    case 'no-text':
      return 'scanErrNoText'
    case 'offline-ocr':
      return 'scanOfflineOcrMessage'
    case 'storage-full':
      return 'scanErrStorageFull'
    case 'too-large':
      return 'scanErrTooLarge'
    default:
      return fallback
  }
}

export function classifyScanExportError(err: unknown, fallback: MobileStringKey): MobileStringKey {
  if (isScanStorageFullError(err)) return 'scanErrStorageFull'
  if (isScanOutOfMemoryError(err)) return 'scanErrTooLarge'
  return fallback
}

export async function copyTextToClipboard(text: string): Promise<void> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  if (typeof document !== 'undefined') {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', 'true')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    try {
      const ok = document.execCommand('copy')
      if (!ok) throw new Error('clipboard copy failed')
    } finally {
      area.remove()
    }
    return
  }
  throw new Error('clipboard unavailable')
}

export async function collectScanPagesCopyText(params: {
  readonly host: HomeHost
  readonly env: ScanEnv
  readonly draft: ScanDraftDetail
  readonly pagesSig: string
  readonly preferredLangs: readonly string[]
  readonly cachedMeta: LastBuildMeta | null
  readonly fallbackPaper: ScanPdfPaper
  readonly fallbackQuality: ScanQuality
}): Promise<{ readonly text: string; readonly nextMeta: LastBuildMeta }> {
  const { host, env, draft, pagesSig, preferredLangs, cachedMeta, fallbackPaper, fallbackQuality } =
    params
  const readable = draft.pages.filter((p) => !p.damaged)
  const canReuseCache =
    cachedMeta !== null &&
    cachedMeta.draftId === draft.id &&
    cachedMeta.pagesSig === pagesSig &&
    readable.every((p) => Object.prototype.hasOwnProperty.call(cachedMeta.ocrLinesByPage, p.id))

  const ocrLinesByPage: Record<string, readonly ScanOcrLine[]> = canReuseCache
    ? { ...cachedMeta.ocrLinesByPage }
    : {}

  if (!canReuseCache) {
    const recognizeFn =
      env.recognizeDraftPage ??
      ((h, did, pid, langs) => recognizeScanDraftPage(h.client, did, pid, langs))
    for (const page of readable) {
      const res = await recognizeFn(host, draft.id, page.id, preferredLangs)
      ocrLinesByPage[page.id] = res.lines
    }
  }

  const nextMeta: LastBuildMeta = {
    draftId: draft.id,
    pagesSig,
    paper: cachedMeta?.paper ?? fallbackPaper,
    quality: cachedMeta?.quality ?? fallbackQuality,
    ocrEnabled: cachedMeta?.ocrEnabled ?? false,
    ocrLinesByPage,
  }

  const linesPerPage = readable.map((p) => ocrLinesByPage[p.id] ?? [])
  const text = formatOcrPagesText(
    linesPerPage,
    readable.map(() => 0),
    'txt',
  )
  return { text, nextMeta }
}

export async function buildSearchablePdfForAi(params: {
  readonly host: HomeHost
  readonly env: ScanEnv
  readonly draft: ScanDraftDetail
  readonly fileName: string
  readonly paper: ScanPdfPaper
  readonly quality: ScanQuality
  readonly preferredLangs: readonly string[]
  readonly thumbCache: Readonly<Record<string, string>>
}): Promise<
  | { readonly ok: true; readonly bytes: Uint8Array }
  | { readonly ok: false; readonly errorKey: MobileStringKey }
> {
  const { host, env, draft, fileName, paper, quality, preferredLangs, thumbCache } = params
  const readable = draft.pages.filter((p) => !p.damaged)
  const renderFn =
    env.renderDraftPage ?? ((h, did, pid, q) => renderScanDraftPage(h.client, did, pid, q))
  const recognizeFn =
    env.recognizeDraftPage ??
    ((h, did, pid, langs) => recognizeScanDraftPage(h.client, did, pid, langs))
  const builder = env.buildOutput ?? buildScanOutput
  const buildPages: ScanReviewPage[] = readable.map((p) => ({
    id: p.id,
    pageId: p.id,
    width: p.width,
    height: p.height,
    rotation: 0,
    thumbBase64: thumbCache[p.id] ?? '',
  }))

  const outcome = await builder({
    baseName: fileName,
    format: 'pdf',
    paper,
    quality,
    ocrEnabled: true,
    pages: buildPages,
    preferredLangs,
    readPageBytes: async (page) => {
      const rendered = await renderFn(host, draft.id, page.pageId, quality)
      return rendered.bytes
    },
    recognizePage: async (page, langs) => {
      const res = await recognizeFn(host, draft.id, page.pageId, langs)
      return res.lines
    },
    isOfflineOcrError: isScanOfflineModelError,
    isStorageFullError: isScanStorageFullError,
  })
  if (!outcome.ok) {
    return { ok: false, errorKey: scanBuildFailureErrorKey(outcome.reason) }
  }
  return { ok: true, bytes: outcome.files[0]!.bytes }
}
