import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)
const CORE = dirname(require.resolve('@rhwp/core'))
const CORE_MANIFEST = JSON.parse(readFileSync(join(CORE, 'package.json'), 'utf8'))
/**
 * The studio's own Shift+Tab (upstream #10435, sent up from this app): the first line stays and
 * the others start under the caret, as Hancom Hangul does. Only where a build has fetched it.
 */
const HANGING_INDENT = join(
  __dirname,
  '..',
  'node_modules',
  '.cache',
  'rhwp-studio',
  CORE_MANIFEST.rhwp.tag,
  'rhwp-studio',
  'src',
  'engine',
  'hanging-indent.ts',
)
type Format = { indent: number; marginLeft?: number }
let hangingIndent: (caretX: number, firstLineX: number, para: object) => Format | null
/** The body's own paragraphs, for getCursorRectOnLine. */
const BODY = 0xffffffff

beforeAll(async () => {
  await init({ module_or_path: readFileSync(join(CORE, 'rhwp_bg.wasm')) })
  if (!existsSync(HANGING_INDENT)) return
  const studio = await import(/* @vite-ignore */ pathToFileURL(HANGING_INDENT).href)
  hangingIndent = studio.computeHangingIndentFormat
})

describe.skipIf(!existsSync(HANGING_INDENT))('Hangul Shift+Tab', () => {
  it('writes the caret distance as an even value', () => {
    // "1. " at 10pt: the caret 18.3 px right of the first line's start
    const props = hangingIndent(131.7, 113.4, { marginLeft: 0, indent: 0 })
    expect(props).toEqual({ indent: -2744 })
    expect(Math.abs(props!.indent % 2)).toBe(0)
  })

  it('keeps an indented first line where it is by moving the indent into the left margin', () => {
    // Hancom: 왼쪽 여백 10pt, 들여쓰기 5pt -> 왼쪽 여백 15pt and the hanging indent
    expect(hangingIndent(147.6, 120.1, { marginLeft: 13.3, indent: 6.7 })).toEqual({
      indent: -4126,
      marginLeft: 3000,
    })
    // a caret at the first line's start: the indent goes into the margin, no hanging indent
    expect(hangingIndent(126.7, 126.7, { marginLeft: 0, indent: 13.3 })).toEqual({
      indent: 0,
      marginLeft: 1996,
    })
  })

  it('replaces a hanging indent and leaves the left margin', () => {
    expect(hangingIndent(133.3, 113.4, { marginLeft: 0, indent: -6.7 })).toEqual({
      indent: -2986,
    })
    expect(hangingIndent(113.4, 113.4, { marginLeft: 0, indent: -13.3 })).toEqual({
      indent: 0,
    })
  })

  it('changes nothing for a caret left of the first line, as Hancom does', () => {
    // the second line's start under an indented first line
    expect(hangingIndent(113.4, 126.7, { marginLeft: 0, indent: 13.3 })).toBeNull()
    expect(hangingIndent(Number.NaN, 113.4, {})).toBeNull()
  })
})

describe.skipIf(!existsSync(HANGING_INDENT))('Shift+Tab hanging indent in the engine', () => {
  function paragraph(indent: number): HwpDocument {
    const doc = HwpDocument.createEmpty()
    doc.createBlankDocument()
    doc.insertText(0, 0, 0, `1. ${'가나다라마바사 아자차카타파하 '.repeat(6)}끝.`)
    if (indent) doc.applyParaFormat(0, 0, JSON.stringify({ indent }))
    return doc
  }
  const x = (json: string) => (JSON.parse(json) as { x: number }).x
  const lineStart = (doc: HwpDocument, line: number) =>
    x(doc.getCursorRectOnLine(0, 0, line, false, BODY, 0, 0, 0))

  for (const indent of [0, 2000, -1000]) {
    for (const offset of [3, 4, 5, 11]) {
      it(`starts the other lines under the caret (indent ${indent}, caret ${offset})`, () => {
        const doc = paragraph(indent)
        const firstLine = lineStart(doc, 0)
        const caret = x(doc.getCursorRect(0, 0, offset))
        const props = hangingIndent(
          caret,
          x(doc.getCursorRect(0, 0, 0)),
          JSON.parse(doc.getParaPropertiesAt(0, 0)),
        )
        expect(props).not.toBeNull()
        doc.applyParaFormat(0, 0, JSON.stringify(props))
        expect(Math.abs(lineStart(doc, 1) - caret)).toBeLessThanOrEqual(0.2)
        expect(lineStart(doc, 0)).toBeCloseTo(firstLine, 1)
      })
    }
  }

  it('an odd value, as the studio wrote it, puts the lines far from the caret', () => {
    const doc = paragraph(0)
    const caret = x(doc.getCursorRect(0, 0, 3))
    const odd = -Math.round((caret - lineStart(doc, 0)) * 150)
    expect(odd % 2).not.toBe(0)
    doc.applyParaFormat(0, 0, JSON.stringify({ indent: odd }))
    expect(lineStart(doc, 1) - caret).toBeGreaterThan(50)
  })
})
