import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createDefaultOptions,
  HANGUL_CHARSET,
  runRasterJob,
  SHIFTJIS_CHARSET,
  useSystemFonts,
  type MissingFont,
} from '@genoffice/print-layout'
import { decodePng } from '../../print-layout/tests/helpers/png'
import { missingFontJob } from '../../print-layout/tests/helpers/missing-font'

const fonts = vi.hoisted(() => ({
  families: new Map<string, Buffer>(),
  asked: [] as string[],
  covering: vi.fn<(text: string) => Buffer | null>(() => null),
}))

vi.mock('@genoffice/font-metrics', async (original) => ({
  ...(await original<object>()),
  findSystemFont: (ps: string, family: string) => {
    fonts.asked.push(ps)
    return fonts.families.get(family) ?? null
  },
  findFontCovering: fonts.covering,
}))

const { createSystemFontSource } = await import('../src/print-fonts')
const { woff2ToSfnt } = await import('@genoffice/font-metrics')

const face = (name: string) => Buffer.from(name)
const missing = (font: Partial<MissingFont>): MissingFont => ({
  name: '',
  weight: 400,
  italic: false,
  serif: false,
  charset: HANGUL_CHARSET,
  ...font,
})
const picked = (font: Partial<MissingFont>) => {
  const bytes = createSystemFontSource()(missing(font))
  return bytes && Buffer.from(bytes).toString()
}

beforeEach(() => {
  fonts.families.clear()
  fonts.asked.length = 0
  fonts.covering.mockReset().mockReturnValue(null)
})

describe('createSystemFontSource', () => {
  it('prefers the installed font of the same name, in the asked style', () => {
    for (const name of ['HCR Batang', 'Batang', 'Malgun Gothic'])
      fonts.families.set(name, face(name))
    expect(picked({ name: 'HCR Batang', weight: 700, italic: true })).toBe('HCR Batang')
    expect(fonts.asked).toEqual(['HCR Batang-BoldItalic'])
  })

  it('stays with the kind of face when the font is not installed', () => {
    for (const name of ['Batang', 'Malgun Gothic']) fonts.families.set(name, face(name))
    expect(picked({ name: 'HYSMyeongJo-Medium' })).toBe('Batang')
    expect(picked({ name: '한양신명조' })).toBe('Batang')
    expect(picked({ name: 'Unknown', serif: true })).toBe('Batang')
    expect(picked({ name: 'HYGoThic-Medium' })).toBe('Malgun Gothic')
    expect(picked({ name: 'NotoSansSerifless', serif: true })).toBe('Malgun Gothic')
  })

  it('uses the other kind, then any font that has the letters, before giving up', () => {
    fonts.families.set('NanumMyeongjo', face('NanumMyeongjo'))
    expect(picked({ name: 'HYGoThic-Medium' })).toBe('NanumMyeongjo')
    fonts.families.clear()
    fonts.covering.mockReturnValue(face('covering'))
    const source = createSystemFontSource()
    source(missing({ name: 'A' }))
    source(missing({ name: 'B' }))
    expect(fonts.covering).toHaveBeenCalledTimes(1)
    source(missing({ name: 'A', charset: SHIFTJIS_CHARSET }))
    expect(fonts.covering).toHaveBeenCalledTimes(2)
  })

  it('leaves Latin text and the standard 14 to PDFium', () => {
    for (const name of ['Helvetica', 'Symbol', 'Malgun Gothic'])
      fonts.families.set(name, face(name))
    expect(picked({ name: 'Helvetica', charset: 0 })).toBeNull()
    expect(picked({ name: 'Symbol', charset: 2 })).toBeNull()
    expect(picked({ name: 'Not Installed', charset: 0 })).toBeNull()
    expect(fonts.covering).not.toHaveBeenCalled()
  })
})

it('prints Korean text whose font the PDF does not carry', async () => {
  const hangul = woff2ToSfnt(
    readFileSync(
      new URL(
        '../../../apps/docs/src/renderer/fonts/GenOfficeGothicKR-Regular-subset.woff2',
        import.meta.url,
      ),
    ),
  )
  fonts.families.set('Malgun Gothic', Buffer.from(hangul!))
  const ink = async () => {
    const result = await runRasterJob({
      kind: 'preview',
      // 한글
      jobPdf: missingFontJob('HYGoThic-Medium', 'c7d1b1db'),
      options: createDefaultOptions(),
      longSidePx: 600,
    })
    if (result.kind !== 'preview') throw new Error('wrong answer')
    const { pixels } = decodePng(result.faces[0]!.png)
    return pixels.reduce((dark, level) => dark + (level < 128 ? 1 : 0), 0)
  }
  expect(await ink()).toBe(0)
  useSystemFonts(createSystemFontSource())
  try {
    expect(await ink()).toBeGreaterThan(1000)
  } finally {
    useSystemFonts(null)
  }
})
