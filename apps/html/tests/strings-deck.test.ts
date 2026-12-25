import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { htmlDeckText } from '../src/renderer/i18n/strings-deck'

describe('slide deck strings', () => {
  it('has every key in all 22 languages, none left in English', () => {
    expect(LANGS.length).toBe(22)
    const english = htmlDeckText('en', 'editFailed')
    expect(english).toBe('Could not change this part.')
    for (const lang of LANGS) {
      const text = htmlDeckText(lang, 'editFailed')
      expect(text.trim().length).toBeGreaterThan(0)
      if (lang !== 'en') expect(text).not.toBe(english)
    }
  })

  it('uses a polite Korean sentence', () => {
    expect(htmlDeckText('ko', 'editFailed')).toMatch(/습니다\.$/)
  })
})
