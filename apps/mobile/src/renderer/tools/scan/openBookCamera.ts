/**
 * Reusable launcher for the native book camera + `incoming/` drop-zone ingest
 * (spec sections 4.2, 5.1, 11).
 *
 * Shared by the review screen's [Scan more - Book] action, scan home [Book] button,
 * and PDF insert flow without duplicating bridge logic.
 */
import {
  ingestScanDraftIncoming,
  isScanUnsupportedError,
  launchBookCamera,
  type BookCameraLaunchOptions,
  type BookCameraLaunchResult,
  type BookCameraSettings,
  type ScanDraftDetail,
  type ScanDraftIngestResult,
} from '@genoffice/mobile-bridge/scan'
import { isMobileCommandError, type MobileClient } from '@genoffice/mobile-bridge/transport'

export interface OpenBookCameraBridge {
  readonly launchBookCamera?: (options?: BookCameraLaunchOptions) => Promise<BookCameraLaunchResult>
  readonly ingestIncoming?: (
    draftId: string,
    options?: { readonly defaultName?: string; readonly hidden?: boolean },
  ) => Promise<ScanDraftIngestResult>
}

export interface OpenBookCameraOptions {
  readonly client: MobileClient
  /** Existing draft ID to append captured originals to; omit to reserve a new draft ID. */
  readonly draftId?: string
  readonly defaultName?: string
  readonly hidden?: boolean
  readonly settings?: Partial<BookCameraSettings>
  readonly bridge?: OpenBookCameraBridge
}

export type OpenBookCameraOutcome =
  | {
      readonly kind: 'captured'
      readonly draftId: string
      readonly draft: ScanDraftDetail
      readonly ingestedSources: number
      readonly addedPageIds: readonly string[]
      readonly discardedIncomplete: number
    }
  | { readonly kind: 'empty'; readonly draftId: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'import-photos' }
  | { readonly kind: 'permission-denied' }
  | { readonly kind: 'unsupported' }
  | { readonly kind: 'failed'; readonly error: unknown }

const isCancelledError = (err: unknown) =>
  isMobileCommandError(err) && err.code === 'USER_CANCELLED'

const isPermissionDeniedError = (err: unknown) =>
  isMobileCommandError(err) && err.code === 'PERMISSION_DENIED'

const isPermissionImportPhotosError = (err: unknown): boolean => {
  if (!isPermissionDeniedError(err)) return false
  const detail = (err as { readonly detail?: string }).detail ?? ''
  const message = err instanceof Error ? err.message : ''
  return /(?:^|[^a-z0-9_])(import_photos|importPhotos)(?:$|[^a-z0-9_])/i.test(
    `${detail} ${message}`,
  )
}

/**
 * Opens the native book camera and ingests any completed originals written into the draft's
 * `incoming/` drop zone. Never creates a 0-page draft when the user cancels or shoots 0 pages.
 */
export async function openBookCamera(
  options: OpenBookCameraOptions,
): Promise<OpenBookCameraOutcome> {
  const launch =
    options.bridge?.launchBookCamera ??
    ((launchOpts?: BookCameraLaunchOptions) => launchBookCamera(options.client, launchOpts))
  const ingest =
    options.bridge?.ingestIncoming ??
    ((
      targetDraftId: string,
      ingestOpts?: { readonly defaultName?: string; readonly hidden?: boolean },
    ) => ingestScanDraftIncoming(options.client, targetDraftId, ingestOpts))

  let launchResult: BookCameraLaunchResult
  try {
    launchResult = await launch({
      ...(options.draftId !== undefined ? { draftId: options.draftId } : {}),
      ...(options.settings !== undefined ? { settings: options.settings } : {}),
    })
  } catch (err) {
    if (isCancelledError(err)) return { kind: 'cancelled' }
    if (isPermissionImportPhotosError(err)) return { kind: 'import-photos' }
    if (isPermissionDeniedError(err)) return { kind: 'permission-denied' }
    if (isScanUnsupportedError(err)) return { kind: 'unsupported' }
    return { kind: 'failed', error: err }
  }

  if (launchResult.capturedCount <= 0) {
    if (launchResult.cancelled) return { kind: 'cancelled' }
    return { kind: 'empty', draftId: launchResult.draftId }
  }

  try {
    const ingested = await ingest(launchResult.draftId, {
      ...(options.defaultName !== undefined ? { defaultName: options.defaultName } : {}),
      ...(options.hidden !== undefined ? { hidden: options.hidden } : {}),
    })
    if (!ingested.draft || ingested.ingestedSources <= 0) {
      return { kind: 'empty', draftId: launchResult.draftId }
    }
    return {
      kind: 'captured',
      draftId: ingested.draft.id,
      draft: ingested.draft,
      ingestedSources: ingested.ingestedSources,
      addedPageIds: ingested.addedPageIds,
      discardedIncomplete: ingested.discardedIncomplete,
    }
  } catch (err) {
    return { kind: 'failed', error: err }
  }
}
