import { describe, expect, it } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { strings } from '../src/renderer/i18n/strings'

const tokens = (message: string) => (message.match(/\{\w+\}/g) ?? []).sort()

describe('form review messages', () => {
  it('keeps counts, addresses and scope limits in every language', () => {
    const required = {
      formReviewCount: ['{count}'],
      formReviewPartialCount: ['{count}'],
      formReviewPageChange: ['{after}', '{before}'],
      formReviewTableCount: ['{after}', '{before}'],
      formReviewCell: ['{col}', '{row}'],
      formReviewField: ['{field}'],
      formReviewPage: ['{page}'],
      formReviewParagraph: ['{paragraph}'],
      formReviewTable: ['{table}'],
      formReviewPages: ['{count}'],
    }
    const reviewKeys = (table: Record<string, string>) =>
      Object.keys(table)
        .filter((key) => key.startsWith('formReview'))
        .sort()
    const en: Record<string, string> = strings.en
    for (const lang of LANGS) {
      const table: Record<string, string> = strings[lang]
      const keys = reviewKeys(table)
      expect(keys, lang).toEqual(reviewKeys(en))
      expect(keys, lang).toEqual(expect.arrayContaining(Object.keys(required)))
      for (const key of keys) {
        expect(table[key]?.trim(), lang + '.' + key).toBeTruthy()
        expect(tokens(table[key]!), lang + '.' + key).toEqual(
          required[key as keyof typeof required] ?? [],
        )
      }
      for (const key of [
        'formReviewEmpty',
        'formReviewConfirmDiscard',
        'formReviewNoBaseline',
        'formReviewRecheckFailed',
        'formReviewLocal',
        'formReviewMissingValue',
        'formReviewSingleLine',
        'formReviewMemoLocked',
        'formReviewBlocked',
      ]) {
        expect(table[key], lang + '.' + key).toBeTruthy()
        if (lang !== 'en') expect(table[key], lang + '.' + key).not.toBe(en[key])
      }
      expect(
        new Set([
          table.formReviewMissingValue,
          table.formReviewSingleLine,
          table.formReviewMemoLocked,
          table.formReviewBlocked,
          table.formReviewInvalid,
        ]).size,
        lang,
      ).toBe(5)
      expect(table.formReviewEmpty).not.toBe(table.formReviewFailed)
      expect(table.formReviewPartialCount).not.toBe(table.formReviewCount)
      expect(table.formReviewPersonal).not.toBe(table.formReviewRequired)
      expect(table.formReviewApplyFailed).not.toBe(table.formReviewRecheckFailed)
    }
  })
})
