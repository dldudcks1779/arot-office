import { describe, expect, it, vi } from 'vitest'
import {
  createMobileTextSelection,
  mobileClientRect,
} from '../studio-plugin/mobile-text-selection.mjs'

const pos = (charOffset: number, paragraphIndex = 0, sectionIndex = 0) => ({
  sectionIndex,
  paragraphIndex,
  charOffset,
})
const nested = (offset: number, para: number, cell = 3) => ({
  ...pos(offset, para),
  parentParaIndex: 6,
  controlIndex: 1,
  cellIndex: 2,
  cellParaIndex: 7,
  cellPath: [
    { controlIndex: 1, cellIndex: 2, cellParaIndex: 7 },
    { controlIndex: 0, cellIndex: cell, cellParaIndex: para },
  ],
  isTextBox: undefined,
})
type Position = ReturnType<typeof pos> | ReturnType<typeof nested>
const text = 'hello world'

function studio() {
  let focus: Position = pos(0)
  let anchor: Position | null = null
  const dataset = { ieumMobileTextSelection: 'view' }
  const hitTest = vi.fn((_page: number, x: number): Position => pos(Math.round(x / 10)))
  const updateCaret = vi.fn()
  const performDelete = vi.fn()
  const input = {
    container: {
      ownerDocument: { documentElement: { dataset } },
      querySelector: () => ({
        clientWidth: 420,
        getBoundingClientRect: () => ({ left: -20, top: -15 }),
      }),
    },
    virtualScroll: {
      getPageOffset: () => 20,
      getPageLeftResolved: () => 30,
    },
    viewportManager: { getZoom: () => 2 },
    pagePointFromClientPoint: (x: number, y: number) => ({
      pageIdx: Math.floor(y / 200),
      pageX: x,
      pageY: y % 200,
    }),
    wasm: {
      documentGeneration: 1,
      hitTest,
      getParagraphCount: () => 1,
      getParagraphLength: () => text.length,
      getTextRange: (_sec: number, _para: number, from: number, count: number) =>
        text.slice(from, from + count),
      getCursorRect: (section: number, para: number, off: number) => ({
        pageIndex: section + para,
        x: off * 10,
        y: 10,
        height: 14,
      }),
      getSelectionRects: vi.fn(
        (_sec: number, first: number, from: number, last: number, to: number) =>
          first === last
            ? [{ pageIndex: first, x: from * 10, y: 10, width: (to - from) * 10, height: 14 }]
            : [
                { pageIndex: first, x: from * 10, y: 10, width: 30, height: 14 },
                { pageIndex: last, x: 0, y: 10, width: to * 10, height: 14 },
              ],
      ),
      getCellParagraphCountByPath: vi.fn(() => 2),
      getCellParagraphLengthByPath: vi.fn(() => text.length),
      getTextInCellByPath: vi.fn((_sec, _parent, _path, from, count) =>
        text.slice(from, from + count),
      ),
      getSelectionRectsInCellByPath: vi.fn((_sec, _parent, _path, _sp, from, _ep, to) => [
        { pageIndex: 0, x: from * 10, y: 10, width: (to - from) * 10, height: 14 },
      ]),
    },
    cursor: {
      getSelectionOrdered: () => {
        if (!anchor) return null
        const order =
          anchor.sectionIndex - focus.sectionIndex ||
          anchor.paragraphIndex - focus.paragraphIndex ||
          anchor.charOffset - focus.charOffset
        return order <= 0 ? { start: anchor, end: focus } : { start: focus, end: anchor }
      },
      moveTo: (next: Position) => {
        focus = next
      },
      clearSelection: () => {
        anchor = null
      },
      setAnchor: () => {
        anchor = focus
      },
      resetPreferredX: vi.fn(),
      isInHeaderFooter: () => false,
      isInCellSelectionMode: () => false,
      isInPictureObjectSelection: () => false,
      isInTableObjectSelection: () => false,
    },
    exitFootnoteModeForBodyNavigation: vi.fn(),
    isFormMode: () => false,
    updateCaret,
    performDelete,
  }
  const run = createMobileTextSelection((_text: string, offset: number) =>
    offset < 6 ? { start: 0, end: 5 } : { start: 6, end: 11 },
  )
  const invoke = (request: object) => run({ getInputHandler: () => input }, request)
  return { dataset, input, invoke, hitTest, performDelete, updateCaret }
}

describe('mobile Studio text selection', () => {
  it('accounts for page offsets, zoom and a scrolled content origin', () => {
    const { input } = studio()
    expect(mobileClientRect(input, { pageIndex: 0, x: 12, y: 14, width: 8, height: 10 })).toEqual({
      x: 34,
      y: 33,
      width: 16,
      height: 20,
    })
  })

  it('paints a real word range, drags each end, and clears without scrolling', () => {
    const { input, invoke, updateCaret } = studio()
    const initial = invoke({ action: 'begin', x: 22, y: 18 })
    expect(input.cursor.getSelectionOrdered()).toEqual({ start: pos(0), end: pos(5) })
    expect(initial).toMatchObject({
      adjustable: true,
      start: { x: 10, top: 25, bottom: 53 },
      end: { x: 110, top: 25, bottom: 53 },
    })
    invoke({ action: 'move', edge: 'end', x: 108, y: 16 })
    const last = invoke({ action: 'move', edge: 'start', x: 31, y: 16 }) as { version: number }
    expect(input.cursor.getSelectionOrdered()).toEqual({ start: pos(3), end: pos(11) })
    expect(invoke({ action: 'text', version: last.version })).toBe('lo world')
    invoke({ action: 'clear' })
    expect(input.cursor.getSelectionOrdered()).toBeNull()
    expect(updateCaret.mock.calls).toEqual([[true], [true], [true], [true]])
  })

  it('ignores a margin, an incomplete cell hit and a desktop host', () => {
    const { dataset, invoke, hitTest } = studio()
    expect(invoke({ action: 'begin', x: 22, y: 120 })).toBeNull()
    hitTest.mockReturnValue({ ...pos(2), cellIndex: 0 } as ReturnType<typeof pos>)
    expect(invoke({ action: 'begin', x: 22, y: 17 })).toBeNull()
    dataset.ieumMobileTextSelection = ''
    expect(invoke({ action: 'begin', x: 22, y: 17 })).toBeNull()
  })

  it('extends across page boundaries and keeps off-screen endpoints', () => {
    const { input, hitTest, invoke } = studio()
    input.virtualScroll.getPageOffset = (page = 0) => 20 + page * 400
    hitTest.mockImplementation((page, x) => pos(Math.round(x / 10), page))
    invoke({ action: 'begin', x: 22, y: 18 })
    const result = invoke({ action: 'move', edge: 'end', x: 83, y: 218 })
    expect(input.cursor.getSelectionOrdered()).toEqual({ start: pos(0), end: pos(8, 1) })
    expect(result).toMatchObject({ start: { top: 25 }, end: { top: 425 } })
    expect(invoke({ action: 'layout' })).toEqual(result)
  })

  it('reads across sections and refuses editing the cross-section range', () => {
    const { dataset, hitTest, invoke, performDelete } = studio()
    dataset.ieumMobileTextSelection = 'edit'
    hitTest.mockImplementation((page, x) => pos(Math.round(x / 10), 0, page))
    invoke({ action: 'begin', x: 22, y: 18 })
    const result = invoke({ action: 'move', edge: 'end', x: 83, y: 218 }) as { version: number }
    expect(result).toMatchObject({ canEditRange: false, adjustable: true })
    expect(invoke({ action: 'text', version: result.version })).toBe('hello world\nhello wo')
    expect(invoke({ action: 'cut', version: result.version })).toBeNull()
    expect(performDelete).not.toHaveBeenCalled()
  })

  it('uses the innermost cell paragraph and clamps an outward drag to its boundary', () => {
    const { input, hitTest, invoke } = studio()
    hitTest.mockReturnValue(nested(2, 0))
    const initial = invoke({ action: 'begin', x: 22, y: 18 }) as { version: number }
    expect(invoke({ action: 'text', version: initial.version })).toBe('hello')
    hitTest.mockReturnValue(nested(8, 1))
    invoke({ action: 'move', edge: 'end', x: 83, y: 18 })
    expect(input.cursor.getSelectionOrdered()?.end).toMatchObject(nested(8, 1))
    hitTest.mockReturnValue(nested(8, 0, 4))
    const clamped = invoke({ action: 'move', edge: 'end', x: 114, y: 18 }) as { version: number }
    expect(input.cursor.getSelectionOrdered()?.end).toMatchObject(nested(11, 1))
    expect(invoke({ action: 'text', version: clamped.version })).toBe('hello world\nhello world')
    expect(input.wasm.getSelectionRectsInCellByPath).toHaveBeenLastCalledWith(
      0,
      6,
      JSON.stringify(nested(0, 0).cellPath),
      0,
      0,
      1,
      11,
      { startPageHint: 0, endPageHint: 0 },
    )
  })

  it('requires the current editable range when deleting after a clipboard write', () => {
    const { dataset, invoke, performDelete } = studio()
    const initial = invoke({ action: 'begin', x: 22, y: 18 }) as { version: number }
    invoke({ action: 'cut', version: initial.version })
    dataset.ieumMobileTextSelection = 'edit'
    invoke({ action: 'cut', version: initial.version - 1 })
    expect(performDelete).not.toHaveBeenCalled()
    expect(invoke({ action: 'cut', version: initial.version })).toBe(true)
    expect(performDelete).toHaveBeenCalledOnce()
  })

  it('keeps the range over a format the app applied to it, and only in edit mode', () => {
    const { dataset, input, invoke } = studio()
    dataset.ieumMobileTextSelection = 'edit'
    const initial = invoke({ action: 'begin', x: 22, y: 18 }) as { version: number }
    input.wasm.documentGeneration = 2
    input.wasm.getSelectionRects.mockReturnValueOnce([
      { pageIndex: 0, x: 0, y: 10, width: 60, height: 14 },
    ])
    const kept = invoke({ action: 'formatted', version: initial.version })
    expect(kept).toMatchObject({ version: initial.version, end: { x: 110 + 20 } })
    expect(input.cursor.getSelectionOrdered()).toEqual({ start: pos(0), end: pos(5) })
    // the adopted generation holds for plain requests afterwards
    expect(invoke({ action: 'layout' })).toEqual(kept)
    // a stale version is refused
    input.wasm.documentGeneration = 3
    expect(invoke({ action: 'formatted', version: initial.version - 1 })).toBeNull()
    expect(invoke({ action: 'layout' })).toBeNull()
  })

  it('still drops the range on any other document change and outside edit mode', () => {
    const { dataset, input, invoke } = studio()
    const initial = invoke({ action: 'begin', x: 22, y: 18 }) as { version: number }
    input.wasm.documentGeneration = 2
    expect(invoke({ action: 'formatted', version: initial.version })).toBeNull()
    dataset.ieumMobileTextSelection = 'edit'
    const next = invoke({ action: 'begin', x: 22, y: 18 }) as { version: number }
    input.wasm.documentGeneration = 3
    expect(invoke({ action: 'layout' })).toBeNull()
    expect(invoke({ action: 'formatted', version: next.version })).toBeNull()
  })

  it('does not keep a range whose text moved under the format', () => {
    const { dataset, input, invoke } = studio()
    dataset.ieumMobileTextSelection = 'edit'
    const initial = invoke({ action: 'begin', x: 22, y: 18 }) as { version: number }
    input.wasm.documentGeneration = 2
    input.cursor.moveTo(pos(4))
    expect(invoke({ action: 'formatted', version: initial.version })).toBeNull()
  })
})
