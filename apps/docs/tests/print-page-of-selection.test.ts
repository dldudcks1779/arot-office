import { describe, expect, it } from 'vitest'
import type { PageSlice } from '../src/renderer/pagination-types'
import {
  caretFlowY,
  caretPageIndex,
  previewCaretPage,
} from '../src/renderer/print-page-of-selection'

/** three pages of 900 px, cut from one continuous flow */
const SLICES: PageSlice[] = [0, 900, 1800].map((start) => ({ start, end: start + 900, section: 0 }))

/** a view whose caret line sits at these client coordinates */
const viewAt = (top: number, bottom: number, seen: number[] = []) =>
  ({
    state: { selection: { from: 42 } },
    coordsAtPos: (pos: number) => (seen.push(pos), { top, bottom, left: 0, right: 0 }),
  }) as never

describe('caretFlowY', () => {
  it('measures the middle of the caret line in flow coordinates, zoom taken out', () => {
    const seen: number[] = []
    // the flow starts at client y 100 and is drawn at 150%
    expect(caretFlowY(viewAt(1450, 1480, seen), 100, 1.5)).toBe(910)
    expect(seen).toEqual([42])
  })

  it('is null when the caret has no place on screen', () => {
    const broken = {
      state: { selection: { from: 1 } },
      coordsAtPos: () => {
        throw new Error('no DOM range')
      },
    } as never
    expect(caretFlowY(broken, 0, 1)).toBeNull()
  })
})

describe('caretPageIndex', () => {
  it('is the page the caret line is on, also inside a block that started pages earlier', () => {
    expect(caretPageIndex(SLICES, 10)).toBe(0)
    expect(caretPageIndex(SLICES, 910)).toBe(1)
    expect(caretPageIndex(SLICES, 2600)).toBe(2)
  })

  it('is the first page when the caret or the pages are unknown', () => {
    expect(caretPageIndex(SLICES, null)).toBe(0)
    expect(caretPageIndex([], 910)).toBe(0)
  })
})

describe('previewCaretPage', () => {
  it('reads what the preview measured, not what its sheets contain', () => {
    // as in the app: every sheet holds the whole document and shows one window of it
    const sheet =
      '<div class="pv-page"><p data-idx="0"></p><p data-idx="1"></p><p data-idx="2"></p></div>'
    document.body.innerHTML = `<div class="pagination-preview" data-caret-page="2">${sheet.repeat(3)}</div>`
    expect(previewCaretPage()).toBe(2)
    document.body.innerHTML = ''
    expect(previewCaretPage()).toBe(0)
  })
})
