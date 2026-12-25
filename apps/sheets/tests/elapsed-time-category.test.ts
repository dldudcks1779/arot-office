import { describe, expect, it } from 'vitest'

import { numberFormatLabel } from '../src/renderer/selection-format'

describe('elapsed-time number format labels', () => {
  it.each(['[h]:mm', '[hh]:mm', '[m]', '[mm]:ss', '[s]', '[ss].00', '[Red][h]:mm', '[$-409][m]'])(
    '%s is a time format',
    (pattern) => {
      expect(numberFormatLabel(pattern)).toBe('Time')
    },
  )

  it.each([
    ['0 "[h]"', 'Number'],
    ['0 "[m]"', 'Number'],
    ['yyyy-mm-dd [h]:mm', 'Date'],
    ['[Red]0', 'Number'],
    ['[>=10]0', 'Number'],
  ])(
    'does not mistake literals, dates or conditions in %s for elapsed time',
    (pattern, expected) => {
      expect(numberFormatLabel(pattern)).toBe(expected)
    },
  )
})
