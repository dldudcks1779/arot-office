import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DOC_ZOOM,
  DOC_ZOOM_PRESETS,
  loadDocDefaultZoom,
  normalizeDocZoom,
} from '../src/doc-zoom-pref'

describe('default document zoom', () => {
  it('keeps a stored preset', () => {
    for (const percent of DOC_ZOOM_PRESETS) expect(normalizeDocZoom(percent)).toBe(percent)
  })

  it('falls back to 100% for anything a hand-edited settings file could hold', () => {
    for (const value of [undefined, null, '150', 0, 1.5, 9999, Number.NaN, 140]) {
      expect(normalizeDocZoom(value)).toBe(DEFAULT_DOC_ZOOM)
    }
  })

  it('reads the shell answer, and 100% when the editor has no way to ask or the ask fails', async () => {
    expect(await loadDocDefaultZoom(async () => 150)).toBe(150)
    expect(await loadDocDefaultZoom(undefined)).toBe(100)
    expect(await loadDocDefaultZoom(() => Promise.reject(new Error('no handler')))).toBe(100)
  })
})
