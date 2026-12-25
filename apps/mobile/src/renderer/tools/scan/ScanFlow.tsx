/**
 * Full-screen Document Scan layer (mobile v2 track V2, persistent draft architecture).
 *
 * Organized into three clear stages:
 *   1. Start stage (capability check, Android ML Kit notice, scan home, and draft list)
 *   2. Review stage (persistent draft editing: drag reorder, multi-select batch ops, full-screen
 *      page editor with re-crop/fine-rotation/look/reset, flag badges, damaged-page handling,
 *      book camera continuation, and book source settings)
 *   3. Processing & Result stage (output settings, recent name chips, on-device OCR cache,
 *      output build, result sheet, copy-all, AI action, and post-export delete)
 */
import {
  addPhotoToScanDraft,
  addSessionPagesToScanDraft,
  adoptScanDraftSession,
  batchUpdateScanDraftPages,
  checkScanCapability,
  closeScanDraft,
  createTempScanDraft,
  deleteScanDraft,
  deleteScanDraftPages,
  discardScanSession,
  exportScanPagesZip,
  ingestScanDraftIncoming,
  isScanDraftAlreadyOpenError,
  isScanDraftCorruptError,
  isScanDraftInUseError,
  isScanDraftUnsupportedVersionError,
  isScanOfflineModelError,
  isScanUnsupportedError,
  launchBookCamera,
  launchDocumentScanner,
  listScanDrafts,
  listScanRecentNames,
  markScanDraftExported,
  openScanDraft,
  readScanDraftSource,
  recognizeScanDraftPage,
  renderScanDraftPage,
  renameScanDraft,
  reorderScanDraftPages,
  saveScanPageCopy,
  saveScanResultCopy,
  shareScanPage,
  shareScanResult,
  stageScanDraftJpegOutput,
  thumbnailScanDraftPage,
  updateScanDraftPageSettings,
  updateScanDraftSourceSettings,
  type ScanCapability,
  type ScanDraftDetail,
  type ScanDraftPage,
  type ScanDraftSource,
  type ScanDraftSummary,
  type ScanLook,
  type ScanOcrLine,
  type ScanPageFlag,
  type ScanPageSettingsPatch,
  type ScanQuality,
  type ScanRenderDiagnostics,
  type ScanRotation90,
  type ScanSourceSettings,
} from '@genoffice/mobile-bridge/scan'
import { bytesToBase64 } from '@genoffice/mobile-bridge/pdf-tools'
import { isMobileCommandError, type MobileDocFormat } from '@genoffice/mobile-bridge/transport'
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { clearMobileAiPanelRequest, requestMobileAiPanelOnNextDocument } from '../../ai/runState'
import { IconBack } from '../../components/MobileIcons'
import { ScanWarningIcon } from '../../components/icons/scanReview'
import { Button, EmptyState, IconButton, LinearProgress, Spinner, iconPx } from '../../ds'
import type { HomeHost } from '../../home/homeHost'
import { useKeepScreenOn } from '../../home/keepScreenOn'
import { getHomePrefs, updateHomePrefs, useHomePrefs } from '../../home/prefsStore'
import { useMobileLocale, type MobileStringKey } from '../../i18n'
import { useBackLayer } from '../../shell/backStack'
import { useEditorOpens } from '../env'
import { readScanImageInfo } from '../engine/scanOps'
import { ConfirmDialog } from '../flow/ConfirmDialog'
import {
  ensureScanDraftSessionAdopted,
  focusOpenScanDraft,
  getScanRendererSessionNonce,
  isScanDraftRegistered,
  registerActiveScanFlow,
  registerOpenScanDraft,
} from './draftLockRegistry'
import { ScanHomeStep } from './ScanHomeStep'
import { ScanInsertStartStep } from './ScanInsertStartStep'
import { ScanNoticeSheet } from './ScanNoticeSheet'
import { ScanOutputOptions } from './ScanOutputOptions'
import { ScanPageEditor } from './ScanPageEditor'
import { resolvePageFlags } from './ScanPageFlagBadge'
import { ScanResultSheet } from './ScanResultSheet'
import { ScanReviewStep } from './ScanReviewStep'
import { ScanUnavailableView, type ScanFallbackKind } from './ScanUnavailableView'
import { openBookCamera } from './openBookCamera'
import type { ScanInsertReadyPayload } from './scanInsertTypes'
import {
  buildScanOutput,
  defaultScanBaseName,
  isScanStorageFullError,
  sanitizeBaseName,
  zipScanFiles,
  type ScanOutputFormat,
  type ScanPdfPaper,
  type ScanResultFile,
  type ScanReviewPage,
} from './scanEngine'
import {
  buildSearchablePdfForAi,
  classifyScanExportError,
  collectScanPagesCopyText,
  copyTextToClipboard,
  scanBuildFailureErrorKey,
  type LastBuildMeta,
} from './scanOutputActions'
import { loadScanOutputPrefs, nextNumberedScanName, saveScanOutputPrefs } from './scanOutputPrefs'
import {
  SCAN_MLKIT_DECLINED_TIP_ID,
  SCAN_MLKIT_NOTICE_TIP_ID,
  useScanEnv,
  type ScanFlowProps,
  type ScanPhase,
} from './scanEnv'
import './scan.css'

type HostWithCopy = HomeHost & {
  openUntitledCopy?(params: {
    format: MobileDocFormat
    name: string
    bytesBase64: string
  }): Promise<boolean | void>
}

type ConfirmState =
  | { readonly kind: 'stop' }
  | { readonly kind: 'discard-draft' }
  | { readonly kind: 'offline-ocr' }
  | { readonly kind: 'delete-after-export' }

type DraftErrorKind = 'unsupportedVersion' | 'corrupt'

let nextOwnerSeq = 1

const isCancelled = (err: unknown) => isMobileCommandError(err) && err.code === 'USER_CANCELLED'
const isPermissionDenied = (err: unknown) =>
  isMobileCommandError(err) && err.code === 'PERMISSION_DENIED'

function preferredOcrLangsFor(uiLang: string): string[] {
  const map: Record<string, string> = {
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
  const langs: string[] = []
  const primary = map[uiLang]
  if (primary) langs.push(primary)
  for (const fallback of ['ko-KR', 'en-US']) {
    if (!langs.includes(fallback)) langs.push(fallback)
  }
  return langs
}

function isSupportedNativeImageBytes(bytes: Uint8Array): boolean {
  const isJpeg = bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8
  const isPng =
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  return isJpeg || isPng
}

/**
 * Normalizes a picked image file to JPEG (used by photo helpers and non-JPEG/PNG conversion).
 * Preserved as a named export for compatibility with existing photo-orientation tests.
 */
export async function prepareImportedPhoto(
  file: File,
): Promise<{ bytes: Uint8Array; width: number; height: number; thumbBase64: string }> {
  const raw = new Uint8Array(await file.arrayBuffer())
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return { bytes: raw, width: 1240, height: 1754, thumbBase64: '' }
  }
  try {
    const bitmap = await createImageBitmap(file)
    try {
      const maxEdge = 2480
      const longest = Math.max(bitmap.width, bitmap.height)
      const scale = longest > maxEdge ? maxEdge / longest : 1
      const w = Math.max(1, Math.round(bitmap.width * scale))
      const h = Math.max(1, Math.round(bitmap.height * scale))

      let jpegBytes = raw
      const isJpeg =
        file.type === 'image/jpeg' || (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xd8)
      const imageInfo = isJpeg ? readScanImageInfo(raw) : null
      const needsExifBake = (imageInfo?.orientation ?? 1) !== 1
      if (!isJpeg || scale < 1 || needsExifBake) {
        const canvas = document.createElement('canvas')
        canvas.width = w
        canvas.height = h
        const ctx = canvas.getContext('2d')
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, w, h)
          const blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, 'image/jpeg', 0.88),
          )
          if (blob) jpegBytes = new Uint8Array(await blob.arrayBuffer())
        }
      }

      const thumbMax = 320
      const tScale = Math.min(1, thumbMax / Math.max(bitmap.width, bitmap.height))
      const tw = Math.max(1, Math.round(bitmap.width * tScale))
      const th = Math.max(1, Math.round(bitmap.height * tScale))
      let thumbBase64 = ''
      const tCanvas = document.createElement('canvas')
      tCanvas.width = tw
      tCanvas.height = th
      const tCtx = tCanvas.getContext('2d')
      if (tCtx) {
        tCtx.drawImage(bitmap, 0, 0, tw, th)
        const tBlob = await new Promise<Blob | null>((resolve) =>
          tCanvas.toBlob(resolve, 'image/jpeg', 0.8),
        )
        if (tBlob) thumbBase64 = bytesToBase64(new Uint8Array(await tBlob.arrayBuffer()))
      }
      return { bytes: jpegBytes, width: w, height: h, thumbBase64 }
    } finally {
      bitmap.close()
    }
  } catch {
    return { bytes: raw, width: 1240, height: 1754, thumbBase64: '' }
  }
}

async function readOriginalPhotoBytes(file: File): Promise<Uint8Array> {
  const raw = new Uint8Array(await file.arrayBuffer())
  if (isSupportedNativeImageBytes(raw)) return raw
  const converted = await prepareImportedPhoto(file)
  return converted.bytes
}

function nextRotation90(rot: ScanRotation90): ScanRotation90 {
  return ((rot + 90) % 360) as ScanRotation90
}

function formatOfResultFile(file: ScanResultFile): MobileDocFormat | null {
  if (file.mime === 'application/pdf') return 'pdf'
  if (file.mime === 'text/plain') return 'txt'
  if (file.mime === 'text/markdown') return 'md'
  return null
}

function pageRenderSignature(page: ScanDraftPage, source: ScanDraftSource | undefined): string {
  return JSON.stringify([
    page.id,
    page.settings.part,
    page.settings.quad ?? null,
    page.settings.fineRotation,
    page.settings.rotation90,
    page.settings.look,
    source?.settings ?? null,
  ])
}

function bytesToImageUrl(bytes: Uint8Array, mime: string): { url: string; revoke?: () => void } {
  if (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const blob = new Blob([copy], { type: mime })
    const url = URL.createObjectURL(blob)
    return { url, revoke: () => URL.revokeObjectURL(url) }
  }
  return { url: `data:${mime};base64,${bytesToBase64(bytes)}` }
}

/** Synthesizes a minimal in-memory draft when a test supplies legacy `initialPages`. */
function draftFromLegacyPages(pages: readonly ScanReviewPage[], name: string): ScanDraftDetail {
  const sources: ScanDraftSource[] = pages.map((p) => ({
    id: `src-${p.id}`,
    file: `${p.id}.jpg`,
    sha256: `legacy-${p.id}`,
    origin: 'document-scanner',
    settings: {
      formatVersion: 1,
      kind: 'document',
      layout: 'single',
      split: null,
      finger: false,
      order: 'left-first',
    },
    diagnostics: {
      dewarpFailed: false,
      splitFailed: false,
      fingerOverText: false,
      possibleDuplicate: false,
      width: p.width,
      height: p.height,
    },
  }))
  const draftPages: ScanDraftPage[] = pages.map((p) => ({
    id: p.pageId,
    sourceId: `src-${p.id}`,
    part: 'whole',
    settings: {
      formatVersion: 1,
      part: 'whole',
      quad: null,
      fineRotation: 0,
      rotation90: p.rotation,
      look: 'original',
    },
    flags: [],
    damaged: false,
    width: p.width,
    height: p.height,
  }))
  return {
    id: 'legacy-preview-draft',
    formatVersion: 1,
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    hidden: false,
    sources,
    pages: draftPages,
    hasDamagedPages: false,
    damagedPageIds: [],
  }
}

export type ScanFlowScreenProps = ScanFlowProps & {
  /** `'normal'` (default) uses persistent drafts; `'insert'` uses a hidden temporary draft for PDF editor insert. */
  readonly mode?: 'normal' | 'insert'
  /** Invoked in `'insert'` mode when the user confirms pages on the review screen. */
  readonly onInsertReady?: (payload: ScanInsertReadyPayload) => void
}

export default function ScanFlowScreen({
  host,
  onClose,
  initialDraftId,
  mode = 'normal',
  onInsertReady,
}: ScanFlowScreenProps) {
  const isInsertMode = mode === 'insert'
  const { t, lang } = useMobileLocale()
  const env = useScanEnv()
  const editorOpens = useEditorOpens()
  const { prefs: homePrefs, isEditorOn } = useHomePrefs()
  const copyHost = host as HostWithCopy

  const ownerIdRef = useRef(`scan-flow-${nextOwnerSeq++}`)
  const mountedRef = useRef(true)
  const closedRef = useRef(false)
  const handedOffRef = useRef(false)
  const hostRef = useRef(host)
  hostRef.current = host
  const envRef = useRef(env)
  envRef.current = env
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose
  const onInsertReadyRef = useRef(onInsertReady)
  onInsertReadyRef.current = onInsertReady
  const tRef = useRef(t)
  tRef.current = t

  const lockTokenRef = useRef<string | null>(null)
  const draftIdRef = useRef<string | null>(env.initialDraft?.id ?? null)
  const stagedSessionIdRef = useRef<string | null>(null)
  const pendingNoticeActionRef = useRef<'document' | 'book' | 'photos' | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const photoInputRef = useRef<HTMLInputElement | null>(null)
  const pendingPhotoModeRef = useRef<{ bypassMlKit: boolean } | null>(null)
  const renameTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const initialDefaultName = useMemo(
    () => env.initialDraft?.name ?? defaultScanBaseName(t('scanDefaultNamePrefix')),
    // Computed once for initial state; subsequent draft opens replace fileName.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  const [phase, setPhase] = useState<ScanPhase>(env.initialPhase ?? 'checking')
  const [capability, setCapability] = useState<ScanCapability | null>(env.initialCapability ?? null)
  const [drafts, setDrafts] = useState<readonly ScanDraftSummary[]>(env.initialDrafts ?? [])
  const [loadingDrafts, setLoadingDrafts] = useState(false)
  const startedFromHomeRef = useRef(!initialDraftId && !env.initialPhase)
  const [fallbackReason, setFallbackReason] = useState<ScanFallbackKind>(
    env.initialFallback ?? 'unsupportedPlatform',
  )
  const [draftErrorKind, setDraftErrorKind] = useState<DraftErrorKind | null>(null)
  const [mlKitBypassed, setMlKitBypassed] = useState(false)
  const [draft, setDraft] = useState<ScanDraftDetail | null>(() => {
    if (env.initialDraft) return env.initialDraft
    if (env.initialPages) return draftFromLegacyPages(env.initialPages, initialDefaultName)
    return null
  })
  const [thumbCache, setThumbCache] = useState<Readonly<Record<string, string>>>(() => {
    if (!env.initialPages) return {}
    const initial: Record<string, string> = {}
    for (const p of env.initialPages) {
      if (p.thumbBase64) initial[p.pageId] = p.thumbBase64
    }
    return initial
  })
  const thumbSigByPageRef = useRef<Record<string, string>>({})
  const thumbInFlightSigByPageRef = useRef<Record<string, string>>({})
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [editingPageId, setEditingPageId] = useState<string | null>(null)
  const [editorPreview, setEditorPreview] = useState<{
    readonly sig: string
    readonly url: string
  } | null>(null)
  const [loadingEditorPreview, setLoadingEditorPreview] = useState(false)
  const initialOutputPrefs = useMemo(() => loadScanOutputPrefs(), [])
  const [fileName, setFileName] = useState(initialDefaultName)
  const [format, setFormat] = useState<ScanOutputFormat>(initialOutputPrefs.format)
  const [paper, setPaper] = useState<ScanPdfPaper>(initialOutputPrefs.paper)
  const [quality, setQuality] = useState<ScanQuality>(initialOutputPrefs.quality)
  const [ocrEnabled, setOcrEnabled] = useState(initialOutputPrefs.ocrEnabled)
  const [recentNames, setRecentNames] = useState<readonly string[]>([])
  const lastBuildMetaRef = useRef<LastBuildMeta | null>(null)
  const [reviewError, setReviewError] = useState<MobileStringKey | null>(null)
  const [progress, setProgress] = useState<{
    readonly stage: 'ocr' | 'build'
    readonly done: number
    readonly total: number
  }>(env.initialProgress ?? { stage: 'ocr', done: 0, total: 1 })
  const [results, setResults] = useState<readonly ScanResultFile[] | null>(
    env.initialResults ?? null,
  )
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState<ConfirmState | null>(null)

  const draftRef = useRef(draft)
  draftRef.current = draft
  const fileNameRef = useRef(fileName)
  fileNameRef.current = fileName

  useKeepScreenOn(host.client, phase === 'processing')

  useEffect(() => registerActiveScanFlow(), [])

  const refreshDraftList = useCallback(async () => {
    setLoadingDrafts(true)
    const listFn = envRef.current.listDrafts ?? ((h) => listScanDrafts(h.client))
    try {
      const list = await listFn(hostRef.current)
      if (mountedRef.current && !closedRef.current) setDrafts(Array.isArray(list) ? list : [])
    } catch {
      if (mountedRef.current && !closedRef.current) setDrafts([])
    } finally {
      if (mountedRef.current) setLoadingDrafts(false)
    }
  }, [])

  // Register open draft so duplicate open attempts focus this view (spec section 11).
  useEffect(() => {
    const id = draft?.id
    if (!id || isInsertMode) return
    return registerOpenScanDraft(id, () => {
      setEditingPageId(null)
      setConfirm(null)
      setPhase('review')
    })
  }, [draft?.id, isInsertMode])

  const ensureSessionAdopted = useCallback(() => {
    const adoptFn =
      envRef.current.adoptSession ?? ((h, nonce) => adoptScanDraftSession(h.client, nonce))
    return ensureScanDraftSessionAdopted((nonce) => adoptFn(hostRef.current, nonce))
  }, [])

  const discardStagedSession = useCallback((explicitSessionId?: string | null) => {
    const sid = explicitSessionId !== undefined ? explicitSessionId : stagedSessionIdRef.current
    if (explicitSessionId === undefined || explicitSessionId === stagedSessionIdRef.current) {
      stagedSessionIdRef.current = null
    }
    if (!sid) return
    const discard = envRef.current.discardSession ?? ((h, id) => discardScanSession(h.client, id))
    void discard(hostRef.current, sid).catch(() => undefined)
  }, [])

  const releaseDraftLock = useCallback(() => {
    if (handedOffRef.current) return
    const id = draftIdRef.current
    const token = lockTokenRef.current
    draftIdRef.current = null
    lockTokenRef.current = null
    if (!id) return
    if (!isInsertMode && !token) return
    const sessionNonce = getScanRendererSessionNonce()
    const closeFn =
      envRef.current.closeDraft ?? ((h, did, opts) => closeScanDraft(h.client, did, opts))
    void closeFn(
      hostRef.current,
      id,
      token ? { lockToken: token, sessionNonce } : { sessionNonce },
    ).catch(() => undefined)
  }, [isInsertMode])

  useEffect(() => {
    mountedRef.current = true
    closedRef.current = false
    return () => {
      mountedRef.current = false
      closedRef.current = true
      if (renameTimerRef.current) {
        clearTimeout(renameTimerRef.current)
        renameTimerRef.current = null
      }
      abortRef.current?.abort()
      discardStagedSession()
      releaseDraftLock()
    }
  }, [discardStagedSession, releaseDraftLock])

  const closeCleanly = useCallback(() => {
    closedRef.current = true
    if (renameTimerRef.current) {
      clearTimeout(renameTimerRef.current)
      renameTimerRef.current = null
    }
    abortRef.current?.abort()
    discardStagedSession()
    releaseDraftLock()
    onCloseRef.current()
  }, [discardStagedSession, releaseDraftLock])

  const acquireLockIfNeeded = useCallback(
    async (targetDraftId: string) => {
      if (lockTokenRef.current && draftIdRef.current === targetDraftId) return
      await ensureSessionAdopted()
      const sessionNonce = getScanRendererSessionNonce()
      const openFn =
        envRef.current.openDraft ?? ((h, id, opts) => openScanDraft(h.client, id, opts))
      try {
        const opened = await openFn(hostRef.current, targetDraftId, {
          ownerId: ownerIdRef.current,
          sessionNonce,
        })
        if (!mountedRef.current || closedRef.current) {
          const closeFn =
            envRef.current.closeDraft ?? ((h, did, opts) => closeScanDraft(h.client, did, opts))
          void closeFn(hostRef.current, targetDraftId, {
            lockToken: opened.lockToken,
            sessionNonce,
          }).catch(() => undefined)
          return
        }
        draftIdRef.current = opened.draft.id
        lockTokenRef.current = opened.lockToken
      } catch {
        draftIdRef.current = targetDraftId
      }
    },
    [ensureSessionAdopted],
  )

  const openExistingDraft = useCallback(
    async (draftId: string) => {
      await ensureSessionAdopted()
      if (!mountedRef.current || closedRef.current) return
      const sessionNonce = getScanRendererSessionNonce()
      const openFn =
        envRef.current.openDraft ?? ((h, id, opts) => openScanDraft(h.client, id, opts))
      try {
        const opened = await openFn(hostRef.current, draftId, {
          ownerId: ownerIdRef.current,
          sessionNonce,
        })
        if (!mountedRef.current || closedRef.current) {
          const closeFn =
            envRef.current.closeDraft ?? ((h, did, opts) => closeScanDraft(h.client, did, opts))
          void closeFn(hostRef.current, draftId, {
            lockToken: opened.lockToken,
            sessionNonce,
          }).catch(() => undefined)
          return
        }
        draftIdRef.current = opened.draft.id
        lockTokenRef.current = opened.lockToken
        setDraft(opened.draft)
        setFileName(opened.draft.name)
        setSelectedIndex(0)
        setReviewError(null)
        setDraftErrorKind(null)
        setPhase('review')
      } catch (err) {
        if (!mountedRef.current || closedRef.current) return
        if (isScanDraftAlreadyOpenError(err)) {
          const focused = focusOpenScanDraft(draftId)
          if (focused) {
            envRef.current.onFocusExistingDraft?.(draftId)
            hostRef.current.showToast(tRef.current('scanDraftAlreadyOpenToast'))
          } else {
            hostRef.current.showToast({ message: tRef.current('scanErrFailed'), tone: 'error' })
          }
          if (startedFromHomeRef.current) setPhase('home')
          else closeCleanly()
          return
        }
        if (isScanDraftUnsupportedVersionError(err)) {
          setDraftErrorKind('unsupportedVersion')
          setPhase('draft-error')
          return
        }
        if (isScanDraftCorruptError(err)) {
          setDraftErrorKind('corrupt')
          setPhase('draft-error')
          return
        }
        hostRef.current.showToast({ message: tRef.current('scanErrFailed'), tone: 'error' })
        closeCleanly()
      }
    },
    [closeCleanly, ensureSessionAdopted],
  )

  const startNativeScan = useCallback(
    async (cap: ScanCapability, append: boolean) => {
      const currentPages = draftRef.current?.pages ?? []
      if (!cap.scannerSupported) {
        setFallbackReason(cap.unavailableReason ?? 'unsupportedPlatform')
        setPhase(currentPages.length > 0 ? 'review' : 'unavailable')
        return
      }
      setPhase('scanning')
      const curHost = hostRef.current
      const launch =
        envRef.current.launchScanner ?? ((h, opts) => launchDocumentScanner(h.client, opts))
      const discard = envRef.current.discardSession ?? ((h, id) => discardScanSession(h.client, id))
      try {
        const res = await launch(curHost, {})
        if (!mountedRef.current || closedRef.current) {
          void discard(hostRef.current, res.sessionId).catch(() => undefined)
          return
        }
        if (res.pages.length === 0) {
          void discard(hostRef.current, res.sessionId).catch(() => undefined)
          if (currentPages.length > 0) setPhase('review')
          else if (startedFromHomeRef.current) setPhase('home')
          else closeCleanly()
          return
        }

        const addFromSession =
          envRef.current.addSessionPagesToDraft ??
          ((h, payload) => addSessionPagesToScanDraft(h.client, payload))
        const prevCount = currentPages.length
        const existingDraftId = isInsertMode
          ? (draftIdRef.current ?? undefined)
          : append
            ? (draftIdRef.current ?? undefined)
            : undefined
        const mutated = await addFromSession(curHost, {
          ...(existingDraftId ? { draftId: existingDraftId } : {}),
          sessionId: res.sessionId,
          pageIds: res.pages.map((p) => p.pageId),
          defaultName: fileNameRef.current,
          ...(isInsertMode ? { hidden: true } : {}),
        })
        // Temp OS scanner session has been copied into the persistent draft; clean it up immediately.
        void discard(hostRef.current, res.sessionId).catch(() => undefined)

        if (!mountedRef.current || closedRef.current) return

        // Seed thumbnails from OS scanner response when provided, before async engine thumbnails load.
        const seededThumbs: Record<string, string> = {}
        mutated.addedPageIds.forEach((pid, idx) => {
          const thumb = res.pages[idx]?.thumbBase64
          if (thumb) seededThumbs[pid] = thumb
        })
        if (Object.keys(seededThumbs).length > 0) {
          setThumbCache((prev) => ({ ...seededThumbs, ...prev }))
        }

        const needsLock = !existingDraftId || !lockTokenRef.current
        draftIdRef.current = mutated.draft.id
        setDraft(mutated.draft)
        setFileName(mutated.draft.name)
        setSelectedIndex(append ? prevCount : 0)
        setReviewError(null)
        setResults(null)
        setPhase('review')

        if (needsLock && !isInsertMode) {
          void acquireLockIfNeeded(mutated.draft.id)
        }
      } catch (err) {
        if (!mountedRef.current) return
        if (isCancelled(err)) {
          if (currentPages.length > 0) setPhase('review')
          else if (startedFromHomeRef.current) setPhase('home')
          else closeCleanly()
          return
        }
        if (isPermissionDenied(err)) {
          setFallbackReason('permissionDenied')
          setPhase(currentPages.length > 0 ? 'review' : 'unavailable')
          return
        }
        if (isScanOfflineModelError(err)) {
          setFallbackReason('offlineScanner')
          setPhase(currentPages.length > 0 ? 'review' : 'unavailable')
          return
        }
        if (isScanUnsupportedError(err)) {
          setFallbackReason(cap.unavailableReason ?? 'unsupportedPlatform')
          setPhase(currentPages.length > 0 ? 'review' : 'unavailable')
          return
        }
        hostRef.current.showToast({ message: tRef.current('scanErrFailed'), tone: 'error' })
        if (currentPages.length > 0) setPhase('review')
        else if (startedFromHomeRef.current) setPhase('home')
        else closeCleanly()
      }
    },
    [acquireLockIfNeeded, closeCleanly, isInsertMode],
  )

  // Stage 1: Initial capability check & start routing (temp draft for insert, existing draft, or scan home).
  useEffect(() => {
    if (envRef.current.initialPhase) return
    let cancelled = false
    const check = envRef.current.checkCapability ?? ((h) => checkScanCapability(h.client))

    const initTempDraftIfInsert = async () => {
      if (!isInsertMode) return
      const sessionNonce = getScanRendererSessionNonce()
      try {
        const opened = await createTempScanDraft(hostRef.current.client, {
          defaultName: fileNameRef.current,
          ownerId: ownerIdRef.current,
          sessionNonce,
        })
        if (cancelled || !mountedRef.current || closedRef.current) {
          const closeFn =
            envRef.current.closeDraft ?? ((h, did, opts) => closeScanDraft(h.client, did, opts))
          void closeFn(hostRef.current, opened.draft.id, {
            lockToken: opened.lockToken,
            sessionNonce,
          }).catch(() => undefined)
          return
        }
        if (opened?.draft?.id) {
          draftIdRef.current = opened.draft.id
          lockTokenRef.current = opened.lockToken
        }
      } catch {
        // Fallback: first capture passes `hidden: true` to create a hidden temp draft lazily.
      }
    }

    void ensureSessionAdopted()
      .then(() => check(hostRef.current))
      .then(async (cap) => {
        if (cancelled || !mountedRef.current) return
        setCapability(cap)
        const tipsSeen = getHomePrefs().tipsSeen
        const declined =
          cap.usesMlKit &&
          tipsSeen.includes(SCAN_MLKIT_DECLINED_TIP_ID) &&
          !tipsSeen.includes(SCAN_MLKIT_NOTICE_TIP_ID)
        if (declined) {
          setMlKitBypassed(true)
          setOcrEnabled(false)
        } else if (!cap.ocrSupported) {
          setOcrEnabled(false)
        }
        if (isInsertMode) {
          await initTempDraftIfInsert()
          if (!cancelled && mountedRef.current && !closedRef.current) {
            setPhase('home')
          }
          return
        }
        if (initialDraftId) {
          void openExistingDraft(initialDraftId)
          return
        }
        setPhase('home')
        void refreshDraftList()
      })
      .catch(async () => {
        if (cancelled || !mountedRef.current) return
        if (isInsertMode) {
          await initTempDraftIfInsert()
          if (!cancelled && mountedRef.current && !closedRef.current) {
            setPhase('home')
          }
          return
        }
        if (initialDraftId) {
          void openExistingDraft(initialDraftId)
          return
        }
        setPhase('home')
        void refreshDraftList()
      })
    return () => {
      cancelled = true
    }
  }, [ensureSessionAdopted, initialDraftId, isInsertMode, openExistingDraft, refreshDraftList])

  const applyPageDiagnosticsBatch = useCallback(
    (
      updates: ReadonlyArray<{
        readonly pageId: string
        readonly flags?: readonly ScanPageFlag[]
        readonly diagnostics?: ScanRenderDiagnostics | null
      }>,
    ) => {
      if (updates.length === 0) return
      setDraft((prev) => {
        if (!prev) return prev
        let nextPages: ScanDraftPage[] | null = null
        for (const item of updates) {
          if (item.flags === undefined && !item.diagnostics) continue
          const list = nextPages ?? prev.pages
          const idx = list.findIndex((p) => p.id === item.pageId)
          if (idx < 0) continue
          const page = list[idx]!
          const src = prev.sources.find((s) => s.id === page.sourceId)
          const nextFlags =
            item.flags !== undefined
              ? [...item.flags]
              : resolvePageFlags(page, src, item.diagnostics ?? null)
          if (
            nextFlags.length === page.flags.length &&
            nextFlags.every((f, i) => f === page.flags[i])
          ) {
            continue
          }
          if (!nextPages) nextPages = prev.pages.slice()
          nextPages[idx] = { ...page, flags: nextFlags }
        }
        return nextPages ? { ...prev, pages: nextPages } : prev
      })
    },
    [],
  )

  const applyPageDiagnosticsToDraft = useCallback(
    (
      pageId: string,
      flags?: readonly ScanPageFlag[],
      diagnostics?: ScanRenderDiagnostics | null,
    ) => {
      applyPageDiagnosticsBatch([{ pageId, flags, diagnostics }])
    },
    [applyPageDiagnosticsBatch],
  )

  // Stable key covering only page geometry/look/source settings (excluding diagnostic flags),
  // so flag updates never cancel or re-request in-flight thumbnails.
  const thumbPlanKey = useMemo(() => {
    if (!draft || draft.pages.length === 0 || draft.id === 'legacy-preview-draft') return ''
    const sourceById = new Map(draft.sources.map((s) => [s.id, s]))
    return `${draft.id}::${draft.pages
      .filter((p) => !p.damaged)
      .map((p) => pageRenderSignature(p, sourceById.get(p.sourceId)))
      .join('|')}`
  }, [draft])

  // Fetch / refresh thumbnails whenever draft pages or their render settings change.
  // The Rust thumbnail command runs `scan_engine::thumbnail`, persists updated flags in
  // `draft.json`, and returns them here; flag updates are batched at loop end and in-flight
  // signatures are tracked so each (page, signature) is requested at most once.
  useEffect(() => {
    if (!thumbPlanKey) return
    const activeDraft = draftRef.current
    if (!activeDraft || activeDraft.pages.length === 0) return
    if (activeDraft.id === 'legacy-preview-draft') return

    const thumbFn =
      envRef.current.thumbnailDraftPage ??
      ((h, did, pid, maxLongSide) => thumbnailScanDraftPage(h.client, did, pid, maxLongSide))
    const sourceById = new Map(activeDraft.sources.map((s) => [s.id, s]))

    const pending: Array<{ readonly pageId: string; readonly sig: string }> = []
    for (const page of activeDraft.pages) {
      if (page.damaged) continue
      const sig = pageRenderSignature(page, sourceById.get(page.sourceId))
      if (
        thumbSigByPageRef.current[page.id] === sig ||
        thumbInFlightSigByPageRef.current[page.id] === sig
      ) {
        continue
      }
      thumbInFlightSigByPageRef.current[page.id] = sig
      pending.push({ pageId: page.id, sig })
    }
    if (pending.length === 0) return

    const targetDraftId = activeDraft.id

    void (async () => {
      const diagUpdates: Array<{
        readonly pageId: string
        readonly flags?: readonly ScanPageFlag[]
        readonly diagnostics?: ScanRenderDiagnostics | null
      }> = []

      for (const { pageId, sig } of pending) {
        try {
          if (!mountedRef.current || closedRef.current) return
          if (draftRef.current?.id !== targetDraftId) return
          const thumb = await thumbFn(hostRef.current, targetDraftId, pageId, 320)
          if (!mountedRef.current || closedRef.current) return
          const latestDraft = draftRef.current
          if (!latestDraft || latestDraft.id !== targetDraftId) return
          const latestPage = latestDraft.pages.find((p) => p.id === pageId)
          if (!latestPage || latestPage.damaged) continue
          const latestSource = latestDraft.sources.find((s) => s.id === latestPage.sourceId)
          if (pageRenderSignature(latestPage, latestSource) !== sig) continue
          thumbSigByPageRef.current[pageId] = sig
          setThumbCache((prev) => ({ ...prev, [pageId]: thumb.bytesBase64 }))
          if (thumb.flags !== undefined || thumb.diagnostics) {
            diagUpdates.push({ pageId, flags: thumb.flags, diagnostics: thumb.diagnostics })
          }
        } catch {
          // Thumbnail failure is non-fatal; placeholder or previous thumb stays visible.
        } finally {
          if (thumbInFlightSigByPageRef.current[pageId] === sig) {
            delete thumbInFlightSigByPageRef.current[pageId]
          }
        }
      }

      if (mountedRef.current && !closedRef.current && diagUpdates.length > 0) {
        applyPageDiagnosticsBatch(diagUpdates)
      }
    })()
  }, [applyPageDiagnosticsBatch, thumbPlanKey])

  // Render high-resolution preview for the currently open page editor.
  const editingPageIndex = useMemo(() => {
    if (!draft || !editingPageId) return -1
    return draft.pages.findIndex((p) => p.id === editingPageId && !p.damaged)
  }, [draft, editingPageId])
  const editingPage = editingPageIndex >= 0 && draft ? draft.pages[editingPageIndex] : undefined
  const editingSource = useMemo(
    () =>
      editingPage && draft ? draft.sources.find((s) => s.id === editingPage.sourceId) : undefined,
    [draft, editingPage],
  )
  const editingSig = editingPage ? pageRenderSignature(editingPage, editingSource) : null

  const editingDraftId = draft?.id ?? null
  const activeEditingPageId = editingPage?.id ?? null

  useEffect(() => {
    if (!editingDraftId || !activeEditingPageId || !editingSig) {
      setEditorPreview(null)
      setLoadingEditorPreview(false)
      return
    }
    let cancelled = false
    let revoke: (() => void) | undefined
    setLoadingEditorPreview(true)
    const renderFn =
      envRef.current.renderDraftPage ??
      ((h, did, pid, quality) => renderScanDraftPage(h.client, did, pid, quality))

    void renderFn(hostRef.current, editingDraftId, activeEditingPageId, 'balanced')
      .then((rendered) => {
        if (cancelled || !mountedRef.current) return
        const created = bytesToImageUrl(rendered.bytes, 'image/jpeg')
        revoke = created.revoke
        setEditorPreview({ sig: editingSig, url: created.url })
        applyPageDiagnosticsToDraft(activeEditingPageId, rendered.flags, rendered.diagnostics)
      })
      .catch(() => {
        // Keep thumbnail fallback visible if preview render fails.
      })
      .finally(() => {
        if (!cancelled && mountedRef.current) setLoadingEditorPreview(false)
      })

    return () => {
      cancelled = true
      revoke?.()
    }
  }, [activeEditingPageId, applyPageDiagnosticsToDraft, editingDraftId, editingSig])

  const ocrAllowed = Boolean(capability?.ocrSupported) && !mlKitBypassed
  const canScanMore = Boolean(capability?.scannerSupported) && !mlKitBypassed
  const ios15LatinOnly =
    capability?.platform === 'ios' && capability.ocrSupported && !capability.koreanOcrSupported

  const ingestPickedPhotos = useCallback(
    async (files: readonly File[], bypassMlKit: boolean) => {
      const currentPages = draftRef.current?.pages ?? []
      if (files.length === 0) {
        if (currentPages.length === 0 && phase === 'notice') {
          if (startedFromHomeRef.current) setPhase('home')
          else closeCleanly()
        }
        return
      }
      const nextBypass = mlKitBypassed || bypassMlKit
      if (nextBypass) {
        setMlKitBypassed(true)
        setOcrEnabled(false)
        setFormat((cur) => (cur === 'txt' || cur === 'md' ? 'pdf' : cur))
      }

      const addPhotoFn =
        envRef.current.addPhotoToDraft ?? ((h, payload) => addPhotoToScanDraft(h.client, payload))
      const prevLen = currentPages.length
      let activeDraftId = draftIdRef.current ?? undefined
      let latestDraft: ScanDraftDetail | null = null
      let createdNewDraft = false

      try {
        for (const file of files) {
          if (!mountedRef.current || closedRef.current) return
          const bytes = await readOriginalPhotoBytes(file)
          if (!mountedRef.current || closedRef.current) return
          const mutated = await addPhotoFn(hostRef.current, {
            ...(activeDraftId ? { draftId: activeDraftId } : {}),
            bytes,
            defaultName: fileNameRef.current,
            detectQuad: true,
            ...(isInsertMode ? { hidden: true } : {}),
          })
          if (!activeDraftId) createdNewDraft = true
          activeDraftId = mutated.draft.id
          latestDraft = mutated.draft
        }
      } catch {
        if (mountedRef.current && !closedRef.current) {
          hostRef.current.showToast({ message: tRef.current('scanErrImportFailed'), tone: 'error' })
        }
        return
      }

      if (!mountedRef.current || closedRef.current || !latestDraft) return
      draftIdRef.current = latestDraft.id
      setDraft(latestDraft)
      setFileName(latestDraft.name)
      setSelectedIndex(prevLen)
      setReviewError(null)
      setResults(null)
      setPhase('review')

      if (createdNewDraft && !isInsertMode) {
        void acquireLockIfNeeded(latestDraft.id)
      }
    },
    [acquireLockIfNeeded, closeCleanly, isInsertMode, mlKitBypassed, phase],
  )

  const openPhotoPicker = useCallback(
    async (bypassMlKit: boolean) => {
      if (env.pickPhotos) {
        const picked = await env.pickPhotos()
        if (!mountedRef.current) return
        if (!picked || picked.length === 0) {
          if ((draftRef.current?.pages.length ?? 0) === 0 && phase === 'notice') {
            if (startedFromHomeRef.current) setPhase('home')
            else closeCleanly()
          }
          return
        }
        await ingestPickedPhotos(picked, bypassMlKit)
        return
      }
      pendingPhotoModeRef.current = { bypassMlKit }
      const input = photoInputRef.current
      if (input) {
        input.value = ''
        input.click()
      }
    },
    [closeCleanly, env, ingestPickedPhotos, phase],
  )

  const handlePhotoInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.target.files ? Array.from(event.target.files) : []
    const mode = pendingPhotoModeRef.current ?? { bypassMlKit: false }
    pendingPhotoModeRef.current = null
    void ingestPickedPhotos(list, mode.bypassMlKit)
  }

  const getAndroidMlKitDecision = useCallback(():
    'not-applicable' | 'accepted' | 'declined' | 'undecided' => {
    if (!capability?.usesMlKit) return 'not-applicable'
    const tipsSeen = getHomePrefs().tipsSeen
    if (tipsSeen.includes(SCAN_MLKIT_NOTICE_TIP_ID)) return 'accepted'
    if (mlKitBypassed || tipsSeen.includes(SCAN_MLKIT_DECLINED_TIP_ID)) return 'declined'
    return 'undecided'
  }, [capability, mlKitBypassed])

  const launchBookCapture = useCallback(
    async ({
      append,
      bypassMlKit,
    }: {
      readonly append: boolean
      readonly bypassMlKit: boolean
    }) => {
      if (!append) {
        if (bypassMlKit) {
          setMlKitBypassed(true)
          setOcrEnabled(false)
          setFormat((cur) => (cur === 'txt' || cur === 'md' ? 'pdf' : cur))
        }
        if (envRef.current.onScanBook) {
          envRef.current.onScanBook({ mlKitBypassed: bypassMlKit })
          return
        }
      }

      const activeDraft = append ? draftRef.current : null
      if (append && !activeDraft) return
      const prevCount = activeDraft?.pages.length ?? 0
      const targetDraftId = append
        ? activeDraft!.id
        : isInsertMode && draftIdRef.current
          ? draftIdRef.current
          : undefined
      const defaultName = append
        ? fileNameRef.current
        : defaultScanBaseName(tRef.current('scanDefaultNamePrefix'))

      setPhase('scanning')
      const curHost = hostRef.current
      const launchOverride = envRef.current.launchBookCamera
      const ingestOverride = envRef.current.ingestDraftIncoming

      const outcome = await openBookCamera({
        client: curHost.client,
        ...(targetDraftId ? { draftId: targetDraftId } : {}),
        ...(isInsertMode ? { hidden: true } : {}),
        defaultName,
        bridge: {
          launchBookCamera: launchOverride
            ? (opts) => launchOverride(curHost, opts)
            : (opts) => launchBookCamera(curHost.client, opts),
          ingestIncoming: ingestOverride
            ? (did, opts) => ingestOverride(curHost, did, opts)
            : (did, opts) => ingestScanDraftIncoming(curHost.client, did, opts),
        },
      })
      if (!mountedRef.current || closedRef.current) return

      if (outcome.kind === 'captured') {
        discardStagedSession()
        draftIdRef.current = outcome.draft.id
        setDraft(outcome.draft)
        setFileName(outcome.draft.name)
        setSelectedIndex(append ? prevCount : 0)
        setReviewError(null)
        setResults(null)
        setPhase('review')
        if (!append && !isInsertMode && !lockTokenRef.current) {
          void acquireLockIfNeeded(outcome.draft.id)
        }
        return
      }
      if (outcome.kind === 'import-photos') {
        setPhase(append ? 'review' : 'home')
        void openPhotoPicker(bypassMlKit)
        return
      }
      if (outcome.kind === 'permission-denied') {
        if (append) {
          hostRef.current.showToast({
            message: tRef.current('scanBookErrPermissionDenied'),
            tone: 'error',
          })
          setPhase('review')
        } else {
          setFallbackReason('permissionDenied')
          setPhase('unavailable')
        }
        return
      }
      if (outcome.kind === 'unsupported' || outcome.kind === 'failed') {
        hostRef.current.showToast({ message: tRef.current('scanErrFailed'), tone: 'error' })
        setPhase(append ? 'review' : 'home')
        return
      }
      // Cancelled or 0 shots: do not create or mutate a draft (spec section 11).
      setPhase(append ? 'review' : 'home')
    },
    [acquireLockIfNeeded, discardStagedSession, isInsertMode, openPhotoPicker],
  )

  const handleNoticeStart = useCallback(async () => {
    const action = pendingNoticeActionRef.current ?? 'document'
    pendingNoticeActionRef.current = null
    const prefs = getHomePrefs()
    const nextTips = prefs.tipsSeen.filter((id) => id !== SCAN_MLKIT_DECLINED_TIP_ID)
    if (!nextTips.includes(SCAN_MLKIT_NOTICE_TIP_ID)) {
      nextTips.push(SCAN_MLKIT_NOTICE_TIP_ID)
      await updateHomePrefs({ tipsSeen: nextTips }, host.client).catch(() => undefined)
    }
    if (!mountedRef.current) return
    setMlKitBypassed(false)
    const cap = capability ?? {
      platform: 'android',
      scannerSupported: false,
      ocrSupported: false,
      koreanOcrSupported: false,
      usesMlKit: true,
      unavailableReason: 'unsupportedPlatform',
    }
    setOcrEnabled(cap.ocrSupported)
    if (action === 'book') {
      void launchBookCapture({ append: false, bypassMlKit: false })
      return
    }
    if (action === 'photos') {
      void openPhotoPicker(false)
      return
    }
    void startNativeScan(cap, false)
  }, [capability, host.client, launchBookCapture, openPhotoPicker, startNativeScan])

  const handleNoticeImportPhotos = useCallback(async () => {
    const action = pendingNoticeActionRef.current ?? 'document'
    pendingNoticeActionRef.current = null
    const prefs = getHomePrefs()
    if (
      !prefs.tipsSeen.includes(SCAN_MLKIT_NOTICE_TIP_ID) &&
      !prefs.tipsSeen.includes(SCAN_MLKIT_DECLINED_TIP_ID)
    ) {
      await updateHomePrefs(
        { tipsSeen: [...prefs.tipsSeen, SCAN_MLKIT_DECLINED_TIP_ID] },
        host.client,
      ).catch(() => undefined)
    }
    if (!mountedRef.current) return
    setMlKitBypassed(true)
    setOcrEnabled(false)
    setFormat((cur) => (cur === 'txt' || cur === 'md' ? 'pdf' : cur))
    if (action === 'book') {
      void launchBookCapture({ append: false, bypassMlKit: true })
      return
    }
    void openPhotoPicker(true)
  }, [host.client, launchBookCapture, openPhotoPicker])

  const handleNoticeCancel = useCallback(() => {
    pendingNoticeActionRef.current = null
    if (startedFromHomeRef.current) setPhase('home')
    else closeCleanly()
  }, [closeCleanly])

  const handleHomeDocument = useCallback(() => {
    const decision = getAndroidMlKitDecision()
    if (decision === 'declined') {
      void openPhotoPicker(true)
      return
    }
    if (decision === 'undecided') {
      pendingNoticeActionRef.current = 'document'
      setPhase('notice')
      return
    }
    if (!capability || !capability.scannerSupported) {
      setFallbackReason(capability?.unavailableReason ?? 'unsupportedPlatform')
      setPhase('unavailable')
      return
    }
    void startNativeScan(capability, false)
  }, [capability, getAndroidMlKitDecision, openPhotoPicker, startNativeScan])

  const handleHomeBook = useCallback(() => {
    const decision = getAndroidMlKitDecision()
    if (decision === 'undecided') {
      pendingNoticeActionRef.current = 'book'
      setPhase('notice')
      return
    }
    void launchBookCapture({ append: false, bypassMlKit: decision === 'declined' })
  }, [getAndroidMlKitDecision, launchBookCapture])

  const handleHomeImportPhotos = useCallback(() => {
    const decision = getAndroidMlKitDecision()
    if (decision === 'undecided') {
      pendingNoticeActionRef.current = 'photos'
      setPhase('notice')
      return
    }
    void openPhotoPicker(decision === 'declined')
  }, [getAndroidMlKitDecision, openPhotoPicker])

  const handleHomeOpenDraft = useCallback(
    (summary: ScanDraftSummary) => {
      if (isScanDraftRegistered(summary.id)) {
        envRef.current.onFocusExistingDraft?.(summary.id)
        focusOpenScanDraft(summary.id)
        hostRef.current.showToast(tRef.current('scanDraftAlreadyOpenToast'))
        return
      }
      void openExistingDraft(summary.id)
    },
    [openExistingDraft],
  )

  const handleHomeDeleteDraft = useCallback(
    async (summary: ScanDraftSummary) => {
      setBusy(true)
      try {
        const deleteFn = envRef.current.deleteDraft ?? ((h, did) => deleteScanDraft(h.client, did))
        await deleteFn(hostRef.current, summary.id)
        if (!mountedRef.current || closedRef.current) return
        setDrafts((prev) => prev.filter((item) => item.id !== summary.id))
        hostRef.current.showToast(tRef.current('scanHomeDraftDeletedToast'))
        void refreshDraftList()
      } catch (err) {
        if (mountedRef.current && !closedRef.current) {
          const msgKey = isScanDraftInUseError(err) ? 'scanHomeDraftDeleteBusy' : 'scanErrFailed'
          hostRef.current.showToast({ message: tRef.current(msgKey), tone: 'error' })
        }
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [refreshDraftList],
  )

  // Stage 2: Draft mutation handlers
  const runDraftMutation = useCallback(async (op: () => Promise<ScanDraftDetail>) => {
    setBusy(true)
    try {
      const updated = await op()
      if (!mountedRef.current || closedRef.current) return
      setDraft(updated)
      setSelectedIndex((cur) => Math.max(0, Math.min(cur, Math.max(0, updated.pages.length - 1))))
    } catch {
      if (mountedRef.current && !closedRef.current) {
        hostRef.current.showToast({ message: tRef.current('scanErrFailed'), tone: 'error' })
      }
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }, [])

  const handleReorderPages = useCallback(
    (pageIds: readonly string[]) => {
      const activeDraft = draftRef.current
      if (!activeDraft) return
      const reorderFn =
        envRef.current.reorderPages ?? ((h, did, ids) => reorderScanDraftPages(h.client, did, ids))
      void runDraftMutation(() => reorderFn(hostRef.current, activeDraft.id, pageIds))
    },
    [runDraftMutation],
  )

  const handleRotatePage = useCallback(
    (pageId: string) => {
      const activeDraft = draftRef.current
      const target = activeDraft?.pages.find((p) => p.id === pageId)
      if (!activeDraft || !target || target.damaged) return
      const updateFn =
        envRef.current.updatePageSettings ??
        ((h, did, pid, patch) => updateScanDraftPageSettings(h.client, did, pid, patch))
      void runDraftMutation(() =>
        updateFn(hostRef.current, activeDraft.id, pageId, {
          rotation90: nextRotation90(target.settings.rotation90),
        }),
      )
    },
    [runDraftMutation],
  )

  const handleDeletePages = useCallback(
    async (pageIds: readonly string[]) => {
      const activeDraft = draftRef.current
      if (!activeDraft || pageIds.length === 0) return
      const deleteFn =
        envRef.current.deletePages ?? ((h, did, ids) => deleteScanDraftPages(h.client, did, ids))
      setBusy(true)
      try {
        const updated = await deleteFn(hostRef.current, activeDraft.id, pageIds)
        if (!mountedRef.current || closedRef.current) return
        if (editingPageId && pageIds.includes(editingPageId)) {
          setEditingPageId(null)
        }
        if (updated.draftDeleted || updated.pages.length === 0) {
          draftIdRef.current = null
          lockTokenRef.current = null
          discardStagedSession()
          thumbSigByPageRef.current = {}
          thumbInFlightSigByPageRef.current = {}
          setThumbCache({})
          setDraft(null)
          setResults(null)
          setEditingPageId(null)
          setSelectedIndex(0)
          setReviewError(null)
          hostRef.current.showToast(tRef.current('scanHomeDraftDeletedToast'))
          setPhase('home')
          if (!isInsertMode) {
            void refreshDraftList()
          }
          return
        }
        setDraft(updated)
        setSelectedIndex((cur) => Math.max(0, Math.min(cur, Math.max(0, updated.pages.length - 1))))
      } catch (err) {
        if (mountedRef.current && !closedRef.current) {
          const msgKey = isScanDraftInUseError(err) ? 'scanHomeDraftDeleteBusy' : 'scanErrFailed'
          hostRef.current.showToast({ message: tRef.current(msgKey), tone: 'error' })
        }
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [discardStagedSession, editingPageId, isInsertMode, refreshDraftList],
  )

  const handleBatchRotatePages = useCallback(
    (pageIds: readonly string[]) => {
      const activeDraft = draftRef.current
      if (!activeDraft || pageIds.length === 0) return
      const batchFn =
        envRef.current.batchUpdatePages ??
        ((h, did, ids, op) => batchUpdateScanDraftPages(h.client, did, ids, op))
      void runDraftMutation(() =>
        batchFn(hostRef.current, activeDraft.id, pageIds, { kind: 'rotateCw90' }),
      )
    },
    [runDraftMutation],
  )

  const handleBatchSetLook = useCallback(
    (pageIds: readonly string[], look: ScanLook) => {
      const activeDraft = draftRef.current
      if (!activeDraft || pageIds.length === 0) return
      const batchFn =
        envRef.current.batchUpdatePages ??
        ((h, did, ids, op) => batchUpdateScanDraftPages(h.client, did, ids, op))
      void runDraftMutation(() =>
        batchFn(hostRef.current, activeDraft.id, pageIds, { kind: 'setLook', look }),
      )
    },
    [runDraftMutation],
  )

  const handleUpdateEditingPage = useCallback(
    async (patch: ScanPageSettingsPatch) => {
      const activeDraft = draftRef.current
      if (!activeDraft || !editingPageId) return
      const updateFn =
        envRef.current.updatePageSettings ??
        ((h, did, pid, p) => updateScanDraftPageSettings(h.client, did, pid, p))
      await runDraftMutation(() => updateFn(hostRef.current, activeDraft.id, editingPageId, patch))
    },
    [editingPageId, runDraftMutation],
  )

  const handleUpdateSourceSettings = useCallback(
    async (sourceId: string, nextSettings: ScanSourceSettings) => {
      const activeDraft = draftRef.current
      if (!activeDraft) return
      const updateSourceFn =
        envRef.current.updateSourceSettings ??
        ((h, did, sid, settings) => updateScanDraftSourceSettings(h.client, did, sid, settings))
      setBusy(true)
      try {
        const updated = await updateSourceFn(
          hostRef.current,
          activeDraft.id,
          sourceId,
          nextSettings,
        )
        if (!mountedRef.current || closedRef.current) return

        // Drop stale cached thumbnails for pages removed when layout shrinks (spec 11).
        const liveIds = new Set(updated.pages.map((p) => p.id))
        for (const id of Object.keys(thumbSigByPageRef.current)) {
          if (!liveIds.has(id)) delete thumbSigByPageRef.current[id]
        }
        setThumbCache((prev) => {
          const next: Record<string, string> = {}
          for (const [id, b64] of Object.entries(prev)) {
            if (liveIds.has(id)) next[id] = b64
          }
          return next
        })

        setDraft(updated)

        // Keep the page editor open on the surviving page if the edited page was dropped
        // when collapsing a spread back to a single page, or follow its new index if reordered.
        if (editingPageId) {
          const stillIdx = updated.pages.findIndex((p) => p.id === editingPageId)
          if (stillIdx >= 0) {
            setSelectedIndex(stillIdx)
          } else {
            const survivingIdx = updated.pages.findIndex(
              (p) => p.sourceId === sourceId && !p.damaged,
            )
            if (survivingIdx >= 0) {
              setEditingPageId(updated.pages[survivingIdx]!.id)
              setSelectedIndex(survivingIdx)
            } else {
              setEditingPageId(null)
              setSelectedIndex((cur) =>
                Math.max(0, Math.min(cur, Math.max(0, updated.pages.length - 1))),
              )
            }
          }
        } else {
          setSelectedIndex((cur) =>
            Math.max(0, Math.min(cur, Math.max(0, updated.pages.length - 1))),
          )
        }
      } catch (err) {
        if (mountedRef.current && !closedRef.current) {
          const msgKey = isScanDraftInUseError(err) ? 'scanHomeDraftDeleteBusy' : 'scanErrFailed'
          hostRef.current.showToast({ message: tRef.current(msgKey), tone: 'error' })
        }
      } finally {
        if (mountedRef.current) setBusy(false)
      }
    },
    [editingPageId],
  )

  const handleContinueBookScan = useCallback(() => {
    void launchBookCapture({ append: true, bypassMlKit: mlKitBypassed })
  }, [launchBookCapture, mlKitBypassed])

  const handleApplyLookToAll = useCallback(
    async (look: ScanLook) => {
      const activeDraft = draftRef.current
      if (!activeDraft) return
      const readableIds = activeDraft.pages.filter((p) => !p.damaged).map((p) => p.id)
      if (readableIds.length === 0) return
      const batchFn =
        envRef.current.batchUpdatePages ??
        ((h, did, ids, op) => batchUpdateScanDraftPages(h.client, did, ids, op))
      await runDraftMutation(() =>
        batchFn(hostRef.current, activeDraft.id, readableIds, { kind: 'setLook', look }),
      )
      if (mountedRef.current && !closedRef.current) {
        hostRef.current.showToast(tRef.current('scanLookAppliedAllToast'))
      }
    },
    [runDraftMutation],
  )

  const persistFileNameNow = useCallback((nextName: string) => {
    const activeDraft = draftRef.current
    const trimmed = nextName.trim()
    if (!activeDraft || !trimmed || activeDraft.id === 'legacy-preview-draft') return
    if (trimmed === activeDraft.name) return
    const renameFn =
      envRef.current.renameDraft ?? ((h, did, name) => renameScanDraft(h.client, did, name))
    void renameFn(hostRef.current, activeDraft.id, trimmed)
      .then((updated) => {
        if (mountedRef.current && !closedRef.current) setDraft(updated)
      })
      .catch(() => undefined)
  }, [])

  const handleChangeFileName = useCallback(
    (nextName: string) => {
      setFileName(nextName)
      if (renameTimerRef.current) clearTimeout(renameTimerRef.current)
      renameTimerRef.current = setTimeout(() => {
        renameTimerRef.current = null
        persistFileNameNow(nextName)
      }, 300)
    },
    [persistFileNameNow],
  )

  const handleDiscardDraftConfirm = useCallback(async () => {
    setConfirm(null)
    discardStagedSession()
    const id = draftIdRef.current
    const token = lockTokenRef.current
    draftIdRef.current = null
    lockTokenRef.current = null
    if (id && id !== 'legacy-preview-draft') {
      const closeFn =
        envRef.current.closeDraft ?? ((h, did, opts) => closeScanDraft(h.client, did, opts))
      const deleteFn = envRef.current.deleteDraft ?? ((h, did) => deleteScanDraft(h.client, did))
      if (token) {
        await closeFn(hostRef.current, id, {
          lockToken: token,
          sessionNonce: getScanRendererSessionNonce(),
        }).catch(() => undefined)
      }
      await deleteFn(hostRef.current, id).catch(() => undefined)
    }
    if (mountedRef.current) {
      if (startedFromHomeRef.current) {
        thumbSigByPageRef.current = {}
        thumbInFlightSigByPageRef.current = {}
        setThumbCache({})
        setDraft(null)
        setResults(null)
        setEditingPageId(null)
        setPhase('home')
        void refreshDraftList()
      } else {
        closedRef.current = true
        onCloseRef.current()
      }
    }
  }, [discardStagedSession, refreshDraftList])

  // Load recent export names once for the name-helper chips (spec section 6.5).
  useEffect(() => {
    if (isInsertMode) return
    let cancelled = false
    const listFn = envRef.current.listRecentNames ?? ((h) => listScanRecentNames(h.client))
    void listFn(hostRef.current)
      .then((names) => {
        if (!cancelled && mountedRef.current && Array.isArray(names)) {
          setRecentNames(names)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [isInsertMode])

  const updateFormat = useCallback(
    (next: ScanOutputFormat) => {
      setFormat(next)
      setReviewError(null)
      saveScanOutputPrefs({ format: next, paper, quality, ocrEnabled })
    },
    [ocrEnabled, paper, quality],
  )

  const updatePaper = useCallback(
    (next: ScanPdfPaper) => {
      setPaper(next)
      saveScanOutputPrefs({ format, paper: next, quality, ocrEnabled })
    },
    [format, ocrEnabled, quality],
  )

  const updateQuality = useCallback(
    (next: ScanQuality) => {
      setQuality(next)
      saveScanOutputPrefs({ format, paper, quality: next, ocrEnabled })
    },
    [format, ocrEnabled, paper],
  )

  const updateOcrEnabled = useCallback(
    (next: boolean) => {
      setOcrEnabled(next)
      saveScanOutputPrefs({ format, paper, quality, ocrEnabled: next })
    },
    [format, paper, quality],
  )

  const handlePickRecentName = useCallback(
    (chipName: string) => {
      const next = nextNumberedScanName(chipName, recentNames)
      if (renameTimerRef.current) {
        clearTimeout(renameTimerRef.current)
        renameTimerRef.current = null
      }
      setFileName(next)
      persistFileNameNow(next)
    },
    [persistFileNameNow, recentNames],
  )

  // Stage 3: Processing & Result
  const runBuild = useCallback(
    async (overrideOcrEnabled?: boolean) => {
      const activeDraft = draftRef.current
      const readable = activeDraft?.pages.filter((p) => !p.damaged) ?? []
      if (!activeDraft || readable.length === 0) return
      if (abortRef.current && !abortRef.current.signal.aborted) return

      if (renameTimerRef.current) {
        clearTimeout(renameTimerRef.current)
        renameTimerRef.current = null
      }
      persistFileNameNow(fileName)

      const controller = new AbortController()
      abortRef.current = controller
      discardStagedSession()
      setReviewError(null)
      setConfirm(null)
      const effectiveOcr =
        overrideOcrEnabled !== undefined
          ? overrideOcrEnabled
          : format === 'txt' || format === 'md'
            ? true
            : format === 'pdf' && ocrAllowed && ocrEnabled
      setProgress({ stage: effectiveOcr ? 'ocr' : 'build', done: 0, total: readable.length })
      setPhase('processing')

      const renderFn =
        env.renderDraftPage ?? ((h, did, pid, q) => renderScanDraftPage(h.client, did, pid, q))
      const stageDraftJpegFn =
        env.stageDraftJpegOutput ?? ((h, payload) => stageScanDraftJpegOutput(h.client, payload))
      const recognizeFn =
        env.recognizeDraftPage ??
        ((h, did, pid, langs) => recognizeScanDraftPage(h.client, did, pid, langs))
      const builder = env.buildOutput ?? buildScanOutput

      const sourceById = new Map(activeDraft.sources.map((s) => [s.id, s]))
      const pagesSig = readable
        .map((p) => pageRenderSignature(p, sourceById.get(p.sourceId)))
        .join('|')
      const collectedOcr: Record<string, readonly ScanOcrLine[]> = {}
      let runStagedSessionId: string | null = null

      // Rendered draft pages already apply quad, fine rotation, 90° rotation, and look,
      // so `buildScanOutput` receives rotation=0 to avoid double-rotating images or OCR boxes.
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
        format,
        paper,
        quality,
        ocrEnabled: effectiveOcr,
        pages: buildPages,
        preferredLangs: preferredOcrLangsFor(lang),
        readPageBytes: async (page) => {
          const rendered = await renderFn(host, activeDraft.id, page.pageId, quality)
          return rendered.bytes
        },
        ...(format === 'jpeg' && activeDraft.id !== 'legacy-preview-draft'
          ? {
              stageJpeg: async (page: ScanReviewPage) => {
                const staged = await stageDraftJpegFn(host, {
                  draftId: activeDraft.id,
                  pageId: page.pageId,
                  quality,
                  ...(runStagedSessionId ? { sessionId: runStagedSessionId } : {}),
                })
                runStagedSessionId = staged.sessionId
                return {
                  pageId: staged.pageId,
                  sizeBytes: staged.sizeBytes,
                  sessionId: staged.sessionId,
                }
              },
            }
          : {}),
        recognizePage: async (page, preferredLangs) => {
          const res = await recognizeFn(host, activeDraft.id, page.pageId, preferredLangs)
          collectedOcr[page.pageId] = res.lines
          return res.lines
        },
        isOfflineOcrError: isScanOfflineModelError,
        isStorageFullError: isScanStorageFullError,
        onProgress: (stage, done, total) => {
          if (
            mountedRef.current &&
            !closedRef.current &&
            !controller.signal.aborted &&
            abortRef.current === controller
          ) {
            setProgress({ stage, done, total })
          }
        },
        signal: controller.signal,
      })

      const isStale = controller.signal.aborted || abortRef.current !== controller
      if (abortRef.current === controller) abortRef.current = null
      if (!mountedRef.current || closedRef.current || isStale) {
        if (runStagedSessionId) discardStagedSession(runStagedSessionId)
        return
      }

      if (outcome.ok) {
        stagedSessionIdRef.current = runStagedSessionId
        lastBuildMetaRef.current = {
          draftId: activeDraft.id,
          pagesSig,
          paper,
          quality,
          ocrEnabled: effectiveOcr,
          ocrLinesByPage: collectedOcr,
        }
        setResults(outcome.files)
        setPhase('result')
        return
      }
      if (runStagedSessionId) discardStagedSession(runStagedSessionId)
      if (outcome.reason === 'cancelled') {
        setPhase('review')
        return
      }
      if (outcome.reason === 'offline-ocr' && format === 'pdf') {
        setPhase('review')
        setConfirm({ kind: 'offline-ocr' })
        return
      }
      setReviewError(scanBuildFailureErrorKey(outcome.reason))
      setPhase('review')
    },
    [
      discardStagedSession,
      env,
      fileName,
      format,
      host,
      lang,
      ocrAllowed,
      ocrEnabled,
      paper,
      persistFileNameNow,
      quality,
      thumbCache,
    ],
  )

  const recordExportSuccess = useCallback(async () => {
    const activeDraft = draftRef.current
    const cleanName = sanitizeBaseName(fileNameRef.current, activeDraft?.name ?? 'Scan')
    if (
      activeDraft &&
      (activeDraft.id !== 'legacy-preview-draft' || envRef.current.markDraftExported)
    ) {
      const markFn =
        envRef.current.markDraftExported ??
        ((h, did, name) => markScanDraftExported(h.client, did, name))
      try {
        const updated = await markFn(hostRef.current, activeDraft.id, cleanName)
        if (mountedRef.current && !closedRef.current && updated && Array.isArray(updated.pages)) {
          setDraft(updated)
        }
      } catch {
        // Export itself succeeded; failing to stamp exportedAt is non-fatal.
      }
      if (mountedRef.current && !closedRef.current) {
        const listFn = envRef.current.listRecentNames ?? ((h) => listScanRecentNames(h.client))
        void listFn(hostRef.current)
          .then((names) => {
            if (mountedRef.current && !closedRef.current && Array.isArray(names)) {
              setRecentNames(names)
            }
          })
          .catch(() => undefined)
      }
    }
  }, [])

  const toastErrorForExport = useCallback(
    (err: unknown, fallback: MobileStringKey) => {
      if (isCancelled(err)) return
      host.showToast({ message: t(classifyScanExportError(err, fallback)), tone: 'error' })
    },
    [host, t],
  )

  const canOpenResult = (file: ScanResultFile) => {
    const fmt = formatOfResultFile(file)
    if (!fmt || !copyHost.openUntitledCopy) return false
    return fmt === 'pdf' ? editorOpens('pdf') : editorOpens('markdown')
  }

  const canAskAiResult = (file: ScanResultFile | undefined): boolean => {
    if (!file || results?.length !== 1) return false
    if (!homePrefs.aiEnabled) return false
    const fmt = formatOfResultFile(file)
    if (!fmt || !canOpenResult(file)) return false
    return isEditorOn(fmt === 'pdf' ? 'pdf' : 'markdown')
  }

  const openResult = async (index: number) => {
    setConfirm(null)
    const file = results?.[index]
    const open = copyHost.openUntitledCopy
    const fmt = file ? formatOfResultFile(file) : null
    if (!file || !open || !fmt) return
    try {
      const opened = await open.call(copyHost, {
        format: fmt,
        name: file.name,
        bytesBase64: bytesToBase64(file.bytes),
      })
      if (opened !== false) {
        // Opening a document may unmount ScanFlowScreen immediately; record export regardless.
        await recordExportSuccess()
        if (mountedRef.current && !closedRef.current) {
          closeCleanly()
        }
      }
    } catch (err) {
      toastErrorForExport(err, 'scanErrFailed')
    }
  }

  const handleAskAi = async (index: number) => {
    setConfirm(null)
    const file = results?.[index]
    const open = copyHost.openUntitledCopy
    const fmt = file ? formatOfResultFile(file) : null
    if (!file || !open || !fmt || !canAskAiResult(file)) return

    setBusy(true)
    try {
      let bytesToOpen = file.bytes
      const activeDraft = draftRef.current
      const meta = lastBuildMetaRef.current
      const needsLazyOcrBake =
        fmt === 'pdf' &&
        ocrAllowed &&
        activeDraft &&
        activeDraft.pages.some((p) => !p.damaged) &&
        !(meta && meta.draftId === activeDraft.id && meta.ocrEnabled)

      if (needsLazyOcrBake && activeDraft) {
        const baked = await buildSearchablePdfForAi({
          host,
          env,
          draft: activeDraft,
          fileName,
          paper: meta?.paper ?? paper,
          quality: meta?.quality ?? quality,
          preferredLangs: preferredOcrLangsFor(lang),
          thumbCache,
        })
        if (!mountedRef.current || closedRef.current) return
        if (!baked.ok) {
          host.showToast({ message: t(baked.errorKey), tone: 'error' })
          return
        }
        bytesToOpen = baked.bytes
      }

      requestMobileAiPanelOnNextDocument()
      let opened: boolean | void = false
      try {
        opened = await open.call(copyHost, {
          format: fmt,
          name: file.name,
          bytesBase64: bytesToBase64(bytesToOpen),
        })
      } catch (err) {
        clearMobileAiPanelRequest()
        throw err
      }
      if (opened === false) {
        clearMobileAiPanelRequest()
        return
      }
      // Opening a document may unmount ScanFlowScreen immediately; record export regardless.
      await recordExportSuccess()
      if (mountedRef.current && !closedRef.current) {
        closeCleanly()
      }
    } catch (err) {
      toastErrorForExport(err, 'scanErrFailed')
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const handleCopyAllText = async () => {
    const activeDraft = draftRef.current
    const readable = activeDraft?.pages.filter((p) => !p.damaged) ?? []
    if (!activeDraft || readable.length === 0) return

    setBusy(true)
    try {
      const sourceById = new Map(activeDraft.sources.map((s) => [s.id, s]))
      const pagesSig = readable
        .map((p) => pageRenderSignature(p, sourceById.get(p.sourceId)))
        .join('|')
      const { text, nextMeta } = await collectScanPagesCopyText({
        host,
        env,
        draft: activeDraft,
        pagesSig,
        preferredLangs: preferredOcrLangsFor(lang),
        cachedMeta: lastBuildMetaRef.current,
        fallbackPaper: paper,
        fallbackQuality: quality,
      })
      lastBuildMetaRef.current = nextMeta
      if (!text.trim()) {
        host.showToast({ message: t('scanErrNoText'), tone: 'error' })
        return
      }
      const copyFn = env.copyText ?? copyTextToClipboard
      await copyFn(text)
      if (mountedRef.current && !closedRef.current) {
        host.showToast(t('scanCopiedTextToast'))
      }
    } catch (err) {
      if (isScanOfflineModelError(err)) {
        host.showToast({ message: t('scanOfflineOcrMessage'), tone: 'error' })
      } else {
        toastErrorForExport(err, 'scanErrCopyFailed')
      }
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const promptDeleteAfterExport = () => {
    const activeDraft = draftRef.current
    if (activeDraft && activeDraft.id !== 'legacy-preview-draft') {
      setConfirm({ kind: 'delete-after-export' })
    }
  }

  const handleShare = async (file: ScanResultFile) => {
    setBusy(true)
    try {
      const stagedSessionId = file.stagedSessionId ?? stagedSessionIdRef.current
      if (file.stagedPageId && stagedSessionId) {
        const sharePageFn = env.sharePage ?? ((h, payload) => shareScanPage(h.client, payload))
        await sharePageFn(host, {
          sessionId: stagedSessionId,
          pageId: file.stagedPageId,
          name: file.name,
        })
      } else {
        const shareFn = env.share ?? ((h, payload) => shareScanResult(h.client, payload))
        await shareFn(host, file)
      }
      await recordExportSuccess()
      if (mountedRef.current && !closedRef.current) promptDeleteAfterExport()
    } catch (err) {
      toastErrorForExport(err, 'scanErrShareFailed')
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const handleSave = async (file: ScanResultFile) => {
    setBusy(true)
    try {
      const stagedSessionId = file.stagedSessionId ?? stagedSessionIdRef.current
      if (file.stagedPageId && stagedSessionId) {
        const savePageFn = env.savePageCopy ?? ((h, payload) => saveScanPageCopy(h.client, payload))
        await savePageFn(host, {
          sessionId: stagedSessionId,
          pageId: file.stagedPageId,
          name: file.name,
        })
      } else {
        const saveFn = env.saveCopy ?? ((h, payload) => saveScanResultCopy(h.client, payload))
        await saveFn(host, file)
      }
      host.showToast(t('scanSavedToast'))
      await recordExportSuccess()
      if (mountedRef.current && !closedRef.current) promptDeleteAfterExport()
    } catch (err) {
      toastErrorForExport(err, 'scanErrSaveFailed')
    } finally {
      if (mountedRef.current) setBusy(false)
    }
  }

  const handleZipExport = async (mode: 'save' | 'share') => {
    if (!results || results.length === 0) return
    const stagedSessionId = results[0]?.stagedSessionId ?? stagedSessionIdRef.current
    const allStaged = Boolean(stagedSessionId) && results.every((f) => Boolean(f.stagedPageId))
    if (allStaged && stagedSessionId) {
      setBusy(true)
      try {
        const zipFn = env.exportPagesZip ?? ((h, payload) => exportScanPagesZip(h.client, payload))
        await zipFn(host, {
          sessionId: stagedSessionId,
          entries: results.map((f) => ({ pageId: f.stagedPageId!, entryName: f.name })),
          name: `${sanitizeBaseName(fileName, 'Scan')}.zip`,
          mode,
        })
        if (mode === 'save') host.showToast(t('scanSavedToast'))
        await recordExportSuccess()
        if (mountedRef.current && !closedRef.current) promptDeleteAfterExport()
      } catch (err) {
        toastErrorForExport(err, mode === 'save' ? 'scanErrSaveFailed' : 'scanErrShareFailed')
      } finally {
        if (mountedRef.current) setBusy(false)
      }
      return
    }
    setBusy(true)
    let zip: ScanResultFile | null = null
    try {
      zip = await zipScanFiles(results, fileName)
    } catch (err) {
      toastErrorForExport(err, 'scanErrFailed')
    } finally {
      if (mountedRef.current) setBusy(false)
    }
    if (!zip) return
    if (mode === 'save') await handleSave(zip)
    else await handleShare(zip)
  }

  const handleInsertConfirm = useCallback(() => {
    const activeDraft = draftRef.current
    if (!isInsertMode || !activeDraft || !activeDraft.pages.some((p) => !p.damaged)) return
    const targetDraftId = draftIdRef.current ?? activeDraft.id
    const targetToken = lockTokenRef.current
    const sessionNonce = getScanRendererSessionNonce()
    handedOffRef.current = true
    draftIdRef.current = null
    lockTokenRef.current = null

    let disposed = false
    const disposeTempDraft = async () => {
      if (disposed) return
      disposed = true
      if (!targetDraftId || targetDraftId === 'legacy-preview-draft') return
      const closeFn =
        envRef.current.closeDraft ?? ((h, did, opts) => closeScanDraft(h.client, did, opts))
      await closeFn(
        hostRef.current,
        targetDraftId,
        targetToken ? { lockToken: targetToken, sessionNonce } : { sessionNonce },
      ).catch(() => undefined)
    }

    onInsertReadyRef.current?.({
      draft: activeDraft,
      lockToken: targetToken,
      ocrEnabled: ocrAllowed && ocrEnabled,
      ocrAllowed,
      preferredLangs: preferredOcrLangsFor(lang),
      quality,
      disposeTempDraft,
    })
  }, [isInsertMode, lang, ocrAllowed, ocrEnabled, quality])

  const leaveReviewToStart = useCallback(() => {
    if (renameTimerRef.current) {
      clearTimeout(renameTimerRef.current)
      renameTimerRef.current = null
    }
    if (isInsertMode) {
      closeCleanly()
      return
    }
    if (startedFromHomeRef.current) {
      discardStagedSession()
      releaseDraftLock()
      thumbSigByPageRef.current = {}
      thumbInFlightSigByPageRef.current = {}
      setThumbCache({})
      setDraft(null)
      setResults(null)
      setEditingPageId(null)
      setPhase('home')
      void refreshDraftList()
      return
    }
    closeCleanly()
  }, [closeCleanly, discardStagedSession, isInsertMode, refreshDraftList, releaseDraftLock])

  const handleAppBarBack = () => {
    if (phase === 'processing') {
      setConfirm({ kind: 'stop' })
      return
    }
    if (phase === 'result') {
      discardStagedSession()
      setResults(null)
      setPhase('review')
      return
    }
    if (phase === 'review') {
      // Closing review preserves the persistent draft on disk without a discard prompt (spec 4.2).
      leaveReviewToStart()
      return
    }
    if ((phase === 'unavailable' || phase === 'draft-error') && startedFromHomeRef.current) {
      setPhase('home')
      return
    }
    closeCleanly()
  }

  useBackLayer(true, handleAppBarBack)

  const loadSourceForEditor = useCallback(async (sourceId: string) => {
    const activeDraft = draftRef.current
    if (!activeDraft) throw new Error('missing active scan draft')
    const readSourceFn =
      envRef.current.readDraftSource ?? ((h, did, sid) => readScanDraftSource(h.client, did, sid))
    return readSourceFn(hostRef.current, activeDraft.id, sourceId)
  }, [])

  const pct =
    progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : 0

  const editorFallbackUrl = editingPage
    ? editorPreview && editorPreview.sig === editingSig
      ? editorPreview.url
      : thumbCache[editingPage.id]
        ? `data:image/jpeg;base64,${thumbCache[editingPage.id]}`
        : null
    : null

  return (
    <div className="pdf-tools-flow scan-flow" data-testid="scan-flow">
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        multiple
        className="scan-hidden-input"
        onChange={handlePhotoInputChange}
        data-testid="scan-photo-input"
      />

      <header className="mobile-appbar">
        <IconButton
          onClick={handleAppBarBack}
          label={t('back')}
          icon={<IconBack size={iconPx('m')} />}
          data-testid="scan-back-btn"
        />
        <h1 className="mobile-appbar-title">{t(isInsertMode ? 'scanInsertTitle' : 'scanTitle')}</h1>
        <span className="mobile-header-spacer" aria-hidden="true" />
      </header>

      <main className="pdf-tools-flow-body scan-flow-body">
        {/* Stage 1: Start (scan home & draft list) */}
        {(phase === 'checking' || phase === 'scanning') && (
          <div className="scan-loading" data-testid="scan-loading">
            <Spinner label={t('scanTitle')} />
          </div>
        )}

        {(phase === 'home' || phase === 'notice') &&
          (isInsertMode ? (
            <ScanInsertStartStep
              capability={capability}
              mlKitDeclined={mlKitBypassed && Boolean(capability?.usesMlKit)}
              busy={busy}
              bookCameraReady={env.bookCameraReady}
              onScanDocument={handleHomeDocument}
              onScanBook={() => void handleHomeBook()}
              onImportPhotos={handleHomeImportPhotos}
            />
          ) : (
            <ScanHomeStep
              capability={capability}
              drafts={drafts}
              loadingDrafts={loadingDrafts}
              mlKitDeclined={mlKitBypassed && Boolean(capability?.usesMlKit)}
              busy={busy}
              bookCameraReady={env.bookCameraReady}
              onScanDocument={handleHomeDocument}
              onScanBook={() => void handleHomeBook()}
              onImportPhotos={handleHomeImportPhotos}
              onOpenDraft={handleHomeOpenDraft}
              onDeleteDraft={(summary) => void handleHomeDeleteDraft(summary)}
            />
          ))}

        {phase === 'unavailable' && (
          <ScanUnavailableView
            reason={fallbackReason}
            onImportPhotos={() => void openPhotoPicker(mlKitBypassed)}
            onRetry={
              capability
                ? () => void startNativeScan(capability, (draft?.pages.length ?? 0) > 0)
                : undefined
            }
          />
        )}

        {phase === 'draft-error' && draftErrorKind && (
          <div
            className="scan-draft-error"
            data-testid="scan-draft-error-view"
            data-error-kind={draftErrorKind}
          >
            <EmptyState
              icon={<ScanWarningIcon size={iconPx('xl')} />}
              title={t(
                draftErrorKind === 'unsupportedVersion'
                  ? 'scanErrUnsupportedVersionTitle'
                  : 'scanErrDraftCorruptTitle',
              )}
              body={t(
                draftErrorKind === 'unsupportedVersion'
                  ? 'scanErrUnsupportedVersionBody'
                  : 'scanErrDraftCorruptBody',
              )}
              action={
                <Button
                  variant="primary"
                  onClick={handleAppBarBack}
                  data-testid="scan-draft-error-close"
                >
                  {t('scanClose')}
                </Button>
              }
            />
          </div>
        )}

        {/* Stage 2: Review (shared draft review + page editor + book controls; insert mode hands off to PDF ImportSheet) */}
        {(phase === 'review' || phase === 'result') && draft && (
          <ScanReviewStep
            mode={isInsertMode ? 'insert' : 'normal'}
            draft={draft}
            thumbnails={thumbCache}
            capability={capability}
            selectedIndex={selectedIndex}
            ocrEnabled={ocrEnabled}
            ocrAllowed={ocrAllowed}
            ios15LatinOnly={ios15LatinOnly}
            mlKitBypassed={mlKitBypassed}
            canScanMore={canScanMore}
            busy={busy}
            errorKey={reviewError}
            onSelectPage={setSelectedIndex}
            onOpenPageEditor={(idx) => {
              const target = draft.pages[idx]
              if (target && !target.damaged) {
                setSelectedIndex(idx)
                setEditingPageId(target.id)
              }
            }}
            onReorderPages={handleReorderPages}
            onRotatePage={handleRotatePage}
            onDeletePages={(ids) => void handleDeletePages(ids)}
            onBatchRotatePages={handleBatchRotatePages}
            onBatchSetLook={handleBatchSetLook}
            onScanMore={() => capability && void startNativeScan(capability, true)}
            onScanBook={handleContinueBookScan}
            onImportPhotos={() => void openPhotoPicker(mlKitBypassed)}
            onDiscardDraft={() => setConfirm({ kind: 'discard-draft' })}
            onChangeOcr={updateOcrEnabled}
            onCancel={isInsertMode ? closeCleanly : leaveReviewToStart}
            onCreate={isInsertMode ? handleInsertConfirm : () => void runBuild()}
            renderOutputOptions={
              isInsertMode
                ? undefined
                : () => (
                    <ScanOutputOptions
                      pages={draft.pages}
                      fileName={fileName}
                      recentNames={recentNames}
                      format={format}
                      paper={paper}
                      quality={quality}
                      ocrEnabled={ocrEnabled}
                      ocrAllowed={ocrAllowed}
                      ios15LatinOnly={ios15LatinOnly}
                      mlKitBypassed={mlKitBypassed}
                      busy={busy}
                      onChangeFileName={handleChangeFileName}
                      onBlurFileName={() => persistFileNameNow(fileName)}
                      onPickRecentName={handlePickRecentName}
                      onChangeFormat={updateFormat}
                      onChangePaper={updatePaper}
                      onChangeQuality={updateQuality}
                      onChangeOcr={updateOcrEnabled}
                    />
                  )
            }
          />
        )}

        {/* Stage 3: Processing & Result (output settings & result actions) */}
        {phase === 'processing' && (
          <div className="pdf-tools-running scan-processing" data-testid="scan-processing">
            <p className="pdf-tools-running-label" role="status">
              {progress.stage === 'ocr'
                ? t('scanProcessingOcr', {
                    done: Math.min(progress.done + 1, progress.total),
                    total: progress.total,
                  })
                : t('scanProcessingBuild')}
            </p>
            <LinearProgress value={pct} label={t('scanTitle')} />
            <div className="pdf-tools-step-actions">
              <Button
                variant="secondary"
                onClick={() => setConfirm({ kind: 'stop' })}
                data-testid="scan-stop-btn"
              >
                {t('scanStop')}
              </Button>
            </div>
          </div>
        )}
      </main>

      {phase === 'review' && draft && editingPage && (
        <ScanPageEditor
          page={editingPage}
          source={editingSource}
          pageIndex={editingPageIndex}
          totalPages={draft.pages.length}
          previewUrl={editorFallbackUrl}
          loadingPreview={loadingEditorPreview}
          busy={busy}
          loadSourceImage={loadSourceForEditor}
          onUpdatePage={handleUpdateEditingPage}
          onUpdateSource={handleUpdateSourceSettings}
          onApplyLookToAll={handleApplyLookToAll}
          onClose={() => setEditingPageId(null)}
        />
      )}

      <ScanNoticeSheet
        open={phase === 'notice'}
        onStartScan={() => void handleNoticeStart()}
        onImportPhotos={() => void handleNoticeImportPhotos()}
        onCancel={handleNoticeCancel}
      />

      {phase === 'result' && results && (
        <ScanResultSheet
          files={results}
          busy={busy}
          canScanMore={canScanMore}
          canOpen={canOpenResult}
          canCopyText={ocrAllowed && Boolean(draft?.pages.some((p) => !p.damaged))}
          canAskAi={canAskAiResult(results[0])}
          onOpen={(index) => void openResult(index)}
          onShare={(index) => void handleShare(results[index]!)}
          onSave={(index) => void handleSave(results[index]!)}
          onZipShare={() => void handleZipExport('share')}
          onZipSave={() => void handleZipExport('save')}
          onCopyAllText={() => void handleCopyAllText()}
          onAskAi={(index) => void handleAskAi(index)}
          onScanMore={() => {
            discardStagedSession()
            setResults(null)
            if (capability) void startNativeScan(capability, true)
          }}
          onClose={closeCleanly}
        />
      )}

      {confirm?.kind === 'stop' && (
        <ConfirmDialog
          testId="scan-stop-confirm"
          message={t('scanStopConfirm')}
          cancelLabel={t('scanContinue')}
          actionLabel={t('scanStop')}
          danger
          onCancel={() => setConfirm(null)}
          onAction={() => {
            const active = abortRef.current
            abortRef.current = null
            active?.abort()
            setConfirm(null)
            setPhase('review')
          }}
        />
      )}

      {confirm?.kind === 'discard-draft' && (
        <ConfirmDialog
          testId="scan-discard-draft-confirm"
          message={t('scanDiscardDraftConfirm')}
          cancelLabel={t('scanNoticeCancel')}
          actionLabel={t('scanDiscardDraftAction')}
          danger
          onCancel={() => setConfirm(null)}
          onAction={() => void handleDiscardDraftConfirm()}
        />
      )}

      {confirm?.kind === 'offline-ocr' && (
        <ConfirmDialog
          testId="scan-offline-ocr-confirm"
          message={t('scanOfflineOcrMessage')}
          cancelLabel={t('scanNoticeCancel')}
          actionLabel={t('scanCreateWithoutOcr')}
          onCancel={() => setConfirm(null)}
          onAction={() => {
            updateOcrEnabled(false)
            void runBuild(false)
          }}
        />
      )}

      {confirm?.kind === 'delete-after-export' && (
        <ConfirmDialog
          testId="scan-delete-after-export-confirm"
          message={t('scanDeleteAfterExportConfirm')}
          cancelLabel={t('scanDeleteAfterExportKeep')}
          actionLabel={t('scanDeleteAfterExportDelete')}
          danger
          onCancel={() => setConfirm(null)}
          onAction={() => void handleDiscardDraftConfirm()}
        />
      )}
    </div>
  )
}
