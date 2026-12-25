import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HANGUL_CHARSET, rasterizePdf, useSystemFonts, type MissingFont } from '../src/index'
import { decodeFontName } from '../src/system-fonts'
import { makeJob } from './helpers/pdf'
import { missingFontJob } from './helpers/missing-font'

// Any face proves the bytes reach PDFium; the text is Latin in a Korean encoding.
const FACE = readFileSync(
  new URL('../../../apps/docs/src/renderer/fonts/LiberationSans-Regular.ttf', import.meta.url),
)
const ABC = '414243'

async function darkPixels(pdf: Uint8Array): Promise<number> {
  let dark = 0
  await rasterizePdf(
    pdf,
    { dpi: 'auto', longSidePx: 600, grayscale: true, rotateLandscape: false },
    ({ pixels }) => {
      for (const level of pixels) if (level < 128) dark++
    },
  )
  return dark
}

afterEach(() => {
  useSystemFonts(null)
  vi.restoreAllMocks()
})

describe('fonts a print job does not carry', () => {
  it('draws the text with the font the source answers', async () => {
    const asked: MissingFont[] = []
    useSystemFonts((font) => {
      asked.push(font)
      return FACE
    })
    expect(await darkPixels(missingFontJob('Batang', ABC))).toBeGreaterThan(100)
    expect(asked).toContainEqual({
      name: 'Batang',
      weight: 400,
      italic: false,
      serif: false,
      charset: HANGUL_CHARSET,
    })
  })

  it('asks for a bold face, and reads a name written in the Korean code page', async () => {
    const asked: MissingFont[] = []
    useSystemFonts((font) => {
      asked.push(font)
      return FACE
    })
    await darkPixels(missingFontJob('HYSMyeongJo-Medium,Bold', ABC))
    expect(asked[0]).toMatchObject({ name: 'HYSMyeongJo-Medium', weight: 700 })
    asked.length = 0
    await darkPixels(missingFontJob('#B9#D9#C5#C1', ABC))
    expect(asked[0]!.name).toBe('바탕')
  })

  it('prints on when nothing is found or the lookup fails', async () => {
    useSystemFonts(() => null)
    await expect(darkPixels(missingFontJob('Batang', ABC))).resolves.toBeTypeOf('number')
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    useSystemFonts(() => {
      throw new Error('locked')
    })
    await expect(darkPixels(missingFontJob('Batang', ABC))).resolves.toBeTypeOf('number')
    expect(logged).toHaveBeenCalled()
  })

  it('draws the standard fonts the same with and without a source', async () => {
    const pdf = await makeJob([{ w: 200, h: 100, label: 'Plain' }])
    const before = await darkPixels(pdf)
    useSystemFonts(() => null)
    expect(before).toBeGreaterThan(0)
    expect(await darkPixels(pdf)).toBe(before)
  })
})

describe('decodeFontName', () => {
  it('reads UTF-8 and EUC-KR names', () => {
    expect(decodeFontName(new TextEncoder().encode('맑은 고딕'))).toBe('맑은 고딕')
    expect(decodeFontName(Uint8Array.from([0xb9, 0xd9, 0xc5, 0xc1]))).toBe('바탕')
  })
})
