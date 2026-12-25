// Two fingers on the PDF pages: they move the page and zoom it at once, the point under their
// midpoint follows it, nothing jumps when they lift (one after the other), a two-finger tap (undo)
// leaves the page alone, and a palm beside the pages does nothing while a pen writes, while the
// pen's own touch, where no page layer took it, is left to scroll the page.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import {
  INITIAL_PDF_VIEW_STATE,
  PdfViewer,
  type PdfViewerHandle,
} from '../src/renderer/editors/pdf/view/PdfViewer'

const VIEW_W = 400
const VIEW_H = 800

type Pt = readonly [number, number]

let root: Root | null = null
let host: HTMLElement
const viewer = createRef<PdfViewerHandle>()

const q = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector)!
const scroller = () => q('[data-testid="pdf-scroll"]')
const column = () => q('.m-pdf-pages')
const px = (value: string) => Number.parseFloat(value)

function touch(
  type: string,
  points: readonly Pt[],
  opts: { cancelable?: boolean; on?: Element; changed?: number } = {},
): Event {
  const event = new Event(type, { bubbles: true, cancelable: opts.cancelable ?? true })
  Object.defineProperty(event, 'touches', {
    value: points.map(([clientX, clientY]) => ({
      clientX,
      clientY,
      target: opts.on ?? scroller(),
    })),
  })
  Object.defineProperty(event, 'changedTouches', {
    value: opts.changed === undefined ? [] : [{ identifier: opts.changed }],
  })
  act(() => void (opts.on ?? scroller()).dispatchEvent(event))
  return event
}

/** Where a point of the page column shows in the viewport, the live transform included. */
function shows([x, y]: Pt): [number, number] {
  const el = scroller()
  const style = column().style
  const m = /translate\((-?[\d.e-]+)px, (-?[\d.e-]+)px\) scale\(([\d.e-]+)\)/.exec(style.transform)
  const [tx, ty, k] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 1]
  const [ox, oy] = style.transformOrigin ? style.transformOrigin.split(' ').map(px) : [0, 0]
  return [ox! + (x - ox!) * k + tx - el.scrollLeft, oy! + (y - oy!) * k + ty - el.scrollTop]
}

/** Where a place inside a page shows, by fractions of the page box. */
function showsOnPage(page: number, fx: number, fy: number): [number, number] {
  const s = q(`.m-pdf-page[data-page="${page}"]`).style
  return shows([px(s.left) + fx * px(s.width), px(s.top) + fy * px(s.height)])
}

function mountViewer(pageCount: number, penDown?: () => boolean, size: Pt = [600, 800]) {
  const [width, height] = size
  const page = {
    rotate: 0,
    getViewport: ({ scale }: { scale: number }) => ({
      width: width * scale,
      height: height * scale,
    }),
    render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
    streamTextContent: () => new ReadableStream({ start: (c) => c.close() }),
    getAnnotations: () => new Promise(() => {}),
  }
  const model = {
    proxy: { getPage: async () => page } as unknown as PDFDocumentProxy,
    pages: Array.from({ length: pageCount }, () => ({
      width,
      height,
      rotate: 0,
      origin: [0, 0],
      userUnit: 1,
    })),
    failedPages: new Set<number>(),
  } as unknown as PdfOpenedDocument
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() =>
    root!.render(
      <PdfViewer
        ref={viewer}
        model={model}
        initialView={INITIAL_PDF_VIEW_STATE}
        onViewChange={() => {}}
        onGoToDest={() => {}}
        penDown={penDown}
        labels={{
          page: (n) => `p${n}`,
          brokenPage: 'broken',
          internalLink: 'link',
          scrollbar: 'scroll',
          scrollPosition: (n, count) => `${n}/${count}`,
        }}
      />,
    ),
  )
}

const scrollTo = (top: number) =>
  act(() => {
    scroller().scrollTop = top
    scroller().dispatchEvent(new Event('scroll'))
  })

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null as never)
  const isScroller = (el: Element) => el.classList.contains('m-pdf-scroll')
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScroller(this) ? VIEW_W : 0
  })
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return isScroller(this) ? VIEW_H : 0
  })
  // a scroller that stops at its content, as a browser's does (jsdom has no layout)
  const place = new WeakMap<Element, { top: number; left: number }>()
  const at = (el: Element) => place.get(el) ?? { top: 0, left: 0 }
  const most = (el: Element, side: 'width' | 'height', view: number) =>
    Math.max(0, px(el.querySelector<HTMLElement>('.m-pdf-pages')?.style[side] ?? '0') - view)
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    return at(this).top
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
    this: Element,
    v: number,
  ) {
    place.set(this, { ...at(this), top: Math.min(Math.max(v, 0), most(this, 'height', VIEW_H)) })
  })
  vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(function (this: Element) {
    return at(this).left
  })
  vi.spyOn(Element.prototype, 'scrollLeft', 'set').mockImplementation(function (
    this: Element,
    v: number,
  ) {
    place.set(this, { ...at(this), left: Math.min(Math.max(v, 0), most(this, 'width', VIEW_W)) })
  })
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
  vi.restoreAllMocks()
})

describe('two fingers on the pages', () => {
  it('move the page with them and keep the zoom, whichever finger lifts first', () => {
    mountViewer(10)
    const fit = viewer.current!.getScale()
    scrollTo(300)
    touch('touchstart', [[100, 600]])
    touch('touchstart', [
      [100, 600],
      [300, 600],
    ])
    // real fingers do not keep their distance to the pixel
    for (let i = 1; i <= 20; i++) {
      const move = touch('touchmove', [
        [100, 600 - 10 * i],
        [300 + (i % 2) * 6, 600 - 10 * i],
      ])
      expect(move.defaultPrevented).toBe(true)
    }
    // 200 px up, less the travel a two-finger tap is allowed
    const top = scroller().scrollTop
    expect(top).toBeGreaterThan(485)
    expect(top).toBeLessThanOrEqual(490.5)
    touch('touchend', [[300, 400]])
    expect(scroller().scrollTop).toBeCloseTo(top, 6)
    // the finger that stayed moves nothing by itself here
    touch('touchmove', [[300, 380]])
    touch('touchend', [])
    expect(scroller().scrollTop).toBeCloseTo(top, 6)
    expect(viewer.current!.getScale()).toBe(fit)
    expect(column().style.transform).toBe('')
  })

  it('zoom and move at once: the point between them stays between them, also once lifted', () => {
    mountViewer(10)
    const fit = viewer.current!.getScale()
    scrollTo(1000)
    const mid: Pt = [200, 400]
    touch('touchstart', [
      [150, 400],
      [250, 400],
    ])
    const held: Pt = [mid[0] + scroller().scrollLeft, mid[1] + scroller().scrollTop]
    // a place inside a page, by fractions, to look for after the new zoom is drawn
    const page = 2
    const box = q(`.m-pdf-page[data-page="${page}"]`).style
    const fx = (held[0] - px(box.left)) / px(box.width)
    const fy = (held[1] - px(box.top)) / px(box.height)
    let now: Pt = mid
    for (let i = 1; i <= 10; i++) {
      now = [mid[0] - 4 * i, mid[1] - 15 * i]
      const half = 50 + 10 * i
      touch('touchmove', [
        [now[0] - half, now[1]],
        [now[0] + half, now[1]],
      ])
    }
    const live = shows(held)
    // under the midpoint, but for the slop it started after
    expect(Math.hypot(live[0] - now[0], live[1] - now[1])).toBeLessThanOrEqual(10.5)
    touch('touchend', [[60, 250]])
    expect(viewer.current!.getScale()).toBeGreaterThan(fit * 2)
    const after = showsOnPage(page, fx, fy)
    expect(Math.abs(after[0] - live[0])).toBeLessThan(1.5)
    expect(Math.abs(after[1] - live[1])).toBeLessThan(1.5)
  })

  it('leave the page and the zoom alone while it can still be a tap (undo)', () => {
    mountViewer(10)
    const fit = viewer.current!.getScale()
    scrollTo(300)
    touch('touchstart', [
      [100, 600],
      [300, 600],
    ])
    // both fingers within the tap's 10 px, in the same and in opposite directions
    touch('touchmove', [
      [106, 606],
      [306, 606],
    ])
    touch('touchmove', [
      [91, 600],
      [309, 600],
    ])
    touch('touchend', [[309, 600]])
    touch('touchend', [])
    expect(scroller().scrollTop).toBe(300)
    expect(viewer.current!.getScale()).toBe(fit)
  })

  it('stop where scrolling stops, so nothing springs back', () => {
    mountViewer(10)
    scrollTo(50)
    touch('touchstart', [
      [100, 200],
      [300, 200],
    ])
    touch('touchmove', [
      [100, 500],
      [300, 500],
    ])
    expect(shows([0, 0])[1]).toBeCloseTo(0, 6)
    touch('touchend', [])
    expect(scroller().scrollTop).toBe(0)
  })

  it('go on from the same place when one of three fingers lifts', () => {
    mountViewer(10)
    scrollTo(500)
    touch('touchstart', [
      [100, 400],
      [300, 400],
    ])
    touch('touchmove', [
      [100, 300],
      [300, 300],
    ])
    const before = scroller().scrollTop
    touch('touchstart', [
      [100, 300],
      [300, 300],
      [380, 700],
    ])
    // the first finger lifts: another pair is left, elsewhere and further apart
    touch('touchend', [
      [300, 300],
      [380, 700],
    ])
    touch('touchmove', [
      [300, 300],
      [380, 700],
    ])
    expect(scroller().scrollTop).toBeCloseTo(before, 6)
    touch('touchmove', [
      [300, 280],
      [380, 680],
    ])
    expect(scroller().scrollTop).toBeCloseTo(before + 20, 6)
    touch('touchend', [])
  })

  it('do not leap when one of three lifts before the page began to move', () => {
    mountViewer(10)
    // two fingers and a palm; the first lifts, the other two move or spread
    const three = () => {
      scrollTo(500)
      touch('touchstart', [
        [100, 400],
        [200, 400],
      ])
      touch('touchstart', [
        [100, 400],
        [200, 400],
        [320, 700],
      ])
      touch('touchend', [
        [200, 400],
        [320, 700],
      ])
    }
    three()
    touch('touchmove', [
      [200, 389],
      [320, 689],
    ])
    expect(scroller().scrollTop).toBeCloseTo(501, 6)
    touch('touchmove', [
      [200, 380],
      [320, 680],
    ])
    expect(scroller().scrollTop).toBeCloseTo(510, 6)
    touch('touchend', [])

    // a zoom that starts then holds the place that was between the first two
    three()
    const held: Pt = [150, 900]
    expect(shows(held)[1]).toBeCloseTo(400, 6)
    touch('touchmove', [
      [200, 385],
      [320, 715],
    ])
    expect(column().style.transform).toContain('scale(1.')
    expect(shows(held)[1]).toBeCloseTo(400, 6)
    touch('touchend', [])
  })

  it('do not scroll twice where the browser already scrolls by itself', () => {
    mountViewer(10)
    scrollTo(500)
    touch('touchstart', [
      [100, 400],
      [300, 400],
    ])
    const pt: Pt = [200, 900]
    // the browser moved the page by 100 itself and its events cannot be stopped any more
    scrollTo(600)
    touch(
      'touchmove',
      [
        [100, 300],
        [300, 300],
      ],
      { cancelable: false },
    )
    expect(scroller().scrollTop).toBe(600)
    expect(shows(pt)[1]).toBeCloseTo(400 - 100 + 10, 6)
  })
})

describe('a palm beside the pages', () => {
  it('neither zooms nor moves the page while a pen writes', () => {
    let writing = true
    mountViewer(1, () => writing, [600, 300])
    const fit = viewer.current!.getScale()
    // the pen on the page and the palm on the empty area under it
    const down = touch('touchstart', [
      [100, 100],
      [200, 600],
    ])
    expect(down.defaultPrevented).toBe(true)
    touch('touchmove', [
      [100, 100],
      [200, 700],
    ])
    expect(column().style.transform).toBe('')
    touch('touchend', [])
    expect(viewer.current!.getScale()).toBe(fit)
    // with no pen down the same touches zoom
    writing = false
    expect(
      touch('touchstart', [
        [100, 100],
        [200, 600],
      ]).defaultPrevented,
    ).toBe(false)
    touch('touchmove', [
      [100, 100],
      [200, 700],
    ])
    expect(column().style.transform).toContain('scale(1.')
    touch('touchend', [])
  })
})

describe('the pen’s own touch', () => {
  const pen = (type: string, on: Element) =>
    act(
      () =>
        void on.dispatchEvent(
          new PointerEvent(type, { bubbles: true, pointerId: 9, pointerType: 'pen' }),
        ),
    )

  it('is left to scroll the page where no layer took it; a palm’s is still held', () => {
    let down = false
    mountViewer(10, () => down)
    const page = q('.m-pdf-page')
    down = true
    pen('pointerdown', page)
    const at: Pt = [100, 100]
    const palm: Pt = [300, 600]
    const own = (type: string, points: readonly Pt[]) =>
      touch(type, points, { on: page, changed: 4 }).defaultPrevented
    const other = (type: string, points: readonly Pt[]) =>
      touch(type, points, { on: page, changed: 5 }).defaultPrevented
    expect(own('touchstart', [at])).toBe(false)
    expect(own('touchmove', [[100, 60]])).toBe(false)
    expect(other('touchstart', [at, palm])).toBe(true)
    expect(other('touchmove', [at, palm])).toBe(true)
    // the two are no pinch
    expect(own('touchmove', [[100, 20], palm])).toBe(false)
    expect(column().style.transform).toBe('')
    pen('pointerup', page)
    down = false
  })

  it('is not mistaken: the touch after a layer took the pen’s is a palm’s', () => {
    let down = false
    mountViewer(10, () => down)
    const page = q('.m-pdf-page')
    page.addEventListener(
      'touchstart',
      (e) => {
        e.preventDefault()
        e.stopPropagation()
      },
      { once: true },
    )
    down = true
    pen('pointerdown', page)
    touch('touchstart', [[100, 100]], { on: page, changed: 4 })
    const palm = touch('touchstart', [[300, 600]], { changed: 5 })
    expect(palm.defaultPrevented).toBe(true)
  })
})

describe('the page scroller', () => {
  it('counts from the left in a right-to-left screen language, its pages do not', () => {
    const css = readFileSync(
      resolve(__dirname, '../src/renderer/editors/pdf/view/pdfView.css'),
      'utf8',
    )
    const rule = (selector: string) => css.slice(css.indexOf(`\n${selector} {`)).split('}')[0]!
    expect(rule('.m-pdf-scroll')).toContain('direction: ltr;')
    expect(rule("[dir='rtl'] .m-pdf-page")).toContain('direction: rtl;')
  })
})
