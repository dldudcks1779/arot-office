import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { applyAndroidConfig, applyIosConfig } from '../scripts/apply-native-config.mjs'

const MOBILE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const NATIVE_CONFIG = join(MOBILE_ROOT, 'native-config')
const PLUGIN_ROOT = join(MOBILE_ROOT, 'src-tauri', 'plugins', 'tauri-plugin-ieum-mobile')

const ANDROID_SHORTCUT_MARKER = '<!-- V2 scan shortcuts -->'
const IOS_QUICK_ACTION_MARKER = '<!-- V2 scan quick actions -->'

// Android resource directory for each of the 22 supported UI languages.
const ANDROID_VALUE_DIRS: readonly string[] = [
  'values', // en (default fallback)
  'values-zh-rCN',
  'values-zh-rTW',
  'values-ja',
  'values-ko',
  'values-fr',
  'values-de',
  'values-es',
  'values-th',
  'values-in',
  'values-ru',
  'values-ar',
  'values-pt',
  'values-it',
  'values-pl',
  'values-cs',
  'values-nl',
  'values-ms',
  'values-iw',
  'values-hi',
  'values-vi',
  'values-tr',
]

// iOS .lproj directory for each of the 22 CFBundleLocalizations entries.
const IOS_LPROJ_LOCALES: readonly string[] = [
  'zh-Hans',
  'en',
  'ja',
  'ko',
  'fr',
  'de',
  'es',
  'th',
  'id',
  'ru',
  'ar',
  'pt',
  'it',
  'pl',
  'cs',
  'nl',
  'ms',
  'he',
  'hi',
  'zh-Hant',
  'vi',
  'tr',
]

function count(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1
}

const PBXPROJ_TEMPLATE = `// !$*UTF8*$!
{
\tobjects = {
/* Begin PBXBuildFile section */
\t\t111111111111111111111111 /* Assets.xcassets in Resources */ = {isa = PBXBuildFile; fileRef = 222222222222222222222222 /* Assets.xcassets */; };
/* End PBXBuildFile section */
/* Begin PBXFileReference section */
\t\t222222222222222222222222 /* Assets.xcassets */ = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };
\t\t333333333333333333333333 /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };
/* End PBXFileReference section */
/* Begin PBXGroup section */
\t\t000000000000000000000000 /* Root */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t444444444444444444444444 /* ieumoffice-mobile_iOS */,
\t\t\t);
\t\t\tsourceTree = "<group>";
\t\t};
\t\t444444444444444444444444 /* ieumoffice-mobile_iOS */ = {
\t\t\tisa = PBXGroup;
\t\t\tchildren = (
\t\t\t\t333333333333333333333333 /* Info.plist */,
\t\t\t);
\t\t\tpath = "ieumoffice-mobile_iOS";
\t\t\tsourceTree = "<group>";
\t\t};
/* End PBXGroup section */
/* Begin PBXProject section */
\t\t666666666666666666666666 /* Project object */ = {
\t\t\tisa = PBXProject;
\t\t\tdevelopmentRegion = en;
\t\t\tknownRegions = (
\t\t\t\ten,
\t\t\t\tBase,
\t\t\t);
\t\t\tmainGroup = 000000000000000000000000 /* Root */;
\t\t};
/* End PBXProject section */
/* Begin PBXResourcesBuildPhase section */
\t\t555555555555555555555555 /* Resources */ = {
\t\t\tisa = PBXResourcesBuildPhase;
\t\t\tbuildActionMask = 2147483647;
\t\t\tfiles = (
\t\t\t\t111111111111111111111111 /* Assets.xcassets in Resources */,
\t\t\t);
\t\t\trunOnlyForDeploymentPostprocessing = 0;
\t\t};
/* End PBXResourcesBuildPhase section */
/* Begin XCBuildConfiguration section */
/* End XCBuildConfiguration section */
\t};
}
`

const tmpDirs: string[] = []
let savedV2Test: string | undefined

afterEach(() => {
  if (savedV2Test === undefined) delete process.env.IEUM_ANDROID_V2_TEST
  else process.env.IEUM_ANDROID_V2_TEST = savedV2Test
  savedV2Test = undefined
  for (const dir of tmpDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('app icon scan shortcuts native config', () => {
  it('declares Android static shortcut fragment, xml resource, drawable icon, and 22-language labels', () => {
    expect(ANDROID_VALUE_DIRS).toHaveLength(LANGS.length)

    const fragment = readFileSync(join(NATIVE_CONFIG, 'android', 'shortcuts-fragment.xml'), 'utf8')
    expect(count(fragment, ANDROID_SHORTCUT_MARKER)).toBe(1)
    expect(fragment).toContain('android:name="android.app.shortcuts"')
    expect(fragment).toContain('android:resource="@xml/ieum_shortcuts"')

    const shortcutsXml = readFileSync(
      join(NATIVE_CONFIG, 'android', 'res', 'xml', 'ieum_shortcuts.xml'),
      'utf8',
    )
    expect(shortcutsXml).toContain('android:shortcutId="ieum_scan"')
    expect(shortcutsXml).toContain('android:action="com.ieumoffice.mobile.action.SCAN"')
    expect(shortcutsXml).toContain(
      'android:targetClass="com.ieumoffice.mobile.plugin.ScanShortcutActivity"',
    )
    expect(shortcutsXml).toContain('android:shortcutShortLabel="@string/ieum_shortcut_scan_short"')
    expect(shortcutsXml).toContain('android:shortcutLongLabel="@string/ieum_shortcut_scan_long"')
    expect(shortcutsXml).toContain('android:icon="@drawable/ic_shortcut_scan"')

    expect(
      existsSync(join(NATIVE_CONFIG, 'android', 'res', 'drawable', 'ic_shortcut_scan.xml')),
    ).toBe(true)

    const seenShortByDir = new Map<string, string>()
    for (const dir of ANDROID_VALUE_DIRS) {
      const path = join(NATIVE_CONFIG, 'android', 'res', dir, 'ieum_shortcuts_strings.xml')
      expect(existsSync(path), `missing ${path}`).toBe(true)
      const xml = readFileSync(path, 'utf8')
      const shortMatch = /<string name="ieum_shortcut_scan_short">([^<]+)<\/string>/.exec(xml)
      const longMatch = /<string name="ieum_shortcut_scan_long">([^<]+)<\/string>/.exec(xml)
      expect(shortMatch?.[1]?.trim().length, `${dir} short label`).toBeGreaterThan(0)
      expect(longMatch?.[1]?.trim().length, `${dir} long label`).toBeGreaterThan(0)
      seenShortByDir.set(dir, shortMatch![1].trim())
    }
    expect(seenShortByDir.get('values')).toBe('Scan')
    expect(seenShortByDir.get('values-ko')).toBe('스캔')
  })

  it('declares iOS UIApplicationShortcutItems under the V2 scan quick actions marker and 22-language InfoPlist.strings', () => {
    expect(IOS_LPROJ_LOCALES).toHaveLength(LANGS.length)

    const plist = readFileSync(join(NATIVE_CONFIG, 'ios', 'Info-fragment.plist'), 'utf8')
    expect(count(plist, IOS_QUICK_ACTION_MARKER)).toBe(1)
    expect(plist.indexOf(IOS_QUICK_ACTION_MARKER)).toBeGreaterThan(
      plist.indexOf('<!-- V2 scan usage descriptions -->'),
    )
    expect(plist.indexOf(IOS_QUICK_ACTION_MARKER)).toBeLessThan(
      plist.indexOf('<!-- IEUM_MOBILE_IOS_PLIST_END -->'),
    )
    expect(plist).toContain('<key>UIApplicationShortcutItems</key>')
    expect(plist).toContain('<string>com.ieumoffice.mobile.shortcut.scan</string>')
    expect(plist).toContain('<string>IEUM_SHORTCUT_SCAN_TITLE</string>')

    for (const locale of IOS_LPROJ_LOCALES) {
      const path = join(NATIVE_CONFIG, 'ios', `${locale}.lproj`, 'InfoPlist.strings')
      expect(existsSync(path), `missing ${path}`).toBe(true)
      const text = readFileSync(path, 'utf8')
      const match = /"IEUM_SHORTCUT_SCAN_TITLE"\s*=\s*"([^"]+)";/.exec(text)
      expect(match?.[1]?.trim().length, `${locale} quick action title`).toBeGreaterThan(0)
    }
  })

  it('injects Android shortcuts and iOS quick actions + 22 localizations idempotently via apply-native-config', () => {
    savedV2Test = process.env.IEUM_ANDROID_V2_TEST
    delete process.env.IEUM_ANDROID_V2_TEST

    const tmp = mkdtempSync(join(tmpdir(), 'ieum-scan-shortcuts-'))
    tmpDirs.push(tmp)

    const androidMain = join(tmp, 'android', 'app', 'src', 'main')
    mkdirSync(androidMain, { recursive: true })
    writeFileSync(
      join(androidMain, 'AndroidManifest.xml'),
      '<manifest><application><activity android:name=".MainActivity"></activity></application></manifest>',
      'utf8',
    )

    const iosApp = join(tmp, 'apple', 'ieumoffice-mobile_iOS')
    const xcodeproj = join(tmp, 'apple', 'ieumoffice-mobile.xcodeproj')
    mkdirSync(iosApp, { recursive: true })
    mkdirSync(xcodeproj, { recursive: true })
    writeFileSync(
      join(iosApp, 'Info.plist'),
      '<?xml version="1.0"?><plist version="1.0"><dict>\n  <key>CFBundleName</key>\n  <string>IeumOffice</string>\n</dict>\n</plist>',
      'utf8',
    )
    const pbxPath = join(xcodeproj, 'project.pbxproj')
    writeFileSync(pbxPath, PBXPROJ_TEMPLATE, 'utf8')

    // Apply twice to verify idempotency
    expect(applyAndroidConfig(tmp).applied).toBe(true)
    const manifest1 = readFileSync(join(androidMain, 'AndroidManifest.xml'), 'utf8')
    expect(applyAndroidConfig(tmp).applied).toBe(true)
    const manifest2 = readFileSync(join(androidMain, 'AndroidManifest.xml'), 'utf8')
    expect(manifest2).toBe(manifest1)
    expect(count(manifest1, ANDROID_SHORTCUT_MARKER)).toBe(1)
    expect(count(manifest1, 'android:name="android.app.shortcuts"')).toBe(1)
    expect(existsSync(join(androidMain, 'res', 'xml', 'ieum_shortcuts.xml'))).toBe(true)

    expect(applyIosConfig(tmp).applied).toBe(true)
    const plist1 = readFileSync(join(iosApp, 'Info.plist'), 'utf8')
    const pbx1 = readFileSync(pbxPath, 'utf8')
    expect(applyIosConfig(tmp).applied).toBe(true)
    expect(readFileSync(join(iosApp, 'Info.plist'), 'utf8')).toBe(plist1)
    expect(readFileSync(pbxPath, 'utf8')).toBe(pbx1)

    expect(count(plist1, IOS_QUICK_ACTION_MARKER)).toBe(1)
    for (const locale of IOS_LPROJ_LOCALES) {
      expect(existsSync(join(iosApp, `${locale}.lproj`, 'InfoPlist.strings'))).toBe(true)
      expect(pbx1).toContain(`path = "ieumoffice-mobile_iOS/${locale}.lproj/InfoPlist.strings";`)
    }

    // Side-by-side v2 test app overrides targetPackage in its overlay shortcuts xml while
    // keeping targetClass on the unchanged com.ieumoffice.mobile.plugin trampoline class.
    process.env.IEUM_ANDROID_V2_TEST = '1'
    writeFileSync(join(tmp, 'android', 'app', 'build.gradle.kts'), 'android {\n}\n', 'utf8')
    expect(applyAndroidConfig(tmp).applied).toBe(true)
    const v2Shortcuts = readFileSync(
      join(tmp, 'android', 'app', 'src', 'ieum-v2test', 'res', 'xml', 'ieum_shortcuts.xml'),
      'utf8',
    )
    expect(v2Shortcuts).toContain('android:targetPackage="com.ieumoffice.mobile.v2test"')
    expect(v2Shortcuts).not.toContain('android:targetPackage="com.ieumoffice.mobile"')
    expect(v2Shortcuts).toContain(
      'android:targetClass="com.ieumoffice.mobile.plugin.ScanShortcutActivity"',
    )
  })

  it('wires scan shortcut delivery via transparent trampoline Activity in Android and quick actions in iOS', () => {
    const manifest = readFileSync(join(PLUGIN_ROOT, 'android/src/main/AndroidManifest.xml'), 'utf8')
    expect(manifest).toMatch(
      /<activity[\s\S]*?com\.ieumoffice\.mobile\.plugin\.ScanShortcutActivity[\s\S]*?android:exported="true"[\s\S]*?\/>/,
    )
    expect(manifest).toMatch(
      /<activity[\s\S]*?ScanShortcutActivity[\s\S]*?android:taskAffinity=""[\s\S]*?\/>/,
    )
    expect(manifest).toMatch(
      /<activity[\s\S]*?ScanShortcutActivity[\s\S]*?android:excludeFromRecents="true"[\s\S]*?\/>/,
    )
    expect(manifest).toMatch(
      /<activity[\s\S]*?ScanShortcutActivity[\s\S]*?android:noHistory="true"[\s\S]*?\/>/,
    )

    const trampolinePath = join(
      PLUGIN_ROOT,
      'android/src/main/java/com/ieumoffice/mobile/plugin/ScanShortcutActivity.kt',
    )
    expect(existsSync(trampolinePath), `missing ${trampolinePath}`).toBe(true)
    const trampolineKt = readFileSync(trampolinePath, 'utf8')
    const trampolineCode = trampolineKt.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '')
    expect(trampolineCode).toContain('com.ieumoffice.mobile.MainActivity')
    expect(trampolineCode).toContain('Intent.FLAG_ACTIVITY_NEW_TASK')
    expect(trampolineCode).not.toContain('FLAG_ACTIVITY_CLEAR_TASK')
    expect(trampolineCode).not.toContain('FLAG_ACTIVITY_CLEAR_TOP')

    const kt = readFileSync(
      join(PLUGIN_ROOT, 'android/src/main/java/com/ieumoffice/mobile/plugin/IeumFilePlugin.kt'),
      'utf8',
    )
    expect(kt).toContain('com.ieumoffice.mobile.action.SCAN')
    expect(kt).toContain('ieum:shortcut')
    expect(kt).toContain('__ieumPendingShortcut')

    const swift = readFileSync(join(PLUGIN_ROOT, 'ios/Sources/IeumFilePlugin.swift'), 'utf8')
    expect(swift).toContain('com.ieumoffice.mobile.shortcut.scan')
    expect(swift).toContain('ieum:shortcut')
    expect(swift).toContain('__ieumPendingShortcut')
    expect(swift).toContain('performActionFor')
    expect(swift).toContain('connectionOptions.shortcutItem')
  })
})
