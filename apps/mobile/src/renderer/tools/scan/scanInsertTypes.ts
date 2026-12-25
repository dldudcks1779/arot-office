/**
 * Shared types for PDF editor "Scan to insert" mode (spec §3, §8).
 * Kept dependency-free so lazy wrappers and PDF page organizer share the contract cleanly.
 */
import type { ScanDraftDetail, ScanQuality } from '@genoffice/mobile-bridge/scan'
import type { HomeHost } from '../../home/homeHost'

export interface ScanInsertReadyPayload {
  readonly draft: ScanDraftDetail
  readonly lockToken: string | null
  /** Effective OCR toggle initialized from remembered output prefs (and gated by device support). */
  readonly ocrEnabled: boolean
  readonly ocrAllowed: boolean
  readonly preferredLangs: readonly string[]
  readonly quality: ScanQuality
  /**
   * Releases and deletes the hidden temporary draft.
   * Idempotent: safe to call on insert completion, cancellation, or unmount.
   */
  readonly disposeTempDraft: () => Promise<void>
}

export interface ScanInsertFlowProps {
  readonly host: HomeHost
  readonly onClose: () => void
  readonly onInsertReady: (payload: ScanInsertReadyPayload) => void
}
