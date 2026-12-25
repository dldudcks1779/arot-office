import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { applyIosConfig, hasIosVoice } from '../scripts/apply-native-config.mjs'
import { hasVoiceNotes, VOICE_NOTICES, voiceNotices } from '../config/tracks/voice'
import { compare, measure } from '../scripts/voice-test-sound.mjs'

const PLUGIN = join(__dirname, '../src-tauri/plugins/tauri-plugin-ieum-mobile')
const ANDROID = join(PLUGIN, 'android')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')

describe('voice notes in the Android project', () => {
  it('asks for the microphone only in builds with voice notes', () => {
    expect(read(ANDROID, 'src/main/AndroidManifest.xml')).not.toMatch(/RECORD_AUDIO|voice/i)
    const gradle = read(ANDROID, 'build.gradle.kts')
    expect(gradle).toContain('getByName("debug").manifest.srcFile("src/voice/AndroidManifest.xml")')
    expect(gradle).toMatch(
      /if \(voiceReleased\) \{\s*getByName\("release"\)\.manifest\.srcFile\("src\/voice\/AndroidManifest\.xml"\)/,
    )
    expect(gradle.match(/src\/voice/g)).toHaveLength(2)
    expect(JSON.parse(read(__dirname, '../voice-release.json'))).toEqual({
      released: expect.any(Boolean),
    })
  })

  it('records in a process of its own that outlives the app being swiped away', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    expect(manifest).toContain('android:process=":recorder"')
    expect(manifest).toContain('android:foregroundServiceType="microphone"')
    expect(manifest).toContain('android:stopWithTask="false"')
    expect(manifest).toContain('android:exported="false"')
    // Without this Google Play hides the app from devices that have no microphone.
    expect(manifest).toMatch(/android\.hardware\.microphone"\s+android:required="false"/)
  })

  it('writes notes down in another process, which Android calls data sync', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    const service = manifest.match(/<service[^>]*VoiceHearService[^>]*>/)![0]
    expect(service).toContain('android:process=":hearing"')
    expect(service).toContain('android:foregroundServiceType="dataSync"')
    expect(service).toContain('android:exported="false"')
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_DATA_SYNC')
  })

  it('puts up the notification of writing down and fetching only at its pace', () => {
    const at = 'src/main/java/com/ieumoffice/mobile/plugin/voice'
    const service = read(ANDROID, at, 'VoiceHearService.kt')
    // Android drops more than about five a second, and the bar stood still on a fast Wi‑Fi.
    expect(service.match(/\.show\(/g)).toHaveLength(1)
    expect(service).toMatch(
      /show = \{ notices\?\.let \{ it\.show\(it\.ongoing\(JSONObject\(shown\)\)\) \} \}/,
    )
    expect(service).toMatch(/shown = now\s+pace\.changed\(\)/)
    // How it ended is told apart from it, at once.
    expect(service).toContain('notices?.ended(line.getString("why")')
    const apart = read(ANDROID, at, 'NoticePace.kt').match(/APART_MS = ([\d_]+)L/)![1]
    expect(Number(apart.replaceAll('_', ''))).toBeGreaterThanOrEqual(1000)
  })

  it('puts a test sound in the microphone’s place in debug builds only', () => {
    const at = 'java/com/ieumoffice/mobile/plugin/voice/TestSound.kt'
    expect(read(ANDROID, 'src/release', at)).not.toMatch(/File\(|test-sound/)
    expect(read(ANDROID, 'src/debug', at)).toContain('voice/test-sound')
  })

  it('has every text in every language that has a file', () => {
    const names = (xml: string) =>
      [...xml.matchAll(/<string name="(\w+)">([^<]+)</g)].map((m) => [
        m[1],
        (m[2].match(/%\d\$s/g) ?? []).join(),
      ])
    const res = join(ANDROID, 'src/main/res')
    const english = names(read(res, 'values/ieum_voice.xml'))
    expect(english.length).toBeGreaterThan(30)
    // values-night holds the dark colors of the book camera, not a language.
    const languages = readdirSync(res).filter((d) => /^values-(?!night$)/.test(d))
    for (const dir of languages) {
      expect(names(read(res, dir, 'ieum_voice.xml')), dir).toEqual(english)
    }
  })

  it.each([
    ['voice', 'RecorderCore'],
    ['voice', 'SoundsCore'],
    ['hear', 'HearCore'],
  ])('names the native functions of %s as %s calls them', (crate, core) => {
    const kotlin = read(ANDROID, `src/main/java/com/ieumoffice/mobile/plugin/voice/${core}.kt`)
    const rust = read(PLUGIN, crate, 'src/android.rs')
    const called = [...kotlin.matchAll(/external fun (\w+)/g)].map((m) => m[1]).sort()
    const there = [
      ...rust.matchAll(/fn Java_com_ieumoffice_mobile_plugin_voice_([A-Za-z]+)_(\w+)/g),
    ]
    const cores = crate === 'voice' ? ['RecorderCore', 'SoundsCore'] : ['HearCore']
    expect([...new Set(there.map((m) => m[1]))].sort()).toEqual(cores)
    expect(
      there
        .filter((m) => m[1] === core)
        .map((m) => m[2])
        .sort(),
    ).toEqual(called)
  })

  const kotlin = (name: string) =>
    read(ANDROID, `src/main/java/com/ieumoffice/mobile/plugin/voice/${name}.kt`)

  it('takes a recording that ended without the app for ended only by its own word', () => {
    expect(kotlin('VoiceFolders')).toContain('JSONObject(told).optString("state") == "finished"')
    // Looked at when the app begins, and settled when going on is refused, whoever asked for it.
    expect(kotlin('IeumVoicePlugin')).toMatch(/link\.connect\(\)\s+link\.lookForEnd\(\)/)
    const link = kotlin('RecorderLink')
    expect(link).toMatch(/VoiceFolders\.isFinished\(context, session\)\) return@thread/)
    const begin = link.slice(link.indexOf('fun begin('), link.indexOf('fun send('))
    expect(begin).toContain('if (refusal == "closed") settled(session)')
    expect(begin.indexOf('settled(session)')).toBeLessThan(begin.indexOf('done(refusal)'))
  })

  it('leaves the word of how a recording ended until the next one begins', () => {
    const notices = kotlin('RecorderNotices')
    const body = (of: string, name: string) =>
      of.slice(of.indexOf(`fun ${name}(`)).match(/^[\s\S]*?\n {4,8}\}/)![0]
    expect(body(notices, 'clearAlerts')).not.toContain('ENDED')
    expect(body(notices, 'clearEnded')).toContain('cancel(ENDED, ID)')
    // The app settles a recording that ended without it, and that takes only the others away.
    expect(body(kotlin('RecorderLink'), 'settled')).toContain('.clearAlerts()')
    const callers = readdirSync(join(ANDROID, 'src/main/java/com/ieumoffice/mobile/plugin/voice'))
      .map((file) => file.replace('.kt', ''))
      .flatMap(
        (name) =>
          kotlin(name)
            .match(/\.clearEnded\(\)/g)
            ?.map(() => name) ?? [],
      )
    expect(callers).toEqual(['VoiceRecorderService'])
    expect(kotlin('VoiceRecorderService')).toMatch(
      /fun run\(\) \{\s+\/\/ As long[\s\S]{0,500}?notices\.clearAlerts\(\)\s+notices\.clearEnded\(\)/,
    )
    const ended = body(notices, 'ended')
    expect(notices).toContain('post(if (reason == "person") FINISHED else ENDED, ')
    // One that nobody finished is not said to be finished.
    expect(ended).toMatch(/"disk" -> said\(R\.string\.ieum_voice_ended_disk,/)
    expect(ended).toMatch(/"person" -> said\(R\.string\.ieum_voice_ended,/)
    expect(ended).toMatch(/else -> said\(R\.string\.ieum_voice_open_app,/)
  })

  it('takes back that a person finished it once the app has it, but not before somebody sees the app', () => {
    const notices = kotlin('RecorderNotices')
    const link = kotlin('RecorderLink')
    const body = (of: string, name: string) =>
      of.slice(of.indexOf(`fun ${name}(`)).match(/^[\s\S]*?\n {4}\}/)![0]
    expect(body(notices, 'clearAlerts')).not.toContain('FINISHED')
    // Afterwards it would ask to save a note that is saved, or gone.
    expect(body(notices, 'clearFinished')).toContain('cancel(FINISHED, ID)')
    // [Finish] in the notification: the app takes the recording in behind the locked screen.
    expect(body(link, 'settled')).toMatch(
      /if \(inFront\) \w+\.clearFinished\(\) else tookIn = true/,
    )
    expect(body(link, 'front')).toMatch(
      /if \(!inFront\) return\s+if \(tookIn\) \{\s+tookIn = false\s+RecorderNotices\(context, language\)\.clearFinished\(\)/,
    )
    // And the next recording takes it back, whoever took the last one in.
    expect(kotlin('VoiceRecorderService')).toMatch(
      /notices\.clearEnded\(\)\s+notices\.clearFinished\(\)/,
    )
  })

  it('posts what still holds when the app is left, but not what was posted before', () => {
    const service = kotlin('VoiceRecorderService')
    expect(service).toMatch(
      /private fun appLeft\(\) \{\s+inFront = false[\s\S]*?hands\.post \{ running\.tellStanding\(\) \}/,
    )
    // On every way out: the app goes to the back, is swiped away, or dies.
    expect(service).toContain('if (!inFront) return appLeft()')
    expect(service).toContain('override fun onTaskRemoved(rootIntent: Intent?) = appLeft()')
    expect(service).toContain('override fun onCallbackDied(callback: IVoiceWatcher) = appLeft()')
    expect(service).toContain(
      'standing().filter { it.getString("type") !in posted }.forEach(::alert)',
    )
    expect(service).toContain('posted.retainAll(types)')
  })

  it('takes a notice for posted on both phones only when it was, not when a screen showed it', () => {
    const swift = read(PLUGIN, 'ios/Voice/Sources/IeumVoice/VoiceRecorder.swift')
    expect(swift).toContain('notices.filter { !posted.contains(')
    expect(swift).toContain('posted.formIntersection(standing)')
    // The one place that adds to it is the one that posts.
    expect(swift.match(/posted\.(insert|formUnion)|posted = /g)).toEqual(['posted.insert'])
    expect(swift).toMatch(/posted\.insert\(type\)\s+put\(type, type,/)
    const service = kotlin('VoiceRecorderService')
    expect(service.match(/posted(\.add| \+=)/g)).toEqual(['posted +='])
    expect(service).toMatch(/posted \+= notice\.getString\("type"\)\s+notices\.alert\(notice\)/)
  })

  it('opens sound files away from the app and the recorder', () => {
    const manifest = read(ANDROID, 'src/voice/AndroidManifest.xml')
    const service = manifest.match(/<service[^>]*VoiceSoundsService[^>]*>/)![0]
    expect(service).toContain('android:process=":hearing"')
    expect(service).toContain('android:exported="false"')
    const kotlin = join(ANDROID, 'src/main/java/com/ieumoffice/mobile/plugin/voice')
    const callers = readdirSync(kotlin).filter((f) => /SoundsCore\.\w+\(/.test(read(kotlin, f)))
    expect(callers).toEqual(['VoiceSoundsService.kt'])
  })
})

describe('voice notes in the iPhone project', () => {
  const VOICE = join(PLUGIN, 'ios/Voice')
  const names = (text: string, pattern: RegExp) =>
    [...new Set([...text.matchAll(pattern)].map((m) => m[1]))].sort()
  /** What the linker keeps of the two libraries. */
  const linked = [
    ...read(PLUGIN, 'voice_libraries.rs').matchAll(/functions: &\[([^\]]+)\]/g),
  ].flatMap((m) => names(m[1], /"(\w+)"/g))
  let made: string | undefined

  afterEach(() => {
    delete process.env.IEUM_IOS_VOICE_TEST
    if (made) rmSync(made, { recursive: true, force: true })
    made = undefined
  })

  function infoPlist() {
    const app = join(made!, 'apple/ieumoffice-mobile_iOS')
    mkdirSync(app, { recursive: true })
    const path = join(app, 'Info.plist')
    return {
      write: () => writeFileSync(path, '<plist version="1.0">\n<dict>\n</dict>\n</plist>\n'),
      apply: () => {
        const { voice } = applyIosConfig(made)
        return { voice, text: readFileSync(path, 'utf8') }
      },
    }
  }

  it('asks for the microphone only in builds with voice notes', () => {
    const { released } = JSON.parse(read(__dirname, '../voice-release.json'))
    expect(hasIosVoice({})).toBe(released)
    expect(hasIosVoice({ IEUM_IOS_VOICE_TEST: '1' })).toBe(true)
    expect(() => hasIosVoice({ IEUM_IOS_VOICE_TEST: 'yes' })).toThrow()

    made = mkdtempSync(join(tmpdir(), 'ieum-ios-voice-'))
    const plist = infoPlist()
    plist.write()
    process.env.IEUM_IOS_VOICE_TEST = '1'
    plist.apply()
    const on = plist.apply()
    expect(on.voice).toBe(true)
    expect(on.text.match(/NSMicrophoneUsageDescription/g)).toHaveLength(1)
    expect(on.text).toMatch(
      /<key>UIBackgroundModes<\/key>\s*<array>\s*<string>audio<\/string>\s*<\/array>/,
    )
    // The files it opens: our own type, named once and used once.
    expect(on.text.match(/com\.ieumoffice\.voicenote/g)).toHaveLength(2)
    expect(on.text.match(/<key>CFBundleDocumentTypes<\/key>/g)).toHaveLength(1)
    const app = join(made, 'apple/ieumoffice-mobile_iOS')
    expect(read(app, 'ko.lproj/InfoPlist.strings')).toMatch(
      /CFBundleName[\s\S]*"NSMicrophoneUsageDescription" = "/,
    )
    // Apple takes no app that uses these without a reason.
    const reasons = read(app, 'PrivacyInfo.xcprivacy')
    for (const reason of ['C617.1', 'CA92.1', 'E174.1', '35F9.1']) {
      expect(reasons.match(new RegExp(reason.replace('.', '\\.'), 'g')), reason).toHaveLength(1)
    }
    if (released) return
    // Going back leaves nothing behind, or the store would ask what the app records.
    delete process.env.IEUM_IOS_VOICE_TEST
    plist.apply()
    expect(without()).toEqual(TODAY)
  })

  /** Every text file that the script has written into the Xcode project, by its path. */
  function without() {
    const files = readdirSync(made!, { recursive: true, encoding: 'utf8' })
      .map((path) => path.replaceAll('\\', '/'))
      .filter((path) => /\.(plist|strings|xcprivacy|entitlements)$/.test(path))
      .sort()
    return Object.fromEntries(
      files.map((path) => [path, createHash('sha256').update(read(made!, path)).digest('hex')]),
    )
  }

  /**
   * What the app has without voice notes, on an empty project: what the App Store had at `61fb23859`
   * of `main`, and since then the book camera's texts in every language. Whoever changes one of them
   * for another reason takes the new hash after a look that no microphone is in it.
   */
  const TODAY = {
    'apple/ieumoffice-mobile_iOS/IeumOfficeMobile.entitlements':
      '66daadcb1b7f6084a84f60192e8b36d118f90076bf69e67a37565c21ad6f1ed2',
    'apple/ieumoffice-mobile_iOS/Info.plist':
      'a9c7f000d4e80674b0695eefeb2136a60c9cdf55db8c48880053d45ea5b12c2d',
    'apple/ieumoffice-mobile_iOS/PrivacyInfo.xcprivacy':
      '732cafe1763591c57de7b646f211088695ca61e567ba810d715e4c51830ed7b2',
    'apple/ieumoffice-mobile_iOS/ar.lproj/InfoPlist.strings':
      '78df315080703730647872b7ebb16f665106fe283165f71a7fd27fb3bb5030b9',
    'apple/ieumoffice-mobile_iOS/cs.lproj/InfoPlist.strings':
      'd8add0c0b7389d803bdd992da82ab654d4e96225e6e46b4e8f93af658fdc2317',
    'apple/ieumoffice-mobile_iOS/de.lproj/InfoPlist.strings':
      '8c5c26603a6a0b2b0c72c5e8ac0eeab5c1d96f71dcf1be97c5dbbee02e644fb4',
    'apple/ieumoffice-mobile_iOS/en.lproj/InfoPlist.strings':
      '62fb901d91bbe2548b1775d94c68e78b3b433f62e23d898df809990fab388f31',
    'apple/ieumoffice-mobile_iOS/es.lproj/InfoPlist.strings':
      'c59356d2cc4b6b9d82475911d8c5bb07fec4fa4dac828f5381578973a0161825',
    'apple/ieumoffice-mobile_iOS/fr.lproj/InfoPlist.strings':
      '8329d79a5e057efa987884b3019d2322f0d4ff35612b529ed2c9a30b43d6cae6',
    'apple/ieumoffice-mobile_iOS/he.lproj/InfoPlist.strings':
      '7ea7d0997f7e9349e2fe247587bb1f653b6ab2054edc6e2f53e7d71ff8dde1d0',
    'apple/ieumoffice-mobile_iOS/hi.lproj/InfoPlist.strings':
      '92c03ee5488728726bcd1f346ec15605f21f7cef627022e4f7ee137a46d91511',
    'apple/ieumoffice-mobile_iOS/id.lproj/InfoPlist.strings':
      '9ce210e7cef9a1ce90374d9fd31da98ea16ec965f06e4db70ee5a7609be5ece8',
    'apple/ieumoffice-mobile_iOS/it.lproj/InfoPlist.strings':
      'de36f7a3578f41f93d3c4bd2c7a8a15ed8aeb12678cd1c5b705bba21ad094182',
    'apple/ieumoffice-mobile_iOS/ja.lproj/InfoPlist.strings':
      '470dd463a5fecfb958c16aceae6bea683a7768561f2104adf055fb9bbdbcfd9d',
    'apple/ieumoffice-mobile_iOS/ko.lproj/InfoPlist.strings':
      'd508f32a62d9b6f2d5afe139a3ea28c7fd9c323e4b0bb03f7722b9a52f04c53e',
    'apple/ieumoffice-mobile_iOS/ms.lproj/InfoPlist.strings':
      '0e188dedf01da21f3ae0084cb8829484e06cef6f3b55ded74a9bd08f5c5a387c',
    'apple/ieumoffice-mobile_iOS/nl.lproj/InfoPlist.strings':
      'b22c49a49c8b1d917dff168bb8581e3f37ec404f063ed0a9b14e450510b3a534',
    'apple/ieumoffice-mobile_iOS/pl.lproj/InfoPlist.strings':
      '006e8a1b7b89c89d01f0d6bf641ee9d691f5f6d4ba24b946e024ff4eb19b149f',
    'apple/ieumoffice-mobile_iOS/pt.lproj/InfoPlist.strings':
      '6228b824cdf8bc74e52fe374a6c232e8f5ff8fc439c00d3447b5ed15a21c1587',
    'apple/ieumoffice-mobile_iOS/ru.lproj/InfoPlist.strings':
      'be297fe9a111399abf856229238bed8d945403d80c7e1b77319158405b6cc905',
    'apple/ieumoffice-mobile_iOS/th.lproj/InfoPlist.strings':
      'e7b7f5252536bc692d5c4c88b7b6015dff7cf800b559be8ca716a1abc818d139',
    'apple/ieumoffice-mobile_iOS/tr.lproj/InfoPlist.strings':
      'fd38b09e2857bd3b5ccd354d8e972ff47dc7da8cdfdd308d86824ad62635c991',
    'apple/ieumoffice-mobile_iOS/vi.lproj/InfoPlist.strings':
      '62b38aea42e30803cc3cbc390145cc8f475ec0042d2083fce39c7f7dd2c4115c',
    'apple/ieumoffice-mobile_iOS/zh-Hans.lproj/InfoPlist.strings':
      '860d05096346c70eb4e4e85ba70425f9645d0822354a00173a22a24e7f2f41b7',
    'apple/ieumoffice-mobile_iOS/zh-Hant.lproj/InfoPlist.strings':
      '39a8dd6738c70fdf129c4737ff18a6b609c394836929f08d777e8a186f18513c',
  }

  it('changes nothing in a build without them', () => {
    if (hasIosVoice({})) return
    made = mkdtempSync(join(tmpdir(), 'ieum-ios-voice-'))
    infoPlist().write()
    applyIosConfig(made)
    expect(without()).toEqual(TODAY)
  })

  it('says that a recording is finished only when a person finished it', () => {
    const swift = read(VOICE, 'Sources/IeumVoice/VoiceRecorder.swift')
    const over = swift.slice(
      swift.indexOf('private func over('),
      swift.indexOf('private func listen('),
    )
    expect(over).toMatch(/case "disk": put\("ended", "ended-disk"\)/)
    expect(over).toMatch(/case "person": put\("ended", "ended"\)/)
    // The words of Android: the title says that it stopped, the text that nothing is lost.
    expect(over).toMatch(
      /default:[\s\S]*?VoiceNote\(\s*title: texts\("open-app"\), text: texts\("ended-disk-text"\)/,
    )
    expect(over.match(/"ended"\)/g)).toHaveLength(1)
  })

  it('keeps in front only the notification that a recording ended by itself, and only in the list', () => {
    const plugin = read(PLUGIN, 'ios/Sources/IeumVoicePlugin.swift')
    const present = plugin.slice(plugin.indexOf('willPresent notification'))
    expect(present).toMatch(
      /let ended = notification\.request\.identifier == SystemBoard\.prefix \+ "ended"\s+completionHandler\(ended \? \[\.list\] : \[\]\)/,
    )
    // The name it is put up under.
    expect(read(VOICE, 'Sources/IeumVoice/VoiceBoard.swift')).toContain(
      'let id = Self.prefix + key',
    )
  })

  it('compiles them into no other build', () => {
    const own = ['IeumVoicePlugin.swift', 'IeumHearingPlugin.swift']
    for (const file of own) {
      expect(read(PLUGIN, 'ios/Sources', file)).toMatch(/^#if IEUM_VOICE\r?\n[\s\S]*#endif\r?\n$/)
    }
    const sources = readdirSync(join(PLUGIN, 'ios/Sources')).filter((f) => !own.includes(f))
    for (const file of sources) {
      expect(read(PLUGIN, 'ios/Sources', file), file).not.toMatch(/requestRecordPermission|AVAudio/)
    }
    const manifest = read(PLUGIN, 'ios/Package.swift')
    expect(manifest).toContain('Context.environment["IEUM_VOICE"] == "1"')
    expect(read(VOICE, 'Sources/IeumVoice/TestInput.swift')).toMatch(/^#if DEBUG\r?\n/)
  })

  it.each([
    ['voice', 'ieum_voice'],
    ['hear', 'ieum_hear'],
  ])('names the same functions of %s in Rust, in the header and for the linker', (crate, name) => {
    const rust = names(read(PLUGIN, crate, 'src/c_api.rs'), /extern "C" fn (\w+)/g).filter((n) =>
      n.startsWith(name),
    )
    expect(rust.length).toBeGreaterThan(5)
    const header = read(VOICE, `Sources/CIeumVoice/include/${name}.h`)
    expect(names(header, /(ieum_\w+)\(/g)).toEqual(rust)
    expect(linked.filter((n) => n.startsWith(name))).toEqual(rust)
  })

  it('names the functions that open sound files where they are called, in the app’s Rust', () => {
    const own = (list: string[]) => list.filter((n) => n.startsWith('ieum_sounds'))
    const rust = own(names(read(PLUGIN, 'voice/src/c_api.rs'), /extern "C" fn (\w+)/g))
    expect(rust).toHaveLength(5)
    expect(own(names(read(PLUGIN, 'src/sounds.rs'), /^ {8}fn (\w+)\(/gm))).toEqual(rust)
    expect(own(linked)).toEqual(rust)
  })
})

describe('the licenses of what writes notes down', () => {
  it('come along only where there are voice notes', () => {
    // Release builds as the switch says, debug builds always.
    const { released } = JSON.parse(read(__dirname, '../voice-release.json'))
    expect(hasVoiceNotes({})).toBe(released)
    expect(hasVoiceNotes({ TAURI_ENV_DEBUG: 'false' })).toBe(released)
    expect(hasVoiceNotes({ TAURI_ENV_DEBUG: 'true' })).toBe(true)
  })

  it('come with the app', () => {
    const texts = voiceNotices()
    const named = [
      'transcribe.cpp',
      'ggml',
      'miniz',
      'Silero',
      'Cohere Labs',
      'OpenMDW',
      'Nemotron',
      'Xiph.Org, Skype Limited',
      'Mozilla Foundation',
      'claxon',
      'lewton',
      'TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION',
    ]
    for (const name of named) expect(texts, name).toContain(name)
    expect(VOICE_NOTICES).toMatch(/\.txt$/)
    // The text of the version that is built.
    const version = read(PLUGIN, 'hear/Cargo.toml').match(
      /transcribe-cpp = \{ version = "=([\d.]+)"/,
    )![1]
    expect(texts).toContain(`transcribe.cpp-${version}`)
  })

  it('name every crate that is linked, in the version that is built', () => {
    // Build scripts, macros, tests and Windows: nothing of them is in the app.
    const elsewhere =
      /^(cc|cmake|find-msvc-tools|pkg-config|shlex|version_check|proc-macro2|quote|syn|unicode-ident|jni-sys-macros|serde_derive|thiserror-impl|tempfile|bitflags|errno|fastrand|getrandom|linux-raw-sys|once_cell|r-efi|rustix|same-file|walkdir|winapi-util|windows.*)$/
    const listed = [
      ...read(__dirname, '../licenses/voice-crates.txt').matchAll(/^ {2}(\S+ \S+) {2}—/gm),
    ].map(([, crate]) => crate!)
    const locked = ['voice', 'hear'].flatMap((folder) =>
      [
        ...read(PLUGIN, folder, 'Cargo.lock').matchAll(
          /name = "(.+)"\r?\nversion = "(.+)"\r?\nsource/g,
        ),
      ]
        .filter(([, name]) => !elsewhere.test(name!))
        .map(([, name, version]) => `${name} ${version}`),
    )
    // Out of date? node apps/mobile/scripts/gen-voice-licenses.mjs
    expect(listed.sort()).toEqual([...new Set(locked)].sort())
  })
})

describe('the ruler for missing sound', () => {
  /** The tone of TestSound.kt, captured from `ms` on. */
  const tone = (ms: number, lengthMs: number) =>
    Int16Array.from({ length: lengthMs * 16 }, (_, i) => {
      const t = (ms / 1000 + i / 16_000) % 10
      return Math.sin(2 * Math.PI * (400 * t + 80 * t * t)) * 12_000
    })
  const join16 = (...parts: Int16Array[]) => Int16Array.from(parts.flatMap((p) => [...p]))

  it('finds nothing in a whole recording', () => {
    const { jumps, unread } = measure(tone(3_456, 14_000))
    expect(jumps).toEqual([])
    // only where the tone begins anew
    expect(unread).toEqual([{ fromMs: 6_500, toMs: 6_600 }])
  })

  it('finds a hole of 40 ms and tells it from a gap that is written down', () => {
    const sound = join16(tone(1_000, 4_000), tone(5_040, 4_000), tone(12_240, 3_000))
    const measured = measure(sound)
    expect(measured.jumps.map((j) => j.missingMs)).toEqual([40, 3_200])
    const { places, wrong } = compare({ ...noted([8_000, 3_200]), durationMs: 11_000 }, measured)
    expect(places).toHaveLength(2)
    expect(wrong).toMatchObject([{ writtenMs: 0, foundMs: 40 }])
  })

  const noted = (...gaps: [atMs: number, lengthMs: number][]) => ({
    durationMs: 3_000,
    gaps: gaps.map(([atMs, lengthMs]) => ({ atMs, lengthMs, reason: 'call' })),
  })
  /** Three seconds with these holes, measured. Each takes a while: it is done once for every sound. */
  const measuredWith = (holes: [atMs: number, lengthMs: number][]) => {
    const parts: Int16Array[] = []
    let [at, lost] = [0, 0]
    for (const [atMs, lengthMs] of holes) {
      parts.push(tone(at + lost, atMs - at))
      ;[at, lost] = [atMs, lost + lengthMs]
    }
    parts.push(tone(at + lost, 3_000 - at))
    return measure(join16(...parts))
  }
  /** What is wrong with a note of three seconds with these holes, when its gaps say something else. */
  const wrongWith = (holes: [atMs: number, lengthMs: number][], note: ReturnType<typeof noted>) =>
    compare(note, measuredWith(holes)).wrong

  it('finds that more is missing than a gap says', () => {
    expect(wrongWith([[1_000, 16]], noted([1_000, 16]))).toEqual([])
    expect(wrongWith([[1_000, 500]], noted([1_000, 16]))).toMatchObject([
      { writtenMs: 16, foundMs: 500 },
    ])
    // and that less is: the note would be longer than the time it was recorded in
    expect(wrongWith([], noted([1_000, 40]))).toMatchObject([{ writtenMs: 40, foundMs: 0 }])
  })

  it('finds a hole right behind a gap that is written down', () => {
    for (let behind = 20; behind <= 200; behind += 30) {
      const holes: [number, number][] = [
        [1_000, 700],
        [1_000 + behind, 40],
      ]
      const measured = measuredWith(holes)
      expect(compare(noted(holes[0], holes[1]), measured).wrong, `${behind}`).toEqual([])
      expect(compare(noted(holes[0]), measured).wrong, `${behind}`).toHaveLength(1)
    }
  })

  // The other app took the microphone just as the recording ended (seen on a simulator).
  it('does not look for a gap at the very end, but for one before it', () => {
    const sound = measure(tone(0, 1_000))
    const atEnd = { durationMs: 1_000, gaps: [{ atMs: 1_000, lengthMs: 113, reason: 'call' }] }
    expect(compare(atEnd, sound).wrong).toEqual([])
    const before = { ...atEnd, gaps: [{ atMs: 800, lengthMs: 113, reason: 'call' }] }
    expect(compare(before, sound).wrong).toMatchObject([{ writtenMs: 113, foundMs: 0 }])
  })

  // The last window over two small holes was read 16 and 20 ms off, though the clock showed that just
  // the gaps written down were missing. Nothing after it can agree.
  it('takes a last window over written holes for one it could not read, and tells more', () => {
    const holes = { durationMs: 1_109, gaps: noted([1_006, 3], [1_063, 3]).gaps }
    const misread = (missingMs: number) => ({
      jumps: [],
      unread: [],
      doubtful: [{ atMs: 1_000, missingMs }],
    })
    expect(compare(holes, misread(21.7)).wrong).toEqual([])
    expect(compare(holes, misread(21.7)).doubted).toHaveLength(1)
    expect(compare(holes, misread(9_984)).wrong).toEqual([])
    // More than that is a hole, and so is a jump there with no gap written in it.
    expect(compare(holes, misread(506)).wrong).toMatchObject([{ writtenMs: 6, foundMs: 506 }])
    const sound = measure(join16(tone(0, 1_000), tone(1_500, 100)))
    expect(sound.jumps).toEqual([])
    expect(sound.doubtful).toHaveLength(1)
    expect(sound.doubtful?.[0]?.missingMs).toBeCloseTo(500, 0)
    const [hole, ...more] = compare({ durationMs: 1_100, gaps: [] }, sound).wrong
    expect(more).toEqual([])
    expect(hole!.foundMs).toBeCloseTo(500, 0)
    // One that the next window agrees with is a jump.
    const longer = measure(join16(tone(0, 1_000), tone(1_500, 200)))
    expect(longer.jumps).toEqual([{ atMs: 1_000, missingMs: 500 }])
  })

  it('says what it could not measure', () => {
    const sound = join16(tone(0, 4_000), new Int16Array(3 * 16_000))
    const { wrong, unread } = compare({ ...noted([4_000, 700]), durationMs: 7_000 }, measure(sound))
    expect(wrong).toEqual([])
    expect(unread).toEqual([{ fromMs: 4_000, toMs: 7_000 }])
  })

  // Found late, it would look like another hole that nobody wrote down.
  it('finds a small hole where it is, whatever the pitch there', () => {
    for (let ms = 0; ms < 10_000; ms += 731) {
      const sound = join16(tone(ms, 1_005), tone(ms + 1_021, 3_000))
      const [jump, ...more] = measure(sound).jumps
      expect(more).toEqual([])
      expect(Math.abs(jump.missingMs - 16)).toBeLessThan(2)
      expect([1_000, 1_100]).toContain(jump.atMs)
    }
  })
})
