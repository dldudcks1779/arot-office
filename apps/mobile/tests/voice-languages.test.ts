// Voice notes say the same in every language: on the screen, in notifications and where a phone
// asks for the microphone.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LANGS, type Lang } from '@genoffice/i18n'
import { voiceStrings } from '../src/renderer/i18n/voice'

const ROOT = resolve(__dirname, '..')
const PLUGIN = join(ROOT, 'src-tauri/plugins/tauri-plugin-ieum-mobile')
const read = (...path: string[]) => readFileSync(join(...path), 'utf8')
type Table = Record<string, string>
const strings = voiceStrings as unknown as Record<Lang, Table>

const holes = (text: string) => [...new Set(text.match(/\{\w*\}|%1\$s/g))].sort()
/** Only Korean puts a particle after a name. */
const KOREAN_ONLY = ['{topic}', '{into}']
const saysTheSame = (table: Table, english: Table, lang: Lang) => {
  expect(Object.keys(table)).toEqual(Object.keys(english))
  for (const [key, text] of Object.entries(english)) {
    const said = table[key]!
    expect(said.trim(), key).not.toBe('')
    expect(
      holes(said).filter((hole) => !KOREAN_ONLY.includes(hole)),
      key,
    ).toEqual(holes(text))
    const words = text.replace(/\{\w*\}/g, '').match(/\p{L}{3,}/gu) ?? []
    if (lang !== 'en' && words.length > 2) expect(said, key).not.toBe(text)
  }
}

/** Android keeps the old names of two languages, and the script of Chinese apart. */
const FOLDERS: Partial<Record<Lang, string>> = {
  en: 'values',
  he: 'values-iw',
  id: 'values-in',
  'zh-TW': 'values-zh-rTW',
}
const notifications = (lang: Lang): Table => {
  const folder = FOLDERS[lang] ?? `values-${lang}`
  const xml = read(PLUGIN, 'android/src/main/res', folder, 'ieum_voice.xml')
  return Object.fromEntries(
    [...xml.matchAll(/<string name="(\w+)">([^<]*)</g)].map((m) => [m[1], m[2]]),
  )
}

const SOURCES = join(PLUGIN, 'ios/Voice/Sources/IeumVoice')
const swift = read(SOURCES, 'VoiceTexts.swift') + read(SOURCES, 'VoiceTextsInOtherLanguages.swift')
const onIphone = (lang: Lang): Table => {
  const name = new RegExp(`"${lang}": (\\w+)`).exec(swift)![1]
  const table = new RegExp(
    `static let ${name}(?:: \\[String: String\\])? = \\[([\\s\\S]*?)\\n    \\]`,
  )
  return Object.fromEntries(
    [...table.exec(swift)![1]!.matchAll(/"([\w-]+)":\s*"([^"]*)"/g)].map((m) => [m[1], m[2]]),
  )
}

describe.each(LANGS)('in %s', (lang) => {
  const t = strings[lang]

  it('the screens are complete', () => saysTheSame(t, strings.en, lang))

  it('a text calls a button what it is called', () => {
    const named = (text: string) =>
      text.match(/[[［]([^\]］]+)[\]］]/g)?.map((one) => one.slice(1, -1))
    expect(named(t.voiceOnlyThisTurn!)).toEqual([t.voiceSpeakersShort])
    expect(named(t.voiceNoItems!)).toEqual([t.voiceMark])
    expect(named(t.voiceSettleNew!)).toEqual([t.voiceLater])
    expect(named(t.voiceSettleAdded!)).toEqual([t.voiceSave, t.voiceLater])
  })

  it('the notifications are complete', () => {
    const said = notifications(lang)
    saysTheSame(said, notifications('en'), lang)
    // Android reads a bare one as a mark of its own.
    for (const text of Object.values(said)) expect(text).not.toMatch(/(^|[^\\])['"]/)
    // The screen says what the notification will show.
    expect(t.voiceStaysAndroid).toContain(said.ieum_voice_recording)
    // The app and the notification may both say it.
    expect(t.voiceEndedDisk).toBe(said.ieum_voice_ended_disk)
    expect(t.voiceEndedDisk).toBe(onIphone(lang)['ended-disk'])

    saysTheSame(onIphone(lang), onIphone('en'), lang)
  })

  it('says why it asks for the microphone, the same on an iPhone and a Mac', () => {
    const asked = (text: string) => /^"NSMicrophoneUsageDescription" = "([^"]+)";$/m.exec(text)![1]
    const apple = { zh: 'zh-Hans', 'zh-TW': 'zh-Hant' }[lang as string] ?? lang
    const native = join(ROOT, 'native-config/ios')
    const iphone =
      lang === 'en' // It stands in voice-fragment.plist.
        ? /<string>(The microphone [^<]+)</.exec(read(native, 'voice-fragment.plist'))![1]
        : asked(read(native, `${apple}.lproj/InfoPlist.voice.strings`))
    const folders = {
      zh: ['zh_CN'],
      'zh-TW': ['zh_TW'],
      pt: ['pt_BR', 'pt_PT'],
      es: ['es', 'es_419'],
    }
    for (const mac of folders[lang as 'zh'] ?? [lang]) {
      const strings = resolve(ROOT, '../shell/build/mac-info-strings', `${mac}.lproj`)
      expect(asked(read(strings, 'InfoPlist.strings')), mac).toBe(iphone)
    }
    if (lang === 'en') expect(read(ROOT, '../shell/voice-packaging.cjs')).toContain(iphone)
  })
})

it('has no language that the app does not have', () => {
  const folders = readdirSync(join(PLUGIN, 'android/src/main/res')).filter((name) =>
    existsSync(join(PLUGIN, 'android/src/main/res', name, 'ieum_voice.xml')),
  )
  expect(folders.sort()).toEqual(LANGS.map((lang) => FOLDERS[lang] ?? `values-${lang}`).sort())
})

it('takes every language of the app on Android, and nothing else such as "auto"', () => {
  const kotlin = read(
    PLUGIN,
    'android/src/main/java/com/ieumoffice/mobile/plugin/voice/RecorderNotices.kt',
  )
  const set = kotlin.match(/val LANGUAGES = setOf\(([^)]*)\)/)![1]!
  const taken = [...set.matchAll(/"([a-z]+)"/g)].map((m) => m[1]!)
  // What Locale.forLanguageTag gives as the language of each, old Android names included.
  const bases = LANGS.map((lang) => lang.split('-')[0]!)
  expect(new Set(taken)).toEqual(new Set([...bases, 'iw', 'in']))
})
