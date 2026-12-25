/** Every language says the same, in its own words. */
import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import type { GapReason } from '@genoffice/voice-note'
import { strings } from '../src/renderer/i18n/strings'
import { labels } from '../src/shared/i18n/labels'
import { notices } from '../src/shared/i18n/notices'
import { noteLabels } from '../src/shared/labels'

const holes = (text: string) => [...new Set(text.match(/\{\w+\}/g))].sort()
/** Only Korean puts a particle after the names. */
const KOREAN_ONLY = ['{topic}']
type Table = Record<string, Record<string, string>>

describe.each([
  ['the page', strings as Table],
  ['the notices', notices as Table],
  ['the words for a note', labels as Table],
])('%s', (_, table) => {
  it.each(LANGS)('is complete in %s', (lang) => {
    for (const [key, english] of Object.entries(table.en!)) {
      const text = table[lang]![key]!
      expect(text.trim(), key).not.toBe('')
      expect(
        holes(text).filter((hole) => !KOREAN_ONLY.includes(hole)),
        key,
      ).toEqual(holes(english))
      // Units and names of formats may be the same; a sentence may not.
      const words = english.replace(/\{\w+\}/g, '').match(/\p{L}{3,}/gu) ?? []
      if (lang !== 'en' && words.length > 2) expect(text, key).not.toBe(english)
    }
  })
})

it('names the buttons that a text speaks of as they are called', () => {
  for (const lang of LANGS) {
    const t = strings[lang]
    const named = (text: string) =>
      text.match(/[[［]([^\]］]+)[\]］]/g)?.map((one) => one.slice(1, -1))
    expect(named(t.noItems), lang).toEqual([t.addMarkHere])
    for (const text of [t.settleNew, t.modelsLater]) expect(named(text), lang).toEqual([t.later])
    expect(named(t.settleAdded), lang).toEqual([t.save, t.later])
  }
})

it('says how long a gap is and why, in the language of the screen', () => {
  const gap = (lang: 'ko' | 'en' | 'de', ms: number, reason: GapReason | null) =>
    noteLabels(lang).gap(ms, reason)
  expect(gap('ko', 190_000, 'call')).toBe('3분 끊김 (전화)')
  expect(gap('en', 4_000, null)).toBe('4 s missing')
  expect(gap('de', 190_000, 'sleep')).toBe('3 Min. fehlen (Ruhezustand)')
  expect(gap('ko', 5, 'append')).toBe('이어서 녹음')
})
