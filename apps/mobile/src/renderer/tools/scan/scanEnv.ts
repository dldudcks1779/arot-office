/**
 * Lightweight scan environment context and tip constant (zero pdf-lib / heavy imports),
 * so `tools/scan/index.ts` can lazily code-split `ScanFlow.tsx`.
 */
import type {
  BookCameraLaunchOptions,
  BookCameraLaunchResult,
  ScanBatchPageOp,
  ScanCapability,
  ScanDraftAdoptSessionResult,
  ScanDraftDetail,
  ScanDraftIngestResult,
  ScanDraftMutationResult,
  ScanDraftOpenResult,
  ScanDraftRecognizeResult,
  ScanDraftRenderedPage,
  ScanDraftSourceImage,
  ScanDraftStagedJpegResult,
  ScanDraftSummary,
  ScanDraftThumbnail,
  ScanLaunchResult,
  ScanPageSettingsPatch,
  ScanQuality,
  ScanResultPayload,
  ScanSourceSettings,
  ScanZipPageEntry,
} from '@genoffice/mobile-bridge/scan'
import { createContext, createElement, useContext, type ReactNode } from 'react'
import type { HomeHost } from '../../home/homeHost'
import type { ScanFallbackKind } from './ScanUnavailableView'
import type {
  ScanBuildOptions,
  ScanBuildOutcome,
  ScanResultFile,
  ScanReviewPage,
} from './scanEngine'

/** Recorded in `prefs.tipsSeen` once the user accepts Android's first-use ML Kit notice. */
export const SCAN_MLKIT_NOTICE_TIP_ID = 'scanMlKitNotice:v1'

/** Recorded in `prefs.tipsSeen` when the user declines Android's first-use ML Kit notice. */
export const SCAN_MLKIT_DECLINED_TIP_ID = 'scanMlKitNoticeDeclined:v1'

export type ScanPhase =
  | 'checking'
  | 'home'
  | 'notice'
  | 'scanning'
  | 'unavailable'
  | 'draft-error'
  | 'review'
  | 'processing'
  | 'result'

/** Test / preview dependency injection hooks for ScanFlow. */
export interface ScanEnv {
  readonly checkCapability?: (host: HomeHost) => Promise<ScanCapability>
  readonly launchScanner?: (
    host: HomeHost,
    options?: { readonly sessionId?: string },
  ) => Promise<ScanLaunchResult>
  readonly discardSession?: (host: HomeHost, sessionId: string) => Promise<{ ok: boolean }>
  readonly saveCopy?: (host: HomeHost, payload: ScanResultPayload) => Promise<{ name: string }>
  readonly share?: (host: HomeHost, payload: ScanResultPayload) => Promise<{ ok: boolean }>
  readonly stageDraftJpegOutput?: (
    host: HomeHost,
    payload: {
      readonly draftId: string
      readonly pageId: string
      readonly quality?: ScanQuality
      readonly sessionId?: string
    },
  ) => Promise<ScanDraftStagedJpegResult>
  readonly savePageCopy?: (
    host: HomeHost,
    payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
  ) => Promise<{ name: string }>
  readonly sharePage?: (
    host: HomeHost,
    payload: { readonly sessionId: string; readonly pageId: string; readonly name: string },
  ) => Promise<{ ok: boolean }>
  readonly exportPagesZip?: (
    host: HomeHost,
    payload: {
      readonly sessionId: string
      readonly entries: readonly ScanZipPageEntry[]
      readonly name: string
      readonly mode: 'save' | 'share'
    },
  ) => Promise<{ name: string }>
  // Persistent scan draft bridge overrides (store, review, and home flows)
  readonly adoptSession?: (
    host: HomeHost,
    sessionNonce: string,
  ) => Promise<ScanDraftAdoptSessionResult>
  readonly listDrafts?: (host: HomeHost) => Promise<ScanDraftSummary[]>
  readonly openDraft?: (
    host: HomeHost,
    draftId: string,
    options?: { readonly ownerId?: string; readonly sessionNonce?: string },
  ) => Promise<ScanDraftOpenResult>
  readonly closeDraft?: (
    host: HomeHost,
    draftId: string,
    options?: { readonly lockToken?: string; readonly sessionNonce?: string },
  ) => Promise<{ ok: boolean }>
  readonly renameDraft?: (host: HomeHost, draftId: string, name: string) => Promise<ScanDraftDetail>
  readonly addSessionPagesToDraft?: (
    host: HomeHost,
    payload: {
      readonly draftId?: string
      readonly sessionId: string
      readonly pageIds: readonly string[]
      readonly defaultName?: string
      readonly hidden?: boolean
    },
  ) => Promise<ScanDraftMutationResult>
  readonly addPhotoToDraft?: (
    host: HomeHost,
    payload: {
      readonly draftId?: string
      readonly bytes: Uint8Array
      readonly defaultName?: string
      readonly hidden?: boolean
      readonly detectQuad?: boolean
    },
  ) => Promise<ScanDraftMutationResult>
  readonly updatePageSettings?: (
    host: HomeHost,
    draftId: string,
    pageId: string,
    patch: ScanPageSettingsPatch,
  ) => Promise<ScanDraftDetail>
  readonly updateSourceSettings?: (
    host: HomeHost,
    draftId: string,
    sourceId: string,
    settings: ScanSourceSettings,
  ) => Promise<ScanDraftDetail>
  readonly launchBookCamera?: (
    host: HomeHost,
    options?: BookCameraLaunchOptions,
  ) => Promise<BookCameraLaunchResult>
  readonly ingestDraftIncoming?: (
    host: HomeHost,
    draftId: string,
    options?: { readonly defaultName?: string; readonly hidden?: boolean },
  ) => Promise<ScanDraftIngestResult>
  readonly batchUpdatePages?: (
    host: HomeHost,
    draftId: string,
    pageIds: readonly string[],
    op: ScanBatchPageOp,
  ) => Promise<ScanDraftDetail>
  readonly reorderPages?: (
    host: HomeHost,
    draftId: string,
    pageIds: readonly string[],
  ) => Promise<ScanDraftDetail>
  readonly deletePages?: (
    host: HomeHost,
    draftId: string,
    pageIds: readonly string[],
  ) => Promise<ScanDraftDetail>
  readonly renderDraftPage?: (
    host: HomeHost,
    draftId: string,
    pageId: string,
    quality?: ScanQuality,
  ) => Promise<ScanDraftRenderedPage>
  readonly readDraftSource?: (
    host: HomeHost,
    draftId: string,
    sourceId: string,
  ) => Promise<ScanDraftSourceImage>
  readonly thumbnailDraftPage?: (
    host: HomeHost,
    draftId: string,
    pageId: string,
    maxLongSide?: number,
  ) => Promise<ScanDraftThumbnail>
  readonly recognizeDraftPage?: (
    host: HomeHost,
    draftId: string,
    pageId: string,
    preferredLangs?: readonly string[],
  ) => Promise<ScanDraftRecognizeResult>
  readonly markDraftExported?: (
    host: HomeHost,
    draftId: string,
    exportedName?: string,
  ) => Promise<ScanDraftDetail>
  readonly listRecentNames?: (host: HomeHost) => Promise<string[]>
  readonly recordRecentName?: (host: HomeHost, name: string) => Promise<string[]>
  readonly copyText?: (text: string) => Promise<void>
  readonly deleteDraft?: (host: HomeHost, draftId: string) => Promise<{ ok: boolean }>
  readonly onFocusExistingDraft?: (draftId: string) => void
  /** Book camera launch hook (tested alongside `bookCameraReady`). */
  readonly onScanBook?: (options: { readonly mlKitBypassed: boolean }) => void
  /** Test override for the scan home [Book] visibility gate. */
  readonly bookCameraReady?: boolean
  readonly buildOutput?: (options: ScanBuildOptions) => Promise<ScanBuildOutcome>
  readonly pickPhotos?: () => Promise<readonly File[] | null>
  readonly initialPhase?: ScanPhase
  readonly initialCapability?: ScanCapability
  readonly initialDraft?: ScanDraftDetail
  readonly initialDrafts?: readonly ScanDraftSummary[]
  readonly initialPages?: readonly ScanReviewPage[]
  readonly initialResults?: readonly ScanResultFile[]
  readonly initialFallback?: ScanFallbackKind
  readonly initialProgress?: {
    readonly stage: 'ocr' | 'build'
    readonly done: number
    readonly total: number
  }
}

export interface ScanFlowProps {
  readonly host: HomeHost
  readonly onClose: () => void
  /** Optional persistent draft ID to open directly into the review stage. */
  readonly initialDraftId?: string
}

const ScanEnvContext = createContext<ScanEnv>({})

export function ScanEnvProvider({
  value,
  children,
}: {
  readonly value: ScanEnv
  readonly children: ReactNode
}) {
  return createElement(ScanEnvContext.Provider, { value }, children)
}

export function useScanEnv(): ScanEnv {
  return useContext(ScanEnvContext)
}
