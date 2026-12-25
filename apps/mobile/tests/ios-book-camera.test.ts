import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'
import { bookScanIos } from '../config/tracks/scan'

const MOBILE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = resolve(MOBILE_ROOT, '..', '..')
const NATIVE_IOS_DIR = join(MOBILE_ROOT, 'native-config', 'ios')
const PLUGIN_IOS_DIR = join(MOBILE_ROOT, 'src-tauri', 'plugins', 'tauri-plugin-ieum-mobile', 'ios')
const PLUGIN_SWIFT_DIR = join(PLUGIN_IOS_DIR, 'Sources')

const M_TOKENS_CSS = readFileSync(
  join(MOBILE_ROOT, 'src', 'renderer', 'styles', 'm-tokens.css'),
  'utf8',
)
const UI_TOKENS_CSS = readFileSync(join(REPO_ROOT, 'packages', 'ui', 'src', 'tokens.css'), 'utf8')

// iOS .lproj directory for each of the 22 UI languages in LANGS.
const IOS_LPROJ_FOR_LANG: Record<Lang, string> = {
  en: 'en.lproj',
  zh: 'zh-Hans.lproj',
  'zh-TW': 'zh-Hant.lproj',
  ja: 'ja.lproj',
  ko: 'ko.lproj',
  fr: 'fr.lproj',
  de: 'de.lproj',
  es: 'es.lproj',
  th: 'th.lproj',
  id: 'id.lproj',
  ru: 'ru.lproj',
  ar: 'ar.lproj',
  pt: 'pt.lproj',
  it: 'it.lproj',
  pl: 'pl.lproj',
  cs: 'cs.lproj',
  nl: 'nl.lproj',
  ms: 'ms.lproj',
  he: 'he.lproj',
  hi: 'hi.lproj',
  vi: 'vi.lproj',
  tr: 'tr.lproj',
}

// 1-to-1 key pairing table between web canonical table (`i18n/scan/camera/<lang>.ts`)
// and iOS localized strings (`native-config/ios/<locale>.lproj/InfoPlist.strings`).
const CAMERA_KEY_PAIRS: readonly (readonly [string, string])[] = [
  ['scanCameraTitle', 'ieum_book_camera_title'],
  ['scanCameraClose', 'ieum_book_camera_close'],
  ['scanCameraDone', 'ieum_book_camera_done'],
  ['scanCameraCapturedCount', 'ieum_book_camera_captured_count'],
  ['scanCameraShutter', 'ieum_book_camera_shutter'],
  ['scanCameraGuidePlaceBook', 'ieum_book_camera_guide_place_book'],
  ['scanCameraGuideMoveFarther', 'ieum_book_camera_guide_move_farther'],
  ['scanCameraGuideMoveCloser', 'ieum_book_camera_guide_move_closer'],
  ['scanCameraGuideHoldSteady', 'ieum_book_camera_guide_hold_steady'],
  ['scanCameraGuideReady', 'ieum_book_camera_guide_ready'],
  ['scanCameraGuideTurnPage', 'ieum_book_camera_guide_turn_page'],
  ['scanCameraLayoutLabel', 'ieum_book_camera_layout_label'],
  ['scanCameraLayoutSingle', 'ieum_book_camera_layout_single'],
  ['scanCameraLayoutSpread', 'ieum_book_camera_layout_spread'],
  ['scanCameraLayoutAuto', 'ieum_book_camera_layout_auto'],
  ['scanCameraModeLabel', 'ieum_book_camera_mode_label'],
  ['scanCameraModePageTurn', 'ieum_book_camera_mode_page_turn'],
  ['scanCameraModeInterval', 'ieum_book_camera_mode_interval'],
  ['scanCameraModeManual', 'ieum_book_camera_mode_manual'],
  ['scanCameraIntervalLabel', 'ieum_book_camera_interval_label'],
  ['scanCameraIntervalSeconds', 'ieum_book_camera_interval_seconds'],
  ['scanCameraIntervalStart', 'ieum_book_camera_interval_start'],
  ['scanCameraIntervalPause', 'ieum_book_camera_interval_pause'],
  ['scanCameraIntervalResume', 'ieum_book_camera_interval_resume'],
  ['scanCameraIntervalCountdown', 'ieum_book_camera_interval_countdown'],
  ['scanCameraFingerLabel', 'ieum_book_camera_finger_label'],
  ['scanCameraOn', 'ieum_book_camera_on'],
  ['scanCameraOff', 'ieum_book_camera_off'],
  ['scanCameraOrderLabel', 'ieum_book_camera_order_label'],
  ['scanCameraOrderLeftFirst', 'ieum_book_camera_order_left_first'],
  ['scanCameraOrderRightFirst', 'ieum_book_camera_order_right_first'],
  ['scanCameraFlashLabel', 'ieum_book_camera_flash_label'],
  ['scanCameraSettings', 'ieum_book_camera_settings'],
  ['scanCameraPermissionTitle', 'ieum_book_camera_permission_title'],
  ['scanCameraPermissionBody', 'ieum_book_camera_permission_body'],
  ['scanCameraOpenSettings', 'ieum_book_camera_open_settings'],
  ['scanCameraImportPhotos', 'ieum_book_camera_import_photos'],
  ['scanCameraLowStorageTitle', 'ieum_book_camera_low_storage_title'],
  ['scanCameraLowStorageBody', 'ieum_book_camera_low_storage_body'],
  ['scanCameraInitError', 'ieum_book_camera_init_error'],
] as const

function parseCssVars(css: string, selector: RegExp): Record<string, string> {
  const match = selector.exec(css)
  if (!match) return {}
  const body = match[1]
  const vars: Record<string, string> = {}
  for (const m of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    vars[m[1]] = m[2].trim()
  }
  return vars
}

function resolveCssVar(vars: Record<string, string>, name: string, depth = 0): string {
  if (depth > 8) throw new Error(`Cyclic CSS token: ${name}`)
  const raw = vars[name]
  if (!raw) throw new Error(`Missing CSS token: ${name}`)
  const ref = /^var\((--[a-z0-9-]+)\)$/i.exec(raw)
  return ref ? resolveCssVar(vars, ref[1], depth + 1) : raw
}

function cssColorToRgbAlpha(raw: string): { hex: string; alpha: number } {
  const hex = /^#([0-9a-f]{6})$/i.exec(raw)
  if (hex) return { hex: hex[1].toUpperCase(), alpha: 1 }
  const rgbAlpha = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*(\d+)%\s*\)$/i.exec(raw)
  if (rgbAlpha) {
    const r = Number(rgbAlpha[1]).toString(16).padStart(2, '0')
    const g = Number(rgbAlpha[2]).toString(16).padStart(2, '0')
    const b = Number(rgbAlpha[3]).toString(16).padStart(2, '0')
    return { hex: `${r}${g}${b}`.toUpperCase(), alpha: Number(rgbAlpha[4]) / 100 }
  }
  throw new Error(`Unsupported CSS color format: ${raw}`)
}

function cssLengthToPoints(raw: string): number {
  const px = /^(\d+(?:\.\d+)?)px$/.exec(raw)
  if (px) return Number(px[1])
  const rem = /^(\d+(?:\.\d+)?)rem$/.exec(raw)
  if (rem) return Math.round(Number(rem[1]) * 16)
  throw new Error(`Unsupported CSS length: ${raw}`)
}

function parseStringsFile(content: string): Record<string, string> {
  const out: Record<string, string> = {}
  const re = /^\s*"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)";\s*$/gm
  for (const m of content.matchAll(re)) {
    const key = m[1].replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    const val = m[2].replace(/\\n/g, '\n').replace(/\\"/g, '"').replace(/\\\\/g, '\\')
    out[key] = val
  }
  return out
}

function normalizePlaceholders(text: string): string {
  return text.replace(/\{(n|seconds)\}/g, '%1$d')
}

async function loadCameraTsDict(lang: Lang): Promise<Record<string, string>> {
  const mod = (await import(`../src/renderer/i18n/scan/camera/${lang}.ts`)) as Record<
    string,
    Record<string, string>
  >
  const exportName = lang === 'zh-TW' ? 'zhTW' : lang
  return mod[exportName]
}

describe('iOS book camera release gate and native config', () => {
  it('keeps bookScanIos disabled by default until TestFlight verification (spec section 10)', () => {
    expect(bookScanIos).toBe(false)
  })

  it('declares camera usage description, 22 localizations, and privacy manifest required reasons', () => {
    const plist = readFileSync(join(NATIVE_IOS_DIR, 'Info-fragment.plist'), 'utf8')
    expect(plist).toContain('<key>NSCameraUsageDescription</key>')
    for (const lang of LANGS) {
      const locale = IOS_LPROJ_FOR_LANG[lang].replace(/\.lproj$/, '')
      expect(plist, `CFBundleLocalizations includes ${locale}`).toContain(
        `<string>${locale}</string>`,
      )
    }

    const privacy = readFileSync(join(NATIVE_IOS_DIR, 'PrivacyInfo.xcprivacy'), 'utf8')
    expect(privacy).toContain('<string>NSPrivacyAccessedAPICategoryUserDefaults</string>')
    expect(privacy).toContain('<string>CA92.1</string>')
    expect(privacy).toContain('<string>NSPrivacyAccessedAPICategoryDiskSpace</string>')
    expect(privacy).toContain('<string>E174.1</string>')
    expect(privacy).not.toContain('<string>85F4.1</string>')
  })
})

describe('iOS book camera design token parity with mobile web tokens', () => {
  it('matches light colors, dark colors, typography, spacing, radius, and hit sizes 1-to-1', () => {
    const tokensPath = join(PLUGIN_SWIFT_DIR, 'BookCameraTokens.swift')
    expect(existsSync(tokensPath), `missing ${tokensPath}`).toBe(true)
    const swift = readFileSync(tokensPath, 'utf8')

    const webLightVars: Record<string, string> = {
      ...parseCssVars(UI_TOKENS_CSS, /:root\s*\{([\s\S]*?)\n\}/),
      ...parseCssVars(M_TOKENS_CSS, /:root\s*\{([\s\S]*?)\n\}/),
    }
    const webDarkVars: Record<string, string> = {
      ...webLightVars,
      ...parseCssVars(UI_TOKENS_CSS, /\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/),
      ...parseCssVars(M_TOKENS_CSS, /:root\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/),
    }

    const hexColors: Record<string, string> = {}
    for (const m of swift.matchAll(/static let (\w+):\s*UInt32\s*=\s*0x([0-9A-Fa-f]{6})\b/g)) {
      hexColors[m[1]] = m[2].toUpperCase()
    }
    const floatValues: Record<string, number> = {}
    for (const m of swift.matchAll(/static let (\w+):\s*CGFloat\s*=\s*(\d+(?:\.\d+)?)\b/g)) {
      floatValues[m[1]] = Number(m[2])
    }

    const colorPairs: readonly (readonly [string, string, string])[] = [
      ['surfaceLightHex', 'surfaceDarkHex', '--surface'],
      ['surfaceSubtleLightHex', 'surfaceSubtleDarkHex', '--surface-subtle'],
      ['textPrimaryLightHex', 'textPrimaryDarkHex', '--text-primary'],
      ['textSecondaryLightHex', 'textSecondaryDarkHex', '--text-secondary'],
      ['borderLightHex', 'borderDarkHex', '--border'],
      ['primaryLightHex', 'primaryDarkHex', '--m-primary'],
      ['onPrimaryLightHex', 'onPrimaryDarkHex', '--m-on-primary'],
      ['accentLightHex', 'accentDarkHex', '--m-accent'],
      ['selectedBgLightHex', 'selectedBgDarkHex', '--m-selected-bg'],
      ['dangerLightHex', 'dangerDarkHex', '--danger'],
    ]

    for (const [lightKey, darkKey, cssVar] of colorPairs) {
      const expectedLight = cssColorToRgbAlpha(resolveCssVar(webLightVars, cssVar))
      const expectedDark = cssColorToRgbAlpha(resolveCssVar(webDarkVars, cssVar))
      expect(hexColors[lightKey], lightKey).toBe(expectedLight.hex)
      expect(hexColors[darkKey], darkKey).toBe(expectedDark.hex)
    }

    const scrimLight = cssColorToRgbAlpha(resolveCssVar(webLightVars, '--m-scrim'))
    const scrimDark = cssColorToRgbAlpha(resolveCssVar(webDarkVars, '--m-scrim'))
    expect(hexColors.scrimHex).toBe(scrimLight.hex)
    expect(floatValues.scrimLightAlpha).toBeCloseTo(scrimLight.alpha, 3)
    expect(floatValues.scrimDarkAlpha).toBeCloseTo(scrimDark.alpha, 3)

    const dimenPairs: readonly (readonly [string, string])[] = [
      ['textTitleL', '--m-text-title-l'],
      ['textTitleM', '--m-text-title-m'],
      ['textBody', '--m-text-body'],
      ['textBodyS', '--m-text-body-s'],
      ['textCaption', '--m-text-caption'],
      ['spaceHalf', '--m-space-half'],
      ['space1', '--m-space-1'],
      ['space2', '--m-space-2'],
      ['space3', '--m-space-3'],
      ['space4', '--m-space-4'],
      ['space5', '--m-space-5'],
      ['space6', '--m-space-6'],
      ['space8', '--m-space-8'],
      ['radiusControl', '--m-radius-control'],
      ['radiusCard', '--m-radius-card'],
      ['radiusSheet', '--m-radius-sheet'],
      ['radiusFull', '--m-radius-full'],
      ['hit', '--m-hit'],
      ['appbarHeight', '--m-appbar-h'],
      ['selectedRingWidth', '--m-selected-ring-w'],
    ]
    for (const [swiftKey, cssVar] of dimenPairs) {
      expect(floatValues[swiftKey], swiftKey).toBe(
        cssLengthToPoints(resolveCssVar(webLightVars, cssVar)),
      )
    }
  })
})

describe('iOS book camera 22-language strings parity with web camera dictionary', () => {
  it('covers all UI languages with identical key counts and normalized strings', async () => {
    expect(Object.keys(IOS_LPROJ_FOR_LANG).sort()).toEqual([...LANGS].sort())
    const expectedTsKeys = CAMERA_KEY_PAIRS.map(([tsKey]) => tsKey).sort()
    const expectedIosKeys = CAMERA_KEY_PAIRS.map(([, iosKey]) => iosKey).sort()

    const enDict = await loadCameraTsDict('en')

    for (const lang of LANGS) {
      const tsDict = await loadCameraTsDict(lang)
      expect(Object.keys(tsDict).sort(), `TS camera/${lang} keys`).toEqual(expectedTsKeys)

      const stringsPath = join(NATIVE_IOS_DIR, IOS_LPROJ_FOR_LANG[lang], 'InfoPlist.strings')
      expect(existsSync(stringsPath), `missing ${stringsPath}`).toBe(true)
      const rawStrings = readFileSync(stringsPath, 'utf8')
      expect(rawStrings, `iOS ${lang} InfoPlist.strings has no internal task IDs`).not.toMatch(
        /\(T\d+\)/,
      )
      const allStrings = parseStringsFile(rawStrings)
      const cameraKeys = Object.keys(allStrings)
        .filter((k) => k.startsWith('ieum_book_camera_'))
        .sort()
      expect(cameraKeys, `iOS ${lang} camera keys`).toEqual(expectedIosKeys)

      let identicalToEnglishCount = 0
      for (const [tsKey, iosKey] of CAMERA_KEY_PAIRS) {
        const tsVal = tsDict[tsKey]
        const iosVal = allStrings[iosKey]
        expect(tsVal.trim().length, `${lang}.${tsKey}`).toBeGreaterThan(0)
        expect(iosVal, `${lang} ${tsKey} <-> ${iosKey}`).toBe(normalizePlaceholders(tsVal))
        if (lang !== 'en' && tsVal === enDict[tsKey]) {
          identicalToEnglishCount += 1
        }
      }
      if (lang !== 'en') {
        expect(identicalToEnglishCount, `${lang} copied English`).toBeLessThan(6)
      }
    }

    const stringsSwiftPath = join(PLUGIN_SWIFT_DIR, 'BookCameraStrings.swift')
    expect(existsSync(stringsSwiftPath), `missing ${stringsSwiftPath}`).toBe(true)
    const stringsSwift = readFileSync(stringsSwiftPath, 'utf8')
    for (const [, iosKey] of CAMERA_KEY_PAIRS) {
      expect(stringsSwift, `BookCameraStrings references ${iosKey}`).toContain(`"${iosKey}"`)
    }
  })
})

describe('iOS book camera Swift implementation contract', () => {
  it('wires IeumScanPlugin.launchBookCamera to BookCameraViewController with presentation guard', () => {
    const pluginSwift = readFileSync(join(PLUGIN_SWIFT_DIR, 'IeumScanPlugin.swift'), 'utf8')
    expect(pluginSwift).toContain('BookCameraViewController')
    expect(pluginSwift).toContain('PERMISSION_DENIED: import_photos')
    expect(pluginSwift).toContain('"capturedCount"')
    expect(pluginSwift).toContain('"cancelled"')
    expect(pluginSwift).not.toContain('iOS book camera UI is not implemented yet')
  })

  it('implements preferences (flash non-persistent), atomic capture + sidecar meta, storage guard, and AVFoundation controller', () => {
    const files = [
      'BookCameraTokens.swift',
      'BookCameraStrings.swift',
      'BookCameraPrefs.swift',
      'BookCameraLogic.swift',
      'BookCameraOverlayView.swift',
      'BookCameraViewController.swift',
    ]
    for (const file of files) {
      const p = join(PLUGIN_SWIFT_DIR, file)
      expect(existsSync(p), `missing ${p}`).toBe(true)
    }

    const prefsSwift = readFileSync(join(PLUGIN_SWIFT_DIR, 'BookCameraPrefs.swift'), 'utf8')
    expect(prefsSwift).toContain('UserDefaults.standard')
    expect(prefsSwift).toContain('flash: false')
    expect(prefsSwift).toContain('ieum_book_camera_layout')
    expect(prefsSwift).toContain('ieum_book_camera_capture_mode')
    expect(prefsSwift).toContain('ieum_book_camera_interval_sec')
    expect(prefsSwift).toContain('ieum_book_camera_finger_removal')
    expect(prefsSwift).toContain('ieum_book_camera_spread_order')

    const logicSwift = readFileSync(join(PLUGIN_SWIFT_DIR, 'BookCameraLogic.swift'), 'utf8')
    expect(logicSwift).toContain('.meta.json')
    expect(logicSwift).toContain('"book-camera"')
    expect(logicSwift).toContain('"possibleDuplicate"')
    expect(logicSwift).toContain('"formatVersion"')
    expect(logicSwift).toContain('volumeAvailableCapacityForImportantUsageKey')
    expect(logicSwift).toContain('CVPixelBufferLockBaseAddress')
    expect(logicSwift).toContain('BookCameraPageTurnTrigger')
    expect(logicSwift).toContain('enum BookCameraTuning')
    expect(logicSwift).toContain('maxCapturePixels')
    expect(logicSwift).toContain('captureAnalysisMaxLongSide')
    expect(logicSwift).toContain('func countCompletedShots()')
    expect(logicSwift).toContain('CGImageSourceCreateThumbnailAtIndex')
    expect(logicSwift).toContain('ScanEngineBridge.evaluatePageTurn')
    expect(logicSwift).toContain('ScanEngineBridge.confirmPageTurnCapture')
    expect(logicSwift).toContain('ScanEngineBridge.pageTurnAfterCapture')

    const overlaySwift = readFileSync(join(PLUGIN_SWIFT_DIR, 'BookCameraOverlayView.swift'), 'utf8')
    expect(overlaySwift).toContain('BookCameraTokens')
    expect(overlaySwift).toContain('isReduceMotionEnabled')
    expect(overlaySwift).toContain('lineDashPattern')
    expect(overlaySwift).toContain('rotationDeltaDegrees')

    const vcSwift = readFileSync(join(PLUGIN_SWIFT_DIR, 'BookCameraViewController.swift'), 'utf8')
    expect(vcSwift).toContain('AVCaptureSession')
    expect(vcSwift).toContain('AVCapturePhotoOutput')
    expect(vcSwift).toContain('AVCaptureVideoDataOutput')
    expect(vcSwift).toContain('AVCaptureVideoPreviewLayer')
    expect(vcSwift).toContain('AVCaptureDevice.authorizationStatus(for: .video)')
    expect(vcSwift).toContain('UIApplication.openSettingsURLString')
    expect(vcSwift).toContain('UIImpactFeedbackGenerator')
    expect(vcSwift).toContain('AVCaptureEventInteraction')
    expect(vcSwift).toContain('AVCaptureDevice.RotationCoordinator')
    expect(vcSwift).toContain('UIDevice.orientationDidChangeNotification')
    expect(vcSwift).toContain('ScanEngineBridge.detectLivePreviewRgb')
    expect(vcSwift).toContain('ScanEngineBridge.classifyPageLayoutRgb')
    expect(vcSwift).toContain('ScanEngineBridge.pageFingerprintRgb')
    expect(vcSwift).toContain('ScanEngineBridge.comparePageFingerprints')
    expect(vcSwift).toContain('confirmAfterDuplicateCheck')
    expect(vcSwift).toContain('onCaptureCommitted')
    expect(vcSwift).not.toContain('ScanEngineBridge.classifyPageLayoutEncoded')
    expect(vcSwift).not.toContain('ScanEngineBridge.pageFingerprintEncoded')
    expect(vcSwift).toContain('pendingCompletionOutcome')
    expect(vcSwift).toContain('countCompletedShots()')
    expect(vcSwift).toContain('syncTorchOnResume')
    // Duplicate badge is decided by the capture trigger, not the mode setting.
    expect(vcSwift).toContain('context.trigger == .autoPageTurn')
    expect(vcSwift).toContain('context.trigger == .autoInterval')
    expect(vcSwift).not.toContain(
      'context.settings.captureMode == BookCameraSettingsState.modePageTurn',
    )
  })
})
