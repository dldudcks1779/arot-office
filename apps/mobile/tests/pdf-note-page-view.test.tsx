// Unsaved note pages on screen (spec S11 "note pages", decided 2026-12-21): the viewer shows a
// page added while editing in its place among the document's pages, with the paper the save
// will draw, before the save; the document's own pages keep their indices for search hits,
// scrolling and the overlays; the geometry of the added page is known to every feature.
import { act, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { notePaperOperators } from '../../pdf/src/main/note-paper'
import { notePaperLines, mmToPt } from '../../pdf/src/shared/note-paper-lines'
import { emptyEditSnapshot, type EditSnapshot } from '../src/renderer/editors/pdf/edit'
import { pendingPageGeometry, shownPageSlots } from '../src/renderer/editors/pdf/edit/shownPages'
import {
  pdfPageGeom,
  setPendingPageGeometry,
  type PdfOpenedDocument,
} from '../src/renderer/editors/pdf/view/model'
import {
  INITIAL_PDF_VIEW_STATE,
  PdfViewer,
  type PdfPageOverlayContext,
  type PdfViewerHandle,
} from '../src/renderer/editors/pdf/view/PdfViewer'
import { PDF_PAGE_GAP } from '../src/renderer/editors/pdf/view/layout'
import { MobileLocaleProvider } from '../src/renderer/i18n'

const roots: { root: Root; host: HTMLElement }[] = []
function mount(node: React.ReactNode): HTMLElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  roots.push({ root, host })
  act(() => {
    root.render(<MobileLocaleProvider lang="ko">{node}</MobileLocaleProvider>)
  })
  return host
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  for (const { root, host } of roots.splice(0)) {
    act(() => root.unmount())
    host.remove()
  }
  vi.restoreAllMocks()
})

const snapshot = (patch: Partial<EditSnapshot>): EditSnapshot => ({
  ...emptyEditSnapshot(),
  ...patch,
})
const blank = (pageIndex: number, paper?: 'blank' | 'lined' | 'grid') => ({
  id: `b${pageIndex}`,
  input: { pageIndex, width: 400, height: 500, ...(paper ? { paper } : {}) },
})

describe('where added pages show', () => {
  it('shows nothing extra without live added pages', () => {
    expect(shownPageSlots(emptyEditSnapshot(), 3)).toBeUndefined()
    // an added page marked for deletion was never in the file: not shown
    expect(
      shownPageSlots(
        snapshot({ blankPages: [blank(3)], order: [0, 3, 1, 2], deleted: new Set([3]) }),
        3,
      ),
    ).toBeUndefined()
  })

  it('puts each added page after the document page it follows; the others keep file order', () => {
    const s = shownPageSlots(snapshot({ blankPages: [blank(3, 'lined')], order: [0, 3, 1, 2] }), 3)!
    expect(s.order).toEqual([0, 3, 1, 2])
    expect(s.pending.get(3)).toEqual({ pageIndex: 3, width: 400, height: 500, paper: 'lined' })
    // two added pages after one page keep their order; one before the first page goes first
    expect(
      shownPageSlots(
        snapshot({ blankPages: [blank(3), blank(4), blank(5)], order: [5, 0, 1, 4, 3, 2] }),
        3,
      )!.order,
    ).toEqual([5, 0, 1, 4, 3, 2])
    // a moved document page stays in file order (it says where it goes); the added page
    // follows the page now before it
    expect(
      shownPageSlots(snapshot({ blankPages: [blank(3)], order: [0, 3, 2, 1] }), 3)!.order,
    ).toEqual([0, 3, 1, 2])
    expect(
      shownPageSlots(snapshot({ blankPages: [blank(3)], order: [0, 2, 3, 1] }), 3)!.order,
    ).toEqual([0, 1, 2, 3])
    // a document page pending deletion keeps its place (under its cover)
    expect(
      shownPageSlots(
        snapshot({ blankPages: [blank(3)], order: [0, 1, 3, 2], deleted: new Set([1]) }),
        3,
      )!.order,
    ).toEqual([0, 1, 3, 2])
  })

  it('gives every feature the added page geometry through pdfPageGeom', () => {
    const doc = {
      pages: [{ width: 612, height: 792, rotate: 90, origin: [10, 20], userUnit: 1 }],
    } as unknown as PdfOpenedDocument
    const edits = snapshot({
      blankPages: [{ id: 'b', input: { pageIndex: 1, width: 792, height: 612 } }],
    })
    // without the session's answer: the old fallback
    expect(pdfPageGeom(doc, 1)).toMatchObject({ pw: 595, ph: 842 })
    setPendingPageGeometry(doc, (i) => pendingPageGeometry(edits, i))
    try {
      expect(pdfPageGeom(doc, 1, 90)).toEqual({
        pw: 792,
        ph: 612,
        rot: 90,
        x0: 0,
        y0: 0,
        userUnit: 1,
      })
      // the document's own pages are never asked about
      expect(pdfPageGeom(doc, 0)).toMatchObject({ pw: 612, ph: 792, rot: 90, x0: 10, y0: 20 })
      expect(pdfPageGeom(doc, 2)).toMatchObject({ pw: 595, ph: 842 })
    } finally {
      setPendingPageGeometry(doc, null)
    }
  })
})

describe('note paper lines', () => {
  /** The "x1 y1 m x2 y2 l" lines of the save's operators, as numbers. */
  const savedLines = (ops: string) =>
    ops
      .split('\n')
      .filter((l) => l.endsWith(' l'))
      .map((l) =>
        l
          .split(' ')
          .filter((t) => t !== 'm' && t !== 'l')
          .map(Number),
      )

  it('places the lines exactly where the save draws them, on every rotation', () => {
    for (const paper of ['lined', 'grid'] as const) {
      for (const rotation of [0, 90, 180, 270]) {
        const box = [0, 0, 400, 500] as const
        const shared = notePaperLines(paper, box, rotation)!
        const saved = savedLines(notePaperOperators(paper, box, rotation)!)
        expect(saved).toHaveLength(shared.length)
        shared.forEach((l, k) => {
          const [x1, y1, x2, y2] = saved[k]!
          expect(x1).toBeCloseTo(l.x1, 2)
          expect(y1).toBeCloseTo(l.y1, 2)
          expect(x2).toBeCloseTo(l.x2, 2)
          expect(y2).toBeCloseTo(l.y2, 2)
        })
      }
    }
    expect(notePaperLines('blank', [0, 0, 400, 500], 0)).toBeNull()
    expect(notePaperLines(undefined, [0, 0, 400, 500], 0)).toBeNull()
  })

  it('keeps the save output of a lined page as it was', () => {
    // the first two lines of a 400 × 500 lined page (8 mm apart from the top)
    const ops = notePaperOperators('lined', [0, 0, 400, 500], 0)!
    const s = mmToPt(8)
    expect(ops.split('\n').slice(0, 5)).toEqual([
      'q',
      '0.8 0.8 0.8 RG',
      '0.5 w',
      `0 ${Math.round((500 - s) * 100) / 100} m 400 ${Math.round((500 - s) * 100) / 100} l`,
      `0 ${Math.round((500 - 2 * s) * 100) / 100} m 400 ${Math.round((500 - 2 * s) * 100) / 100} l`,
    ])
  })
})

describe('the viewer with an added page', () => {
  function viewerModel(pageCount: number) {
    const asked: number[] = []
    const fakePage = (n: number) => ({
      rotate: 0,
      getViewport: ({ scale }: { scale: number }) => ({ width: 400 * scale, height: 500 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => {} }),
      streamTextContent: () => new ReadableStream({ start: (c) => c.close() }),
      getAnnotations: async () => [],
      n,
    })
    const proxy = {
      getPage: async (n: number) => {
        asked.push(n)
        if (n > pageCount) throw new Error(`no page ${n}`)
        return fakePage(n)
      },
    } as unknown as PDFDocumentProxy
    const geometry = {
      width: 400,
      height: 500,
      rotate: 0,
      origin: [0, 0] as [number, number],
      userUnit: 1,
    }
    const model = {
      proxy,
      pages: Array.from({ length: pageCount }, () => geometry),
      failedPages: new Set<number>(),
    } as unknown as PdfOpenedDocument
    return { model, asked }
  }

  function fakeScroll() {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('m-pdf-scroll') ? 400 : 0
    })
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains('m-pdf-scroll') ? 600 : 0
    })
    const scrollTops = new WeakMap<Element, number>()
    vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
      return scrollTops.get(this) ?? 0
    })
    vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
      this: Element,
      value: number,
    ) {
      scrollTops.set(this, value)
    })
  }

  const settle = () =>
    act(async () => {
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0))
    })

  it('draws the added page in its place with its paper, and keeps page indices elsewhere', async () => {
    fakeScroll()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const { model, asked } = viewerModel(3)
    const viewer = createRef<PdfViewerHandle>()
    const overlays: PdfPageOverlayContext[] = []
    const current: number[] = []
    const host = mount(
      <PdfViewer
        ref={viewer}
        model={model}
        initialView={INITIAL_PDF_VIEW_STATE}
        onViewChange={() => {}}
        onCurrentPageChange={(p) => current.push(p)}
        onGoToDest={() => {}}
        hits={new Map([[1, { rects: [[10, 10, 50, 30]], activeRects: [] }]])}
        rotationDeltas={new Map([[3, 90]])}
        pageSlots={{
          order: [0, 3, 1, 2],
          pending: new Map([[3, { pageIndex: 3, width: 400, height: 500, paper: 'grid' }]]),
        }}
        renderPageOverlay={(page) => {
          overlays.push(page)
          return <div data-testid={`overlay-${page.pageIndex}`} />
        }}
        labels={{
          page: (n) => `p${n}`,
          brokenPage: 'broken',
          internalLink: 'link',
          scrollbar: 'Fast scrollbar',
          scrollPosition: (page, count) => `${page} of ${count}`,
        }}
      />,
    )
    await settle()
    const pages = [...host.querySelectorAll<HTMLElement>('.m-pdf-page')].sort(
      (a, b) => parseFloat(a.style.top) - parseFloat(b.style.top),
    )
    expect(pages.map((p) => p.dataset.page)).toEqual(['0', '3', '1', '2'])
    // the labels count shown positions
    expect(pages.map((p) => p.getAttribute('aria-label'))).toEqual(['p1', 'p2', 'p3', 'p4'])
    const added = pages[1]!
    expect(added.dataset.pending).toBe('true')
    // turned a quarter: 500 × 400 shown (fit width 384 px → scale 0.768... of 500)
    expect(parseFloat(added.style.width)).toBeGreaterThan(parseFloat(added.style.height))
    const paper = added.querySelector<HTMLElement>('[data-testid="pdf-note-paper"]')!
    expect(paper.dataset.paper).toBe('grid')
    expect(paper.querySelectorAll('line')).toHaveLength(
      notePaperLines('grid', [0, 0, 400, 500], 0)!.length,
    )
    // the added page has no bitmap, no links and is never asked of PDF.js
    expect(added.querySelector('canvas')).toBeNull()
    expect(asked.every((n) => n <= 3)).toBe(true)
    // the hit of page 1 lands on page 1; the overlay of the added page knows it
    expect(pages[2]!.querySelector('[data-testid="pdf-search-hit"]')).not.toBeNull()
    expect(added.querySelector('[data-testid="overlay-3"]')).not.toBeNull()
    const addedCtx = overlays.filter((o) => o.pageIndex === 3).at(-1)!
    expect(addedCtx).toMatchObject({ pending: true, geom: { pw: 400, ph: 500, rot: 90 } })
    expect(overlays.filter((o) => o.pageIndex === 1).at(-1)!.pending).toBeUndefined()

    // scrolling names original indices: page 1 is the third shown page
    const scroll = host.querySelector<HTMLElement>('[data-testid="pdf-scroll"]')!
    act(() => viewer.current!.scrollToPage(1))
    await settle()
    expect(scroll.scrollTop).toBe(parseFloat(pages[2]!.style.top) - PDF_PAGE_GAP)
    expect(viewer.current!.getCurrentPage()).toBe(1)
    expect(current.at(-1)).toBe(1)
    act(() => viewer.current!.scrollToPage(3))
    await settle()
    expect(scroll.scrollTop).toBe(parseFloat(added.style.top) - PDF_PAGE_GAP)
    expect(viewer.current!.getCurrentPage()).toBe(3)
    // a rect of page 2 scrolls to page 2, wherever it shows
    act(() => viewer.current!.scrollToPageRect(2, [0, 400, 100, 450]))
    expect(scroll.scrollTop).toBeGreaterThan(parseFloat(pages[3]!.style.top) - 600)
    // out of range still clamps
    act(() => viewer.current!.scrollToPage(99))
    expect(scroll.scrollTop).toBe(parseFloat(pages[3]!.style.top) - PDF_PAGE_GAP)
  })

  it('draws blank paper without lines and keeps the plain column without added pages', async () => {
    fakeScroll()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const { model } = viewerModel(2)
    const labels = {
      page: (n: number) => `p${n}`,
      brokenPage: 'broken',
      internalLink: 'link',
      scrollbar: 'Fast scrollbar',
      scrollPosition: (page: number, count: number) => `${page} of ${count}`,
    }
    const host = mount(
      <PdfViewer
        model={model}
        initialView={INITIAL_PDF_VIEW_STATE}
        onViewChange={() => {}}
        onGoToDest={() => {}}
        pageSlots={{
          order: [2, 0, 1],
          pending: new Map([[2, { pageIndex: 2, width: 400, height: 500, paper: 'blank' }]]),
        }}
        labels={labels}
      />,
    )
    await settle()
    const first = host.querySelector<HTMLElement>('.m-pdf-page[data-page="2"]')!
    expect(parseFloat(first.style.top)).toBe(PDF_PAGE_GAP)
    expect(first.querySelector('[data-testid="pdf-note-paper"]')).not.toBeNull()
    expect(first.querySelector('svg')).toBeNull()

    const plain = mount(
      <PdfViewer
        model={model}
        initialView={INITIAL_PDF_VIEW_STATE}
        onViewChange={() => {}}
        onGoToDest={() => {}}
        labels={labels}
      />,
    )
    await settle()
    expect(
      [...plain.querySelectorAll<HTMLElement>('.m-pdf-page')].map((p) => p.dataset.page),
    ).toEqual(['0', '1'])
    expect(plain.querySelector('[data-pending]')).toBeNull()
  })
})
