/**
 * Owned by mobile v2 track V2 (scan).
 *
 * Holds the document scan and on-device OCR Tauri command wrappers, built on
 * `invokeMobileCommand` from `../transport` with `client.transport`, so the track does not
 * widen `MobileClient`. The root `src/index.ts` does not re-export this module.
 */
import { bytesToBase64 } from '../pdf-tools'
import { invokeMobileCommand, isMobileCommandError, type MobileClient } from '../transport'

export type ScanPlatform = 'android' | 'ios' | 'desktop'

export type ScanUnavailableReason =
  'permissionDenied' | 'noCamera' | 'noGooglePlayServices' | 'lowMemory' | 'unsupportedPlatform'

export interface ScanCapability {
  readonly platform: ScanPlatform
  readonly scannerSupported: boolean
  readonly ocrSupported: boolean
  /** True on Android (Korean v2) and iOS 16+ (Vision Revision 3); false on iOS 15. */
  readonly koreanOcrSupported: boolean
  /** True on Android where Google ML Kit is used; false on iOS. */
  readonly usesMlKit: boolean
  /** True when the device reports a camera suitable for capture. */
  readonly hasCamera?: boolean
  readonly unavailableReason?: ScanUnavailableReason
}

export interface ScanPageMeta {
  readonly pageId: string
  readonly width: number
  readonly height: number
  readonly thumbBase64: string
}

export interface ScanLaunchResult {
  readonly sessionId: string
  readonly pages: readonly ScanPageMeta[]
}

export interface ScanImportImageResult {
  readonly sessionId: string
  readonly page: ScanPageMeta
}

export interface ScanOcrBox {
  readonly x0: number
  readonly y0: number
  readonly x1: number
  readonly y1: number
}

/** Normalized bottom-left bounding box [0..1] in upright display orientation. */
export interface ScanOcrLine {
  readonly text: string
  readonly box: ScanOcrBox
  readonly confidence?: number
}

export type ScanAllowedMime =
  'application/pdf' | 'image/jpeg' | 'text/plain' | 'text/markdown' | 'application/zip'

export interface ScanResultPayload {
  readonly name: string
  readonly mime: ScanAllowedMime | string
  readonly bytes: Uint8Array
}

export interface ScanImportImagePayload {
  readonly sessionId?: string
  readonly bytes: Uint8Array
  readonly width: number
  readonly height: number
  readonly thumbBase64: string
}

export interface ScanStagedPageResult {
  readonly pageId: string
  readonly sizeBytes: number
}

export interface ScanZipPageEntry {
  readonly pageId: string
  readonly entryName: string
}

/** Decodes standard base64 into a Uint8Array without Node `Buffer`. */
export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0)
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i)
  }
  return out
}

export function isScanOfflineModelError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'NETWORK_ERROR' &&
    err.messageKey === 'mobile.scan.offlineModelRequired'
  )
}

export function isScanUnsupportedError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'INVALID_ARGUMENT' &&
    err.messageKey === 'mobile.scan.unsupported'
  )
}

export * from './book'

/** Queries platform scanner/OCR support without initializing Google ML Kit. */
export function checkScanCapability(client: MobileClient): Promise<ScanCapability> {
  return invokeMobileCommand<ScanCapability>(client.transport, 'mobile_scan_capability')
}

/** Launches the OS document scanner, creating a new temp session or appending to `sessionId`. */
export function launchDocumentScanner(
  client: MobileClient,
  options?: { readonly sessionId?: string },
): Promise<ScanLaunchResult> {
  const args: Record<string, unknown> = {}
  if (options?.sessionId !== undefined) args.sessionId = options.sessionId
  return invokeMobileCommand<ScanLaunchResult>(client.transport, 'mobile_scan_launch', args)
}

/** Imports a user-picked image into the scan temp session so it can be reviewed and OCR'd. */
export function importScanImage(
  client: MobileClient,
  payload: ScanImportImagePayload,
): Promise<ScanImportImageResult> {
  const args: Record<string, unknown> = {
    bytesBase64: bytesToBase64(payload.bytes),
    width: payload.width,
    height: payload.height,
    thumbBase64: payload.thumbBase64,
  }
  if (payload.sessionId !== undefined) args.sessionId = payload.sessionId
  return invokeMobileCommand<ScanImportImageResult>(
    client.transport,
    'mobile_scan_import_image',
    args,
  )
}

/** Reads raw JPEG bytes of one scanned page from the temp session directory. */
export async function readScanPage(
  client: MobileClient,
  sessionId: string,
  pageId: string,
): Promise<Uint8Array> {
  const res = await invokeMobileCommand<{ bytesBase64: string }>(
    client.transport,
    'mobile_scan_read_page',
    { sessionId, pageId },
  )
  return base64ToBytes(res.bytesBase64)
}

/** Runs on-device OCR on one page inside the scan temp session. */
export async function recognizeScanPageText(
  client: MobileClient,
  sessionId: string,
  pageId: string,
  preferredLangs?: readonly string[],
): Promise<ScanOcrLine[]> {
  const args: Record<string, unknown> = { sessionId, pageId }
  if (preferredLangs && preferredLangs.length > 0) args.preferredLangs = [...preferredLangs]
  const res = await invokeMobileCommand<{ lines: ScanOcrLine[] }>(
    client.transport,
    'mobile_scan_recognize_page',
    args,
  )
  return res.lines
}

/** Immediately deletes the temporary scan session directory. */
export function discardScanSession(
  client: MobileClient,
  sessionId: string,
): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_discard_session', {
    sessionId,
  })
}

/** Saves a copy of a scan result via the OS save dialog without touching active sessions. */
export function saveScanResultCopy(
  client: MobileClient,
  payload: ScanResultPayload,
): Promise<{ name: string }> {
  return invokeMobileCommand<{ name: string }>(client.transport, 'mobile_scan_save_copy', {
    suggestedName: payload.name,
    mime: payload.mime,
    bytesBase64: bytesToBase64(payload.bytes),
  })
}

/** Sends a scan result to the OS share sheet without touching active sessions. */
export function shareScanResult(
  client: MobileClient,
  payload: ScanResultPayload,
): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_share', {
    suggestedName: payload.name,
    mime: payload.mime,
    bytesBase64: bytesToBase64(payload.bytes),
  })
}

/** Stages a JPEG result inside the scan session on disk (stats existing page when unrotated). */
export function stageScanJpegOutput(
  client: MobileClient,
  payload: {
    readonly sessionId: string
    readonly sourcePageId?: string
    readonly bytes?: Uint8Array
  },
): Promise<ScanStagedPageResult> {
  const args: Record<string, unknown> = { sessionId: payload.sessionId }
  if (payload.sourcePageId !== undefined) args.sourcePageId = payload.sourcePageId
  if (payload.bytes !== undefined) args.bytesBase64 = bytesToBase64(payload.bytes)
  return invokeMobileCommand<ScanStagedPageResult>(
    client.transport,
    'mobile_scan_stage_jpeg_output',
    args,
  )
}

/** Saves a disk-staged scan JPEG page directly via file-path streaming (no base64 IPC). */
export function saveScanPageCopy(
  client: MobileClient,
  payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
): Promise<{ name: string }> {
  return invokeMobileCommand<{ name: string }>(client.transport, 'mobile_scan_save_page_copy', {
    sessionId: payload.sessionId,
    pageId: payload.pageId,
    suggestedName: payload.name,
  })
}

/** Shares a disk-staged scan JPEG page directly via file-path sharing (no base64 IPC). */
export function shareScanPage(
  client: MobileClient,
  payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_share_page', {
    sessionId: payload.sessionId,
    pageId: payload.pageId,
    suggestedName: payload.name,
  })
}

/** Streams disk-staged JPEG pages into a ZIP on disk and saves or shares it via file-path APIs. */
export function exportScanPagesZip(
  client: MobileClient,
  payload: {
    readonly sessionId: string
    readonly entries: readonly ScanZipPageEntry[]
    readonly name: string
    readonly mode: 'save' | 'share'
  },
): Promise<{ name: string }> {
  return invokeMobileCommand<{ name: string }>(client.transport, 'mobile_scan_export_pages_zip', {
    sessionId: payload.sessionId,
    entries: payload.entries,
    suggestedName: payload.name,
    mode: payload.mode,
  })
}

// ---------------------------------------------------------------------------
// Persistent scan draft storage (`mobile_scan_draft_*`)
// ---------------------------------------------------------------------------

export const SCAN_DRAFT_FORMAT_VERSION = 1

export type ScanSourceOrigin = 'document-scanner' | 'book-camera' | 'photo'
export type ScanSourceKind = 'document' | 'book'
export type ScanPageLayout = 'single' | 'spread'
export type ScanSpreadOrder = 'left-first' | 'right-first'
export type ScanPagePart = 'whole' | 'left' | 'right'
export type ScanLook = 'original' | 'clear' | 'gray' | 'bw'
export type ScanQuality = 'original' | 'balanced' | 'compact'
export type ScanRotation90 = 0 | 90 | 180 | 270
export type ScanPageFlag = 'dewarpFailed' | 'splitFailed' | 'fingerOverText' | 'possibleDuplicate'

export interface ScanPoint {
  readonly x: number
  readonly y: number
}

export interface ScanQuad {
  readonly topLeft: ScanPoint
  readonly topRight: ScanPoint
  readonly bottomRight: ScanPoint
  readonly bottomLeft: ScanPoint
}

export interface ScanSplitLine {
  readonly topX: number
  readonly bottomX: number
}

export interface ScanSourceSettings {
  readonly formatVersion: number
  readonly kind: ScanSourceKind
  readonly layout: ScanPageLayout
  readonly split?: ScanSplitLine | null
  readonly finger: boolean
  readonly order: ScanSpreadOrder
}

export interface ScanPageSettings {
  readonly formatVersion: number
  readonly part: ScanPagePart
  readonly quad?: ScanQuad | null
  readonly fineRotation: number
  readonly rotation90: ScanRotation90
  readonly look: ScanLook
}

export interface ScanSourceDiagnostics {
  readonly dewarpFailed: boolean
  readonly splitFailed: boolean
  readonly fingerOverText: boolean
  readonly possibleDuplicate: boolean
  readonly width: number
  readonly height: number
}

export interface ScanRenderDiagnostics extends ScanSourceDiagnostics {
  readonly passthrough: boolean
}

export interface ScanDraftSource {
  readonly id: string
  readonly file: string
  readonly sha256: string
  readonly origin: ScanSourceOrigin
  readonly settings: ScanSourceSettings
  readonly diagnostics: ScanSourceDiagnostics
}

export interface ScanDraftPage {
  readonly id: string
  readonly sourceId: string
  readonly part: ScanPagePart
  readonly settings: ScanPageSettings
  readonly flags: readonly ScanPageFlag[]
  readonly damaged: boolean
  readonly width: number
  readonly height: number
}

export interface ScanDraftDetail {
  readonly id: string
  readonly formatVersion: number
  readonly name: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly exportedAt?: number
  readonly hidden: boolean
  readonly sources: readonly ScanDraftSource[]
  readonly pages: readonly ScanDraftPage[]
  readonly hasDamagedPages: boolean
  readonly damagedPageIds: readonly string[]
  readonly draftDeleted?: boolean
}

export interface ScanDraftAdoptSessionResult {
  readonly releasedCount: number
}

export interface ScanDraftStagedJpegResult {
  readonly sessionId: string
  readonly pageId: string
  readonly sizeBytes: number
  readonly cacheKey: string
  readonly diagnostics: ScanRenderDiagnostics
  readonly flags: readonly ScanPageFlag[]
}

export interface ScanDraftSummary {
  readonly id: string
  readonly formatVersion: number
  readonly name: string
  readonly pageCount: number
  readonly createdAt: number
  readonly updatedAt: number
  readonly exportedAt?: number
  readonly firstPageId?: string
  readonly thumbBase64?: string
  readonly isOpen: boolean
  readonly unsupportedVersion: boolean
  readonly damaged: boolean
}

export interface ScanDraftOpenResult {
  readonly lockToken: string
  readonly draft: ScanDraftDetail
  readonly ingestedFromIncoming: number
}

export interface ScanDraftMutationResult {
  readonly draft: ScanDraftDetail
  readonly addedSourceIds: readonly string[]
  readonly addedPageIds: readonly string[]
}

export interface ScanDraftIncomingTarget {
  readonly draftId: string
  readonly incomingDir: string
}

export interface ScanDraftIngestResult {
  readonly draft?: ScanDraftDetail
  readonly ingestedSources: number
  readonly discardedIncomplete: number
  readonly addedPageIds: readonly string[]
}

export interface ScanDraftRenderedPage {
  readonly bytes: Uint8Array
  readonly cacheKey: string
  readonly diagnostics: ScanRenderDiagnostics
  readonly flags?: readonly ScanPageFlag[]
}

export interface ScanDraftSourceImage {
  readonly bytes: Uint8Array
  readonly mime: string
  readonly width: number
  readonly height: number
}

export interface ScanDraftThumbnail {
  readonly bytesBase64: string
  readonly width: number
  readonly height: number
  readonly diagnostics?: ScanRenderDiagnostics
  readonly flags?: readonly ScanPageFlag[]
}

export interface ScanDraftOcrCacheRead {
  readonly cacheKey: string
  readonly hit: boolean
  readonly lines?: readonly ScanOcrLine[]
}

export interface ScanDraftOcrCacheWrite {
  readonly cacheKey: string
  readonly ok: boolean
}

export interface ScanDraftRecognizeResult {
  readonly cacheKey: string
  readonly cached: boolean
  readonly lines: readonly ScanOcrLine[]
}

export interface ScanDraftDeleteAllResult {
  readonly deletedCount: number
  readonly freedBytes: number
  readonly skippedCount?: number
}

export interface ScanDraftStorageUsage {
  readonly draftCount: number
  readonly totalBytes: number
}

export interface ScanPageSettingsPatch {
  readonly quad?: ScanQuad | null
  readonly fineRotation?: number
  readonly rotation90?: ScanRotation90
  readonly look?: ScanLook
  readonly reset?: boolean
}

export type ScanBatchPageOp =
  | { readonly kind: 'rotateCw90' }
  | { readonly kind: 'rotateCcw90' }
  | { readonly kind: 'setLook'; readonly look: ScanLook }

export function isScanDraftAlreadyOpenError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'INVALID_ARGUMENT' &&
    err.messageKey === 'mobile.scan.draftAlreadyOpen'
  )
}

export function isScanDraftBusyError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'INVALID_ARGUMENT' &&
    err.messageKey === 'mobile.scan.draftBusy'
  )
}

export function isScanDraftInUseError(err: unknown): boolean {
  return isScanDraftAlreadyOpenError(err) || isScanDraftBusyError(err)
}

export function isScanDraftUnsupportedVersionError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'INVALID_ARGUMENT' &&
    err.messageKey === 'mobile.scan.draftUnsupportedVersion'
  )
}

export function isScanDraftCorruptError(err: unknown): boolean {
  return (
    isMobileCommandError(err) &&
    err.code === 'CORRUPT_CONTAINER' &&
    (err.messageKey === 'mobile.scan.draftCorrupt' ||
      err.messageKey === 'mobile.scan.pageDamaged' ||
      err.messageKey === 'mobile.scan.damagedImage')
  )
}

/** Lists all visible (non-hidden) scan drafts, newest updated first. */
export function listScanDrafts(client: MobileClient): Promise<ScanDraftSummary[]> {
  return invokeMobileCommand<ScanDraftSummary[]>(client.transport, 'mobile_scan_draft_list')
}

/** Adopts a renderer session nonce, dropping any open locks held by prior renderer sessions. */
export function adoptScanDraftSession(
  client: MobileClient,
  sessionNonce: string,
): Promise<ScanDraftAdoptSessionResult> {
  return invokeMobileCommand<ScanDraftAdoptSessionResult>(
    client.transport,
    'mobile_scan_draft_adopt_session',
    { sessionNonce },
  )
}

/** Opens a scan draft with an exclusive lock, ingesting any completed `incoming/` shots. */
export function openScanDraft(
  client: MobileClient,
  draftId: string,
  options?: { readonly ownerId?: string; readonly sessionNonce?: string },
): Promise<ScanDraftOpenResult> {
  const args: Record<string, unknown> = { draftId }
  if (options?.ownerId !== undefined) args.ownerId = options.ownerId
  if (options?.sessionNonce !== undefined) args.sessionNonce = options.sessionNonce
  return invokeMobileCommand<ScanDraftOpenResult>(client.transport, 'mobile_scan_draft_open', args)
}

/** Releases a scan draft lock; hidden temporary drafts are deleted immediately on close. */
export function closeScanDraft(
  client: MobileClient,
  draftId: string,
  options?: { readonly lockToken?: string; readonly sessionNonce?: string },
): Promise<{ ok: boolean }> {
  const args: Record<string, unknown> = { draftId }
  if (options?.lockToken !== undefined) args.lockToken = options.lockToken
  if (options?.sessionNonce !== undefined) args.sessionNonce = options.sessionNonce
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_draft_close', args)
}

/** Creates a hidden temporary draft (`hidden: true`) for ephemeral insert flows. */
export function createTempScanDraft(
  client: MobileClient,
  options?: {
    readonly defaultName?: string
    readonly ownerId?: string
    readonly sessionNonce?: string
  },
): Promise<ScanDraftOpenResult> {
  const args: Record<string, unknown> = {}
  if (options?.defaultName !== undefined) args.defaultName = options.defaultName
  if (options?.ownerId !== undefined) args.ownerId = options.ownerId
  if (options?.sessionNonce !== undefined) args.sessionNonce = options.sessionNonce
  return invokeMobileCommand<ScanDraftOpenResult>(
    client.transport,
    'mobile_scan_draft_create_temp',
    args,
  )
}

/** Renames a scan draft and clears its exported indicator. */
export function renameScanDraft(
  client: MobileClient,
  draftId: string,
  name: string,
): Promise<ScanDraftDetail> {
  return invokeMobileCommand<ScanDraftDetail>(client.transport, 'mobile_scan_draft_rename', {
    draftId,
    name,
  })
}

/** Copies OS-scanner temp session pages into a draft, creating the draft on first page. */
export function addSessionPagesToScanDraft(
  client: MobileClient,
  payload: {
    readonly draftId?: string
    readonly sessionId: string
    readonly pageIds: readonly string[]
    readonly defaultName?: string
    readonly hidden?: boolean
  },
): Promise<ScanDraftMutationResult> {
  const args: Record<string, unknown> = {
    sessionId: payload.sessionId,
    pageIds: [...payload.pageIds],
  }
  if (payload.draftId !== undefined) args.draftId = payload.draftId
  if (payload.defaultName !== undefined) args.defaultName = payload.defaultName
  if (payload.hidden !== undefined) args.hidden = payload.hidden
  return invokeMobileCommand<ScanDraftMutationResult>(
    client.transport,
    'mobile_scan_draft_add_from_session',
    args,
  )
}

/** Adds one imported photo into a draft, creating the draft when `draftId` is omitted. */
export function addPhotoToScanDraft(
  client: MobileClient,
  payload: {
    readonly draftId?: string
    readonly bytes: Uint8Array
    readonly defaultName?: string
    readonly hidden?: boolean
    readonly detectQuad?: boolean
  },
): Promise<ScanDraftMutationResult> {
  const args: Record<string, unknown> = {
    bytesBase64: bytesToBase64(payload.bytes),
  }
  if (payload.draftId !== undefined) args.draftId = payload.draftId
  if (payload.defaultName !== undefined) args.defaultName = payload.defaultName
  if (payload.hidden !== undefined) args.hidden = payload.hidden
  if (payload.detectQuad !== undefined) args.detectQuad = payload.detectQuad
  return invokeMobileCommand<ScanDraftMutationResult>(
    client.transport,
    'mobile_scan_draft_add_photo',
    args,
  )
}

/** Reserves a draft ID and `incoming/` drop-zone path without creating an empty draft folder. */
export function prepareScanDraftIncoming(
  client: MobileClient,
  options?: { readonly draftId?: string },
): Promise<ScanDraftIncomingTarget> {
  const args: Record<string, unknown> = {}
  if (options?.draftId !== undefined) args.draftId = options.draftId
  return invokeMobileCommand<ScanDraftIncomingTarget>(
    client.transport,
    'mobile_scan_draft_prepare_incoming',
    args,
  )
}

/** Ingests completed captures from `incoming/` into `sources/` and discards incomplete temp files. */
export function ingestScanDraftIncoming(
  client: MobileClient,
  draftId: string,
  options?: { readonly defaultName?: string; readonly hidden?: boolean },
): Promise<ScanDraftIngestResult> {
  const args: Record<string, unknown> = { draftId }
  if (options?.defaultName !== undefined) args.defaultName = options.defaultName
  if (options?.hidden !== undefined) args.hidden = options.hidden
  return invokeMobileCommand<ScanDraftIngestResult>(
    client.transport,
    'mobile_scan_draft_ingest_incoming',
    args,
  )
}

/** Updates source-level settings (kind, layout, split, finger, order) and rebuilds its pages. */
export function updateScanDraftSourceSettings(
  client: MobileClient,
  draftId: string,
  sourceId: string,
  settings: ScanSourceSettings,
): Promise<ScanDraftDetail> {
  return invokeMobileCommand<ScanDraftDetail>(
    client.transport,
    'mobile_scan_draft_update_source_settings',
    { draftId, sourceId, settings },
  )
}

/** Updates one page's crop quad, fine rotation, 90-degree rotation, look, or resets to defaults. */
export function updateScanDraftPageSettings(
  client: MobileClient,
  draftId: string,
  pageId: string,
  patch: ScanPageSettingsPatch,
): Promise<ScanDraftDetail> {
  return invokeMobileCommand<ScanDraftDetail>(
    client.transport,
    'mobile_scan_draft_update_page_settings',
    { draftId, pageId, patch },
  )
}

/** Applies a batch operation (rotate 90 or set look) across multiple pages. */
export function batchUpdateScanDraftPages(
  client: MobileClient,
  draftId: string,
  pageIds: readonly string[],
  op: ScanBatchPageOp,
): Promise<ScanDraftDetail> {
  return invokeMobileCommand<ScanDraftDetail>(
    client.transport,
    'mobile_scan_draft_batch_update_pages',
    { draftId, pageIds: [...pageIds], op },
  )
}

/** Reorders pages according to a complete permutation of the draft's page IDs. */
export function reorderScanDraftPages(
  client: MobileClient,
  draftId: string,
  pageIds: readonly string[],
): Promise<ScanDraftDetail> {
  return invokeMobileCommand<ScanDraftDetail>(client.transport, 'mobile_scan_draft_reorder_pages', {
    draftId,
    pageIds: [...pageIds],
  })
}

/** Deletes one or more pages and cleans up unreferenced sources and OCR files. */
export function deleteScanDraftPages(
  client: MobileClient,
  draftId: string,
  pageIds: readonly string[],
): Promise<ScanDraftDetail> {
  return invokeMobileCommand<ScanDraftDetail>(client.transport, 'mobile_scan_draft_delete_pages', {
    draftId,
    pageIds: [...pageIds],
  })
}

/** Renders a draft page through `scan-engine` at the requested quality (cached on disk). */
export async function renderScanDraftPage(
  client: MobileClient,
  draftId: string,
  pageId: string,
  quality?: ScanQuality,
): Promise<ScanDraftRenderedPage> {
  const args: Record<string, unknown> = { draftId, pageId }
  if (quality !== undefined) args.quality = quality
  const res = await invokeMobileCommand<{
    bytesBase64: string
    cacheKey: string
    diagnostics: ScanRenderDiagnostics
    flags?: readonly ScanPageFlag[]
  }>(client.transport, 'mobile_scan_draft_render_page', args)
  return {
    bytes: base64ToBytes(res.bytesBase64),
    cacheKey: res.cacheKey,
    diagnostics: res.diagnostics,
    ...(res.flags !== undefined ? { flags: res.flags } : {}),
  }
}

/** Renders a draft page as JPEG and stages it on disk for per-page save/share and ZIP export. */
export function stageScanDraftJpegOutput(
  client: MobileClient,
  payload: {
    readonly draftId: string
    readonly pageId: string
    readonly quality?: ScanQuality
    readonly sessionId?: string
  },
): Promise<ScanDraftStagedJpegResult> {
  const args: Record<string, unknown> = {
    draftId: payload.draftId,
    pageId: payload.pageId,
  }
  if (payload.quality !== undefined) args.quality = payload.quality
  if (payload.sessionId !== undefined) args.sessionId = payload.sessionId
  return invokeMobileCommand<ScanDraftStagedJpegResult>(
    client.transport,
    'mobile_scan_draft_stage_jpeg_output',
    args,
  )
}

/** Reads the untouched original source image bytes for re-cropping. */
export async function readScanDraftSource(
  client: MobileClient,
  draftId: string,
  sourceId: string,
): Promise<ScanDraftSourceImage> {
  const res = await invokeMobileCommand<{
    bytesBase64: string
    mime: string
    width: number
    height: number
  }>(client.transport, 'mobile_scan_draft_read_source', { draftId, sourceId })
  return {
    bytes: base64ToBytes(res.bytesBase64),
    mime: res.mime,
    width: res.width,
    height: res.height,
  }
}

/** Renders or returns a cached JPEG thumbnail for a draft page. */
export function thumbnailScanDraftPage(
  client: MobileClient,
  draftId: string,
  pageId: string,
  maxLongSide?: number,
): Promise<ScanDraftThumbnail> {
  const args: Record<string, unknown> = { draftId, pageId }
  if (maxLongSide !== undefined) args.maxLongSide = maxLongSide
  return invokeMobileCommand<ScanDraftThumbnail>(
    client.transport,
    'mobile_scan_draft_thumbnail',
    args,
  )
}

/** Reads a cached OCR result keyed by `scan_engine::cache_key`. */
export function readScanDraftOcr(
  client: MobileClient,
  draftId: string,
  pageId: string,
): Promise<ScanDraftOcrCacheRead> {
  return invokeMobileCommand<ScanDraftOcrCacheRead>(
    client.transport,
    'mobile_scan_draft_read_ocr',
    { draftId, pageId },
  )
}

/** Stores OCR lines under the page's current `scan_engine::cache_key`. */
export function writeScanDraftOcr(
  client: MobileClient,
  draftId: string,
  pageId: string,
  lines: readonly ScanOcrLine[],
): Promise<ScanDraftOcrCacheWrite> {
  return invokeMobileCommand<ScanDraftOcrCacheWrite>(
    client.transport,
    'mobile_scan_draft_write_ocr',
    { draftId, pageId, lines: [...lines] },
  )
}

/** Runs on-device OCR on a draft page with automatic disk cache reuse. */
export function recognizeScanDraftPage(
  client: MobileClient,
  draftId: string,
  pageId: string,
  preferredLangs?: readonly string[],
): Promise<ScanDraftRecognizeResult> {
  const args: Record<string, unknown> = { draftId, pageId }
  if (preferredLangs && preferredLangs.length > 0) args.preferredLangs = [...preferredLangs]
  return invokeMobileCommand<ScanDraftRecognizeResult>(
    client.transport,
    'mobile_scan_draft_recognize_page',
    args,
  )
}

/** Records a successful export timestamp on the draft (and optionally adds the export name to recents). */
export function markScanDraftExported(
  client: MobileClient,
  draftId: string,
  exportedName?: string,
): Promise<ScanDraftDetail> {
  const args: Record<string, unknown> = { draftId }
  if (exportedName !== undefined) args.exportedName = exportedName
  return invokeMobileCommand<ScanDraftDetail>(
    client.transport,
    'mobile_scan_draft_mark_exported',
    args,
  )
}

/** Returns up to 5 recent scan export names, newest first. */
export async function listScanRecentNames(client: MobileClient): Promise<string[]> {
  const res = await invokeMobileCommand<{ names: string[] }>(
    client.transport,
    'mobile_scan_draft_recent_names',
  )
  return res.names
}

/** Records a scan export name at the front of the recent names list. */
export async function recordScanRecentName(client: MobileClient, name: string): Promise<string[]> {
  const res = await invokeMobileCommand<{ names: string[] }>(
    client.transport,
    'mobile_scan_draft_record_recent_name',
    { name },
  )
  return res.names
}

/** Permanently deletes one scan draft. */
export function deleteScanDraft(client: MobileClient, draftId: string): Promise<{ ok: boolean }> {
  return invokeMobileCommand<{ ok: boolean }>(client.transport, 'mobile_scan_draft_delete', {
    draftId,
  })
}

/** Permanently deletes all visible scan drafts while keeping recent export names. */
export function deleteAllScanDrafts(client: MobileClient): Promise<ScanDraftDeleteAllResult> {
  return invokeMobileCommand<ScanDraftDeleteAllResult>(
    client.transport,
    'mobile_scan_draft_delete_all',
  )
}

/** Returns the visible draft count and total disk bytes used. */
export function getScanDraftStorageUsage(client: MobileClient): Promise<ScanDraftStorageUsage> {
  return invokeMobileCommand<ScanDraftStorageUsage>(
    client.transport,
    'mobile_scan_draft_storage_usage',
  )
}
