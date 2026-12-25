import { describe, expect, it } from 'vitest'
import type { ScanCapability } from '@genoffice/mobile-bridge/scan'
import { bookScanIos } from '../config/tracks/scan'
import {
  isBookScanAvailable,
  isBookScanIosEnabled,
} from '../src/renderer/tools/scan/bookAvailability'

const ANDROID_WITH_CAMERA: ScanCapability = {
  platform: 'android',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
  hasCamera: true,
}

const ANDROID_NO_GMS_WITH_CAMERA: ScanCapability = {
  platform: 'android',
  scannerSupported: false,
  ocrSupported: false,
  koreanOcrSupported: false,
  usesMlKit: true,
  hasCamera: true,
  unavailableReason: 'noGooglePlayServices',
}

const ANDROID_NO_CAMERA: ScanCapability = {
  platform: 'android',
  scannerSupported: false,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: true,
  hasCamera: false,
  unavailableReason: 'noCamera',
}

const IOS_WITH_CAMERA: ScanCapability = {
  platform: 'ios',
  scannerSupported: true,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
  hasCamera: true,
}

const IOS_NO_CAMERA: ScanCapability = {
  platform: 'ios',
  scannerSupported: false,
  ocrSupported: true,
  koreanOcrSupported: true,
  usesMlKit: false,
  hasCamera: false,
  unavailableReason: 'noCamera',
}

const DESKTOP_CAP: ScanCapability = {
  platform: 'desktop',
  scannerSupported: false,
  ocrSupported: false,
  koreanOcrSupported: false,
  usesMlKit: false,
  hasCamera: false,
  unavailableReason: 'unsupportedPlatform',
}

describe('book scan availability', () => {
  it('defaults bookScanIos build flag to false', () => {
    expect(bookScanIos).toBe(false)
    expect(isBookScanIosEnabled()).toBe(false)
  })

  it('enables book mode on Android whenever the device has a camera', () => {
    expect(isBookScanAvailable(ANDROID_WITH_CAMERA)).toBe(true)
    // Even without Google Play Services or when ML Kit notice is bypassed, camera enables book mode.
    expect(isBookScanAvailable(ANDROID_NO_GMS_WITH_CAMERA)).toBe(true)
    expect(isBookScanAvailable(ANDROID_NO_CAMERA)).toBe(false)
  })

  it('keeps book mode hidden on iOS while bookScanIos is false and enables when true', () => {
    expect(isBookScanAvailable(IOS_WITH_CAMERA)).toBe(false)
    expect(isBookScanAvailable(IOS_WITH_CAMERA, { bookScanIos: false })).toBe(false)
    expect(isBookScanAvailable(IOS_WITH_CAMERA, { bookScanIos: true })).toBe(true)
    expect(isBookScanAvailable(IOS_NO_CAMERA, { bookScanIos: true })).toBe(false)
  })

  it('returns false on desktop/web and null capability', () => {
    expect(isBookScanAvailable(DESKTOP_CAP)).toBe(false)
    expect(isBookScanAvailable(DESKTOP_CAP, { bookScanIos: true })).toBe(false)
    expect(isBookScanAvailable(null)).toBe(false)
    expect(isBookScanAvailable(undefined)).toBe(false)
  })
})
