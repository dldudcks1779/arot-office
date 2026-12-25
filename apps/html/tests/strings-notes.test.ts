import { LANGS } from '@genoffice/i18n'
import { describe, expect, it } from 'vitest'
import { notesText, type NotesStringKey } from '../src/renderer/i18n/strings-notes'

const KEYS: NotesStringKey[] = [
  'dockTitle',
  'dockEmpty',
  'dockClose',
  'notesLabel',
  'notesSlide',
  'notesCollapse',
  'notesExpand',
  'notesPlaceholder',
  'notesUnavailable',
  'notesResize',
]

const BRAND = /\b(genoffice|ieumoffice|google|microsoft|apple|openai|anthropic)\b/i

describe('notes strings', () => {
  it('has every key in every UI language with no empty value and no brand names', () => {
    for (const lang of LANGS) {
      for (const key of KEYS) {
        const text = notesText(lang, key)
        expect(text.trim(), `${lang}.${key}`).not.toBe('')
        expect(text, `${lang}.${key}`).not.toMatch(BRAND)
      }
    }
  })

  it('interpolates the slide number', () => {
    expect(notesText('en', 'notesSlide', { n: 3 })).toBe('Slide 3')
    expect(notesText('ko', 'notesSlide', { n: 3 })).toBe('슬라이드 3')
    expect(notesText('ar', 'notesSlide', { n: 3 })).toBe('الشريحة 3')
    expect(notesText('en', 'notesSlide')).toBe('Slide {n}')
  })

  it('uses real Korean translations, polite sentences and no English leftovers', () => {
    for (const key of KEYS) {
      expect(notesText('ko', key), key).not.toBe(notesText('en', key))
    }
    expect(notesText('ko', 'dockEmpty')).toMatch(/습니다\.$/)
    expect(notesText('ko', 'notesUnavailable')).toMatch(/습니다\.$/)
    expect(notesText('ko', 'dockEmpty')).not.toMatch(/[A-Za-z]{3,}/)
    expect(notesText('ko', 'notesUnavailable')).not.toMatch(/[A-Za-z]{3,}/)
  })

  it('falls back to English for an unknown language', () => {
    expect(notesText('xx' as never, 'dockTitle')).toBe('Style')
  })
})
