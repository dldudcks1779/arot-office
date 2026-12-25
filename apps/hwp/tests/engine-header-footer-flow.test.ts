/**
 * vendor/rhwp-core patch 0098: header and footer paragraphs flow past the objects they hold.
 *
 * A header paragraph with a text box, a line or another drawing did not take up its own line,
 * so the next paragraph was drawn over the drawing's text. A paragraph with a floating table
 * lost its text, a logo beside a table was not drawn, and an .hwpx footer of several lines ran
 * down to the edge of the page.
 *
 * header-footer-objects.hwp(x) was made with Hangul 2024 (automation): eight one-page sections
 * whose header and footer hold the same kind of object. The expected positions (left edge and
 * baseline in mm) are those of the PDF Hangul 2024 made of the same document.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures')
const BLANK = join(FIXTURES, '..', '..', 'src', 'renderer', 'assets', 'blank.hwp')
const open = (path: string) => new HwpDocument(new Uint8Array(readFileSync(path)))
const MM = 25.4 / 96

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

type Line = [text: string, left: number, baseline: number]

interface Node {
  type: string
  text?: string
  bbox: { x: number; y: number; w: number; h: number }
  children?: Node[]
}

function band(doc: HwpDocument, page: number, type: 'Header' | 'Footer'): Node {
  const tree = JSON.parse(doc.getPageRenderTree(page)) as Node
  return tree.children!.find((child) => child.type === type)!
}

function nodes(root: Node, type: string): Node[] {
  return [
    ...(root.type === type ? [root] : []),
    ...(root.children ?? []).flatMap((child) => nodes(child, type)),
  ]
}

/** Text lines of a header or footer: [text, left edge, baseline] in mm. */
function texts(root: Node): Line[] {
  return nodes(root, 'TextLine').flatMap((line): Line[] => {
    const runs = (line.children ?? []).filter((run) => run.type === 'TextRun' && run.text?.trim())
    if (runs.length === 0) return []
    const [first] = runs
    return [
      [
        runs
          .map((run) => run.text)
          .join('')
          .trim(),
        first!.bbox.x * MM,
        // the text of the fixture is 10pt in one font: the baseline is 0.85 of the line box
        (first!.bbox.y + first!.bbox.h * 0.85) * MM,
      ],
    ]
  })
}

const cells = (baseline: number, lefts = [33, 82, 131.5]): Line[] => [
  ['머리말 왼칸', lefts[0]!, baseline],
  ['머리말 가운데칸', lefts[1]!, baseline],
  ['머리말 오른칸', lefts[2]!, baseline],
]

/** What Hangul 2024 draws on each page. */
const HANGUL: { holds: string; header: Line[]; footer: Line[] }[] = [
  {
    holds: 'a text box placed as a character',
    header: [
      ['머리말 글상자', 31, 24.4],
      ['머리말 둘째 문단', 30, 31.5],
    ],
    footer: [
      ['꼬리말 글상자', 31, 274.4],
      ['꼬리말 둘째 문단', 30, 281.4],
    ],
  },
  {
    holds: 'a top-and-bottom text box',
    header: [
      ['머리말 글상자', 31, 24.4],
      ['머리말 둘째 문단', 30, 29.3],
    ],
    footer: [
      ['꼬리말 글상자', 31, 276.5],
      ['꼬리말 둘째 문단', 30, 281.4],
    ],
  },
  {
    holds: 'a line in an empty paragraph',
    header: [
      ['머리말 둘째 문단', 30, 28.6],
      ['머리말 셋째 문단', 30, 34.3],
    ],
    footer: [
      ['꼬리말 둘째 문단', 30, 275.8],
      ['꼬리말 셋째 문단', 30, 281.4],
    ],
  },
  {
    holds: 'a floating table and text in one paragraph',
    header: [...cells(24.5), ['머리말 표 문단의 글', 30, 29.5], ['머리말 둘째 문단', 30, 35.1]],
    footer: [...cells(271.5), ['꼬리말 표 문단의 글', 30, 276.5], ['꼬리말 둘째 문단', 30, 282.1]],
  },
  {
    holds: 'a square picture beside two paragraphs',
    header: [
      ['머리말 첫 문단', 38.5, 23],
      ['머리말 둘째 문단', 38.5, 28.6],
    ],
    footer: [
      ['꼬리말 첫 문단', 38.5, 275.8],
      ['꼬리말 둘째 문단', 38.5, 281.4],
    ],
  },
  {
    holds: 'a logo and a table on one line',
    header: [...cells(26.1, [41.2, 86.4, 131.5]), ['머리말 둘째 문단', 30, 33.6]],
    footer: [...cells(274, [41.2, 86.4, 131.5]), ['꼬리말 둘째 문단', 30, 281.4]],
  },
  {
    holds: 'three lines of text',
    header: [
      ['머리말 줄 1', 30, 23],
      ['머리말 줄 2', 30, 28.6],
      ['머리말 줄 3', 30, 34.3],
    ],
    footer: [
      ['꼬리말 줄 1', 30, 270.1],
      ['꼬리말 줄 2', 30, 275.8],
      ['꼬리말 줄 3', 30, 281.4],
    ],
  },
  {
    holds: 'two text boxes on one line',
    header: [
      ['머리말 왼', 31, 24],
      ['머리말 오른', 79, 24],
      ['머리말 둘째 문단', 30, 30.6],
    ],
    footer: [
      ['꼬리말 왼', 31, 274.8],
      ['꼬리말 오른', 79, 274.8],
      ['꼬리말 둘째 문단', 30, 281.4],
    ],
  },
]

function expectLines(actual: Line[], expected: Line[]) {
  const byText = (lines: Line[]) => [...lines].sort((a, b) => a[0].localeCompare(b[0]))
  const got = byText(actual)
  const want = byText(expected)
  expect(got.map((line) => line[0])).toEqual(want.map((line) => line[0]))
  want.forEach(([text, left, baseline], i) => {
    expect(Math.abs(got[i]![1] - left), `${text}: left ${got[i]![1]}`).toBeLessThan(1)
    // an .hwpx keeps no lines for a header, and the line of a drawing is then 0.6 mm lower
    expect(Math.abs(got[i]![2] - baseline), `${text}: baseline ${got[i]![2]}`).toBeLessThan(0.8)
  })
}

describe.each(['hwp', 'hwpx'])('objects in a header or footer (.%s)', (ext) => {
  let doc: HwpDocument
  beforeAll(() => {
    doc = open(join(FIXTURES, `header-footer-objects.${ext}`))
  })

  it.each(HANGUL.map((page, index) => ({ ...page, index })))(
    'lays out $holds as Hangul does',
    ({ index, header, footer }) => {
      expectLines(texts(band(doc, index, 'Header')), header)
      expectLines(texts(band(doc, index, 'Footer')), footer)
    },
  )

  it('draws the logo beside the table', () => {
    for (const type of ['Header', 'Footer'] as const) {
      const [logo] = nodes(band(doc, 5, type), 'Image')
      expect(logo!.bbox.x * MM).toBeCloseTo(30, 0)
      expect(logo!.bbox.w * MM).toBeCloseTo(8.5, 0)
    }
  })

  it('puts the caret in the paragraph below the text box, not over the box', () => {
    const own = open(join(FIXTURES, `header-footer-objects.${ext}`))
    const typed = JSON.parse(own.insertTextInHeaderFooter(0, true, 0, 1, 0, '새 글 '))
    const caret = JSON.parse(
      own.getCursorRectInHeaderFooter(0, true, 0, 1, typed.charOffset ?? 4, 0),
    )
    const [line] = texts(band(own, 0, 'Header')).filter((run) => run[0].startsWith('새 글'))
    expect(line![2]).toBeCloseTo(31.5, 0)
    expect(caret.y * MM).toBeGreaterThan(27)
    expect(caret.y * MM).toBeLessThan(line![2])
    own.free()
  })
})

describe('a header or footer made in the editor', () => {
  it('puts a new footer at the bottom of the footer area, as Hangul does', () => {
    const doc = open(BLANK)
    doc.createHeaderFooter(0, true, 0)
    doc.insertTextInHeaderFooter(0, true, 0, 0, 0, '머리말')
    doc.createHeaderFooter(0, false, 0)
    doc.insertTextInHeaderFooter(0, false, 0, 0, 0, '꼬리말')
    const page = JSON.parse(doc.getPageDef(0))
    const area = (page.height - page.marginBottom) / 7200
    const check = (made: HwpDocument) => {
      const [header] = nodes(band(made, 0, 'Header'), 'TextLine')
      const [footer] = nodes(band(made, 0, 'Footer'), 'TextLine')
      expect(header!.bbox.y / 96).toBeCloseTo(page.marginTop / 7200, 2)
      expect((footer!.bbox.y + footer!.bbox.h) / 96).toBeCloseTo(area, 2)
    }
    check(doc)
    for (const bytes of [doc.exportHwp(), doc.exportHwpx()]) {
      const reopened = new HwpDocument(new Uint8Array(bytes))
      check(reopened)
      reopened.free()
    }
    doc.free()
  })

  it.each([
    [4, 'the page number on the left and the file name at the right margin'],
    [5, 'the file name on the left and the page number at the right margin'],
    [9, 'the same in bold'],
  ])('template %i puts %s', (template) => {
    const doc = open(BLANK)
    const name = '아주 긴 파일 이름을 가진 우리 학교 교육과정 운영 계획 최종본.hwp'
    doc.setFileName(name)
    doc.applyHfTemplate(0, true, 0, template)
    doc.applyHfTemplate(0, false, 0, template)
    const page = JSON.parse(doc.getPageDef(0))
    const right = ((page.width - page.marginRight) / 7200) * 96
    for (const type of ['Header', 'Footer'] as const) {
      const runs = nodes(band(doc, 0, type), 'TextRun')
      const last = runs[runs.length - 1]!
      // Hangul keeps half a character free after a field at a right tab
      expect(Math.abs(last.bbox.x + last.bbox.w - right)).toBeLessThan(7)
      // the first item keeps its own place: the two do not run into each other
      expect(last.bbox.x - (runs[0]!.bbox.x + runs[0]!.bbox.w)).toBeGreaterThan(20)
    }
    doc.free()
  })
})
