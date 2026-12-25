import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { SLIDE_STRING_KEYS, slidesText } from '../src/renderer/i18n/strings-slides'

describe('slide rail strings', () => {
  it('covers every UI language and key with a non-empty translation', () => {
    expect(LANGS.length).toBe(22)
    for (const lang of LANGS) {
      for (const key of SLIDE_STRING_KEYS) {
        const value = slidesText(lang, key)
        expect(typeof value, `${lang}.${key}`).toBe('string')
        expect(value.trim(), `${lang}.${key}`).not.toBe('')
        expect(value, `${lang}.${key}`).toBe(value.trim())
      }
    }
  })

  it('writes natural Korean instead of leaving English in place', () => {
    for (const key of SLIDE_STRING_KEYS) {
      const ko = slidesText('ko', key)
      const en = slidesText('en', key)
      expect(ko, key).not.toBe(en)
      expect(ko, key).toMatch(/[\uac00-\ud7a3]/)
      expect(ko, key).not.toMatch(/[A-Za-z]{3,}/)
    }
    expect(slidesText('ko', 'slidesMenuDelete')).toBe('삭제')
    expect(slidesText('ko', 'slidesDragHint')).toMatch(/습니다\.$/)
  })

  it('never names a product or company', () => {
    for (const lang of LANGS) {
      for (const key of SLIDE_STRING_KEYS) {
        const value = slidesText(lang, key)
        expect(value, `${lang}.${key}`).not.toMatch(/genoffice|ieumoffice|이음오피스/i)
      }
    }
  })
})
