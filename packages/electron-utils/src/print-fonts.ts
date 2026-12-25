/**
 * Picks the installed font a print job draws with when its PDF names a font
 * but does not carry it. Runs in the print worker; the font index is only read
 * when a document asks.
 */
import { findFontCovering, findSystemFont } from '@genoffice/font-metrics'
import {
  CHINESEBIG5_CHARSET,
  GB2312_CHARSET,
  HANGUL_CHARSET,
  SHIFTJIS_CHARSET,
  type MissingFont,
  type SystemFontSource,
} from '@genoffice/print-layout'

/**
 * PDFium draws the standard 14 with its own faces, whose encodings match. An
 * installed namesake (macOS has a Symbol and a Helvetica) must not replace them.
 */
const STANDARD_14 = /^(helvetica|times|courier|symbol|zapfdingbats)/i

interface Substitutes {
  serif: readonly string[]
  sans: readonly string[]
  /** a last resort must be able to draw this */
  sample: string
}

/** Families to try per charset: Windows, macOS, then common Linux ones. */
const SUBSTITUTES: ReadonlyMap<number, Substitutes> = new Map([
  [
    HANGUL_CHARSET,
    {
      serif: ['Batang', 'AppleMyungjo', 'Noto Serif CJK KR', 'Noto Serif KR', 'NanumMyeongjo'],
      sans: [
        'Malgun Gothic',
        'Dotum',
        'Gulim',
        'Apple SD Gothic Neo',
        'Noto Sans CJK KR',
        'Noto Sans KR',
        'NanumGothic',
      ],
      sample: '한글',
    },
  ],
  [
    SHIFTJIS_CHARSET,
    {
      serif: ['MS Mincho', 'Yu Mincho', 'Hiragino Mincho ProN', 'Noto Serif CJK JP'],
      sans: ['MS Gothic', 'Yu Gothic', 'Meiryo', 'Hiragino Sans', 'Noto Sans CJK JP'],
      sample: 'あア漢',
    },
  ],
  [
    GB2312_CHARSET,
    {
      serif: ['SimSun', 'Songti SC', 'Noto Serif CJK SC'],
      sans: ['Microsoft YaHei', 'SimHei', 'PingFang SC', 'Noto Sans CJK SC'],
      sample: '汉这',
    },
  ],
  [
    CHINESEBIG5_CHARSET,
    {
      serif: ['PMingLiU', 'MingLiU', 'Songti TC', 'Noto Serif CJK TC'],
      sans: ['Microsoft JhengHei', 'PingFang TC', 'Noto Sans CJK TC'],
      sample: '漢這',
    },
  ],
])

/** East Asian serif names; PDFs often leave the serif flag out of the descriptor. */
const SERIF_NAME = /myeong|myung|ming|mincho|song|sung|batang|serif|명조|바탕|明|宋/i
const SANS_NAME = /sans/i

function isSerif(font: MissingFont): boolean {
  if (SANS_NAME.test(font.name)) return false
  return font.serif || SERIF_NAME.test(font.name)
}

function installed(family: string, font: MissingFont): Uint8Array | null {
  const style = `${font.weight >= 600 ? 'Bold' : ''}${font.italic ? 'Italic' : ''}`
  return findSystemFont(style ? `${family}-${style}` : family, family)
}

/**
 * The font of that name when it is installed. Otherwise a face of the same kind
 * (serif or sans) for Korean, Japanese and Chinese text, which PDFium has no
 * substitute for, and null for the rest, which it has.
 */
export function createSystemFontSource(): SystemFontSource {
  // one answer per charset: the coverage scan opens every installed font
  const lastResort = new Map<number, Uint8Array | null>()
  return (font) => {
    if (font.name && !STANDARD_14.test(font.name)) {
      const same = installed(font.name, font)
      if (same) return same
    }
    const substitutes = SUBSTITUTES.get(font.charset)
    if (!substitutes) return null
    const { serif, sans } = substitutes
    for (const family of isSerif(font) ? [...serif, ...sans] : [...sans, ...serif]) {
      const face = installed(family, font)
      if (face) return face
    }
    let face = lastResort.get(font.charset)
    if (face === undefined) {
      face = findFontCovering(substitutes.sample)
      lastResort.set(font.charset, face)
    }
    return face
  }
}
