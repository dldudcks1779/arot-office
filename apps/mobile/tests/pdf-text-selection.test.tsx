import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PdfTextSelection } from '../src/renderer/editors/pdf/view/PdfTextSelection'
import { computePageLayout } from '../src/renderer/editors/pdf/view/layout'
import { pdfPageGeom, type PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { textRunsOf } from '../src/renderer/editors/pdf/features/annot/textRuns'
import {
  rangeText,
  selectionMenuTop,
  wordAt,
  type PdfSelectionAction,
} from '../src/renderer/editors/pdf/view/textSelectionModel'

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn().mockResolvedValue('') }))
vi.mock('@genoffice/mobile-bridge/transport', () => ({
  createTauriMobileTransport: () => ({ invoke }),
}))

const size = { width: 400, height: 500 }
const geom = { ...size, userUnit: 1, rotate: 0, origin: [0, 0] }
const layout = computePageLayout([size, size], 1, size.width)
const item = (str: string, y = 400, hasEOL = false) => ({
  str,
  width: str.length * 10,
  height: 20,
  transform: [20, 0, 0, 20, 40, y],
  hasEOL,
})

function fixture(scanned = false) {
  const contents = [
    scanned ? [] : [item('Hello world', 400, true), item('Next line', 370)],
    [item('Page two')],
  ]
  return {
    pages: [geom, geom],
    failedPages: new Set(),
    proxy: {
      getPage: async (page: number) => ({
        getTextContent: async () => ({ items: contents[page - 1], styles: {} }),
      }),
    },
  } as unknown as PdfOpenedDocument
}

let host: HTMLElement
let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  invoke.mockClear()
  vi.useFakeTimers()
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.useRealTimers()
})

const find = (id: string) => host.querySelector<HTMLButtonElement>(`[data-testid="${id}"]`)
function mount(
  model: PdfOpenedDocument,
  run?: () => void,
  enabled = true,
  menu?: {
    actions: readonly PdfSelectionAction[]
    moreActions: readonly PdfSelectionAction[]
  },
) {
  const scroll = createRef<HTMLDivElement>()
  act(() =>
    root.render(
      <>
        <div ref={scroll}>
          <div className="m-pdf-page" data-page="0" data-rendered="true" />
          <div className="m-pdf-page" data-page="1" data-rendered="true" />
        </div>
        <PdfTextSelection
          scrollRef={scroll}
          model={model}
          layout={layout}
          geomOf={(i) => pdfPageGeom(model, i)}
          options={{
            lang: 'en',
            enabled,
            modeKey: run ? 'edit' : 'view',
            actions: run ? [{ id: 'edit', label: 'Edit', run }] : undefined,
            ...menu,
          }}
        />
      </>,
    ),
  )
  scroll.current!.getBoundingClientRect = () => new DOMRect(0, 0, 400, 450)
  const pages = scroll.current!.querySelectorAll<HTMLElement>('.m-pdf-page')
  pages[0]!.getBoundingClientRect = () => new DOMRect(0, 0, 400, 500)
  pages[1]!.getBoundingClientRect = () => new DOMRect(0, 508, 400, 500)
  return pages[0]!
}

function finger(
  target: Element,
  type: string,
  x: number,
  y: number,
  primary = true,
  timeStamp = performance.now(),
  samples: Pick<PointerEvent, 'timeStamp' | 'clientX' | 'clientY'>[] = [],
) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
  Object.defineProperties(event, {
    timeStamp: { value: timeStamp },
    getCoalescedEvents: { value: () => samples },
    pointerType: { value: 'touch' },
    pointerId: { value: primary ? 1 : 2 },
    isPrimary: { value: primary },
  })
  act(() => target.dispatchEvent(event))
  return event
}

async function hold(page: Element, x = 65, y = 95) {
  finger(page, 'pointerdown', x, y)
  await act(async () => vi.advanceTimersByTimeAsync(500))
  return finger(page, 'pointerup', x, y)
}

describe('direct PDF text selection', () => {
  it('selects a word, suppresses the held tap and copies it in view mode', async () => {
    const page = mount(fixture())
    expect((await hold(page)).defaultPrevented).toBe(true)
    expect(find('pdf-selection-start')).toBeTruthy()
    expect(find('pdf-selection-end')).toBeTruthy()
    expect(find('pdf-selection-edit')).toBeNull()
    expect(find('pdf-selection-menu')!.textContent).toBe('CopySelect all')
    await act(async () => find('pdf-selection-copy')!.click())
    expect(invoke).toHaveBeenCalledWith('mobile_clipboard_text', { text: 'Hello' })
  })

  it('lets a pen select on a long press only when asked to, and tells whether it found a word', async () => {
    const pen = (target: Element, type: string, x: number, y: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
      })
      Object.defineProperties(event, {
        timeStamp: { value: performance.now() },
        getCoalescedEvents: { value: () => [] },
        pointerType: { value: 'pen' },
        pointerId: { value: 5 },
        isPrimary: { value: true },
      })
      act(() => target.dispatchEvent(event))
    }
    let page = mount(fixture())
    pen(page, 'pointerdown', 65, 95)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    pen(page, 'pointerup', 65, 95)
    expect(find('pdf-selection-start')).toBeNull()

    const onPenHold = vi.fn()
    const scroll = createRef<HTMLDivElement>()
    act(() =>
      root.render(
        <>
          <div ref={scroll}>
            <div className="m-pdf-page" data-page="0" data-rendered="true" />
          </div>
          <PdfTextSelection
            scrollRef={scroll}
            model={fixture()}
            layout={layout}
            geomOf={(i) => pdfPageGeom(fixture(), i)}
            options={{ lang: 'en', enabled: true, modeKey: 'view', pen: true, onPenHold }}
          />
        </>,
      ),
    )
    page = scroll.current!.querySelector<HTMLElement>('.m-pdf-page')!
    page.getBoundingClientRect = () => new DOMRect(0, 0, 400, 500)
    pen(page, 'pointerdown', 65, 95)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    pen(page, 'pointerup', 65, 95)
    expect(onPenHold).toHaveBeenCalledWith(5, true)
    expect(find('pdf-selection-start')).toBeTruthy()
    pen(page, 'pointerdown', 300, 300)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    pen(page, 'pointerup', 300, 300)
    expect(onPenHold).toHaveBeenLastCalledWith(5, false)
  })

  it('selects text when PDF.js cannot async-iterate a ReadableStream', async () => {
    const model = fixture()
    const getTextContent = vi.fn(async () => {
      throw new TypeError('ReadableStream is not async iterable')
    })
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue({ items: [item('Hello world', 400, true)], styles: {} })
        controller.enqueue({ items: [item('Next line', 370)], styles: {} })
        controller.close()
      },
    })
    vi.spyOn(model.proxy, 'getPage').mockResolvedValue({
      getTextContent,
      streamTextContent: () => stream,
    } as unknown as Awaited<ReturnType<typeof model.proxy.getPage>>)
    const prototype = ReadableStream.prototype
    const iterator = Object.getOwnPropertyDescriptor(prototype, Symbol.asyncIterator)
    Reflect.deleteProperty(prototype, Symbol.asyncIterator)
    try {
      const page = mount(model)
      await hold(page, 65, 125)
      expect(find('pdf-selection-start')).toBeTruthy()
      expect(find('pdf-selection-end')).toBeTruthy()
      await act(async () => find('pdf-selection-copy')!.click())
      expect(invoke).toHaveBeenCalledWith('mobile_clipboard_text', { text: 'Next' })
      expect(getTextContent).not.toHaveBeenCalled()
      expect(stream.locked).toBe(false)
    } finally {
      if (iterator) Object.defineProperty(prototype, Symbol.asyncIterator, iterator)
    }
  })

  it('copies all pages in document order and keeps the menu anchor', async () => {
    const page = mount(fixture())
    await hold(page)
    await act(async () => find('pdf-selection-all')!.click())
    expect(find('pdf-selection-start')).toBeNull()
    await act(async () => find('pdf-selection-copy')!.click())
    expect(invoke).toHaveBeenCalledWith('mobile_clipboard_text', {
      text: 'Hello world\nNext line\n\nPage two',
    })
  })

  it('extends a held word and lets an end handle move back before opening an edit', async () => {
    const run = vi.fn()
    const page = mount(fixture(), run)
    finger(page, 'pointerdown', 65, 95)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    finger(page, 'pointermove', 150, 95)
    finger(page, 'pointerup', 150, 95)
    const end = find('pdf-selection-end')!
    expect(end.style.left).toBe('150px')
    end.setPointerCapture = vi.fn()
    finger(end, 'pointerdown', 150, 105)
    finger(end, 'pointermove', 130, 105)
    finger(end, 'pointerup', 130, 105)
    act(() => find('pdf-selection-edit')!.click())
    expect(run).toHaveBeenCalledWith({
      pageIndex: 0,
      at: [85, 406],
      text: 'Hello wor',
      quads: [[40, 416, 130, 416, 40, 396, 130, 396]],
    })
  })

  it('leaves scrolling, two-finger input, tool surfaces and image-only pages alone', async () => {
    const page = mount(fixture())
    finger(page, 'pointerdown', 65, 95)
    expect(finger(page, 'pointermove', 65, 140).defaultPrevented).toBe(false)
    finger(page, 'pointercancel', 65, 140)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    expect(find('pdf-text-selection')).toBeNull()

    finger(page, 'pointerdown', 65, 95)
    finger(page, 'pointerdown', 90, 110, false)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    finger(page, 'pointerup', 65, 95)
    expect(find('pdf-text-selection')).toBeNull()

    const blocked = mount(fixture(), undefined, false)
    expect((await hold(blocked)).defaultPrevented).toBe(false)
    expect(find('pdf-text-selection')).toBeNull()
  })

  it('lets an early swipe scroll when the move arrives after the hold timer', async () => {
    const page = mount(fixture())
    finger(page, 'pointerdown', 65, 95, true, 1000)
    await act(async () => vi.advanceTimersByTimeAsync(500))
    expect(finger(page, 'pointermove', 65, 140, true, 1050).defaultPrevented).toBe(false)
    expect(finger(page, 'pointerup', 65, 140, true, 1100).defaultPrevented).toBe(false)
    expect(find('pdf-text-selection')).toBeNull()
  })

  it('clears a held selection on a quick tap without a compatibility click', async () => {
    const page = mount(fixture())
    await hold(page)
    expect(find('pdf-selection-menu')).toBeTruthy()
    finger(page, 'pointerdown', 65, 95)
    finger(page, 'pointercancel', 65, 95)
    expect(find('pdf-selection-menu')).toBeTruthy()
    finger(page, 'pointerdown', 65, 95)
    finger(page, 'pointerup', 65, 95)
    expect(find('pdf-text-selection')).toBeNull()
  })

  it('uses the first coalesced sample outside the slop and accepts the next hold', async () => {
    const page = mount(fixture())
    finger(page, 'pointerdown', 65, 95, true, 1000)
    await act(async () => vi.advanceTimersByTimeAsync(550))
    const move = finger(page, 'pointermove', 66, 95, true, 1510, [
      { clientX: 67, clientY: 95, timeStamp: 1010 },
      { clientX: 84, clientY: 95, timeStamp: 1050 },
      { clientX: 66, clientY: 95, timeStamp: 1510 },
    ])
    expect(move.defaultPrevented).toBe(false)
    finger(page, 'pointerup', 66, 95, true, 1520)
    expect(find('pdf-text-selection')).toBeNull()
    expect((await hold(page)).defaultPrevented).toBe(true)
    expect(find('pdf-selection-menu')).toBeTruthy()
  })

  it('shows no handles on an image-only page', async () => {
    const page = mount(fixture(true))
    await hold(page)
    expect(find('pdf-text-selection')).toBeNull()
  })

  it('finds an individual Korean word and rejects inter-word whitespace and blank space', () => {
    const runs = textRunsOf([item('안녕 세상')])
    const word = wordAt(runs, 78, 405)!
    expect(rangeText(runs, word)).toBe('세상')
    expect(wordAt(runs, 65, 405)).toBeNull()
    expect(wordAt(runs, 75, 430)).toBeNull()
  })

  const action = (id: string, run = vi.fn()): PdfSelectionAction => ({ id, label: id, run })
  const items = () =>
    Array.from(find('pdf-selection-menu')!.querySelectorAll<HTMLElement>('button'), (b) =>
      b.dataset.testid!.replace('pdf-selection-', ''),
    )

  it('puts the first actions on one line with [More], which turns it in place into the rest', async () => {
    const strike = vi.fn()
    const page = mount(fixture(), undefined, true, {
      actions: [action('highlight'), action('underline'), action('memo')],
      moreActions: [action('strikeout', strike), action('edit')],
    })
    await hold(page)
    expect(items()).toEqual(['copy', 'highlight', 'underline', 'memo', 'more'])
    expect(find('pdf-selection-more')!.getAttribute('aria-label')).toBe('More')
    expect(find('pdf-selection-more')!.querySelector('svg')).toBeTruthy()
    act(() => find('pdf-selection-more')!.click())
    expect(items()).toEqual(['back', 'all', 'strikeout', 'edit'])
    act(() => find('pdf-selection-back')!.click())
    expect(items()).toEqual(['copy', 'highlight', 'underline', 'memo', 'more'])
    act(() => find('pdf-selection-more')!.click())
    act(() => find('pdf-selection-strikeout')!.click())
    expect(strike).toHaveBeenCalledWith(
      expect.objectContaining({ pageIndex: 0, text: 'Hello', quads: [expect.any(Array)] }),
    )
    // a new hold starts on the first line again
    await hold(page)
    expect(items()).toEqual(['copy', 'highlight', 'underline', 'memo', 'more'])
  })

  it('keeps only [Select all] behind [More] when there is nothing else, and copies after select all', async () => {
    const page = mount(fixture(), undefined, true, {
      actions: [action('highlight')],
      moreActions: [],
    })
    await hold(page)
    act(() => find('pdf-selection-more')!.click())
    expect(items()).toEqual(['back', 'all'])
    await act(async () => find('pdf-selection-all')!.click())
    expect(items()).toEqual(['copy', 'all'])
  })

  it('places the menu above the selected text, below it when there is no room, never over it', async () => {
    const page = mount(fixture())
    await hold(page)
    const menu = find('pdf-selection-menu')!
    const start = find('pdf-selection-start')!
    // the held word's line ends at the handles' tip (about 100 px) and is at least 16 px
    // tall; the menu (no height in jsdom) sits a gap above the line
    const tip = parseFloat(start.style.top)
    expect(tip).toBeGreaterThan(90)
    expect(parseFloat(menu.style.top)).toBeLessThanOrEqual(tip - 16 - 8)

    // room above: right above with a gap
    expect(selectionMenuTop({ top: 200, bottom: 220 }, 600, 48)).toBe(200 - 8 - 48)
    // no room above: under the text past the handles
    expect(selectionMenuTop({ top: 30, bottom: 50 }, 600, 48)).toBe(50 + 28)
    // the bottom reserve (a floating bar) counts: still not over the text
    const top = selectionMenuTop({ top: 30, bottom: 50 }, 600, 48, 480)
    expect(top + 48 <= 30 || top >= 50).toBe(true)
    // neither side has room: the side with more room, inside the layer
    const squeezed = selectionMenuTop({ top: 20, bottom: 90 }, 140, 48)
    expect(squeezed).toBeGreaterThanOrEqual(8)
    expect(squeezed).toBeLessThanOrEqual(140 - 8 - 48)
  })
})
