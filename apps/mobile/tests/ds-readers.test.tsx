// The EPUB and PowerPoint readers on the shared parts (design system 5.3 to 5.6, 5.8): the page
// pill and its arrows, what hides and shows it, and that hiding it never re-paginates a book.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Lang } from '@genoffice/i18n'
import type { EditorFrameProps, EditorHost } from '../src/renderer/editors/editorKind'
import { VIEW_STYLE_ID, BLOCK_ATTR } from '../src/renderer/editors/readers/epub/chapterView'
import type { EpubReader } from '../src/renderer/editors/readers/epub/epubReader'
import { DEFAULT_READER_SETTINGS } from '../src/renderer/editors/readers/epub/epubView'
import { buildTextIndex } from '../src/renderer/editors/readers/epub/search'
import { EpubWorkspace } from '../src/renderer/editors/readers/epub/EpubWorkspace'
import type { PptxController } from '../src/renderer/editors/readers/pptx/pptxDocument'
import { PptxWorkspace } from '../src/renderer/editors/readers/pptx/PptxWorkspace'
import { MobileLocaleProvider, translateMobile } from '../src/renderer/i18n'
import type { MobileStringKey } from '../src/renderer/i18n/strings'
import { BackStackProvider } from '../src/renderer/shell/backStack'

const access = vi.hoisted(() => ({
  screenReader: false as boolean | null,
  hardwareKeyboard: false as boolean | null,
}))
vi.mock('../src/renderer/shell/useInputAccess', () => ({
  useInputAccess: () => ({ ...access }),
}))
vi.mock('../src/renderer/editors/readers/shared/keepScreenOn', () => ({
  useReaderKeepScreenOn: () => {},
}))
vi.mock('../../slides/src/renderer/SlideThumb', () => ({ SlideThumb: () => null }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const RESERVED = 72
let host: HTMLDivElement
let root: Root
let now = 1_000_000

function setWidth(width: number) {
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true, writable: true })
}

beforeEach(() => {
  access.screenReader = false
  access.hardwareKeyboard = false
  setWidth(390)
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const track = this.classList.contains('ds-floating-row-track')
    const [width, height] = track ? [358, RESERVED] : [400, 300]
    return { x: 0, y: 0, left: 0, top: 0, right: width, bottom: height, width, height } as DOMRect
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  document.documentElement.dir = ''
  vi.restoreAllMocks()
})

const noop = () => {}
const frameProps = (docFormat: 'epub' | 'pptx'): EditorFrameProps => ({
  docTitle: 'doc',
  docFormat,
  saveState: 'saved',
  mode: 'view',
  canEdit: false,
  aiEnabled: false,
  aiPanelContent: null,
  onBack: noop,
  onEnterEdit: noop,
  onDone: noop,
  onExitEdit: noop,
  onSave: noop,
  onShare: noop,
  onOpenBackups: noop,
})
const byId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
const row = () => document.querySelector<HTMLElement>('.ds-floating-row')!
const visibility = () => row().getAttribute('data-visibility')
const en = (key: MobileStringKey, params?: Record<string, string | number>) =>
  translateMobile('en', key, params)
const press = (el: Element | null) => {
  if (!el) throw new Error('nothing to press')
  act(() => (el as HTMLElement).click())
}
const settle = () =>
  act(async () => {
    for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 0))
  })

// ---------------------------------------------------------------- EPUB

interface FakeReader {
  reader: EpubReader
  names: string[]
  failing: Set<number>
  set(patch: Partial<typeof DEFAULT_READER_SETTINGS>): void
  place: { spineIndex: number; blockId: string | null }
  /** The result of the last search, as if it had been run. */
  found(hits: unknown[]): void
}

const CHAPTERS = 3
const chapterHtml = (n: number) =>
  `<html><head><style id="${VIEW_STYLE_ID}"></style></head><body>` +
  Array.from({ length: 6 }, (_, i) => `<p ${BLOCK_ATTR}="b${n}${i}">text ${i}</p>`).join('') +
  '<a href="x.xhtml">link</a></body></html>'

function fakeReader(
  options: {
    rtl?: boolean
    layout?: 'paged' | 'scroll'
    blockId?: string
    spineIndex?: number
  } = {},
): FakeReader {
  const listeners = new Set<() => void>()
  let state = {
    status: 'ready' as const,
    reason: null,
    settings: { ...DEFAULT_READER_SETTINGS, layout: options.layout ?? 'paged' },
    search: { query: '', running: false, result: null },
  }
  const names = ['One', 'Two', 'Three']
  const failing = new Set<number>()
  const fake = {
    client: {},
    host: { showToast: noop },
    book: {
      facts: {
        title: 'Book',
        rtl: options.rtl ?? false,
        verticalWriting: false,
        chapterCount: CHAPTERS,
        fixedLayout: false,
      },
      epub: { spine: { items: names.map((_, i) => ({ linear: true, path: `c${i}.xhtml` })) } },
    },
    place: { spineIndex: options.spineIndex ?? 0, blockId: options.blockId ?? null },
    shown: null,
    tocEntries: names.map((title, spineIndex) => ({ title, spineIndex, depth: 1, fragment: null })),
    currentTocIndex: (index: number) => index,
    chapterName: (index: number) => names[index]!,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    getState: () => state,
    async loadChapter(spineIndex: number) {
      if (failing.has(spineIndex)) throw new Error('cannot draw')
      return {
        fixed: null,
        view: { spineIndex, html: chapterHtml(spineIndex), release: noop },
      }
    },
    showChapter: noop,
    clearShown: noop,
    record(place: { spineIndex: number; blockId: string | null }) {
      fake.place = place as typeof fake.place
    },
    updateSettings(patch: Partial<typeof DEFAULT_READER_SETTINGS>) {
      state = { ...state, settings: { ...state.settings, ...patch } }
      listeners.forEach((listener) => listener())
    },
    search: noop,
  }
  return {
    reader: fake as unknown as EpubReader,
    names,
    failing,
    set: (patch) => act(() => fake.updateSettings(patch)),
    get place() {
      return fake.place
    },
    found: (hits) =>
      act(() => {
        const result = { hits, truncated: false } as never
        state = { ...state, search: { query: 'x', running: false, result } }
        listeners.forEach((listener) => listener())
      }),
  }
}

const frame = () => document.querySelector<HTMLIFrameElement>('iframe')!

/** Writes the chapter into the frame, three blocks to a page (jsdom loads no srcdoc). */
async function loadChapter(
  previous?: HTMLIFrameElement,
  before?: (doc: Document) => void,
): Promise<Document> {
  for (let i = 0; i < 20 && (!frame() || frame() === previous); i++) await settle()
  const doc = frame().contentDocument!
  const win = doc.defaultView as Window & typeof globalThis
  const parsed = new win.DOMParser().parseFromString(frame().getAttribute('srcdoc')!, 'text/html')
  doc.replaceChild(doc.importNode(parsed.documentElement, true), doc.documentElement)
  Object.defineProperty(doc.documentElement, 'scrollWidth', { value: 780, configurable: true })
  before?.(doc)
  act(() => void frame().dispatchEvent(new Event('load')))
  await settle()
  return doc
}

function drawEpub(fake: FakeReader, lang: Lang = 'en') {
  act(() =>
    root.render(
      <MobileLocaleProvider lang={lang}>
        <BackStackProvider>
          <EpubWorkspace
            frame={frameProps('epub')}
            mode="view"
            canEdit={false}
            lang={lang}
            theme="light"
            reader={fake.reader}
            since={0}
          />
        </BackStackProvider>
      </MobileLocaleProvider>,
    ),
  )
}

/** A tap with all the events a web view sends for it. */
function tapPage(doc: Document, x: number, target: Element = doc.body) {
  now += 1000
  const win = doc.defaultView as Window & typeof globalThis
  act(() => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      target.dispatchEvent(
        new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: 300 }),
      )
  })
}

function touch(doc: Document, type: string, points: ReadonlyArray<readonly [number, number]>) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  const list = points.map(([clientX, clientY]) => ({ clientX, clientY }))
  Object.defineProperty(event, 'touches', { value: list })
  Object.defineProperty(event, 'changedTouches', { value: [] })
  act(() => void doc.body.dispatchEvent(event))
}

const where = () => byId('epub-where')!.textContent
const lineHidden = () => byId('epub-position-line')!.getAttribute('data-hidden')

describe('EPUB pill', () => {
  it('opens the contents, with the arrows beside the button', async () => {
    drawEpub(fakeReader())
    await loadChapter()
    const centre = byId('epub-position')!
    expect(centre.tagName).toBe('BUTTON')
    expect(centre.getAttribute('aria-label')).toBe('One, 1 / 2')
    expect(where()).toBe('1 / 2')
    expect(centre.querySelector('button')).toBeNull()
    expect(byId('epub-turn-left')!.parentElement).toBe(centre.parentElement)
    expect(byId('epub-position-line')!.contains(centre)).toBe(true)
    // the contents keep their own view tool
    expect(byId('view-tool-epubToc')).not.toBeNull()
    press(centre)
    expect(byId('epub-toc-sheet')).not.toBeNull()
  })

  it('shows the chapter name only where there is room, and always speaks it', async () => {
    drawEpub(fakeReader())
    await loadChapter()
    expect(byId('epub-chapter-name')).toBeNull()
    act(() => {
      setWidth(1280)
      window.dispatchEvent(new Event('resize'))
    })
    expect(byId('epub-chapter-name')!.textContent).toBe('One')
    expect(byId('epub-position')!.getAttribute('aria-label')).toBe('One, 1 / 2')
  })

  it.each([
    [false, 'en'],
    [false, 'ar'],
    [true, 'en'],
    [true, 'ar'],
  ] as const)('the arrows follow the book (rtl %s), not the language %s', async (rtl, lang) => {
    drawEpub(fakeReader({ rtl }), lang)
    await loadChapter()
    const pill = byId('epub-turn-left')!.parentElement!
    expect(pill.classList.contains('ds-page-indicator-physical')).toBe(true)
    const next = byId(rtl ? 'epub-turn-left' : 'epub-turn-right')!
    expect(next.getAttribute('aria-label')).toBe(translateMobile(lang, 'readersA11yNextPage'))
    press(next)
    expect(where()).toBe(translateMobile(lang, 'readersPosition', { current: 2, total: 2 }))
    press(byId(rtl ? 'epub-turn-right' : 'epub-turn-left'))
    expect(where()).toBe(translateMobile(lang, 'readersPosition', { current: 1, total: 2 }))
  })

  it('keeps its arrows, shown, when a chapter cannot be drawn', async () => {
    const fake = fakeReader()
    fake.failing.add(1)
    drawEpub(fake)
    const doc = await loadChapter()
    tapPage(doc, 195)
    expect(visibility()).toBe('hidden')
    press(byId('epub-turn-right'))
    press(byId('epub-turn-right'))
    await settle()
    expect(byId('epub-chapter-failed')).not.toBeNull()
    expect(visibility()).toBe('shown')
    const before = frame()
    press(byId('epub-turn-right'))
    await loadChapter(before ?? undefined)
    expect(byId('epub-position')!.getAttribute('aria-label')).toContain('Three')
  })
})

describe('EPUB pages', () => {
  it('a middle tap hides and shows the whole row; turning does neither', async () => {
    drawEpub(fakeReader())
    const doc = await loadChapter()
    tapPage(doc, 195)
    expect(visibility()).toBe('hidden')
    expect(lineHidden()).toBe('true')
    tapPage(doc, 380)
    expect(where()).toBe('2 / 2')
    expect(visibility()).toBe('hidden')
    const before = frame()
    tapPage(doc, 380)
    const next = await loadChapter(before)
    expect(visibility()).toBe('hidden')
    tapPage(next, 195)
    expect(visibility()).toBe('shown')
    expect(lineHidden()).toBeNull()
  })

  it('never cuts the pages again for hiding or for a longer text', async () => {
    const fake = fakeReader()
    drawEpub(fake)
    const doc = await loadChapter()
    press(byId('epub-turn-right'))
    const style = doc.getElementById(VIEW_STYLE_ID)!
    let cuts = 0
    new (doc.defaultView as Window & typeof globalThis).MutationObserver(() => cuts++).observe(
      style,
      { childList: true, characterData: true, subtree: true },
    )
    const size = frame().style.cssText
    const rows = row().dataset.rows
    tapPage(doc, 195)
    fake.names[0] = 'A very long chapter name that has no room anywhere on this screen'
    fake.set({})
    tapPage(doc, 195)
    await settle()
    expect(byId('epub-position')!.getAttribute('aria-label')).toContain('very long')
    expect(cuts).toBe(0)
    expect(frame().style.cssText).toBe(size)
    expect(row().dataset.rows).toBe(rows)
    expect(where()).toBe('2 / 2')
  })

  it('keeps the place of the row free in the page and fixed modes only', () => {
    const css = readFileSync(
      resolve(__dirname, '../src/renderer/editors/readers/epub/epubReader.css'),
      'utf8',
    )
    const rule = /([^{}]*)\{\s*padding-bottom: var\(--ds-floating-reserved, 0px\);\s*\}/.exec(css)!
    expect(rule[1]).toContain("[data-mode='paged']")
    expect(rule[1]).toContain("[data-mode='fixed']")
    expect(rule[1]).not.toContain("'scroll'")
    expect(css).not.toMatch(/data-hidden[^{]*\{[^}]*(?:padding|height|display)/)
  })

  it('hides while two fingers zoom and while text is selected', async () => {
    drawEpub(fakeReader())
    const doc = await loadChapter()
    touch(doc, 'touchstart', [
      [100, 300],
      [200, 300],
    ])
    expect(visibility()).toBe('hidden')
    touch(doc, 'touchend', [])
    expect(visibility()).toBe('shown')

    const selection = doc.getSelection()!
    act(() => {
      selection.selectAllChildren(doc.querySelector('p')!)
      doc.dispatchEvent(new Event('selectionchange'))
    })
    expect(visibility()).toBe('hidden')
    act(() => {
      selection.removeAllRanges()
      doc.dispatchEvent(new Event('selectionchange'))
    })
    expect(visibility()).toBe('shown')
  })

  it('does not hide for a screen reader', async () => {
    access.screenReader = true
    drawEpub(fakeReader())
    tapPage(await loadChapter(), 195)
    expect(visibility()).toBe('shown')
    expect(lineHidden()).toBeNull()
  })

  it('in a wide window the tap hides the pill alone, as before', async () => {
    setWidth(1280)
    drawEpub(fakeReader())
    const doc = await loadChapter()
    tapPage(doc, 195)
    expect(visibility()).toBe('shown')
    expect(lineHidden()).toBe('true')
    tapPage(doc, 195)
    expect(lineHidden()).toBeNull()
  })

  it.each(['screenReader', 'hardwareKeyboard'] as const)(
    'in a wide window a tap hides nothing with a %s, and one that comes shows the pill',
    async (which) => {
      setWidth(1280)
      const fake = fakeReader()
      drawEpub(fake)
      const doc = await loadChapter()
      tapPage(doc, 195)
      expect(lineHidden()).toBe('true')
      access[which] = true
      fake.set({})
      expect(lineHidden()).toBeNull()
      tapPage(doc, 195)
      expect(lineHidden()).toBeNull()
      // what was tapped meanwhile does not come back
      access[which] = false
      fake.set({})
      expect(lineHidden()).toBeNull()
    },
  )
})

describe('EPUB scrolling', () => {
  function scrollable(doc: Document) {
    let top = 0
    const el = doc.documentElement
    Object.defineProperty(doc, 'scrollingElement', { value: el, configurable: true })
    Object.defineProperty(el, 'scrollHeight', { value: 9000, configurable: true })
    Object.defineProperty(el, 'clientHeight', { value: 700, configurable: true })
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = value
      },
    })
  }
  const scrollTo = (doc: Document, top: number) =>
    act(() => {
      doc.documentElement.scrollTop = top
      doc.dispatchEvent(new Event('scroll'))
    })
  function drag(doc: Document, top: number) {
    now += 1000
    touch(doc, 'touchstart', [[195, 400]])
    touch(doc, 'touchmove', [[195, 360]])
    scrollTo(doc, top)
    touch(doc, 'touchend', [])
  }

  async function open(fake = fakeReader({ layout: 'scroll' })) {
    drawEpub(fake)
    const doc = await loadChapter()
    scrollable(doc)
    act(() => doc.defaultView!.dispatchEvent(new Event('resize')))
    return { fake, doc }
  }

  it('hides on the way down; a blank tap shows, a link or a tap while shown does nothing', async () => {
    const { doc } = await open()
    scrollTo(doc, 2000) // code
    expect(visibility()).toBe('shown')
    drag(doc, 2300)
    expect(visibility()).toBe('hidden')
    tapPage(doc, 195, doc.querySelector('a')!)
    expect(visibility()).toBe('hidden')
    tapPage(doc, 195)
    expect(visibility()).toBe('shown')
    tapPage(doc, 195)
    expect(visibility()).toBe('shown')
    drag(doc, 2700)
    expect(visibility()).toBe('hidden')
    drag(doc, 2500)
    expect(visibility()).toBe('shown')
  })

  it('starts shown again when the reading mode changes', async () => {
    const { fake, doc } = await open()
    drag(doc, 2300)
    expect(visibility()).toBe('hidden')
    fake.set({ layout: 'paged' })
    expect(visibility()).toBe('shown')
  })

  const room = (doc: Document) => doc.querySelector<HTMLElement>('[data-ieum-scroll-end]')

  it('has room at its end in the frame only: not in the book, the search or the PDF', async () => {
    const { fake, doc } = await open()
    const body = doc.body.outerHTML
    const text = buildTextIndex(doc.body).text
    const el = room(doc)!
    expect(el.parentElement).toBe(doc.documentElement)
    expect(el.style.blockSize).toBe(`${RESERVED}px`)
    expect(el.getAttribute('aria-hidden')).toBe('true')
    // shown on screens only
    const style = doc.querySelector('style[data-ieum-scroll-end-style]')!.textContent!
    expect(style).toMatch(/^\[data-ieum-scroll-end\] \{ display: none/)
    expect(style).toContain('@media screen')
    for (const css of Array.from(doc.querySelectorAll('style')))
      expect(css.textContent).not.toContain('::after')
    expect(frame().getAttribute('srcdoc')).not.toContain('ieum-scroll-end')
    // the root is zoomed by the text size
    fake.set({ fontScale: 1.5 })
    expect(room(doc)!.style.blockSize).toBe('48px')
    expect(doc.querySelectorAll('[data-ieum-scroll-end]')).toHaveLength(1)
    fake.set({ layout: 'paged' })
    expect(room(doc)).toBeNull()
    expect(doc.querySelector('style[data-ieum-scroll-end-style]')).toBeNull()
    expect(doc.body.outerHTML.replace(/ style="[^"]*"/, '')).toBe(
      body.replace(/ style="[^"]*"/, ''),
    )
    expect(buildTextIndex(doc.body).text).toBe(text)
  })

  it('a chapter that scrolls only because of that room stays shown and read to the end', async () => {
    const fake = fakeReader({ layout: 'scroll' })
    drawEpub(fake)
    const doc = await loadChapter(undefined, (d) => {
      scrollable(d)
      Object.defineProperty(d.documentElement, 'scrollHeight', {
        value: 690 + RESERVED,
        configurable: true,
      })
    })
    expect(where()).toBe(en('readersEpubChapterProgress', { percent: 100 }))
    drag(doc, 50)
    expect(visibility()).toBe('shown')
  })
})

describe('EPUB scrolling of vertical books', () => {
  const VIEW = 390
  const BLOCK = 600
  const END = 6 * BLOCK + RESERVED - VIEW

  /** Six blocks side by side, each wider than the screen, as a web view lays vertical text out. */
  function vertical(mode: string, at: { offset: number }) {
    return (doc: Document) => {
      const rl = mode.endsWith('-rl')
      const win = doc.defaultView!
      const real = win.getComputedStyle.bind(win)
      win.getComputedStyle = ((el: Element, pseudo?: string) =>
        el === doc.body
          ? ({ writingMode: mode, direction: 'ltr' } as CSSStyleDeclaration)
          : real(el, pseudo)) as typeof win.getComputedStyle
      const el = doc.documentElement
      Object.defineProperty(doc, 'scrollingElement', { value: el, configurable: true })
      const fixed = {
        scrollWidth: END + VIEW,
        clientWidth: VIEW,
        scrollHeight: 700,
        clientHeight: 700,
      }
      for (const [name, value] of Object.entries(fixed))
        Object.defineProperty(el, name, { value, configurable: true })
      Object.defineProperty(el, 'scrollTop', { get: () => 0, set: noop, configurable: true })
      Object.defineProperty(el, 'scrollLeft', {
        configurable: true,
        get: () => (rl ? -at.offset : at.offset),
        set: (value: number) => {
          at.offset = Math.min(END, Math.max(0, rl ? -value : value))
        },
      })
      doc.querySelectorAll('p').forEach((p, i) => {
        const box = () => {
          const start = i * BLOCK - at.offset
          const left = rl ? VIEW - start - BLOCK : start
          return { left, right: left + BLOCK, top: 0, bottom: 700, width: BLOCK, height: 700 }
        }
        p.getBoundingClientRect = box as never
        p.getClientRects = () => [box()] as never
      })
    }
  }

  const moved = async (doc: Document, at: { offset: number }, offset: number) => {
    at.offset = offset
    act(() => void doc.dispatchEvent(new Event('scroll')))
    await act(() => new Promise((r) => setTimeout(r, 200)))
  }
  /** A mouse drag on the page; `way` is the side the finger goes to. */
  function dragPage(doc: Document, dx: number, dy: number) {
    const win = doc.defaultView as Window & typeof globalThis
    now += 1000
    act(() => {
      for (const [type, x, y] of [
        ['mousedown', 200, 300],
        ['mouseup', 200 + dx, 300 + dy],
      ] as const)
        doc.body.dispatchEvent(
          new win.MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }),
        )
    })
  }

  const modes = ['vertical-rl', 'vertical-lr'] as const

  it.each(modes)(
    '%s: opens at the block of a later screen and keeps it as the place',
    async (mode) => {
      const at = { offset: 0 }
      const fake = fakeReader({ layout: 'scroll', blockId: 'b02' })
      drawEpub(fake)
      await loadChapter(undefined, vertical(mode, at))
      expect(at.offset).toBe(2 * BLOCK)
      expect(fake.place).toEqual({ spineIndex: 0, blockId: 'b02' })
      // laying the chapter out again keeps it
      fake.set({ lineHeight: 1.8 })
      expect(at.offset).toBe(2 * BLOCK)
      expect(fake.place).toEqual({ spineIndex: 0, blockId: 'b02' })
    },
  )

  it.each(modes)('%s: the place and the share read follow the scrolling', async (mode) => {
    const at = { offset: 0 }
    const fake = fakeReader({ layout: 'scroll' })
    drawEpub(fake)
    const doc = await loadChapter(undefined, vertical(mode, at))
    const percent = (n: number) => en('readersEpubChapterProgress', { percent: n })
    expect(where()).toBe(percent(0))
    await moved(doc, at, 650)
    expect(fake.place).toEqual({ spineIndex: 0, blockId: 'b01' })
    expect(where()).toBe(percent(Math.round((650 / (END - RESERVED)) * 100)))
    await moved(doc, at, END)
    expect(where()).toBe(percent(100))
  })

  it.each(modes)('%s: goes to a search hit and to a contents entry', async (mode) => {
    const at = { offset: 0 }
    const fake = fakeReader({ layout: 'scroll' })
    drawEpub(fake)
    const doc = await loadChapter(undefined, vertical(mode, at))
    const start = buildTextIndex(doc.body).text.indexOf('text 3')
    fake.found([{ spineIndex: 0, start, length: 6, before: '', match: 'text 3', after: '' }])
    press(byId('view-tool-epubSearch'))
    press(byId('epub-search-hit'))
    expect(at.offset).toBe(3 * BLOCK - VIEW / 3)
    press(byId('epub-position'))
    press(document.querySelector('[data-testid="epub-toc-entry"]'))
    expect(at.offset).toBe(0)
  })

  it.each(modes)('%s: turns only when pushed on past the ends along the text', async (mode) => {
    const on = mode === 'vertical-rl' ? 120 : -120
    const at = { offset: 0 }
    const fake = fakeReader({ layout: 'scroll', spineIndex: 1 })
    drawEpub(fake)
    const doc = await loadChapter(undefined, vertical(mode, at))
    const first = frame()
    dragPage(doc, on, 0) // not at the end
    dragPage(doc, 0, -120) // across the text
    await settle()
    expect(frame()).toBe(first)
    await moved(doc, at, END)
    dragPage(doc, -on, 0) // back, not at the start
    await settle()
    expect(frame()).toBe(first)
    dragPage(doc, on, 0)
    await settle()
    expect(frame()).not.toBe(first)
    expect(byId('epub-position')!.getAttribute('aria-label')).toContain('Three')
  })

  it.each(modes)('%s: going back lands at the end of the chapter before', async (mode) => {
    const on = mode === 'vertical-rl' ? 120 : -120
    const at = { offset: 0 }
    const fake = fakeReader({ layout: 'scroll', spineIndex: 1 })
    drawEpub(fake)
    const doc = await loadChapter(undefined, vertical(mode, at))
    const first = frame()
    dragPage(doc, -on, 0)
    await loadChapter(first, vertical(mode, at))
    expect(byId('epub-position')!.getAttribute('aria-label')).toContain('One')
    expect(at.offset).toBe(END)
  })

  it.each(modes)('%s: hides while it is read on', async (mode) => {
    const at = { offset: 0 }
    drawEpub(fakeReader({ layout: 'scroll' }))
    const doc = await loadChapter(undefined, vertical(mode, at))
    now += 1000
    touch(doc, 'touchstart', [[195, 400]])
    touch(doc, 'touchmove', [[260, 400]])
    at.offset = 900
    act(() => void doc.dispatchEvent(new Event('scroll')))
    expect(visibility()).toBe('hidden')
  })
})

// ---------------------------------------------------------------- PowerPoint

function fakeDeck(count = 5) {
  let current = 0
  let version = 0
  const listeners = new Set<() => void>()
  const deck = {
    startedAt: 0,
    status: () => 'ready',
    version: () => version,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    slideCount: () => count,
    aspect: () => 9 / 16,
    current: () => current,
    goTo(index: number) {
      current = Math.min(count - 1, Math.max(0, index))
      version += 1
      listeners.forEach((listener) => listener())
    },
    entry: () => undefined,
    hold: noop,
    isHidden: () => false,
    slideText: () => '',
    slideNotes: () => '',
    notesLocked: () => false,
    notesOpen: () => false,
    setNotesOpen: noop,
    takeFailure: () => false,
  }
  return deck as unknown as PptxController
}

function drawDeck(controller: PptxController, lang: Lang = 'en') {
  act(() =>
    root.render(
      <MobileLocaleProvider lang={lang}>
        <BackStackProvider>
          <PptxWorkspace
            frame={frameProps('pptx')}
            mode="view"
            canEdit={false}
            lang={lang}
            theme="light"
            controller={controller}
            host={{ client: {}, showToast: noop, translate: en } as unknown as EditorHost}
            openingDelayMs={0}
          />
        </BackStackProvider>
      </MobileLocaleProvider>,
    ),
  )
}

function pointer(el: Element, type: string, x: number, id = 1) {
  act(
    () =>
      void el.dispatchEvent(
        new PointerEvent(type, { bubbles: true, clientX: x, clientY: 100, pointerId: id }),
      ),
  )
}
describe('PowerPoint pill', () => {
  it('is a grid icon and numbers on the view tools row, and opens the slide list', () => {
    drawDeck(fakeDeck())
    const centre = byId('pptx-position')!
    expect(centre.tagName).toBe('BUTTON')
    expect(centre.textContent).toBe('1 / 5')
    expect(centre.querySelector('svg')).not.toBeNull()
    expect(centre.getAttribute('aria-label')).toBe(
      en('readersPptxSlideA11y', { current: 1, total: 5 }),
    )
    // one floating row under the notes: the pill at its start, the view tools at its end
    // (apps/mobile/DESIGN.md)
    expect(centre.parentElement!.classList.contains('ds-page-indicator-own')).toBe(false)
    // a narrow window lifts the pill alone above the tools (DSN, floating row); never more
    expect(['1', '2']).toContain(row().dataset.rows)
    press(centre)
    expect(byId('pptx-slide-list-sheet')).not.toBeNull()
    expect(byId('pptx-grid-cell-0')!.getAttribute('aria-current')).toBe('true')
  })

  it('on phones replaces the list tool, which moves to [⋯]; wide windows keep the tool', () => {
    drawDeck(fakeDeck())
    expect(byId('view-tool-pptxSlideList')).toBeNull()
    press(byId('editor-more-btn'))
    press(byId('editor-more-pptxSlideList'))
    expect(byId('pptx-slide-list-sheet')).not.toBeNull()
    press(byId('pptx-grid-cell-3'))
    expect(byId('pptx-position')!.textContent).toBe('4 / 5')

    act(() => {
      setWidth(1280)
      window.dispatchEvent(new Event('resize'))
    })
    expect(byId('view-tool-pptxSlideList')).not.toBeNull()
    press(byId('editor-more-btn'))
    expect(byId('editor-more-pptxSlideList')).toBeNull()
  })

  it('is not there without slides, nor on the show', () => {
    drawDeck(fakeDeck(0))
    expect(byId('pptx-position')).toBeNull()
    expect(byId('pptx-no-slides')).not.toBeNull()
    drawDeck(fakeDeck())
    press(byId('view-tool-pptxPresent'))
    expect(byId('pptx-show')!.querySelector('.ds-page-indicator')).toBeNull()
  })

  it('hides only while two fingers zoom', () => {
    drawDeck(fakeDeck())
    const stage = byId('pptx-stage')!
    pointer(stage, 'pointerdown', 180, 1)
    expect(visibility()).toBe('shown')
    pointer(stage, 'pointerdown', 220, 2)
    expect(visibility()).toBe('hidden')
    pointer(stage, 'pointermove', 300, 2)
    expect(visibility()).toBe('hidden')
    pointer(stage, 'pointerup', 300, 2)
    expect(visibility()).toBe('shown')
    pointer(stage, 'pointerup', 180, 1)
    expect(stage.getAttribute('data-zoomed')).toBe('true')
    expect(visibility()).toBe('shown')
  })
})

function swipeSlide(el: Element, from: number, to: number) {
  pointer(el, 'pointerdown', from)
  pointer(el, 'pointermove', to)
  pointer(el, 'pointerup', to)
}
function tapSlide(el: Element, x: number) {
  pointer(el, 'pointerdown', x)
  pointer(el, 'pointerup', x)
}

describe('PowerPoint direction', () => {
  const at = () => byId('pptx-position')!.textContent!.split(' ')[0]
  const key = (name: string) =>
    act(() => void window.dispatchEvent(new KeyboardEvent('keydown', { key: name })))

  it.each([
    ['en', 1],
    ['ar', -1],
    ['he', -1],
  ] as const)('%s: buttons, swipes, edges and arrow keys agree', (lang, way) => {
    drawDeck(fakeDeck(), lang)
    const stage = byId('pptx-stage')!
    // x of the side the next slide is on, and of the other one
    const [next, back] = way === 1 ? [380, 10] : [10, 380]
    press(byId('pptx-next'))
    expect(at()).toBe('2')
    tapSlide(stage, next)
    expect(at()).toBe('3')
    tapSlide(stage, back)
    expect(at()).toBe('2')
    swipeSlide(stage, next, back)
    expect(at()).toBe('3')
    swipeSlide(stage, back, next)
    expect(at()).toBe('2')
    key(way === 1 ? 'ArrowRight' : 'ArrowLeft')
    expect(at()).toBe('3')
    key(way === 1 ? 'ArrowLeft' : 'ArrowRight')
    expect(at()).toBe('2')
    // reading order, not a side
    key('PageDown')
    expect(at()).toBe('3')
    key('PageUp')
    expect(at()).toBe('2')
  })

  it.each([
    ['en', 1],
    ['ar', -1],
  ] as const)('%s: the show turns the same way', (lang, way) => {
    drawDeck(fakeDeck(), lang)
    press(byId('view-tool-pptxPresent'))
    const stage = byId('pptx-show-stage')!
    const slide = () => stage.querySelector('[role="img"]')!.getAttribute('aria-label')
    const n = (current: number) =>
      translateMobile(lang, 'readersPptxSlideA11y', { current, total: 5 })
    const [next, back] = way === 1 ? [380, 10] : [10, 380]
    tapSlide(stage, 200) // the middle goes on
    expect(slide()).toBe(n(2))
    tapSlide(stage, next)
    expect(slide()).toBe(n(3))
    tapSlide(stage, back)
    expect(slide()).toBe(n(2))
    swipeSlide(stage, next, back)
    expect(slide()).toBe(n(3))
    swipeSlide(stage, back, next)
    expect(slide()).toBe(n(2))
    key(way === 1 ? 'ArrowRight' : 'ArrowLeft')
    expect(slide()).toBe(n(3))
    key(way === 1 ? 'ArrowLeft' : 'ArrowRight')
    expect(slide()).toBe(n(2))
    key(' ')
    key('PageDown')
    expect(slide()).toBe(n(4))
    key('PageUp')
    expect(slide()).toBe(n(3))
  })
})
