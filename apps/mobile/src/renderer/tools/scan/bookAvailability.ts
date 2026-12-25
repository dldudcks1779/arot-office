/**
 * Single source of truth for whether Book scan mode is available on the current device.
 *
 * - Android: available whenever the device reports a camera (`capability.hasCamera`), even if
 *   Google Play Services is absent or the ML Kit notice was bypassed (OCR is disabled in that
 *   case, not the book camera).
 * - iOS: available only when the build flag `bookScanIos` (`__IEUM_BOOK_SCAN_IOS__`) is enabled
 *   and the device has a camera (spec section 10).
 * - Desktop / web / test environments without a mobile platform capability: always false.
 */
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'

declare const __IEUM_BOOK_SCAN_IOS__: boolean | undefined

export interface BookScanAvailabilityOptions {
  /** Overrides the build-time `bookScanIos` flag (used in unit tests). */
  readonly bookScanIos?: boolean
}

/** Returns the compile-time `bookScanIos` flag configured in `config/tracks/scan.ts`. */
export function isBookScanIosEnabled(): boolean {
  return typeof __IEUM_BOOK_SCAN_IOS__ !== 'undefined' && __IEUM_BOOK_SCAN_IOS__ === true
}

function deviceHasCamera(capability: ScanCapability): boolean {
  if (typeof capability.hasCamera === 'boolean') return capability.hasCamera
  return capability.scannerSupported && capability.unavailableReason !== 'noCamera'
}

/** Returns true when Book scan mode should be offered on this device. */
export function isBookScanAvailable(
  capability: ScanCapability | null | undefined,
  options?: BookScanAvailabilityOptions,
): boolean {
  if (!capability) return false
  if (capability.platform === 'android') {
    return deviceHasCamera(capability)
  }
  if (capability.platform === 'ios') {
    const iosEnabled = options?.bookScanIos ?? isBookScanIosEnabled()
    return iosEnabled && deviceHasCamera(capability)
  }
  return false
}
