import { describe, expect, it } from 'vitest'
import { applyAndroidConfig, applyIosConfig } from '../scripts/apply-native-config.mjs'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const NATIVE_CONFIG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'native-config')

const SAMPLE_PBXPROJ = `// !$*UTF8*$!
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
/* Begin XCBuildConfiguration section */
/* End XCBuildConfiguration section */
\t};
}
`

describe('store readiness native config', () => {
  describe('iOS PrivacyInfo.xcprivacy', () => {
    it('declares AI answer reports, Solar Free, no tracking, and FileTimestamp required reasons', () => {
      const xml = readFileSync(join(NATIVE_CONFIG, 'ios', 'PrivacyInfo.xcprivacy'), 'utf8')
      expect(xml).toMatch(/<key>NSPrivacyTracking<\/key>\s*<false\/>/)
      expect(xml).toMatch(/<key>NSPrivacyTrackingDomains<\/key>\s*<array\/>/)
      const disclosures = xml
        .match(
          /<key>NSPrivacyCollectedDataTypes<\/key>([\s\S]+?)<key>NSPrivacyAccessedAPITypes<\/key>/,
        )?.[1]
        .match(/<dict>[\s\S]*?<\/dict>/g)
      // Solar Free's records hang on its install token, so what it adds counts as linked
      const declared = [
        { category: 'OtherDiagnosticData', linked: false },
        { category: 'OtherUserContent', linked: true },
        { category: 'DeviceID', linked: true },
        { category: 'OtherUsageData', linked: true },
        { category: 'CoarseLocation', linked: true },
      ]
      expect(disclosures).toHaveLength(declared.length)
      for (const [index, { category, linked }] of declared.entries()) {
        const disclosure = disclosures?.[index]
        expect(disclosure).toContain(`<string>NSPrivacyCollectedDataType${category}</string>`)
        expect(disclosure).toContain(
          '<string>NSPrivacyCollectedDataTypePurposeAppFunctionality</string>',
        )
        expect(disclosure).toMatch(
          linked
            ? /<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<true\/>/
            : /<key>NSPrivacyCollectedDataTypeLinked<\/key>\s*<false\/>/,
        )
        expect(disclosure).toMatch(/<key>NSPrivacyCollectedDataTypeTracking<\/key>\s*<false\/>/)
      }
      // consented conversations also train the provider's models
      expect(disclosures?.[1]).toContain('<string>NSPrivacyCollectedDataTypePurposeOther</string>')
      expect(xml).toContain('<string>NSPrivacyAccessedAPICategoryFileTimestamp</string>')
      expect(xml).toContain('<string>C617.1</string>')
      expect(xml).toContain('<string>3B52.1</string>')
      expect(xml).toContain('<string>DDA9.1</string>')
    })

    it('copies PrivacyInfo.xcprivacy and wires it into project.pbxproj idempotently', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'ieum-ios-privacy-'))
      try {
        const appleRoot = join(tmp, 'apple')
        const iosApp = join(appleRoot, 'ieumoffice-mobile_iOS')
        const xcodeproj = join(appleRoot, 'ieumoffice-mobile.xcodeproj')
        mkdirSync(iosApp, { recursive: true })
        mkdirSync(xcodeproj, { recursive: true })
        writeFileSync(
          join(iosApp, 'Info.plist'),
          '<?xml version="1.0"?><plist version="1.0"><dict>\n  <key>CFBundleName</key>\n  <string>IeumOffice</string>\n</dict>\n</plist>',
          'utf8',
        )
        const pbxPath = join(xcodeproj, 'project.pbxproj')
        writeFileSync(pbxPath, SAMPLE_PBXPROJ, 'utf8')

        const r1 = applyIosConfig(tmp)
        const r2 = applyIosConfig(tmp)
        expect(r1.applied).toBe(true)
        expect(r2.applied).toBe(true)
        expect(existsSync(join(iosApp, 'PrivacyInfo.xcprivacy'))).toBe(true)

        const pbx = readFileSync(pbxPath, 'utf8')
        expect(pbx.match(/PrivacyInfo\.xcprivacy in Resources/g)?.length).toBe(2)
        expect(pbx.match(/isa = PBXFileReference;[^}]*PrivacyInfo\.xcprivacy/g)?.length).toBe(1)
        expect(pbx.match(/isa = PBXBuildFile;[^}]*PrivacyInfo\.xcprivacy/g)?.length).toBe(1)
        expect(pbx).toContain(
          'path = "ieumoffice-mobile_iOS/PrivacyInfo.xcprivacy"; sourceTree = SOURCE_ROOT;',
        )
        const rootBlock =
          pbx.match(/000000000000000000000000 \/\* Root \*\/ = \{[\s\S]*?\};/)?.[0] ?? ''
        const appBlock =
          pbx.match(
            /444444444444444444444444 \/\* ieumoffice-mobile_iOS \*\/ = \{[\s\S]*?\};/,
          )?.[0] ?? ''
        expect(rootBlock).not.toContain('PrivacyInfo.xcprivacy')
        expect(appBlock).toContain('PrivacyInfo.xcprivacy')
        // The Korean name wiring shares the file and stays single after two runs.
        expect(pbx.match(/InfoPlist\.strings in Resources/g)?.length).toBe(2)
        expect(appBlock).toContain('/* InfoPlist.strings */')
        expect(pbx.match(/\n\t\t\t\tko,/g)?.length).toBe(1)
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    })
  })

  describe('unused v1 App Links and Associated Domains', () => {
    it('omits associated-domains from iOS Entitlements.plist', () => {
      const entitlements = readFileSync(join(NATIVE_CONFIG, 'ios', 'Entitlements.plist'), 'utf8')
      expect(entitlements).not.toContain('com.apple.developer.associated-domains')
      expect(entitlements).not.toContain('applinks:ieumoffice.com')
    })

    it('omits autoVerify HTTPS App Links from Android intent-filters-fragment.xml', () => {
      const fragment = readFileSync(
        join(NATIVE_CONFIG, 'android', 'intent-filters-fragment.xml'),
        'utf8',
      )
      expect(fragment).not.toContain('android:autoVerify')
      expect(fragment).not.toContain('ieumoffice.com')
      expect(fragment).not.toContain('/mobile/auth/callback')
    })
  })

  describe('iOS AppIcon.appiconset', () => {
    it('ships an opaque 1024x1024 RGB PNG (no alpha channel) and valid Contents.json', () => {
      const iconDir = join(NATIVE_CONFIG, 'ios', 'AppIcon.appiconset')
      const png = readFileSync(join(iconDir, 'AppIcon-1024.png'))
      // PNG signature
      expect(png.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))).toBe(true)
      expect(png.readUInt32BE(16)).toBe(1024)
      expect(png.readUInt32BE(20)).toBe(1024)
      expect(png[24]).toBe(8)
      // colorType 2 = truecolor RGB without alpha channel (required by App Store Connect)
      expect(png[25]).toBe(2)

      const contents = JSON.parse(readFileSync(join(iconDir, 'Contents.json'), 'utf8'))
      expect(contents.images).toEqual([
        {
          filename: 'AppIcon-1024.png',
          idiom: 'universal',
          platform: 'ios',
          size: '1024x1024',
        },
      ])
    })

    it('replaces Tauri default placeholder icons inside Assets.xcassets/AppIcon.appiconset', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'ieum-ios-icon-'))
      try {
        const appleRoot = join(tmp, 'apple')
        const iosApp = join(appleRoot, 'ieumoffice-mobile_iOS')
        const defaultIconSet = join(appleRoot, 'Assets.xcassets', 'AppIcon.appiconset')
        mkdirSync(iosApp, { recursive: true })
        mkdirSync(defaultIconSet, { recursive: true })
        writeFileSync(
          join(iosApp, 'Info.plist'),
          '<?xml version="1.0"?><plist version="1.0"><dict>\n</dict>\n</plist>',
          'utf8',
        )
        writeFileSync(join(defaultIconSet, 'stale-tauri-icon.png'), 'placeholder', 'utf8')

        const r1 = applyIosConfig(tmp)
        const r2 = applyIosConfig(tmp)
        expect(r1.applied).toBe(true)
        expect(r2.applied).toBe(true)
        expect(existsSync(join(defaultIconSet, 'stale-tauri-icon.png'))).toBe(false)
        expect(existsSync(join(defaultIconSet, 'AppIcon-1024.png'))).toBe(true)
        expect(existsSync(join(defaultIconSet, 'Contents.json'))).toBe(true)
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    })
  })

  describe('Android targetSdk and 16KB page alignment', () => {
    it('sets compileSdk 36, targetSdk 36, and uncompressed 16KB jniLibs packaging in build.gradle.kts', () => {
      const tmp = mkdtempSync(join(tmpdir(), 'ieum-android-sdk-'))
      try {
        const androidApp = join(tmp, 'android', 'app')
        const androidMain = join(androidApp, 'src', 'main')
        mkdirSync(androidMain, { recursive: true })
        writeFileSync(
          join(androidMain, 'AndroidManifest.xml'),
          '<manifest><application><activity android:name=".MainActivity"></activity></application></manifest>',
          'utf8',
        )
        writeFileSync(
          join(androidApp, 'build.gradle.kts'),
          'android {\n  compileSdk = 34\n  defaultConfig {\n    targetSdk = 34\n  }\n}\napply(from = file("tauri.build.gradle.kts"))\n',
          'utf8',
        )

        expect(applyAndroidConfig(tmp).applied).toBe(true)
        expect(applyAndroidConfig(tmp).applied).toBe(true)
        const gradle = readFileSync(join(androidApp, 'build.gradle.kts'), 'utf8')
        expect(gradle.match(/IEUM_MOBILE_GRADLE_SIGNING_START/g)?.length).toBe(1)
        expect(gradle).toContain('compileSdk = 36')
        expect(gradle).toContain('targetSdk = 36')
        expect(gradle).toContain('useLegacyPackaging = false')
      } finally {
        rmSync(tmp, { recursive: true, force: true })
      }
    })

    it('passes -Wl,-z,max-page-size=16384 for Android in build.rs and verifies 16KB zipalign in CI', () => {
      const appDir = resolve(NATIVE_CONFIG, '..')
      const repoRoot = resolve(appDir, '..', '..')
      const buildRs = readFileSync(join(appDir, 'src-tauri', 'build.rs'), 'utf8')
      expect(buildRs).toContain('CARGO_CFG_TARGET_OS')
      expect(buildRs).toContain('-Wl,-z,max-page-size=16384')

      const workflow = readFileSync(
        join(repoRoot, '.github', 'workflows', 'mobile-build.yml'),
        'utf8',
      )
      expect(workflow).toContain('zipalign" -c -P 16 4')
      expect(workflow).toContain('zipalign" -f -P 16 4')
    })
  })
})
