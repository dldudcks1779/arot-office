import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'

const MOBILE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO_ROOT = resolve(MOBILE_ROOT, '..', '..')
const PLUGIN_ANDROID_ROOT = join(
  MOBILE_ROOT,
  'src-tauri',
  'plugins',
  'tauri-plugin-ieum-mobile',
  'android',
)
const PLUGIN_MAIN = join(PLUGIN_ANDROID_ROOT, 'src', 'main')
const PLUGIN_KT_DIR = join(PLUGIN_MAIN, 'java', 'com', 'ieumoffice', 'mobile', 'plugin')
const PLUGIN_RES = join(PLUGIN_MAIN, 'res')

const M_TOKENS_CSS = readFileSync(
  join(MOBILE_ROOT, 'src', 'renderer', 'styles', 'm-tokens.css'),
  'utf8',
)
const UI_TOKENS_CSS = readFileSync(join(REPO_ROOT, 'packages', 'ui', 'src', 'tokens.css'), 'utf8')

// Android values directory for each of the 22 UI languages in LANGS.
const ANDROID_DIR_FOR_LANG: Record<Lang, string> = {
  en: 'values',
  zh: 'values-zh',
  'zh-TW': 'values-zh-rTW',
  ja: 'values-ja',
  ko: 'values-ko',
  fr: 'values-fr',
  de: 'values-de',
  es: 'values-es',
  th: 'values-th',
  id: 'values-in',
  ru: 'values-ru',
  ar: 'values-ar',
  pt: 'values-pt',
  it: 'values-it',
  pl: 'values-pl',
  cs: 'values-cs',
  nl: 'values-nl',
  ms: 'values-ms',
  he: 'values-iw',
  hi: 'values-hi',
  vi: 'values-vi',
  tr: 'values-tr',
}

// 1-to-1 key pairing table between web canonical table (`i18n/scan/camera/<lang>.ts`)
// and Android resource strings (`res/<dir>/ieum_book_camera_strings.xml`).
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

function cssColorToAndroidHex(raw: string): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(raw)
  if (hex) return `#${hex[1].toUpperCase()}`
  const rgbAlpha = /^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*\/\s*(\d+)%\s*\)$/i.exec(raw)
  if (rgbAlpha) {
    const r = Number(rgbAlpha[1]).toString(16).padStart(2, '0')
    const g = Number(rgbAlpha[2]).toString(16).padStart(2, '0')
    const b = Number(rgbAlpha[3]).toString(16).padStart(2, '0')
    const a = Math.round((Number(rgbAlpha[4]) / 100) * 255)
      .toString(16)
      .padStart(2, '0')
    return `#${a}${r}${g}${b}`.toUpperCase()
  }
  throw new Error(`Unsupported CSS color format: ${raw}`)
}

function cssLengthToAndroidDimen(raw: string, unit: 'dp' | 'sp'): string {
  const px = /^(\d+(?:\.\d+)?)px$/.exec(raw)
  if (px) return `${Number(px[1])}${unit}`
  const rem = /^(\d+(?:\.\d+)?)rem$/.exec(raw)
  if (rem) return `${Math.round(Number(rem[1]) * 16)}${unit}`
  throw new Error(`Unsupported CSS length: ${raw}`)
}

function parseXmlValues(xml: string, tag: 'color' | 'dimen' | 'string'): Record<string, string> {
  const out: Record<string, string> = {}
  const re = new RegExp(`<${tag}\\s+name="([^"]+)"[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'g')
  for (const m of xml.matchAll(re)) {
    out[m[1]] = m[2]
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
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

describe('Android book camera manifest and Gradle configuration', () => {
  it('declares CAMERA permission under the V2 scan permissions marker and optional camera feature', () => {
    const manifest = readFileSync(join(PLUGIN_MAIN, 'AndroidManifest.xml'), 'utf8')
    const marker = '<!-- V2 scan permissions -->'
    const markerIdx = manifest.indexOf(marker)
    expect(markerIdx).toBeGreaterThan(-1)

    const permMatch = /<uses-permission\s+android:name="android\.permission\.CAMERA"\s*\/>/.exec(
      manifest,
    )
    expect(permMatch).not.toBeNull()
    expect(permMatch!.index).toBeGreaterThan(markerIdx)

    // Keep camera and autofocus optional so devices without a rear camera or autofocus can still install.
    expect(manifest).toMatch(
      /<uses-feature[\s\S]*?android:name="android\.hardware\.camera"[\s\S]*?android:required="false"[\s\S]*?\/>/,
    )
    expect(manifest).toMatch(
      /<uses-feature[\s\S]*?android:name="android\.hardware\.camera\.autofocus"[\s\S]*?android:required="false"[\s\S]*?\/>/,
    )
    expect(manifest.match(/<uses-feature\b/g)?.length).toBe(2)

    // BookCameraActivity is internal to the app (not exported).
    expect(manifest).toContain('com.ieumoffice.mobile.plugin.BookCameraActivity')
    expect(manifest).toMatch(
      /<activity[\s\S]*?BookCameraActivity[\s\S]*?android:exported="false"[\s\S]*?\/>/,
    )
  })

  it('adds CameraX Apache-2.0 artifacts in plugin build.gradle.kts', () => {
    const gradle = readFileSync(join(PLUGIN_ANDROID_ROOT, 'build.gradle.kts'), 'utf8')
    expect(gradle).toContain('androidx.camera:camera-core:')
    expect(gradle).toContain('androidx.camera:camera-camera2:')
    expect(gradle).toContain('androidx.camera:camera-lifecycle:')
    expect(gradle).toContain('androidx.camera:camera-view:')
  })
})

describe('Android book camera design token parity with mobile web tokens', () => {
  it('matches light colors, dark colors, typography, spacing, radius, and hit sizes 1-to-1', () => {
    const lightPath = join(PLUGIN_RES, 'values', 'ieum_book_camera_tokens.xml')
    const darkPath = join(PLUGIN_RES, 'values-night', 'ieum_book_camera_tokens.xml')
    expect(existsSync(lightPath), `missing ${lightPath}`).toBe(true)
    expect(existsSync(darkPath), `missing ${darkPath}`).toBe(true)

    const lightXml = readFileSync(lightPath, 'utf8')
    const darkXml = readFileSync(darkPath, 'utf8')
    const lightColors = parseXmlValues(lightXml, 'color')
    const darkColors = parseXmlValues(darkXml, 'color')
    const dimens = parseXmlValues(lightXml, 'dimen')

    const webLightVars: Record<string, string> = {
      ...parseCssVars(UI_TOKENS_CSS, /:root\s*\{([\s\S]*?)\n\}/),
      ...parseCssVars(M_TOKENS_CSS, /:root\s*\{([\s\S]*?)\n\}/),
    }
    const webDarkVars: Record<string, string> = {
      ...webLightVars,
      ...parseCssVars(UI_TOKENS_CSS, /\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/),
      ...parseCssVars(M_TOKENS_CSS, /:root\[data-theme='dark'\]\s*\{([\s\S]*?)\n\}/),
    }

    const colorPairs: readonly (readonly [string, string])[] = [
      ['ieum_token_surface', '--surface'],
      ['ieum_token_surface_subtle', '--surface-subtle'],
      ['ieum_token_text_primary', '--text-primary'],
      ['ieum_token_text_secondary', '--text-secondary'],
      ['ieum_token_border', '--border'],
      ['ieum_token_primary', '--m-primary'],
      ['ieum_token_on_primary', '--m-on-primary'],
      ['ieum_token_accent', '--m-accent'],
      ['ieum_token_selected_bg', '--m-selected-bg'],
      ['ieum_token_danger', '--danger'],
      ['ieum_token_scrim', '--m-scrim'],
    ]

    for (const [androidName, cssVar] of colorPairs) {
      const expectedLight = cssColorToAndroidHex(resolveCssVar(webLightVars, cssVar))
      const expectedDark = cssColorToAndroidHex(resolveCssVar(webDarkVars, cssVar))
      expect(lightColors[androidName]?.toUpperCase(), `light ${androidName}`).toBe(expectedLight)
      expect(darkColors[androidName]?.toUpperCase(), `dark ${androidName}`).toBe(expectedDark)
    }

    const spPairs: readonly (readonly [string, string])[] = [
      ['ieum_token_text_title_l', '--m-text-title-l'],
      ['ieum_token_text_title_m', '--m-text-title-m'],
      ['ieum_token_text_body', '--m-text-body'],
      ['ieum_token_text_body_s', '--m-text-body-s'],
      ['ieum_token_text_caption', '--m-text-caption'],
    ]
    for (const [androidName, cssVar] of spPairs) {
      expect(dimens[androidName], androidName).toBe(
        cssLengthToAndroidDimen(resolveCssVar(webLightVars, cssVar), 'sp'),
      )
    }

    const dpPairs: readonly (readonly [string, string])[] = [
      ['ieum_token_space_half', '--m-space-half'],
      ['ieum_token_space_1', '--m-space-1'],
      ['ieum_token_space_2', '--m-space-2'],
      ['ieum_token_space_3', '--m-space-3'],
      ['ieum_token_space_4', '--m-space-4'],
      ['ieum_token_space_5', '--m-space-5'],
      ['ieum_token_space_6', '--m-space-6'],
      ['ieum_token_space_8', '--m-space-8'],
      ['ieum_token_radius_control', '--m-radius-control'],
      ['ieum_token_radius_card', '--m-radius-card'],
      ['ieum_token_radius_sheet', '--m-radius-sheet'],
      ['ieum_token_radius_full', '--m-radius-full'],
      ['ieum_token_hit', '--m-hit'],
      ['ieum_token_appbar_h', '--m-appbar-h'],
      ['ieum_token_selected_ring_w', '--m-selected-ring-w'],
    ]
    for (const [androidName, cssVar] of dpPairs) {
      expect(dimens[androidName], androidName).toBe(
        cssLengthToAndroidDimen(resolveCssVar(webLightVars, cssVar), 'dp'),
      )
    }
  })
})

describe('Android book camera 22-language strings parity with web camera dictionary', () => {
  it('covers all UI languages with identical key counts and normalized strings', async () => {
    expect(Object.keys(ANDROID_DIR_FOR_LANG).sort()).toEqual([...LANGS].sort())
    const expectedTsKeys = CAMERA_KEY_PAIRS.map(([tsKey]) => tsKey).sort()
    const expectedAndroidKeys = CAMERA_KEY_PAIRS.map(([, androidKey]) => androidKey).sort()

    const enDict = await loadCameraTsDict('en')

    for (const lang of LANGS) {
      const tsDict = await loadCameraTsDict(lang)
      expect(Object.keys(tsDict).sort(), `TS camera/${lang} keys`).toEqual(expectedTsKeys)

      const xmlPath = join(PLUGIN_RES, ANDROID_DIR_FOR_LANG[lang], 'ieum_book_camera_strings.xml')
      expect(existsSync(xmlPath), `missing ${xmlPath}`).toBe(true)
      const androidStrings = parseXmlValues(readFileSync(xmlPath, 'utf8'), 'string')
      expect(Object.keys(androidStrings).sort(), `Android ${lang} keys`).toEqual(
        expectedAndroidKeys,
      )

      let identicalToEnglishCount = 0
      for (const [tsKey, androidKey] of CAMERA_KEY_PAIRS) {
        const tsVal = tsDict[tsKey]
        const androidVal = androidStrings[androidKey]
        expect(tsVal.trim().length, `${lang}.${tsKey}`).toBeGreaterThan(0)
        expect(androidVal, `${lang} ${tsKey} <-> ${androidKey}`).toBe(normalizePlaceholders(tsVal))
        if (lang !== 'en' && tsVal === enDict[tsKey]) {
          identicalToEnglishCount += 1
        }
      }
      // Guard against accidental English copy-paste across non-English locales.
      if (lang !== 'en') {
        expect(identicalToEnglishCount, `${lang} copied English`).toBeLessThan(6)
      }
    }
  })
})

describe('Android book camera Kotlin implementation contract', () => {
  it('wires IeumScanPlugin.launchBookCamera to BookCameraActivity and preserves permission fallback', () => {
    const pluginKt = readFileSync(join(PLUGIN_KT_DIR, 'IeumScanPlugin.kt'), 'utf8')
    expect(pluginKt).toContain('BookCameraActivity')
    expect(pluginKt).toContain('RESULT_IMPORT_PHOTOS')
    expect(pluginKt).toContain('PERMISSION_DENIED')
    expect(pluginKt).not.toContain('Android book camera UI is not implemented yet')
  })

  it('implements preferences (flash non-persistent), atomic capture + sidecar meta, storage check, and activity triggers', () => {
    const prefsPath = join(PLUGIN_KT_DIR, 'BookCameraPrefs.kt')
    const logicPath = join(PLUGIN_KT_DIR, 'BookCameraLogic.kt')
    const overlayPath = join(PLUGIN_KT_DIR, 'BookCameraOverlayView.kt')
    const activityPath = join(PLUGIN_KT_DIR, 'BookCameraActivity.kt')

    for (const path of [prefsPath, logicPath, overlayPath, activityPath]) {
      expect(existsSync(path), `missing ${path}`).toBe(true)
    }

    const prefsKt = readFileSync(prefsPath, 'utf8')
    expect(prefsKt).toContain('ieum_book_camera_prefs')
    expect(prefsKt).toContain('flash = false')

    const logicKt = readFileSync(logicPath, 'utf8')
    expect(logicKt).toContain('.meta.json')
    expect(logicKt).toContain('"book-camera"')
    expect(logicKt).toContain('possibleDuplicate')
    expect(logicKt).toContain('StatFs')
    expect(logicKt).toContain('object BookCameraTuning')
    expect(logicKt).toContain('MAX_CAPTURE_PIXELS')
    expect(logicKt).toContain('CAPTURE_ANALYSIS_MAX_LONG_SIDE')
    expect(logicKt).toContain('fun countCompletedShots(')
    expect(logicKt).toContain('object CaptureImageDecoder')
    expect(logicKt).toContain('ScanEngineNative.evaluatePageTurn')
    expect(logicKt).toContain('ScanEngineNative.confirmPageTurnCapture')
    expect(logicKt).toContain('ScanEngineNative.pageTurnAfterCapture')

    const overlayKt = readFileSync(overlayPath, 'utf8')
    expect(overlayKt).toContain('rotationDeltaDegrees')

    const activityKt = readFileSync(activityPath, 'utf8')
    expect(activityKt).toContain('Manifest.permission.CAMERA')
    expect(activityKt).toContain('ACTION_APPLICATION_DETAILS_SETTINGS')
    expect(activityKt).toContain('KEYCODE_VOLUME_UP')
    expect(activityKt).toContain('KEYCODE_VOLUME_DOWN')
    expect(activityKt).toContain('ScanEngineNative.detectLivePreviewRgb')
    expect(activityKt).toContain('ScanEngineNative.classifyPageLayoutRgb')
    expect(activityKt).toContain('ScanEngineNative.pageFingerprintRgb')
    expect(activityKt).toContain('ScanEngineNative.comparePageFingerprints')
    expect(activityKt).toContain('confirmAfterDuplicateCheck')
    expect(activityKt).toContain('onCaptureCommitted')
    expect(activityKt).not.toContain('ScanEngineNative.classifyPageLayoutEncoded')
    expect(activityKt).not.toContain('ScanEngineNative.pageFingerprintEncoded')
    expect(activityKt).toContain('CAPTURE_MODE_MAXIMIZE_QUALITY')
    expect(activityKt).not.toContain('HIGHEST_AVAILABLE_STRATEGY')
    expect(activityKt).toContain('OrientationEventListener')
    expect(activityKt).toContain('DisplayManager.DisplayListener')
    expect(activityKt).toContain('imageCapture?.targetRotation')
    expect(activityKt).toContain('imageAnalysis?.targetRotation')
    expect(activityKt).toContain('countCompletedShots()')
    expect(activityKt).toContain('pendingFinishExplicitCancel')
    expect(activityKt).toContain('syncTorchOnResume')
    // Duplicate badge is decided by the capture trigger, not the mode setting.
    expect(activityKt).toContain('trigger == CaptureTrigger.AUTO_PAGE_TURN')
    expect(activityKt).toContain('trigger == CaptureTrigger.AUTO_INTERVAL')
    expect(activityKt).not.toContain(
      'currentSettings.captureMode == BookCameraSettingsState.MODE_PAGE_TURN ||',
    )
  })

  it('uses UI button labels [Document]/[Book] in camera docs and removes internal task IDs', async () => {
    const planDoc = readFileSync(join(REPO_ROOT, 'docs', 'plans', 'scan-upgrade.md'), 'utf8')
    expect(planDoc).toContain('iOS 17.2')

    const findingsDoc = readFileSync(join(REPO_ROOT, 'docs', 'tracking', 'findings.md'), 'utf8')
    expect(findingsDoc).not.toContain('(T16)')

    for (const rel of ['README.md', 'README.en.md', 'PRIVACY.md']) {
      const text = readFileSync(join(REPO_ROOT, rel), 'utf8')
      expect(text, rel).not.toContain('낱장 모드')
      expect(text, rel).not.toMatch(/single-page mode/i)
    }

    const koLayer = readFileSync(
      join(MOBILE_ROOT, 'src', 'renderer', 'i18n', 'home', 'layer', 'ko.ts'),
      'utf8',
    )
    expect(koLayer).toContain('[문서]')
    expect(koLayer).toContain('[책]')
    expect(koLayer).not.toContain('낱장 모드')

    const enLayer = readFileSync(
      join(MOBILE_ROOT, 'src', 'renderer', 'i18n', 'home', 'layer', 'en.ts'),
      'utf8',
    )
    expect(enLayer).toContain('[Document]')
    expect(enLayer).toContain('[Book]')
    expect(enLayer).not.toMatch(/single-page mode/i)
  })
})
