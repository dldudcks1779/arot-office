import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  applyAndroidConfig,
  applyApplicationAttributes,
  applyIosConfig,
  hasIosVoice,
} from '../scripts/apply-native-config.mjs'
import { productName } from '../../../packages/i18n/src/product'

const NATIVE_CONFIG = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'native-config')
const DOMAINS = [
  'root',
  'file',
  'database',
  'sharedpref',
  'external',
  'device_root',
  'device_file',
  'device_database',
  'device_sharedpref',
]
const BACKUP_ATTRIBUTES = [
  'android:allowBackup="false"',
  'android:dataExtractionRules="@xml/ieum_data_extraction_rules"',
  'android:fullBackupContent="@xml/ieum_backup_rules"',
]
const KO_NAME = productName('ko')

// Shaped like Tauri's generated manifest: a multi-line <application> open tag.
const TEMPLATE_MANIFEST = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <application
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:theme="@style/Theme.ieumoffice_mobile"
        android:usesCleartextTraffic="\${usesCleartextTraffic}">
        <activity android:name=".MainActivity" android:label="@string/main_activity_title">
        </activity>
    </application>
</manifest>
`

function readNative(...parts: string[]): string {
  return readFileSync(join(NATIVE_CONFIG, ...parts), 'utf8')
}

/** The `<exclude>` domains inside one section of a backup rules file. */
function excludedDomains(xml: string, section: string): string[] {
  const body = new RegExp(`<${section}>([\\s\\S]*?)</${section}>`).exec(xml)?.[1] ?? ''
  return [...body.matchAll(/<exclude domain="([^"]+)" path="\." \/>/g)].map((m) => m[1]).sort()
}

function applicationTag(manifest: string): string {
  return /<application\b[^>]*>/.exec(manifest)?.[0] ?? ''
}

describe('Android backup exclusion', () => {
  it('data extraction rules exclude every domain from cloud backup and device transfer', () => {
    const xml = readNative('android', 'res', 'xml', 'ieum_data_extraction_rules.xml')
    expect(xml).toContain('<data-extraction-rules>')
    expect(xml).not.toContain('<include')
    for (const section of ['cloud-backup', 'device-transfer']) {
      expect(excludedDomains(xml, section)).toEqual([...DOMAINS].sort())
    }
  })

  it('full backup content excludes every domain', () => {
    const xml = readNative('android', 'res', 'xml', 'ieum_backup_rules.xml')
    expect(xml).toContain('<full-backup-content>')
    expect(xml).not.toContain('<include')
    expect(excludedDomains(xml, 'full-backup-content')).toEqual([...DOMAINS].sort())
  })

  it('adds the attributes on a single-line tag and replaces existing values', () => {
    const once = applyApplicationAttributes(
      '<manifest><application android:label="x" android:allowBackup="true"><activity /></application></manifest>',
    )
    expect(applicationTag(once)).toBe(
      '<application android:label="x" android:allowBackup="false" android:dataExtractionRules="@xml/ieum_data_extraction_rules" android:fullBackupContent="@xml/ieum_backup_rules">',
    )
    expect(applyApplicationAttributes(once)).toBe(once)
    const selfClosing = applyApplicationAttributes(
      '<manifest><application android:label="x"/></manifest>',
    )
    expect(selfClosing).toContain('android:fullBackupContent="@xml/ieum_backup_rules"/></manifest>')
  })

  describe('in the generated project', () => {
    let tmp: string
    let savedEnv: string | undefined

    beforeEach(() => {
      savedEnv = process.env.IEUM_ANDROID_V2_TEST
      delete process.env.IEUM_ANDROID_V2_TEST
      tmp = mkdtempSync(join(tmpdir(), 'ieum-backup-name-'))
      const main = join(tmp, 'android', 'app', 'src', 'main')
      mkdirSync(join(main, 'res', 'values'), { recursive: true })
      writeFileSync(join(main, 'AndroidManifest.xml'), TEMPLATE_MANIFEST, 'utf8')
    })

    afterEach(() => {
      if (savedEnv === undefined) delete process.env.IEUM_ANDROID_V2_TEST
      else process.env.IEUM_ANDROID_V2_TEST = savedEnv
      rmSync(tmp, { recursive: true, force: true })
    })

    const main = () => join(tmp, 'android', 'app', 'src', 'main')
    const manifest = () => readFileSync(join(main(), 'AndroidManifest.xml'), 'utf8')

    it('puts each attribute on <application> once, on its own line, and is idempotent', () => {
      expect(applyAndroidConfig(tmp).applied).toBe(true)
      const first = manifest()
      const tag = applicationTag(first)
      for (const attribute of BACKUP_ATTRIBUTES) {
        expect(tag).toContain(`\n        ${attribute}`)
        expect(first.split(attribute).length).toBe(2)
      }
      expect(tag).toContain('android:usesCleartextTraffic="${usesCleartextTraffic}"')
      expect(tag.endsWith('"@xml/ieum_backup_rules">')).toBe(true)
      applyAndroidConfig(tmp)
      expect(manifest()).toBe(first)
    })

    it('replaces a template allowBackup="true" instead of adding a second one', () => {
      writeFileSync(
        join(main(), 'AndroidManifest.xml'),
        TEMPLATE_MANIFEST.replace(
          '<application\n',
          '<application\n        android:allowBackup="true"\n',
        ),
        'utf8',
      )
      applyAndroidConfig(tmp)
      const result = manifest()
      expect(result).not.toContain('android:allowBackup="true"')
      expect(result.match(/android:allowBackup=/g)?.length).toBe(1)
      expect(result.match(/android:dataExtractionRules=/g)?.length).toBe(1)
    })

    it('copies both rule files and the Korean name into the project resources', () => {
      applyAndroidConfig(tmp)
      for (const name of ['ieum_data_extraction_rules.xml', 'ieum_backup_rules.xml']) {
        expect(readFileSync(join(main(), 'res', 'xml', name), 'utf8')).toBe(
          readNative('android', 'res', 'xml', name),
        )
      }
      expect(readFileSync(join(main(), 'res', 'values-ko', 'strings.xml'), 'utf8')).toBe(
        readNative('android', 'res', 'values-ko', 'strings.xml'),
      )
    })

    it('attaches the launch theme to MainActivity and copies its day, night, and Android 12 resources', () => {
      applyAndroidConfig(tmp)
      const result = manifest()
      expect(applicationTag(result)).toContain('android:theme="@style/Theme.ieumoffice_mobile"')
      expect(result).toContain(
        '<activity android:name=".MainActivity" android:label="@string/main_activity_title" android:theme="@style/IeumMobileLaunchTheme">',
      )
      const resource = (qualifier: string, file: string) => {
        const installed = readFileSync(join(main(), 'res', qualifier, file), 'utf8')
        expect(installed).toBe(readNative('android', 'res', qualifier, file))
        return installed
      }
      expect(resource('values', 'ieum_launch_colors.xml')).toContain('#FFFFFF')
      expect(resource('values-night', 'ieum_launch_colors.xml')).toContain('#1E1E1E')
      expect(resource('values', 'ieum_launch_theme.xml')).toContain(
        'parent="Theme.ieumoffice_mobile"',
      )
      const android12 = resource('values-v31', 'ieum_launch_theme.xml')
      expect(android12).toContain(
        'name="android:windowSplashScreenBackground">@color/ieum_launch_surface',
      )
      expect(android12).toContain(
        'name="android:windowSplashScreenAnimatedIcon">@mipmap/ic_launcher',
      )
      expect(resource('values-v33', 'ieum_launch_theme.xml')).toContain(
        'name="android:windowSplashScreenBehavior">icon_preferred',
      )
      applyAndroidConfig(tmp)
      expect(manifest()).toBe(result)
    })

    it('the v2 test app keeps the backup attributes and shows its own name in Korean', () => {
      process.env.IEUM_ANDROID_V2_TEST = '1'
      writeFileSync(join(tmp, 'android', 'app', 'build.gradle.kts'), 'android {\n}\n', 'utf8')
      applyAndroidConfig(tmp)
      for (const attribute of BACKUP_ATTRIBUTES) expect(manifest()).toContain(attribute)
      const ko = join(
        tmp,
        'android',
        'app',
        'src',
        'ieum-v2test',
        'res',
        'values-ko',
        'strings.xml',
      )
      expect(existsSync(ko)).toBe(true)
      const text = readFileSync(ko, 'utf8')
      expect(text).toContain('<string name="app_name">"이음오피스 2판 시험"</string>')
      expect(text).toContain('<string name="main_activity_title">"이음오피스 2판 시험"</string>')
    })
  })
})

describe('Korean app name', () => {
  it('is the product name for Korean, which differs from the default name', () => {
    expect(KO_NAME).toBe('이음오피스')
    expect(productName('en')).toBe('IeumOffice')
  })

  it('Android values-ko uses productName("ko") for both names, quoted like Tauri', () => {
    const xml = readNative('android', 'res', 'values-ko', 'strings.xml')
    expect(xml).toContain(`<string name="app_name">"${KO_NAME}"</string>`)
    expect(xml).toContain(`<string name="main_activity_title">"${KO_NAME}"</string>`)
    expect(xml.match(/<string /g)?.length).toBe(2)
  })

  it('iOS ko.lproj/InfoPlist.strings uses productName("ko") for both bundle names', () => {
    const strings = readNative('ios', 'ko.lproj', 'InfoPlist.strings')
    expect(strings).toContain(`"CFBundleDisplayName" = "${KO_NAME}";`)
    expect(strings).toContain(`"CFBundleName" = "${KO_NAME}";`)
  })
})

const PBXPROJ = (knownRegions: boolean) => `// !$*UTF8*$!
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
${knownRegions ? '\t\t\tknownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t);\n' : ''}\t\t\tmainGroup = 000000000000000000000000 /* Root */;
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

describe('iOS localized name wiring', () => {
  let tmp: string
  let pbxPath: string
  let iosApp: string

  function setUp(knownRegions: boolean) {
    tmp = mkdtempSync(join(tmpdir(), 'ieum-ios-ko-'))
    const appleRoot = join(tmp, 'apple')
    iosApp = join(appleRoot, 'ieumoffice-mobile_iOS')
    const xcodeproj = join(appleRoot, 'ieumoffice-mobile.xcodeproj')
    mkdirSync(iosApp, { recursive: true })
    mkdirSync(xcodeproj, { recursive: true })
    writeFileSync(
      join(iosApp, 'Info.plist'),
      '<?xml version="1.0"?><plist version="1.0"><dict>\n</dict>\n</plist>',
      'utf8',
    )
    pbxPath = join(xcodeproj, 'project.pbxproj')
    writeFileSync(pbxPath, PBXPROJ(knownRegions), 'utf8')
  }

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true })
  })

  it('copies the strings file and wires it in once, however often it runs', () => {
    setUp(true)
    const r1 = applyIosConfig(tmp)
    expect(r1).toMatchObject({
      applied: true,
      localizedNamePbxprojPatched: true,
      knownRegions: true,
    })
    const first = readFileSync(pbxPath, 'utf8')
    const r2 = applyIosConfig(tmp)
    expect(r2).toMatchObject({ applied: true, localizedNamePbxprojPatched: false })
    const pbx = readFileSync(pbxPath, 'utf8')
    expect(pbx).toBe(first)

    // Builds with voice notes also say why the microphone is asked for.
    const strings = ['InfoPlist.strings', ...(hasIosVoice() ? ['InfoPlist.voice.strings'] : [])]
    expect(readFileSync(join(iosApp, 'ko.lproj', 'InfoPlist.strings'), 'utf8')).toBe(
      strings.map((name) => readNative('ios', 'ko.lproj', name)).join('\n'),
    )
    // Every language that has something to say in this build, before the ones the project had.
    const withStrings = readdirSync(join(NATIVE_CONFIG, 'ios'))
      .filter((name) => name.endsWith('.lproj'))
      .map((name) => name.slice(0, -'.lproj'.length))
      .filter((language) =>
        strings.some((name) => existsSync(join(NATIVE_CONFIG, 'ios', `${language}.lproj`, name))),
      )
      .sort()
    const regions = /knownRegions = \(([^)]*)\);/.exec(pbx)?.[1] ?? ''
    expect(
      regions
        .split(',')
        // Names like zh-Hans stand in quotes.
        .map((r) => r.trim().replace(/^"(.*)"$/, '$1'))
        .filter(Boolean),
    ).toEqual([...withStrings.filter((language) => language !== 'en'), 'en', 'Base'])

    const variant =
      /\/\* Begin PBXVariantGroup section \*\/([\s\S]*?)\/\* End PBXVariantGroup section \*\//.exec(
        pbx,
      )?.[1] ?? ''
    expect(variant).toContain('isa = PBXVariantGroup;')
    expect(variant).toContain('name = InfoPlist.strings;')
    expect(variant).toContain('/* ko */,')
    expect(pbx.match(/isa = PBXVariantGroup;/g)?.length).toBe(1)
    expect(pbx.match(/isa = PBXFileReference;[^}]*name = ko;/g)?.length).toBe(1)
    expect(pbx).toContain(
      'path = "ieumoffice-mobile_iOS/ko.lproj/InfoPlist.strings"; sourceTree = SOURCE_ROOT;',
    )
    expect(pbx.match(/isa = PBXBuildFile;[^}]*InfoPlist\.strings/g)?.length).toBe(1)

    const appGroup =
      /444444444444444444444444 \/\* ieumoffice-mobile_iOS \*\/ = \{[\s\S]*?\};/.exec(pbx)?.[0] ??
      ''
    const rootGroup = /000000000000000000000000 \/\* Root \*\/ = \{[\s\S]*?\};/.exec(pbx)?.[0] ?? ''
    expect(appGroup).toContain('/* InfoPlist.strings */,')
    expect(rootGroup).not.toContain('InfoPlist.strings')
    const resources =
      /isa = PBXResourcesBuildPhase;[\s\S]*?files = \(([\s\S]*?)\);/.exec(pbx)?.[1] ?? ''
    expect(resources.match(/InfoPlist\.strings in Resources/g)?.length).toBe(1)
    expect(resources).toContain('PrivacyInfo.xcprivacy in Resources')
  })

  it('takes every language in with voice notes, and the others out again without them', () => {
    setUp(true)
    const languages = () => {
      const pbx = readFileSync(pbxPath, 'utf8')
      const group = /\/\* InfoPlist\.strings \*\/ = \{[^}]*?children = \(([^)]*)/.exec(pbx)![1]
      const inGroup = [...group.matchAll(/\/\* ([\w-]+) \*\//g)].map((m) => m[1]).sort()
      const files = [...pbx.matchAll(/path = "[^"]*\/([\w-]+)\.lproj\/InfoPlist\.strings"/g)]
      expect(files.map((m) => m[1]).sort()).toEqual(inGroup)
      for (const name of inGroup) {
        expect(existsSync(join(iosApp, `${name}.lproj`, 'InfoPlist.strings')), name).toBe(true)
      }
      return inGroup
    }
    applyIosConfig(tmp)
    const without = languages()
    vi.stubEnv('IEUM_IOS_VOICE_TEST', '1')
    applyIosConfig(tmp)
    // English has the scan strings; its microphone reason stands in the Info.plist itself.
    expect(languages()).toHaveLength(22)
    const pbx = readFileSync(pbxPath, 'utf8')
    applyIosConfig(tmp)
    expect(readFileSync(pbxPath, 'utf8')).toBe(pbx)
    vi.unstubAllEnvs()
    applyIosConfig(tmp)
    expect(languages()).toEqual(without)
  })

  it('does not fail without a knownRegions list and reports it', () => {
    setUp(false)
    expect(applyIosConfig(tmp)).toMatchObject({ applied: true, knownRegions: false })
    const pbx = readFileSync(pbxPath, 'utf8')
    expect(pbx).not.toContain('knownRegions')
    expect(pbx.match(/isa = PBXVariantGroup;/g)?.length).toBe(1)
    applyIosConfig(tmp)
    expect(readFileSync(pbxPath, 'utf8')).toBe(pbx)
  })

  it('does not add ko twice when the region is already known', () => {
    setUp(true)
    writeFileSync(
      pbxPath,
      PBXPROJ(true).replace('\t\t\t\ten,\n', '\t\t\t\ten,\n\t\t\t\tko,\n'),
      'utf8',
    )
    applyIosConfig(tmp)
    expect(readFileSync(pbxPath, 'utf8').match(/\n\t\t\t\tko,/g)?.length).toBe(1)
  })
})
