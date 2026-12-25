// The first editors on the hiding floating row (design system 5.8): Word reading and page view,
// PDF and Markdown report scrolling, zooming, selecting and taps; the padding at the end of a
// document is display only.
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { MobileClient } from '@genoffice/mobile-bridge/transport'
import type { DocxParsed } from '../src/renderer/editors/docx/contract'
import DocxWorkspace from '../src/renderer/editors/docx/read/Workspace'
import type { EditorFrameProps, EditorHost } from '../src/renderer/editors/editorKind'
import { MarkdownMobileEditor } from '../src/renderer/editors/MarkdownMobileEditor'
import { attachPinchZoom } from '../src/renderer/editors/pinchZoom'
import { fitWidthScale } from '../src/renderer/editors/pdf/view/layout'
import type { PdfOpenedDocument } from '../src/renderer/editors/pdf/view/model'
import { startPdfDocument } from '../src/renderer/editors/pdf/view/startPdfDocument'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import { EditorShell } from '../src/renderer/shell/EditorShell'

const programScroll = vi.hoisted(() => vi.fn())
vi.mock('../src/renderer/ds/floatingSurface', async (original) => {
  const real = await original<typeof import('../src/renderer/ds/floatingSurface')>()
  return {
    ...real,
    attachFloatingSurface: (...args: Parameters<typeof real.attachFloatingSurface>) => {
      const binding = real.attachFloatingSurface(...args)
      return {
        ...binding,
        programScroll: () => {
          programScroll()
          binding.programScroll()
        },
      }
    },
  }
})

vi.mock('../../docs/src/renderer/components/PaginationPreview', () => ({
  PaginationPreview: () => (
    <div className="pv-scroll">
      {[0, 1, 2].map((i) => (
        <div key={i} className="pv-page" style={{ width: 800, height: 1000 }} />
      ))}
    </div>
  ),
}))
const preview = vi.hoisted(() => ({ ready: Promise.resolve({}) as Promise<object> }))
vi.mock('../src/renderer/editors/docx/page/previewSource', () => ({
  openPreviewSource: () => ({ ready: preview.ready, dispose: () => {} }),
}))
vi.mock('../src/renderer/editors/pdf/view/layout', async (original) => {
  const real = await original<typeof import('../src/renderer/editors/pdf/view/layout')>()
  return { ...real, fitWidthScale: vi.fn(real.fitWidthScale) }
})
vi.mock('../src/renderer/editors/docx/read/flow', () => ({
  renderDocxFlow: (root: HTMLElement, _parsed: unknown, done?: () => void) => {
    root.innerHTML = '<article class="m-docx-flow"><p>text</p><a href="#n">note</a></article>'
    done?.()
    return () => root.replaceChildren()
  },
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root
let now = 1_000_000
const SCROLLERS = ['m-pdf-scroll', 'pv-scroll', 'm-docx-view', 'mobile-md-viewport']
const tops = new WeakMap<Element, number>()

beforeEach(() => {
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  const isScroller = (el: Element) => SCROLLERS.some((name) => el.classList.contains(name))
  const proto = HTMLElement.prototype
  vi.spyOn(proto, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? 400 : 0
  })
  vi.spyOn(proto, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return isScroller(this) ? 800 : 0
  })
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return isScroller(this) ? 20000 : 0
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'get').mockImplementation(function (this: Element) {
    return tops.get(this) ?? 0
  })
  vi.spyOn(Element.prototype, 'scrollTop', 'set').mockImplementation(function (
    this: Element,
    value: number,
  ) {
    tops.set(this, value)
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  localStorage.clear()
  preview.ready = Promise.resolve({})
  vi.restoreAllMocks()
})

const noop = () => {}
const frame: EditorFrameProps = {
  docTitle: 'doc',
  docFormat: 'docx',
  saveState: 'saved',
  mode: 'view',
  canEdit: true,
  aiEnabled: false,
  aiPanelContent: null,
  onBack: noop,
  onEnterEdit: noop,
  onDone: noop,
  onExitEdit: noop,
  onSave: noop,
  onShare: noop,
  onOpenBackups: noop,
}

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0))
  })
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const q = (selector: string) => host.querySelector<HTMLElement>(selector)!
const visibility = () => q('.ds-floating-row').getAttribute('data-visibility')
const t = (key: Parameters<typeof translateMobile>[1]) => translateMobile('en', key)

function touch(el: Element, type: string, points: ReadonlyArray<readonly [number, number]>) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', {
    value: points.map(([clientX, clientY]) => ({ target: el, clientX, clientY })),
  })
  act(() => void el.dispatchEvent(event))
}
function scrollTo(el: Element, top: number) {
  act(() => {
    el.scrollTop = top
    el.dispatchEvent(new Event('scroll'))
  })
}
function drag(el: Element, top: number) {
  now += 1000 // later than the momentum of the last drag and any programmatic scroll
  touch(el, 'touchstart', [[100, 400]])
  touch(el, 'touchmove', [[100, 300]])
  scrollTo(el, top)
  touch(el, 'touchend', [])
}
function pinch(el: Element, during: () => void) {
  touch(el, 'touchstart', [
    [100, 400],
    [200, 400],
  ])
  touch(el, 'touchmove', [
    [50, 400],
    [250, 400],
  ])
  during()
  touch(el, 'touchend', [])
}
function tap(el: Element, at = [100, 100] as const) {
  const init = { bubbles: true, cancelable: true, clientX: at[0], clientY: at[1] }
  act(() => {
    for (const type of ['pointerdown', 'pointerup', 'click'])
      el.dispatchEvent(new MouseEvent(type, init))
  })
}

/** Scroll on and back, zoom: the same for every editor. */
function expectHides(el: Element) {
  expect(visibility()).toBe('shown')
  scrollTo(el, 3000) // code
  expect(visibility()).toBe('shown')
  drag(el, 3500)
  expect(visibility()).toBe('hidden')
  drag(el, 3300)
  expect(visibility()).toBe('shown')
  drag(el, 3900)
  expect(visibility()).toBe('hidden')
  tap(el)
  expect(visibility()).toBe('shown')
  drag(el, 4500)
  drag(el, 19195)
  expect(visibility()).toBe('shown')
  drag(el, 9000)
}
function expectZoomHides(el: Element) {
  expect(visibility()).toBe('shown')
  pinch(el, () => expect(visibility()).toBe('hidden'))
  expect(visibility()).toBe('shown')
}

describe('Markdown', () => {
  const draw = (mode: 'view' | 'edit') =>
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <EditorShell
            {...frame}
            mode={mode}
            quickActions={[]}
            viewTools={[{ id: 'x', label: 'x', onPress: noop }]}
            onFitToWidth={noop}
          >
            <MarkdownMobileEditor
              value={'# Title\n\ntext [a](https://example.com)'}
              mode={mode}
              onChange={noop}
            />
          </EditorShell>
        </MobileLocaleProvider>,
      ),
    )

  it('hides and shows in view mode', () => {
    draw('view')
    expectHides(q('.mobile-md-viewport'))
    expectZoomHides(q('.mobile-md-viewport'))
  })

  it('never hides in edit mode', () => {
    draw('edit')
    drag(q('.mobile-md-viewport'), 900)
    pinch(q('.mobile-md-viewport'), () => expect(visibility()).toBe('shown'))
    expect(visibility()).toBe('shown')
  })
})

describe('PDF', () => {
  async function draw(mode: 'view' | 'edit' = 'view') {
    const page = {
      rotate: 0,
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: noop }),
      streamTextContent: () => new ReadableStream({ start: (c) => c.close() }),
      getTextContent: async () => ({ items: [], styles: {} }),
      getAnnotations: async () => [],
    }
    const geometry = { width: 600, height: 800, rotate: 0, origin: [0, 0], userUnit: 1 }
    const model = {
      proxy: { getPage: async () => page, numPages: 30 } as unknown as PDFDocumentProxy,
      pages: Array.from({ length: 30 }, () => geometry),
      failedPages: new Set<number>(),
      readOnlyReason: null,
    } as unknown as PdfOpenedDocument
    const doc = startPdfDocument({ client: {} as MobileClient } as EditorHost, model)
    const Workspace = doc.Workspace
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <Workspace
            frame={{ ...frame, mode, docFormat: 'pdf' }}
            mode={mode}
            canEdit
            lang="en"
            theme="light"
          />
        </MobileLocaleProvider>,
      ),
    )
    await settle()
  }
  const scroller = () => q('.m-pdf-scroll')
  const zoom = () => Number(q('.m-pdf-page').style.getPropertyValue('--scale-factor'))

  it('hides and shows', async () => {
    await draw()
    expectHides(scroller())
  })

  it('the page pill keeps its text, its name and its go-to sheet', async () => {
    await draw()
    const pill = byId('pdf-page-chip')!
    expect(pill.textContent).toBe('1 / 30')
    expect(pill.tagName).toBe('BUTTON')
    expect(pill.closest('.ds-page-indicator')).not.toBeNull()
    expect(pill.querySelector('svg')).toBeNull()
    act(() => pill.click())
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it('zooming hides, then fit to width appears and two taps fit again', async () => {
    await draw()
    expect(byId('view-tool-fitWidth')).toBeNull()
    const fitted = zoom()
    expectZoomHides(scroller())
    expect(zoom()).toBeGreaterThan(fitted)
    expect(byId('view-tool-fitWidth')?.textContent).toBe(t('fitToWidth'))
    tap(scroller())
    tap(scroller())
    expect(zoom()).toBe(fitted)
    expect(byId('view-tool-fitWidth')).toBeNull()
  })

  it('does not measure every page again while scrolling', async () => {
    await draw()
    drag(scroller(), 900)
    const measured = vi.mocked(fitWidthScale).mock.calls.length
    expect(measured).toBeGreaterThan(0)
    for (let top = 1000; top < 1500; top += 50) scrollTo(scroller(), top)
    expect(vi.mocked(fitWidthScale).mock.calls.length).toBe(measured)
  })

  it('two taps on a page that already fits leave the place alone', async () => {
    await draw()
    scrollTo(scroller(), 3210)
    tap(scroller())
    tap(scroller())
    await settle()
    expect(scroller().scrollTop).toBe(3210)
  })

  it('two taps do nothing in edit mode', async () => {
    await draw('edit')
    pinch(scroller(), noop)
    const zoomed = zoom()
    tap(scroller())
    tap(scroller())
    expect(zoom()).toBe(zoomed)
    drag(scroller(), 2000)
    expect(visibility()).toBe('shown')
  })

  it('the find bar freezes the row', async () => {
    await draw()
    drag(scroller(), 1500)
    expect(visibility()).toBe('hidden')
    act(() => byId('editor-more-btn')!.click())
    act(() => byId('editor-more-pdfSearch')!.click())
    await settle()
    expect(byId('pdf-search-input')).not.toBeNull()
    drag(scroller(), 900)
    tap(scroller())
    expect(visibility()).toBe('hidden')
  })
})

describe('Word', () => {
  async function draw() {
    act(() =>
      root.render(
        <MobileLocaleProvider lang="en">
          <DocxWorkspace
            frame={frame}
            mode="view"
            canEdit
            lang="en"
            theme="light"
            docKey="k"
            openedAt={Date.now()}
            savedPageBytes={null}
            unsavedPageBytes={async () => null}
            result={Promise.resolve({ parsed: {} as DocxParsed })}
            original={null}
            getEditor={async () => null}
            Toolbar={null}
            pickImage={async () => null}
            editability={Promise.resolve({ editable: true })}
          />
        </MobileLocaleProvider>,
      ),
    )
    await settle()
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(byId('docx-page-number')).not.toBeNull()
    })
  }
  const pages = () => q('.pv-scroll')
  const zoom = () => Number(pages().dataset.zoom)

  it('page view hides and shows', async () => {
    await draw()
    expectHides(pages())
  })

  it('the pill has the grid, and the thumbnails button moved to it and to [more]', async () => {
    await draw()
    const pill = byId('docx-page-number')!
    expect(pill.textContent).toBe('1 / 3')
    expect(pill.querySelector('svg')).not.toBeNull()
    expect(byId('view-tool-pageThumbs')).toBeNull()
    act(() => pill.click())
    expect(byId('docx-page-thumbnails')).not.toBeNull()
    act(() => byId('docx-page-thumbnails')!.click())
    act(() => byId('editor-more-btn')!.click())
    act(() => byId('editor-more-pageThumbs')!.click())
    expect(byId('docx-page-thumbnails')).not.toBeNull()
  })

  it('reports a programmatic scroll before revealing a find match', async () => {
    await draw()
    await act(async () => byId('view-tool-flowView')!.click())
    await settle()
    act(() => byId('editor-more-btn')!.click())
    act(() => byId('editor-more-docx-find')!.click())
    const match = q('.m-docx-flow p')
    const reveal = vi.fn()
    match.scrollIntoView = reveal
    programScroll.mockClear()
    const input = q('input[type="search"]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'text')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(reveal).toHaveBeenCalledOnce()
    expect(programScroll).toHaveBeenCalledOnce()
    expect(programScroll.mock.invocationCallOrder[0]).toBeLessThan(
      reveal.mock.invocationCallOrder[0]!,
    )
  })

  it('opens at the current thumbnail and goes to the very start from the first cell', async () => {
    await draw()
    const scroller = pages()
    const reveal = vi.fn()
    const proto = HTMLElement.prototype
    const original = Object.getOwnPropertyDescriptor(proto, 'scrollIntoView')
    Object.defineProperty(proto, 'scrollIntoView', { configurable: true, value: reveal })
    try {
      scrollTo(scroller, 19200)
      await vi.waitFor(() => expect(byId('docx-page-number')?.textContent).toBe('3 / 3'))
      act(() => byId('docx-page-number')!.click())
      const cells = host.querySelectorAll<HTMLButtonElement>('.ds-thumb-cell')
      expect(cells[2]!.getAttribute('aria-current')).toBe('page')
      expect(reveal.mock.contexts).toContain(cells[2])
      expect(reveal).toHaveBeenCalledWith({ block: 'nearest' })
      const middle = scroller.querySelectorAll<HTMLElement>('.pv-page')[1]!
      vi.spyOn(middle, 'getBoundingClientRect').mockReturnValue(
        new DOMRect(0, 1000 - scroller.scrollTop, 400, 1000),
      )
      act(() => cells[1]!.click())
      expect(scroller.scrollTop).toBe(1000)
      expect(byId('docx-page-number')?.textContent).toBe('2 / 3')
      act(() => byId('docx-page-number')!.click())
      act(() => q('.ds-thumb-cell').click())
      expect(scroller.scrollTop).toBe(0)
      expect(byId('docx-page-number')?.textContent).toBe('1 / 3')
      expect(byId('docx-page-thumbnails')).toBeNull()
    } finally {
      if (original) Object.defineProperty(proto, 'scrollIntoView', original)
      else Reflect.deleteProperty(proto, 'scrollIntoView')
    }
  })

  it('the header of a wide window keeps the thumbnails button and fit to width', async () => {
    Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true, writable: true })
    await draw()
    const header = byId('editor-header')!
    expect(header.querySelector('[data-testid="view-tool-pageThumbs"]')).not.toBeNull()
    expect(header.querySelector('[data-testid="view-tool-fitWidth"]')).not.toBeNull()
    expect(byId('view-tool-flowView')?.textContent).toBe(t('flowView'))
    drag(pages(), 2000)
    expect(visibility()).toBe('shown')
  })

  it('zooming hides, then fit to width appears and two taps fit again', async () => {
    await draw()
    expect(byId('view-tool-fitWidth')).toBeNull()
    const fitted = zoom()
    expectZoomHides(pages())
    expect(zoom()).toBeGreaterThan(fitted)
    expect(byId('view-tool-fitWidth')).not.toBeNull()
    tap(pages())
    tap(pages())
    expect(zoom()).toBe(fitted)
    expect(byId('view-tool-fitWidth')).toBeNull()
  })

  it('a zoom left behind in page view is not offered to be undone before the pages are back', async () => {
    await draw()
    pinch(pages(), noop)
    expect(byId('view-tool-fitWidth')).not.toBeNull()
    await act(async () => byId('view-tool-flowView')!.click())
    await settle()
    preview.ready = new Promise(noop)
    await act(async () => byId('view-tool-pageView')!.click())
    await settle()
    expect(byId('view-tool-flowView')).not.toBeNull()
    expect(byId('view-tool-fitWidth')).toBeNull()
  })

  it('changing the view starts shown, and reading hides and shows', async () => {
    await draw()
    drag(pages(), 3000)
    expect(visibility()).toBe('hidden')
    expect(byId('view-tool-flowView')?.textContent).toBe(t('flowViewShort'))
    expect(byId('view-tool-flowView')?.getAttribute('aria-label')).toBe(t('flowView'))
    await act(async () => byId('view-tool-flowView')!.click())
    await settle()
    const reading = q('.m-docx-view')
    expectHides(reading)
    drag(reading, 3000)
    drag(reading, 4000)
    expect(visibility()).toBe('hidden')
    tap(q('.m-docx-flow a'))
    expect(visibility()).toBe('hidden')
    await act(async () => byId('view-tool-pageView')!.click())
    await settle()
    expect(visibility()).toBe('shown')
  })
})

describe('pinchZoom', () => {
  const two = [
    [0, 0],
    [100, 0],
  ] as const

  it('tells when the two fingers come and go, once each, also without a change', () => {
    const el = document.createElement('div')
    const log: string[] = []
    const dispose = attachPinchZoom(el, {
      getScale: () => 1,
      min: 0.5,
      max: 3,
      onCommit: () => log.push('commit'),
      onGestureStart: () => log.push('start'),
      onGestureEnd: () => log.push('end'),
    })
    touch(el, 'touchstart', [[0, 0]])
    touch(el, 'touchend', [])
    expect(log).toEqual([])
    touch(el, 'touchstart', two)
    touch(el, 'touchend', [[0, 0]])
    touch(el, 'touchend', [])
    expect(log).toEqual(['start', 'end'])
    touch(el, 'touchstart', two)
    dispose()
    expect(log).toEqual(['start', 'end', 'start', 'end'])
  })
})

describe('room at the end of the document', () => {
  const css = (path: string) =>
    readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../src/renderer', path),
      'utf8',
    ).replace(/\/\*[\s\S]*?\*\//g, '')
  const rules = (path: string) =>
    [...css(path).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => body.includes('--ds-floating-reserved'))
      .map(([, selector, body]) => [
        selector.trim().replace(/\s+/g, ' '),
        body
          .split(';')
          .filter((line) => line.includes('--ds-floating-reserved'))
          .map((line) => line.trim().split(':')[0]),
      ])

  // Scroll container padding reserves room for the floating row. Overlay chrome outside the
  // pages can also use that space to clear the row. Saving, exporting and paginating read
  // the content inside the pages, paragraphs and editor.
  it('limits reserved room to scroll padding and overlay chrome', () => {
    expect(rules('editors/pdf/view/pdfView.css')).toEqual([
      ['.m-pdf-scroll', ['padding-bottom']],
      ['.m-pdf-fast-scroll-track', ['inset-block']],
    ])
    expect(rules('editors/docx/page/page.css')).toEqual([
      ['.m-docx-page-stack .pv-scroll', ['padding']],
    ])
    expect(rules('editors/docx/read/flow.css')).toEqual([
      ['.m-docx-view, .m-docx-editor', ['padding-bottom']],
    ])
    expect(rules('shell/editors.css')).toEqual([['.mobile-markdown-preview', ['padding-bottom']]])
  })
})
