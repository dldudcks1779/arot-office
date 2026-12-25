#!/usr/bin/env node
/**
 * Deterministically (idempotently) injects IeumOffice Mobile Android and iOS
 * native configuration into Tauri's generated `src-tauri/gen/android` and
 * `src-tauri/gen/apple` projects after `tauri android init --ci` / `tauri ios init --ci`.
 *
 * Environment:
 *   IEUM_ANDROID_V2_TEST=1  (or `true`; unset, empty, `0`, and `false` mean off)
 *     Android only. Turns the generated project into the side-by-side v2 test app:
 *     applicationId com.ieumoffice.mobile.v2test and its own label. Run this script
 *     again without the value to restore the normal project byte for byte. tauri.conf.json,
 *     the Kotlin namespace, plugin registrations, and key aliases never change. The value is
 *     read here, not by Gradle, so run the script right before each build.
 *   IEUM_IOS_VOICE_TEST=1  (or `true`)
 *     iOS only. Declares the microphone and recording in the background before
 *     voice-release.json does. Only for debug builds: those have the recorder anyway.
 */
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const APP_DIR = resolve(HERE, '..')
const NATIVE_CONFIG = join(APP_DIR, 'native-config')
const GEN_DIR = join(APP_DIR, 'src-tauri', 'gen')

function replaceOrInsertBlock(content, startMarker, endMarker, block, anchorRegex) {
  const startIdx = content.indexOf(startMarker)
  const endIdx = content.indexOf(endMarker)
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    return content.slice(0, startIdx) + block.trim() + content.slice(endIdx + endMarker.length)
  }
  const match = anchorRegex.exec(content)
  if (!match) {
    throw new Error(`Could not locate anchor ${anchorRegex} for native config injection.`)
  }
  return content.slice(0, match.index) + block.trim() + '\n' + content.slice(match.index)
}

const GRADLE_SIGNING_BLOCK = `// IEUM_MOBILE_GRADLE_SIGNING_START
android {
    // Google Play requires targetSdk >= 36 (Android 16) for new apps since Aug 31, 2026.
    compileSdk = 36
    defaultConfig {
        targetSdk = 36
    }
    // Keep native .so libraries uncompressed and 16KB-aligned in APK/AAB for Android 15+ devices.
    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }
    val ieumVersionCode = System.getenv("IEUM_ANDROID_VERSION_CODE")?.toIntOrNull()
    if (ieumVersionCode != null && ieumVersionCode > 0) {
        defaultConfig {
            versionCode = ieumVersionCode
        }
    }
    val ieumKeystorePath = System.getenv("ANDROID_KEYSTORE_PATH")
    val ieumKeystorePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
    val ieumKeyAlias = System.getenv("ANDROID_KEY_ALIAS")
    val ieumKeyPassword = System.getenv("ANDROID_KEY_PASSWORD")
    if (
        !ieumKeystorePath.isNullOrBlank() &&
        !ieumKeystorePassword.isNullOrBlank() &&
        !ieumKeyAlias.isNullOrBlank() &&
        !ieumKeyPassword.isNullOrBlank() &&
        file(ieumKeystorePath).exists()
    ) {
        signingConfigs {
            create("release") {
                storeFile = file(ieumKeystorePath)
                storePassword = ieumKeystorePassword
                keyAlias = ieumKeyAlias
                keyPassword = ieumKeyPassword
            }
        }
        buildTypes {
            getByName("release") {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }
}
// IEUM_MOBILE_GRADLE_SIGNING_END`

const V2_TEST_LABEL = '이음오피스 2판 시험'
const V2_TEST_START = '// IEUM_MOBILE_V2TEST_START'
const V2_TEST_END = '// IEUM_MOBILE_V2TEST_END'

// The label lives in a build-type resource directory because build types outrank src/main in the
// resource merge; Tauri's own strings.xml therefore stays untouched.
const GRADLE_V2_TEST_BLOCK = `${V2_TEST_START}
android {
    defaultConfig {
        applicationIdSuffix = ".v2test"
    }
    sourceSets {
        getByName("debug") { res.srcDir("src/ieum-v2test/res") }
        getByName("release") { res.srcDir("src/ieum-v2test/res") }
    }
}
${V2_TEST_END}`

const V2_TEST_STRINGS = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">"${V2_TEST_LABEL}"</string>
    <string name="main_activity_title">"${V2_TEST_LABEL}"</string>
</resources>
`

function isSwitchedOn(name, env) {
  const value = env[name] ?? ''
  if (value === '1' || value === 'true') return true
  if (value === '' || value === '0' || value === 'false') return false
  throw new Error(`${name} must be 1, true, 0, or false (got "${value}").`)
}

/** Whether the build asks for the side-by-side test app. Unknown values stop the build. */
export function isV2TestAppEnabled(env = process.env) {
  return isSwitchedOn('IEUM_ANDROID_V2_TEST', env)
}

/** Whether the iPhone app may ask for the microphone and record in the background. */
export function hasIosVoice(env = process.env) {
  if (isSwitchedOn('IEUM_IOS_VOICE_TEST', env)) return true
  return JSON.parse(readFileSync(join(APP_DIR, 'voice-release.json'), 'utf8')).released === true
}

function removeV2TestBlock(gradle) {
  const start = gradle.indexOf(V2_TEST_START)
  const end = gradle.indexOf(V2_TEST_END)
  if (start === -1 && end === -1) return gradle
  if (start === -1 || end < start) {
    throw new Error(
      'Damaged IEUM_MOBILE_V2TEST block in build.gradle.kts; run `tauri android init` again.',
    )
  }
  const tail = gradle.slice(end + V2_TEST_END.length).replace(/^\r?\n/, '')
  return gradle.slice(0, start) + tail
}

function applyV2TestBlock(gradle, enabled) {
  const clean = removeV2TestBlock(gradle)
  if (!enabled) return clean
  // Line right after the managed signing block, which is always present at this point.
  const signingEnd = '// IEUM_MOBILE_GRADLE_SIGNING_END\n'
  const at = clean.indexOf(signingEnd)
  if (at === -1) {
    throw new Error('Could not locate the signing block for the IEUM_MOBILE_V2TEST block.')
  }
  const insertAt = at + signingEnd.length
  return clean.slice(0, insertAt) + GRADLE_V2_TEST_BLOCK + '\n' + clean.slice(insertAt)
}

function applyV2TestLabel(androidAppDir, enabled) {
  const overlayDir = join(androidAppDir, 'src', 'ieum-v2test')
  if (!enabled) {
    rmSync(overlayDir, { recursive: true, force: true })
    return
  }
  // values-ko too: otherwise the main project's values-ko (a better locale match than the
  // overlay's values) would show the v1 Korean name on Korean devices.
  for (const name of ['values', 'values-ko']) {
    const valuesDir = join(overlayDir, 'res', name)
    mkdirSync(valuesDir, { recursive: true })
    writeFileSync(join(valuesDir, 'strings.xml'), V2_TEST_STRINGS, 'utf8')
  }
  // Keep static app-icon shortcuts pointing at the side-by-side v2 test applicationId
  // while leaving android:targetClass on the unchanged com.ieumoffice.mobile.plugin trampoline.
  const shortcutsSrc = join(NATIVE_CONFIG, 'android', 'res', 'xml', 'ieum_shortcuts.xml')
  if (existsSync(shortcutsSrc)) {
    const overlayXmlDir = join(overlayDir, 'res', 'xml')
    mkdirSync(overlayXmlDir, { recursive: true })
    const rawShortcuts = readFileSync(shortcutsSrc, 'utf8')
    const v2Shortcuts = rawShortcuts.replace(
      /android:targetPackage="com\.ieumoffice\.mobile"/g,
      'android:targetPackage="com.ieumoffice.mobile.v2test"',
    )
    if (v2Shortcuts === rawShortcuts) {
      throw new Error(
        'Could not rewrite android:targetPackage in ieum_shortcuts.xml for the v2 test app.',
      )
    }
    writeFileSync(join(overlayXmlDir, 'ieum_shortcuts.xml'), v2Shortcuts, 'utf8')
  }
}

// Keep all app data out of cloud backup and device-to-device transfer. The two rule files ship
// in native-config/android/res/xml and reach the project through the brand resource copy.
const APPLICATION_ATTRIBUTES = [
  ['android:allowBackup', 'false'],
  ['android:dataExtractionRules', '@xml/ieum_data_extraction_rules'],
  ['android:fullBackupContent', '@xml/ieum_backup_rules'],
]

function setTagAttributes(tag, attributes) {
  for (const [name, value] of attributes) {
    const existing = new RegExp(`(\\s)${name}\\s*=\\s*"[^"]*"`)
    if (existing.test(tag)) {
      tag = tag.replace(existing, (_, space) => `${space}${name}="${value}"`)
      continue
    }
    // Follow the tag's layout: one attribute per line when it is already multi-line.
    const close = tag.endsWith('/>') ? tag.length - 2 : tag.length - 1
    const body = tag.slice(0, close).replace(/\s+$/, '')
    const indent = /\n([ \t]*)\S[^\n]*$/.exec(body)?.[1]
    const separator = indent === undefined ? ' ' : `\n${indent}`
    tag = `${body}${separator}${name}="${value}"${tag.slice(close)}`
  }
  return tag
}

/** Sets each attribute on the application open tag, replacing an existing value. */
export function applyApplicationAttributes(manifest) {
  const application = /<application\b[^>]*>/
  if (!application.test(manifest)) {
    throw new Error('Could not locate <application> in AndroidManifest.xml.')
  }
  return manifest.replace(application, (tag) => setTagAttributes(tag, APPLICATION_ATTRIBUTES))
}

export function applyAndroidConfig(genRoot = GEN_DIR) {
  const v2Test = isV2TestAppEnabled()
  const androidAppDir = join(genRoot, 'android', 'app')
  const androidAppMain = join(androidAppDir, 'src', 'main')
  const manifestPath = join(androidAppMain, 'AndroidManifest.xml')
  if (!existsSync(manifestPath)) {
    return { applied: false, reason: 'gen/android not initialized' }
  }

  const xmlDir = join(androidAppMain, 'res', 'xml')
  mkdirSync(xmlDir, { recursive: true })
  copyFileSync(join(NATIVE_CONFIG, 'android', 'file_paths.xml'), join(xmlDir, 'file_paths.xml'))

  // Copy the branded launcher icons, launch theme, and app resources into the generated project.
  const brandResSrc = join(NATIVE_CONFIG, 'android', 'res')
  const androidResDest = join(androidAppMain, 'res')
  if (existsSync(brandResSrc)) {
    cpSync(brandResSrc, androidResDest, { recursive: true, force: true })
    // Remove Tauri's default vector foreground so Android loads our @mipmap/ic_launcher_foreground.
    const defaultVectorFg = join(androidResDest, 'drawable-v24', 'ic_launcher_foreground.xml')
    if (existsSync(defaultVectorFg)) {
      rmSync(defaultVectorFg, { force: true })
    }
  }

  const providerBlock = readFileSync(
    join(NATIVE_CONFIG, 'android', 'provider-fragment.xml'),
    'utf8',
  )
  const intentBlock = readFileSync(
    join(NATIVE_CONFIG, 'android', 'intent-filters-fragment.xml'),
    'utf8',
  )
  const shortcutsPath = join(NATIVE_CONFIG, 'android', 'shortcuts-fragment.xml')
  const shortcutsBlock = existsSync(shortcutsPath) ? readFileSync(shortcutsPath, 'utf8') : null

  let manifest = readFileSync(manifestPath, 'utf8')
  manifest = replaceOrInsertBlock(
    manifest,
    '<!-- IEUM_MOBILE_INTENT_FILTERS_START -->',
    '<!-- IEUM_MOBILE_INTENT_FILTERS_END -->',
    intentBlock,
    /<\/activity>/,
  )
  if (shortcutsBlock) {
    manifest = replaceOrInsertBlock(
      manifest,
      '<!-- IEUM_MOBILE_SHORTCUTS_START -->',
      '<!-- IEUM_MOBILE_SHORTCUTS_END -->',
      shortcutsBlock,
      /<\/activity>/,
    )
  }
  // Strip any template-generated FileProvider outside our managed markers so AndroidManifest.xml
  // does not declare two FileProvider entries with the same authority.
  const startMarker = '<!-- IEUM_MOBILE_NATIVE_CONFIG_START -->'
  const endMarker = '<!-- IEUM_MOBILE_NATIVE_CONFIG_END -->'
  const existingStart = manifest.indexOf(startMarker)
  const existingEnd = manifest.indexOf(endMarker)
  const stripTemplateProvider = (chunk) =>
    chunk.replace(
      /\s*<provider\b[^>]*android:name="androidx\.core\.content\.FileProvider"[\s\S]*?<\/provider>/g,
      '',
    )
  if (existingStart !== -1 && existingEnd !== -1 && existingEnd > existingStart) {
    manifest =
      stripTemplateProvider(manifest.slice(0, existingStart)) +
      manifest.slice(existingStart, existingEnd + endMarker.length) +
      stripTemplateProvider(manifest.slice(existingEnd + endMarker.length))
  } else {
    manifest = stripTemplateProvider(manifest)
  }
  manifest = replaceOrInsertBlock(
    manifest,
    startMarker,
    endMarker,
    providerBlock,
    /<\/application>/,
  )
  manifest = applyApplicationAttributes(manifest)
  const mainActivity = /<activity\b(?=[^>]*\sandroid:name="(?:[\w.]*\.)?MainActivity")[^>]*>/
  if (!mainActivity.test(manifest)) {
    throw new Error('Could not locate MainActivity in AndroidManifest.xml.')
  }
  manifest = manifest.replace(mainActivity, (tag) =>
    setTagAttributes(tag, [['android:theme', '@style/IeumMobileLaunchTheme']]),
  )
  writeFileSync(manifestPath, manifest, 'utf8')
  // the manifest-only projects of the tests have no sources
  if (existsSync(join(androidAppMain, 'java'))) applyMainActivityHook(androidAppMain)

  // Inject env-driven release signing & versionCode override into Gradle when present.
  const gradlePath = join(androidAppDir, 'build.gradle.kts')
  if (v2Test && !existsSync(gradlePath)) {
    throw new Error(`The v2 test app needs build.gradle.kts, which is missing at ${gradlePath}.`)
  }
  if (existsSync(gradlePath)) {
    let gradle = readFileSync(gradlePath, 'utf8')
    const anchor = /apply\s*\(\s*from\s*=\s*file\("tauri\.build\.gradle\.kts"\)\s*\)/
    if (gradle.includes('// IEUM_MOBILE_GRADLE_SIGNING_START') || anchor.test(gradle)) {
      gradle = replaceOrInsertBlock(
        gradle,
        '// IEUM_MOBILE_GRADLE_SIGNING_START',
        '// IEUM_MOBILE_GRADLE_SIGNING_END',
        GRADLE_SIGNING_BLOCK,
        anchor,
      )
    } else {
      gradle = `${gradle.trimEnd()}\n\n${GRADLE_SIGNING_BLOCK}\n`
    }
    gradle = applyV2TestBlock(gradle, v2Test)
    writeFileSync(gradlePath, gradle, 'utf8')
  }
  applyV2TestLabel(androidAppDir, v2Test)

  return { applied: true, manifestPath, gradlePatched: existsSync(gradlePath), v2Test }
}

const MAIN_ACTIVITY_HOOK = `  // IEUM_MOBILE_PICKED_PICTURES_START
  // Photo picker results reach the web view as copies it can read (PickedPictures.kt).
  @Deprecated("Deprecated in Java")
  override fun onActivityResult(requestCode: Int, resultCode: Int, data: android.content.Intent?) {
    @Suppress("DEPRECATION")
    super.onActivityResult(
      requestCode,
      resultCode,
      com.ieumoffice.mobile.plugin.PickedPictures.stable(this, data),
    )
  }
  // IEUM_MOBILE_PICKED_PICTURES_END`

/** Puts the photo picker hook at the end of the generated MainActivity class. */
export function applyMainActivityHook(androidAppMain) {
  const path = join(androidAppMain, 'java', 'com', 'ieumoffice', 'mobile', 'MainActivity.kt')
  if (!existsSync(path)) throw new Error(`MainActivity.kt is missing at ${path}.`)
  const source = readFileSync(path, 'utf8')
    .replace(
      /\s*\/\/ IEUM_MOBILE_PICKED_PICTURES_START[\s\S]*?\/\/ IEUM_MOBILE_PICKED_PICTURES_END/,
      '',
    )
    .trimEnd()
  if (!/class MainActivity\b[^{]*\{/.test(source) || !source.endsWith('}')) {
    throw new Error(`Could not locate the MainActivity class in ${path}.`)
  }
  writeFileSync(path, `${source.slice(0, -1).trimEnd()}\n\n${MAIN_ACTIVITY_HOOK}\n}\n`, 'utf8')
}

function findIosInfoPlist(iosRoot) {
  const direct = join(iosRoot, 'Info.plist')
  if (existsSync(direct)) return direct
  for (const entry of readdirSync(iosRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const candidate = join(iosRoot, entry.name, 'Info.plist')
    if (existsSync(candidate)) return candidate
  }
  return null
}

const PRIVACY_FILE_REF_ID = 'A1E011000000000000000001'
const PRIVACY_BUILD_FILE_ID = 'A1E011000000000000000002'

function findXcodeprojPbxproj(iosRoot) {
  for (const entry of readdirSync(iosRoot, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.endsWith('.xcodeproj')) continue
    const candidate = join(iosRoot, entry.name, 'project.pbxproj')
    if (existsSync(candidate)) return candidate
  }
  return null
}

/**
 * Idempotently adds PrivacyInfo.xcprivacy to the generated Xcode project's
 * file references, target group, and Resources build phase so archive builds
 * embed it at the root of the .app bundle.
 */
function wireIosPrivacyManifestInPbxproj(iosRoot, targetDir, targetDirName) {
  const pbxPath = findXcodeprojPbxproj(iosRoot)
  if (!pbxPath) return { pbxprojPatched: false }

  let pbx = readFileSync(pbxPath, 'utf8')
  if (pbx.includes('PrivacyInfo.xcprivacy')) {
    return { pbxprojPatched: false, pbxPath }
  }

  const buildFileMarker = '/* Begin PBXBuildFile section */'
  const fileRefMarker = '/* Begin PBXFileReference section */'
  if (!pbx.includes(buildFileMarker) || !pbx.includes(fileRefMarker)) {
    throw new Error(`Unexpected project.pbxproj layout at ${pbxPath}`)
  }

  const relativePrivacyPath =
    resolve(targetDir) === resolve(iosRoot)
      ? 'PrivacyInfo.xcprivacy'
      : `${targetDirName}/PrivacyInfo.xcprivacy`

  const buildFileEntry = `\t\t${PRIVACY_BUILD_FILE_ID} /* PrivacyInfo.xcprivacy in Resources */ = {isa = PBXBuildFile; fileRef = ${PRIVACY_FILE_REF_ID} /* PrivacyInfo.xcprivacy */; };`
  const fileRefEntry = `\t\t${PRIVACY_FILE_REF_ID} /* PrivacyInfo.xcprivacy */ = {isa = PBXFileReference; lastKnownFileType = text.xml; name = PrivacyInfo.xcprivacy; path = "${relativePrivacyPath}"; sourceTree = SOURCE_ROOT; };`

  pbx = pbx.replace(buildFileMarker, `${buildFileMarker}\n${buildFileEntry}`)
  pbx = pbx.replace(fileRefMarker, `${fileRefMarker}\n${fileRefEntry}`)

  // Add the file reference to the single PBXGroup matching the Info.plist folder
  // (bounded to one group block so an earlier root PBXGroup is not matched across blocks).
  pbx = addToTargetGroup(pbx, targetDirName, `${PRIVACY_FILE_REF_ID} /* PrivacyInfo.xcprivacy */`)

  // Add the build file to the first PBXResourcesBuildPhase so Xcode copies it into the .app bundle.
  const resourcesPhase = /(isa = PBXResourcesBuildPhase;[\s\S]*?files = \()/
  if (!resourcesPhase.test(pbx)) {
    throw new Error(`Could not locate PBXResourcesBuildPhase in ${pbxPath}`)
  }
  pbx = pbx.replace(
    resourcesPhase,
    `$1\n\t\t\t\t${PRIVACY_BUILD_FILE_ID} /* PrivacyInfo.xcprivacy in Resources */,`,
  )

  writeFileSync(pbxPath, pbx, 'utf8')
  return { pbxprojPatched: true, pbxPath }
}

/** What Info.plist gets in every build, and the files the app opens. */
function iosInfo(voice) {
  const fragment = readFileSync(join(NATIVE_CONFIG, 'ios', 'Info-fragment.plist'), 'utf8')
  if (!voice) return fragment
  const type = readFileSync(join(NATIVE_CONFIG, 'ios', 'voice-document-type.plist'), 'utf8')
  const list = /<key>CFBundleDocumentTypes<\/key>\s*<array>\r?\n/
  if (!list.test(fragment))
    throw new Error('CFBundleDocumentTypes not found in Info-fragment.plist')
  return fragment.replace(list, (found) => found + type)
}

const VOICE_PLIST_START = '<!-- IEUM_MOBILE_IOS_VOICE_START -->'
const VOICE_PLIST_END = '<!-- IEUM_MOBILE_IOS_VOICE_END -->'

/** Puts the recorder's declarations into Info.plist, or takes them out again. */
function applyIosVoice(plist, enabled) {
  const start = plist.indexOf(VOICE_PLIST_START)
  const end = plist.indexOf(VOICE_PLIST_END)
  const clean =
    start === -1
      ? plist
      : plist.slice(0, start) + plist.slice(end + VOICE_PLIST_END.length).replace(/^\r?\n/, '')
  if (!enabled) return clean
  const fragment = readFileSync(join(NATIVE_CONFIG, 'ios', 'voice-fragment.plist'), 'utf8')
  return replaceOrInsertBlock(
    clean,
    VOICE_PLIST_START,
    VOICE_PLIST_END,
    fragment,
    /<\/dict>\s*<\/plist>/,
  )
}

const KO_VARIANT_GROUP_ID = 'A1E011000000000000000003'
const KO_FILE_REF_ID = 'A1E011000000000000000004'
const KO_BUILD_FILE_ID = 'A1E011000000000000000005'

/** Adds a child to the PBXGroup of the target folder (or, failing that, the Info.plist group). */
function addToTargetGroup(pbx, targetDirName, child) {
  const escapedDir = targetDirName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const groupPattern = new RegExp(
    `(isa = PBXGroup;[^}]*?children = \\()([^)]*)(\\);[^}]*?path = "?${escapedDir}"?;)`,
  )
  if (groupPattern.test(pbx)) {
    return pbx.replace(groupPattern, `$1\n\t\t\t\t${child},$2$3`)
  }
  const fallbackGroup = /(isa = PBXGroup;[^}]*?children = \()([^)]*?Info\.plist[^)]*)(\);)/
  if (fallbackGroup.test(pbx)) {
    return pbx.replace(fallbackGroup, `$1\n\t\t\t\t${child},$2$3`)
  }
  return pbx
}

/** Every language that native-config/ios has something for, in this build or in another. */
const iosLanguages = () =>
  readdirSync(join(NATIVE_CONFIG, 'ios'))
    .filter((name) => name.endsWith('.lproj'))
    .map((name) => name.slice(0, -'.lproj'.length))
    .sort()

/**
 * What native-config/ios/<language>.lproj says, by language: the home screen name, and in builds with
 * voice notes also why the app asks for the microphone (InfoPlist.voice.strings).
 */
function iosStrings(voice) {
  const strings = new Map()
  for (const language of iosLanguages()) {
    const text = ['InfoPlist.strings', ...(voice ? ['InfoPlist.voice.strings'] : [])]
      .map((name) => join(NATIVE_CONFIG, 'ios', `${language}.lproj`, name))
      .filter((path) => existsSync(path))
      .map((path) => readFileSync(path, 'utf8'))
      .join('\n')
    if (text !== '') strings.set(language, text)
  }
  return strings
}

/** The privacy manifest; builds with voice notes use more of the system and say why. */
function iosPrivacyManifest(voice) {
  const manifest = readFileSync(join(NATIVE_CONFIG, 'ios', 'PrivacyInfo.xcprivacy'), 'utf8')
  if (!voice) return manifest
  const more = readFileSync(join(NATIVE_CONFIG, 'ios', 'voice-privacy-fragment.xcprivacy'), 'utf8')
  const list = /(<key>NSPrivacyAccessedAPITypes<\/key>\s*<array>\r?\n)/
  if (!list.test(manifest)) throw new Error('PrivacyInfo.xcprivacy lists no accessed API types')
  return manifest.replace(list, (start) => start + more)
}

function stringsFileRefId(language) {
  if (language === 'ko') return KO_FILE_REF_ID
  return `A1E012${Buffer.from(language).toString('hex').toUpperCase().padStart(18, '0')}`
}

/**
 * Idempotently wires every <language>.lproj/InfoPlist.strings into the generated Xcode project
 * as a localized resource: the language in knownRegions, an InfoPlist.strings variant group
 * holding the file references, that group in the target folder group and in the Resources build
 * phase. Each piece is added only when its fixed ID (or the region) is missing.
 */
function wireIosLocalizedNameInPbxproj(iosRoot, targetDir, targetDirName, languages) {
  const pbxPath = findXcodeprojPbxproj(iosRoot)
  if (!pbxPath) return { pbxprojPatched: false, knownRegions: false }

  const original = readFileSync(pbxPath, 'utf8')
  let pbx = original
  const buildFileMarker = '/* Begin PBXBuildFile section */'
  const fileRefMarker = '/* Begin PBXFileReference section */'
  if (!pbx.includes(buildFileMarker) || !pbx.includes(fileRefMarker)) {
    throw new Error(`Unexpected project.pbxproj layout at ${pbxPath}`)
  }

  const folder = resolve(targetDir) === resolve(iosRoot) ? '' : `${targetDirName}/`
  const child = (language) => `${stringsFileRefId(language)} /* ${language} */`
  // A project that was made with voice notes and is now built without them.
  for (const language of iosLanguages().filter((one) => !languages.includes(one))) {
    const id = stringsFileRefId(language)
    pbx = pbx.replace(new RegExp(`^.*${id}.*\\r?\\n`, 'gm'), '')
  }
  for (const language of languages) {
    if (pbx.includes(`${child(language)} = {`)) continue
    const fileRefEntry = `\t\t${child(language)} = {isa = PBXFileReference; lastKnownFileType = text.plist.strings; name = ${JSON.stringify(language).replace(/^"(\w+)"$/, '$1')}; path = "${folder}${language}.lproj/InfoPlist.strings"; sourceTree = SOURCE_ROOT; };`
    pbx = pbx.replace(fileRefMarker, `${fileRefMarker}\n${fileRefEntry}`)
  }

  if (!pbx.includes(`${KO_VARIANT_GROUP_ID} /* InfoPlist.strings */ = {`)) {
    const groupEntry = [
      `\t\t${KO_VARIANT_GROUP_ID} /* InfoPlist.strings */ = {`,
      '\t\t\tisa = PBXVariantGroup;',
      '\t\t\tchildren = (',
      ...languages.map((language) => `\t\t\t\t${child(language)},`),
      '\t\t\t);',
      '\t\t\tname = InfoPlist.strings;',
      '\t\t\tsourceTree = "<group>";',
      '\t\t};',
    ].join('\n')
    const variantMarker = '/* Begin PBXVariantGroup section */'
    if (pbx.includes(variantMarker)) {
      pbx = pbx.replace(variantMarker, `${variantMarker}\n${groupEntry}`)
    } else {
      const section = `${variantMarker}\n${groupEntry}\n/* End PBXVariantGroup section */\n`
      const before = '/* Begin XCBuildConfiguration section */'
      if (pbx.includes(before)) {
        pbx = pbx.replace(before, `${section}${before}`)
      } else {
        const fileRefEnd = '/* End PBXFileReference section */\n'
        const at = pbx.indexOf(fileRefEnd)
        if (at === -1) throw new Error(`Unexpected project.pbxproj layout at ${pbxPath}`)
        const insertAt = at + fileRefEnd.length
        pbx = pbx.slice(0, insertAt) + section + pbx.slice(insertAt)
      }
    }
    pbx = addToTargetGroup(pbx, targetDirName, `${KO_VARIANT_GROUP_ID} /* InfoPlist.strings */`)
  } else {
    const group = new RegExp(
      `(${KO_VARIANT_GROUP_ID} /\\* InfoPlist\\.strings \\*/ = \\{[^}]*?children = \\()([^)]*)`,
    )
    pbx = pbx.replace(group, (_, start, children) => {
      const missing = languages.filter((language) => !children.includes(child(language)))
      return `${start}${missing.map((language) => `\n\t\t\t\t${child(language)},`).join('')}${children}`
    })
  }

  if (!pbx.includes(`${KO_BUILD_FILE_ID} /* InfoPlist.strings in Resources */ = {`)) {
    const buildFileEntry = `\t\t${KO_BUILD_FILE_ID} /* InfoPlist.strings in Resources */ = {isa = PBXBuildFile; fileRef = ${KO_VARIANT_GROUP_ID} /* InfoPlist.strings */; };`
    pbx = pbx.replace(buildFileMarker, `${buildFileMarker}\n${buildFileEntry}`)
    const resourcesPhase = /(isa = PBXResourcesBuildPhase;[\s\S]*?files = \()/
    if (!resourcesPhase.test(pbx)) {
      throw new Error(`Could not locate PBXResourcesBuildPhase in ${pbxPath}`)
    }
    pbx = pbx.replace(
      resourcesPhase,
      `$1\n\t\t\t\t${KO_BUILD_FILE_ID} /* InfoPlist.strings in Resources */,`,
    )
  }

  // knownRegions is optional here: add to the list when it exists, and report when it does not.
  let knownRegions = false
  const regions = /(knownRegions = \()([^)]*)(\);)/.exec(pbx)
  if (regions) {
    knownRegions = true
    const missing = languages
      .filter((language) => !new RegExp(`(^|[\\s,(])"?${language}"?\\s*,`).test(regions[2]))
      .map((language) => `\n\t\t\t\t${/^\w+$/.test(language) ? language : `"${language}"`},`)
      .join('')
    pbx = pbx.replace(regions[0], () => `${regions[1]}${missing}${regions[2]}${regions[3]}`)
  }

  if (pbx === original) return { pbxprojPatched: false, knownRegions, pbxPath }
  writeFileSync(pbxPath, pbx, 'utf8')
  return { pbxprojPatched: true, knownRegions, pbxPath }
}

export function applyIosConfig(genRoot = GEN_DIR) {
  // Tauri 2 `tauri ios init --ci` outputs under `src-tauri/gen/apple/`.
  const appleRoot = join(genRoot, 'apple')
  const legacyIosRoot = join(genRoot, 'ios')
  const iosRoot = existsSync(appleRoot)
    ? appleRoot
    : existsSync(legacyIosRoot)
      ? legacyIosRoot
      : null
  if (!iosRoot) {
    return { applied: false, reason: 'gen/apple (or gen/ios) not initialized' }
  }

  const plistPath = findIosInfoPlist(iosRoot)
  if (!plistPath) {
    return { applied: false, reason: `Info.plist not found under ${iosRoot}` }
  }

  const voice = hasIosVoice()
  const fragment = iosInfo(voice)
  let plist = readFileSync(plistPath, 'utf8')
  if (plist.includes('NSLocalNetworkUsageDescription')) {
    throw new Error('NSLocalNetworkUsageDescription must not be present in Cycle 1 iOS Info.plist')
  }
  plist = replaceOrInsertBlock(
    plist,
    '<!-- IEUM_MOBILE_IOS_PLIST_START -->',
    '<!-- IEUM_MOBILE_IOS_PLIST_END -->',
    fragment,
    /<\/dict>\s*<\/plist>/,
  )
  plist = applyIosVoice(plist, voice)
  writeFileSync(plistPath, plist, 'utf8')

  const targetDir = dirname(plistPath)
  const entitlementsOut = join(targetDir, 'IeumOfficeMobile.entitlements')
  copyFileSync(join(NATIVE_CONFIG, 'ios', 'Entitlements.plist'), entitlementsOut)

  const privacyManifestOut = join(targetDir, 'PrivacyInfo.xcprivacy')
  writeFileSync(privacyManifestOut, iosPrivacyManifest(voice), 'utf8')
  const targetDirName = targetDir.split(/[\\/]/).pop() ?? ''
  const { pbxprojPatched } = wireIosPrivacyManifestInPbxproj(iosRoot, targetDir, targetDirName)

  // The home screen name and the microphone's reason: <language>.lproj/InfoPlist.strings as
  // localized resources. Korean is always there.
  const localizedStringsOut = join(targetDir, 'ko.lproj', 'InfoPlist.strings')
  const strings = iosStrings(voice)
  for (const language of iosLanguages().filter((one) => !strings.has(one))) {
    rmSync(join(targetDir, `${language}.lproj`), { recursive: true, force: true })
  }
  for (const [language, text] of strings) {
    const to = join(targetDir, `${language}.lproj`, 'InfoPlist.strings')
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(to, text, 'utf8')
  }
  const localized = wireIosLocalizedNameInPbxproj(iosRoot, targetDir, targetDirName, [
    ...strings.keys(),
  ])

  // Replace Tauri's default AppIcon.appiconset with IeumOffice's opaque 1024x1024 RGB icon.
  const brandAppIconSrc = join(NATIVE_CONFIG, 'ios', 'AppIcon.appiconset')
  let appIconOut = null
  if (existsSync(brandAppIconSrc)) {
    const rootCatalog = join(iosRoot, 'Assets.xcassets')
    const targetCatalog = join(targetDir, 'Assets.xcassets')
    const assetsDir = existsSync(rootCatalog)
      ? rootCatalog
      : existsSync(targetCatalog)
        ? targetCatalog
        : rootCatalog
    appIconOut = join(assetsDir, 'AppIcon.appiconset')
    rmSync(appIconOut, { recursive: true, force: true })
    mkdirSync(appIconOut, { recursive: true })
    cpSync(brandAppIconSrc, appIconOut, { recursive: true, force: true })
  }

  return {
    applied: true,
    plistPath,
    voice,
    entitlementsOut,
    privacyManifestOut,
    pbxprojPatched,
    localizedStringsOut,
    localizedNamePbxprojPatched: localized.pbxprojPatched,
    knownRegions: localized.knownRegions,
    appIconOut,
  }
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const target = process.argv[2] ?? 'all'
  const results = {}
  if (target === 'all' || target === 'android') {
    results.android = applyAndroidConfig()
  }
  if (target === 'all' || target === 'ios') {
    results.ios = applyIosConfig()
  }
  console.log(JSON.stringify(results, null, 2))
  if (target === 'android' && !results.android?.applied) {
    console.error(`Android native config injection failed: ${results.android?.reason}`)
    process.exit(1)
  }
  if (target === 'ios' && !results.ios?.applied) {
    console.error(`iOS native config injection failed: ${results.ios?.reason}`)
    process.exit(1)
  }
}
