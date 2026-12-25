/**
 * vendor/rhwp-core patch 0096: a cell's picture that pushed its own line down.
 *
 * A 자리 차지 (top-and-bottom) picture in a cell pushes the line it is anchored in below
 * itself, and Hangul aligns the two as one block: the picture sits at the top of the block,
 * whatever stands in the line, and a negative vertical position counts as none. The engine
 * left a line holding only a space out of the cell (the picture came out lower by half a
 * line) and lost the rule for a negative position (lower by a whole line, or in the middle of
 * a top-aligned cell). Reported 2026-12-20 with a class newsletter of four-panel comics.
 *
 * The fixtures are one 1x1 table a page, made and saved by Hancom Hangul 2024; the expected
 * distances were measured on the PDF it exported. `blank` has one space in the pushed line,
 * `text` one syllable.
 */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import init, { HwpDocument } from '@rhwp/core'

const require = createRequire(import.meta.url)

beforeAll(async () => {
  const wasm = join(dirname(require.resolve('@rhwp/core')), 'rhwp_bg.wasm')
  await init({ module_or_path: readFileSync(wasm) })
})

type Align = 'center' | 'top' | 'bottom'

/** [cell, alignment, vertical position in HWPUNIT, cell top → picture top, picture bottom → cell bottom] in px. */
const HANCOM: [string, Align, number, number, number][] = [
  ['fitted', 'center', 0, 2, 15],
  ['fitted', 'center', -600, 2, 15],
  ['fitted', 'center', 600, 10, 15],
  ['fitted', 'top', 0, 2, 15],
  ['fitted', 'top', -600, 2, 15],
  ['fitted', 'top', 600, 10, 15],
  ['fitted', 'bottom', 0, 2, 15],
  ['fitted', 'bottom', -600, 2, 15],
  ['fitted', 'bottom', 600, 10, 15],
  ['tall', 'center', 0, 80, 92],
  ['tall', 'center', -600, 80, 92],
  ['tall', 'center', 600, 84, 88],
  ['tall', 'top', 0, 2, 170],
  ['tall', 'top', -600, 2, 170],
  ['tall', 'top', 600, 10, 162],
  ['tall', 'bottom', 0, 157, 15],
  ['tall', 'bottom', -600, 157, 15],
  ['tall', 'bottom', 600, 157, 15],
]

interface Laid {
  type: string
  y: number
  h: number
  cells?: { y: number; h: number }[]
}

const open = (file: string) =>
  new HwpDocument(new Uint8Array(readFileSync(join(__dirname, 'fixtures', file))))

function gaps(doc: HwpDocument, page: number) {
  const { controls } = JSON.parse(doc.getPageControlLayout(page)) as { controls: Laid[] }
  const picture = controls.find((control) => control.type === 'image')!
  const cell = controls.find((control) => control.type === 'table')!.cells![0]!
  return {
    above: picture.y - cell.y,
    below: cell.y + cell.h - (picture.y + picture.h),
  }
}

describe.each([
  ['cell-picture-pushes-blank-line.hwp'],
  ['cell-picture-pushes-blank-line.hwpx'],
  ['cell-picture-pushes-text-line.hwp'],
  ['cell-picture-pushes-text-line.hwpx'],
])('%s', (file) => {
  it('puts the picture where Hangul does, for every alignment and position', () => {
    const doc = open(file)
    expect(doc.pageCount()).toBe(HANCOM.length)
    const wrong = HANCOM.flatMap(([cell, align, offset, above, below], page) => {
      const got = gaps(doc, page)
      return Math.abs(got.above - above) <= 1.5 && Math.abs(got.below - below) <= 1.5
        ? []
        : [`${cell} ${align} ${offset}: ${got.above.toFixed(1)}/${got.below.toFixed(1)}`]
    })
    expect(wrong).toEqual([])
  })

  it('keeps the file as it was', () => {
    const doc = open(file)
    for (let page = 0; page < doc.pageCount(); page++) doc.getPageControlLayout(page)
    const bytes = file.endsWith('x') ? doc.exportHwpx() : doc.exportHwp()
    const again = new HwpDocument(bytes)
    expect(again.pageCount()).toBe(HANCOM.length)
    expect(gaps(again, 10)).toEqual(gaps(doc, 10))
  })
})
