/**
 * Native book camera launch bridge for mobile v2 track V2 (scan).
 *
 * Launches the platform-native book camera screen (Android CameraX / iOS AVFoundation)
 * wired directly to the on-device Rust `scan-engine`, writing captured originals into
 * `<app_data_dir>/scan-drafts/<draftId>/incoming/`.
 */
import { invokeMobileCommand, type MobileClient } from '../transport'

export type BookCameraLayout = 'single' | 'spread' | 'auto'

export type BookCameraCaptureMode = 'page-turn' | 'interval' | 'manual'

export type BookSpreadOrder = 'left-first' | 'right-first'

export interface BookCameraSettings {
  readonly layout: BookCameraLayout
  readonly captureMode: BookCameraCaptureMode
  /** Capture interval in seconds when `captureMode === 'interval'` (default: 5). */
  readonly intervalSec: number
  readonly fingerRemoval: boolean
  readonly spreadOrder: BookSpreadOrder
  /** Flash always starts off and is not persisted across sessions. */
  readonly flash: boolean
}

export const DEFAULT_BOOK_CAMERA_SETTINGS: BookCameraSettings = {
  layout: 'spread',
  captureMode: 'page-turn',
  intervalSec: 5,
  fingerRemoval: true,
  spreadOrder: 'left-first',
  flash: false,
}

export interface BookCameraLaunchOptions {
  /** Existing draft to append captures to; omitted to reserve a new draft ID. */
  readonly draftId?: string
  /** Optional overrides merged onto `DEFAULT_BOOK_CAMERA_SETTINGS`. */
  readonly settings?: Partial<BookCameraSettings>
}

export interface BookCameraLaunchResult {
  readonly draftId: string
  readonly capturedCount: number
  readonly cancelled: boolean
}

/**
 * Opens the native book camera and returns the target draft ID plus the capture count.
 * When `capturedCount > 0`, the caller can ingest `<draftId>/incoming/` into the draft store.
 */
export function launchBookCamera(
  client: MobileClient,
  options?: BookCameraLaunchOptions,
): Promise<BookCameraLaunchResult> {
  const settings: BookCameraSettings = {
    ...DEFAULT_BOOK_CAMERA_SETTINGS,
    ...options?.settings,
  }
  const args: Record<string, unknown> = { settings }
  if (options?.draftId !== undefined) {
    args.draftId = options.draftId
  }
  return invokeMobileCommand<BookCameraLaunchResult>(
    client.transport,
    'mobile_scan_book_camera_launch',
    args,
  )
}
