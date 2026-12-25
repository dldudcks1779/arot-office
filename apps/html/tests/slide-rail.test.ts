import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SlideRail } from '../src/renderer/preview/SlideRail'
import { railKeyCommand } from '../src/renderer/preview/rail-keys'
import { slidesText } from '../src/renderer/i18n/strings-slides'
import { buildParseMap, type ParseMap } from '../src/renderer/document/parse-map'
import type { HtmlOp } from '../src/renderer/document/ops'
import type { SlideReport } from '../src/renderer/preview/inspector-protocol'

vi.mock('../src/renderer/document/slide-ops', () => ({
  addSlideOps: vi.fn(),
  duplicateSlideOps: vi.fn(),
  moveSlideOps: vi.fn(),
  removeSlideOps: vi.fn(),
}))

import {
  addSlideOps,
  duplicateSlideOps,
  moveSlideOps,
  removeSlideOps,
} from '../src/renderer/document/slide-ops'

const REMOVE_OPS = [{ op: 'remove', sid: 1 }] as unknown as HtmlOp[]
const MOVE_OPS = [{ op: 'move', sid: 1, position: 'after', ref_sid: 2 }] as unknown as HtmlOp[]
const ADD_OPS = [
  { op: 'insert_html', position: 'after', ref_sid: 1, html: '<section></section>' },
] as unknown as HtmlOp[]
const DUP_OPS = [
  { op: 'insert_html', position: 'after', ref_sid: 1, html: '<section></section>' },
] as unknown as HtmlOp[]

const HEAD = '<style>.slide{color:black}</style>\n'
const S0 = '<section class="slide active"><h1>One</h1></section>'
const S1 = '<section class="slide"><h1>Two</h1></section>'
const S2 = '<section class="slide"><h1>Three</h1></section>'
const BASE = `${HEAD}${S0}\n${S1}\n${S2}`
const URL = 'html-preview://view-1/'

interface RailProps {
  url: string
  version: number
  deckVersion: number
  deck: SlideReport
  onPick: (index: number) => void
  source: string
  map: ParseMap | null
  onOps: (ops: HtmlOp[], select: number) => boolean
}

type IOCallback = (entries: IntersectionObserverEntry[], observer: IntersectionObserver) => void

interface FakeIOInstance {
  cb: IOCallback
  targets: Element[]
  options?: IntersectionObserverInit
}

let ioAuto = true
let ioInstances: FakeIOInstance[] = []
let root: Root | null = null
let container: HTMLDivElement | null = null
let scrollIntoView: ReturnType<typeof vi.fn>
let originalScrollIntoView: unknown

class FakeIntersectionObserver implements IntersectionObserver {
  readonly root: Element | Document | null = null
  readonly rootMargin = ''
  readonly thresholds: ReadonlyArray<number> = []
  private instance: FakeIOInstance

  constructor(cb: IOCallback, options?: IntersectionObserverInit) {
    this.instance = { cb, targets: [], options }
    ioInstances.push(this.instance)
  }

  observe(target: Element) {
    this.instance.targets.push(target)
    if (ioAuto) {
      this.instance.cb([{ isIntersecting: true, target } as IntersectionObserverEntry], this)
    }
  }

  unobserve() {}

  disconnect() {
    this.instance.targets = []
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

function slideSids(map: ParseMap): number[] {
  return map.elements.filter((entry) => entry.tag === 'section').map((entry) => entry.sid)
}

function makeProps(
  source: string,
  version: number,
  current: number,
  extra: Partial<RailProps> = {},
): RailProps {
  const built = buildParseMap(source, version)
  const map = extra.map !== undefined ? extra.map : built
  const sids = slideSids(built)
  const deck: SlideReport = extra.deck ?? {
    count: sids.length,
    current,
    width: 1920,
    height: 1080,
    sids,
    canvas: { width: 1920, height: 1080 },
  }
  return {
    url: URL,
    version,
    deckVersion: version,
    deck,
    onPick: vi.fn(),
    source,
    map,
    onOps: vi.fn(() => true),
    ...extra,
  }
}

function render(props: RailProps) {
  if (!root) {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  }
  act(() => {
    root!.render(createElement(SlideRail, props))
  })
}

function thumbs(): HTMLButtonElement[] {
  return Array.from(container!.querySelectorAll<HTMLButtonElement>('.page-thumb'))
}

function railEl(): HTMLElement {
  return container!.querySelector<HTMLElement>('.slide-rail')!
}

function keydown(target: EventTarget, init: KeyboardEventInit) {
  act(() => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  })
}

function emitIntersecting() {
  act(() => {
    for (const instance of ioInstances) {
      instance.cb(
        instance.targets.map(
          (target) => ({ isIntersecting: true, target }) as IntersectionObserverEntry,
        ),
        {} as IntersectionObserver,
      )
    }
  })
}

function rect(top: number, height: number, left = 0, width = 116): DOMRect {
  return {
    top,
    bottom: top + height,
    left,
    right: left + width,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  } as DOMRect
}

function dragEvent(type: string, init: { clientY?: number; dataTransfer?: unknown } = {}) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'dataTransfer', { value: init.dataTransfer ?? null })
  Object.defineProperty(event, 'clientY', { value: init.clientY ?? 0 })
  return event
}

beforeEach(() => {
  ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true
  ioAuto = true
  ioInstances = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  originalScrollIntoView = (HTMLElement.prototype as unknown as Record<string, unknown>)
    .scrollIntoView
  scrollIntoView = vi.fn()
  ;(HTMLElement.prototype as unknown as Record<string, unknown>).scrollIntoView = scrollIntoView
  vi.mocked(addSlideOps).mockReset().mockReturnValue(ADD_OPS)
  vi.mocked(duplicateSlideOps).mockReset().mockReturnValue(DUP_OPS)
  vi.mocked(moveSlideOps).mockReset().mockReturnValue(MOVE_OPS)
  vi.mocked(removeSlideOps).mockReset().mockReturnValue(REMOVE_OPS)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  container?.remove()
  root = null
  container = null
  vi.useRealTimers()
  vi.unstubAllGlobals()
  const proto = HTMLElement.prototype as unknown as Record<string, unknown>
  if (originalScrollIntoView === undefined) delete proto.scrollIntoView
  else proto.scrollIntoView = originalScrollIntoView
  document.body.innerHTML = ''
})

describe('railKeyCommand', () => {
  it('maps plain navigation and management keys', () => {
    expect(railKeyCommand({ key: 'ArrowUp' })).toEqual({ kind: 'pick', to: 'prev' })
    expect(railKeyCommand({ key: 'ArrowLeft' })).toEqual({ kind: 'pick', to: 'prev' })
    expect(railKeyCommand({ key: 'PageUp' })).toEqual({ kind: 'pick', to: 'prev' })
    expect(railKeyCommand({ key: 'ArrowDown' })).toEqual({ kind: 'pick', to: 'next' })
    expect(railKeyCommand({ key: 'ArrowRight' })).toEqual({ kind: 'pick', to: 'next' })
    expect(railKeyCommand({ key: 'PageDown' })).toEqual({ kind: 'pick', to: 'next' })
    expect(railKeyCommand({ key: 'Home' })).toEqual({ kind: 'pick', to: 'first' })
    expect(railKeyCommand({ key: 'End' })).toEqual({ kind: 'pick', to: 'last' })
    expect(railKeyCommand({ key: 'Delete' })).toEqual({ kind: 'delete' })
    expect(railKeyCommand({ key: 'Backspace' })).toEqual({ kind: 'delete' })
    expect(railKeyCommand({ key: 'Enter' })).toEqual({ kind: 'add' })
    expect(railKeyCommand({ key: 'ContextMenu' })).toEqual({ kind: 'menu' })
    expect(railKeyCommand({ key: 'F10', shiftKey: true })).toEqual({ kind: 'menu' })
    expect(railKeyCommand({ key: 'd', ctrlKey: true })).toEqual({ kind: 'duplicate' })
    expect(railKeyCommand({ key: 'd', metaKey: true })).toEqual({ kind: 'duplicate' })
    expect(railKeyCommand({ key: 'm', ctrlKey: true })).toEqual({ kind: 'add' })
    expect(railKeyCommand({ key: 'ArrowUp', ctrlKey: true, shiftKey: true })).toEqual({
      kind: 'move',
      dir: -1,
    })
    expect(railKeyCommand({ key: 'ArrowDown', metaKey: true, shiftKey: true })).toEqual({
      kind: 'move',
      dir: 1,
    })
  })

  it('leaves other modified keys and unknown keys alone', () => {
    expect(railKeyCommand({ key: 'ArrowDown', ctrlKey: true })).toBeNull()
    expect(railKeyCommand({ key: 'ArrowDown', altKey: true })).toBeNull()
    expect(railKeyCommand({ key: 'ArrowDown', metaKey: true })).toBeNull()
    expect(railKeyCommand({ key: 'd', ctrlKey: true, shiftKey: true })).toBeNull()
    expect(railKeyCommand({ key: 'F10', shiftKey: true, ctrlKey: true })).toBeNull()
    expect(railKeyCommand({ key: 'F10' })).toBeNull()
    expect(railKeyCommand({ key: 'a' })).toBeNull()
  })
})

describe('SlideRail keyboard navigation', () => {
  it('keeps one roving tab stop and moves selection and focus with the arrow keys', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    let buttons = thumbs()
    expect(buttons.map((b) => b.tabIndex)).toEqual([0, -1, -1])
    expect(buttons[0]!.getAttribute('aria-current')).toBe('page')
    expect(buttons[1]!.getAttribute('aria-current')).toBeNull()

    act(() => buttons[0]!.focus())
    keydown(buttons[0]!, { key: 'ArrowDown' })
    expect(props.onPick).toHaveBeenCalledWith(1)
    expect(document.activeElement).toBe(buttons[1])
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })

    render({ ...props, deck: { ...props.deck, current: 1 } })
    buttons = thumbs()
    expect(buttons.map((b) => b.tabIndex)).toEqual([-1, 0, -1])
    expect(document.activeElement).toBe(buttons[1])

    keydown(buttons[1]!, { key: 'End' })
    expect(props.onPick).toHaveBeenLastCalledWith(2)
    expect(document.activeElement).toBe(buttons[2])
    render({ ...props, deck: { ...props.deck, current: 2 } })
    buttons = thumbs()
    keydown(buttons[2]!, { key: 'ArrowDown' })
    keydown(buttons[2]!, { key: 'PageDown' })
    expect(props.onPick).toHaveBeenCalledTimes(2)
    expect(document.activeElement).toBe(buttons[2])

    keydown(buttons[2]!, { key: 'PageUp' })
    expect(props.onPick).toHaveBeenLastCalledWith(1)
    keydown(buttons[2]!, { key: 'Home' })
    expect(props.onPick).toHaveBeenLastCalledWith(0)
    expect(document.activeElement).toBe(buttons[0])
    keydown(buttons[2]!, { key: 'ArrowLeft' })
    expect(props.onPick).toHaveBeenLastCalledWith(1)
  })

  it('stops at the first and last slide and ignores unrelated modified keys', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const buttons = thumbs()
    act(() => buttons[0]!.focus())
    keydown(buttons[0]!, { key: 'ArrowUp' })
    keydown(buttons[0]!, { key: 'PageUp' })
    keydown(buttons[0]!, { key: 'ArrowDown', ctrlKey: true })
    keydown(buttons[0]!, { key: 'ArrowDown', metaKey: true })
    keydown(buttons[0]!, { key: 'ArrowDown', altKey: true })
    expect(props.onPick).not.toHaveBeenCalled()
    expect(document.activeElement).toBe(buttons[0])
  })

  it('follows an external current change only while the rail has focus', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    let buttons = thumbs()
    act(() => buttons[0]!.focus())
    render({ ...props, deck: { ...props.deck, current: 2 } })
    buttons = thumbs()
    expect(document.activeElement).toBe(buttons[2])

    act(() => (document.activeElement as HTMLElement).blur())
    render({ ...props, deck: { ...props.deck, current: 1 } })
    buttons = thumbs()
    expect(document.activeElement).not.toBe(buttons[1])
  })
})

describe('SlideRail slide operations', () => {
  it('duplicates with Ctrl/Cmd+D and selects the copy', () => {
    const props = makeProps(BASE, 1, 1)
    render(props)
    const buttons = thumbs()
    keydown(buttons[1]!, { key: 'd', ctrlKey: true })
    expect(duplicateSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1)
    expect(props.onOps).toHaveBeenCalledWith(DUP_OPS, 2)

    vi.mocked(duplicateSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    keydown(buttons[1]!, { key: 'd', metaKey: true })
    expect(duplicateSlideOps).toHaveBeenCalledTimes(1)
    expect(props.onOps).toHaveBeenCalledWith(DUP_OPS, 2)
  })

  it('deletes with Delete/Backspace and selects the next slide or the new last', () => {
    const props = makeProps(BASE, 1, 1)
    render(props)
    const buttons = thumbs()
    keydown(buttons[1]!, { key: 'Delete' })
    expect(removeSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1)
    expect(props.onOps).toHaveBeenCalledWith(REMOVE_OPS, 1)

    vi.mocked(removeSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    keydown(buttons[2]!, { key: 'Backspace' })
    expect(removeSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 2)
    expect(props.onOps).toHaveBeenCalledWith(REMOVE_OPS, 1)
  })

  it('never deletes the last remaining slide', () => {
    const single = `${HEAD}${S0}`
    const props = makeProps(single, 1, 0)
    render(props)
    keydown(thumbs()[0]!, { key: 'Delete' })
    expect(removeSlideOps).not.toHaveBeenCalled()
    expect(props.onOps).not.toHaveBeenCalled()
  })

  it('moves with Ctrl/Cmd+Shift+Arrow and stops at the ends', () => {
    const props = makeProps(BASE, 1, 1)
    render(props)
    const buttons = thumbs()
    keydown(buttons[1]!, { key: 'ArrowUp', ctrlKey: true, shiftKey: true })
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1, 0)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 0)

    vi.mocked(moveSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    keydown(buttons[1]!, { key: 'ArrowDown', metaKey: true, shiftKey: true })
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1, 2)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 2)

    vi.mocked(moveSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    keydown(buttons[0]!, { key: 'ArrowUp', ctrlKey: true, shiftKey: true })
    keydown(buttons[2]!, { key: 'ArrowDown', ctrlKey: true, shiftKey: true })
    expect(moveSlideOps).not.toHaveBeenCalled()
    expect(props.onOps).not.toHaveBeenCalled()
  })

  it('adds a slide after with Ctrl/Cmd+M or Enter using translated starter text', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const buttons = thumbs()
    keydown(buttons[0]!, { key: 'm', ctrlKey: true })
    expect(addSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 0, {
      title: slidesText('zh', 'slidesNewTitle'),
      body: slidesText('zh', 'slidesNewBody'),
      titleSize: 59,
      bodySize: 32,
    })
    expect(props.onOps).toHaveBeenCalledWith(ADD_OPS, 1)

    vi.mocked(addSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    keydown(buttons[1]!, { key: 'Enter' })
    expect(addSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1, {
      title: slidesText('zh', 'slidesNewTitle'),
      body: slidesText('zh', 'slidesNewBody'),
      titleSize: 59,
      bodySize: 32,
    })
    expect(props.onOps).toHaveBeenCalledWith(ADD_OPS, 2)
  })

  it('ignores every operation while the source, map and deck do not agree', () => {
    const props = makeProps(BASE, 2, 1, { deckVersion: 1 })
    render(props)
    const buttons = thumbs()
    keydown(buttons[1]!, { key: 'Delete' })
    keydown(buttons[1]!, { key: 'd', ctrlKey: true })
    keydown(buttons[1]!, { key: 'm', ctrlKey: true })
    keydown(buttons[1]!, { key: 'Enter' })
    keydown(buttons[1]!, { key: 'ArrowUp', ctrlKey: true, shiftKey: true })
    expect(removeSlideOps).not.toHaveBeenCalled()
    expect(duplicateSlideOps).not.toHaveBeenCalled()
    expect(addSlideOps).not.toHaveBeenCalled()
    expect(moveSlideOps).not.toHaveBeenCalled()
    expect(props.onOps).not.toHaveBeenCalled()
    expect(buttons.every((button) => button.getAttribute('draggable') === 'false')).toBe(true)

    // picking a slide still works
    act(() => buttons[0]!.click())
    expect(props.onPick).toHaveBeenCalledWith(0)
  })

  it('does nothing when the ops builder refuses or the source map is missing', () => {
    const props = makeProps(BASE, 1, 0)
    vi.mocked(duplicateSlideOps).mockReturnValueOnce(null)
    render(props)
    keydown(thumbs()[0]!, { key: 'd', ctrlKey: true })
    expect(props.onOps).not.toHaveBeenCalled()

    const noMap = makeProps(BASE, 1, 0, { map: null })
    render(noMap)
    keydown(thumbs()[0]!, { key: 'Delete' })
    keydown(thumbs()[0]!, { key: 'd', ctrlKey: true })
    keydown(thumbs()[0]!, { key: 'Enter' })
    expect(noMap.onOps).not.toHaveBeenCalled()
  })
})

describe('SlideRail context menu', () => {
  function openByContext(button: HTMLButtonElement, x = 40, y = 50) {
    act(() => {
      button.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y }),
      )
    })
  }

  function menu(): HTMLElement | null {
    return document.body.querySelector<HTMLElement>('.slide-ctx')
  }

  function menuItems(): HTMLButtonElement[] {
    return Array.from(menu()!.querySelectorAll<HTMLButtonElement>('.slide-ctx-item'))
  }

  it('opens on right click with the five actions and disables impossible ones', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    openByContext(thumbs()[0]!, 60, 70)
    const el = menu()
    expect(el).not.toBeNull()
    expect(el!.getAttribute('role')).toBe('menu')
    expect(el!.getAttribute('aria-label')).toBe(slidesText('zh', 'slidesMenuLabel'))
    const items = menuItems()
    expect(items.map((item) => item.querySelector('span')!.textContent)).toEqual([
      slidesText('zh', 'slidesMenuNew'),
      slidesText('zh', 'slidesMenuDuplicate'),
      slidesText('zh', 'slidesMenuMoveUp'),
      slidesText('zh', 'slidesMenuMoveDown'),
      slidesText('zh', 'slidesMenuDelete'),
    ])
    expect(items.map((item) => item.disabled)).toEqual([false, false, true, false, false])
    expect(document.activeElement).toBe(items[0])

    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(thumbs()[0])

    openByContext(thumbs()[2]!)
    expect(menuItems().map((item) => item.disabled)).toEqual([false, false, false, true, false])
  })

  it('disables delete for a single slide and everything without a source map', () => {
    const single = `${HEAD}${S0}`
    const one = makeProps(single, 1, 0)
    render(one)
    openByContext(thumbs()[0]!)
    expect(menuItems().map((item) => item.disabled)).toEqual([false, false, true, true, true])
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))

    const noMap = makeProps(BASE, 1, 0, { map: null })
    render(noMap)
    openByContext(thumbs()[1]!)
    expect(menuItems().every((item) => item.disabled)).toBe(true)
  })

  it('opens from the keyboard and runs the chosen action on that slide', () => {
    const props = makeProps(BASE, 1, 1)
    render(props)
    const buttons = thumbs()
    act(() => buttons[1]!.focus())
    keydown(buttons[1]!, { key: 'F10', shiftKey: true })
    expect(menu()).not.toBeNull()
    const items = menuItems()
    expect(document.activeElement).toBe(items[0])
    act(() => items[3]!.click())
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1, 2)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 2)
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(buttons[1])

    vi.mocked(moveSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    keydown(buttons[1]!, { key: 'ContextMenu' })
    expect(menu()).not.toBeNull()
    act(() => menuItems()[2]!.click())
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1, 0)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 0)

    vi.mocked(duplicateSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    openByContext(buttons[1]!)
    act(() => menuItems()[1]!.click())
    expect(duplicateSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1)
    expect(props.onOps).toHaveBeenCalledWith(DUP_OPS, 2)

    vi.mocked(addSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    openByContext(buttons[1]!)
    act(() => menuItems()[0]!.click())
    expect(addSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1, {
      title: slidesText('zh', 'slidesNewTitle'),
      body: slidesText('zh', 'slidesNewBody'),
      titleSize: 59,
      bodySize: 32,
    })
    expect(props.onOps).toHaveBeenCalledWith(ADD_OPS, 2)

    vi.mocked(removeSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    openByContext(buttons[1]!)
    act(() => menuItems()[4]!.click())
    expect(removeSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 1)
    expect(props.onOps).toHaveBeenCalledWith(REMOVE_OPS, 1)
  })

  it('moves through enabled items with the arrow keys', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    openByContext(thumbs()[0]!)
    const items = menuItems()
    keydown(items[0]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[1])
    keydown(items[1]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[3])
    keydown(items[3]!, { key: 'End' })
    expect(document.activeElement).toBe(items[4])
    keydown(items[4]!, { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
    keydown(items[0]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[4])
  })

  it('closes on outside press, scroll and blur and returns focus', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    openByContext(thumbs()[0]!)
    act(() => document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(thumbs()[0])

    openByContext(thumbs()[0]!)
    act(() => window.dispatchEvent(new Event('scroll')))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(thumbs()[0])

    openByContext(thumbs()[0]!)
    act(() => window.dispatchEvent(new Event('blur')))
    expect(menu()).toBeNull()
    expect(document.activeElement).toBe(thumbs()[0])
  })
})

describe('SlideRail drag reorder', () => {
  function setupRects() {
    const buttons = thumbs()
    buttons.forEach((button, i) => {
      button.getBoundingClientRect = () => rect(i * 100, 80)
    })
    const rail = railEl()
    rail.getBoundingClientRect = () => rect(0, 320)
    return { buttons, rail }
  }

  function dataTransfer() {
    return { setData: vi.fn(), effectAllowed: '', dropEffect: '' }
  }

  it('shows an insertion line and moves the dragged slide on drop', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const { buttons, rail } = setupRects()
    const dt = dataTransfer()
    act(() => buttons[0]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    expect(dt.setData).toHaveBeenCalledWith('text/plain', '0')
    expect(rail.getAttribute('data-dragging')).toBe('true')

    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 250, dataTransfer: dt })))
    expect(rail.querySelector('.slide-rail-drop-line')).not.toBeNull()
    act(() => rail.dispatchEvent(dragEvent('drop', { clientY: 250, dataTransfer: dt })))
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 0, 2)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 2)
    expect(rail.getAttribute('data-dragging')).toBeNull()
    expect(rail.querySelector('.slide-rail-drop-line')).toBeNull()
  })

  it('moves a slide to the middle and to the front', () => {
    const props = makeProps(BASE, 1, 1)
    render(props)
    const { buttons, rail } = setupRects()
    const dt = dataTransfer()
    act(() => buttons[0]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 160, dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('drop', { clientY: 160, dataTransfer: dt })))
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 0, 1)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 1)

    vi.mocked(moveSlideOps).mockClear()
    vi.mocked(props.onOps as ReturnType<typeof vi.fn>).mockClear()
    act(() => buttons[2]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 10, dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('drop', { clientY: 10, dataTransfer: dt })))
    expect(moveSlideOps).toHaveBeenCalledWith(BASE, props.map, props.deck.sids, 2, 0)
    expect(props.onOps).toHaveBeenCalledWith(MOVE_OPS, 0)
  })

  it('ignores a drop that would not change the order', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const { buttons, rail } = setupRects()
    const dt = dataTransfer()
    act(() => buttons[0]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 20, dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('drop', { clientY: 20, dataTransfer: dt })))
    expect(moveSlideOps).not.toHaveBeenCalled()
    expect(props.onOps).not.toHaveBeenCalled()
  })

  it('cancels with Escape and clears on dragend', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const { buttons, rail } = setupRects()
    const dt = dataTransfer()
    act(() => buttons[0]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 250, dataTransfer: dt })))
    expect(rail.querySelector('.slide-rail-drop-line')).not.toBeNull()
    act(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(rail.querySelector('.slide-rail-drop-line')).toBeNull()
    expect(rail.getAttribute('data-dragging')).toBeNull()
    act(() => rail.dispatchEvent(dragEvent('drop', { clientY: 250, dataTransfer: dt })))
    expect(moveSlideOps).not.toHaveBeenCalled()

    act(() => buttons[0]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    expect(rail.getAttribute('data-dragging')).toBe('true')
    act(() => buttons[0]!.dispatchEvent(dragEvent('dragend')))
    expect(rail.getAttribute('data-dragging')).toBeNull()
  })

  it('auto-scrolls the rail near its top and bottom ends', () => {
    render(makeProps(BASE, 1, 0))
    const { buttons, rail } = setupRects()
    const dt = dataTransfer()
    act(() => buttons[0]!.dispatchEvent(dragEvent('dragstart', { dataTransfer: dt })))
    rail.scrollTop = 50
    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 10, dataTransfer: dt })))
    expect(rail.scrollTop).toBeLessThan(50)
    const low = rail.scrollTop
    act(() => rail.dispatchEvent(dragEvent('dragover', { clientY: 310, dataTransfer: dt })))
    expect(rail.scrollTop).toBeGreaterThan(low)
  })

  it('only makes editable multi-slide thumbnails draggable', () => {
    render(makeProps(BASE, 1, 0))
    expect(thumbs().every((button) => button.getAttribute('draggable') === 'true')).toBe(true)
    render(makeProps(BASE, 1, 0, { map: null }))
    expect(thumbs().every((button) => button.getAttribute('draggable') === 'false')).toBe(true)
    render(makeProps(`${HEAD}${S0}`, 1, 0))
    expect(thumbs()[0]!.getAttribute('draggable')).toBe('false')
  })
})

describe('SlideRail thumbnails', () => {
  function frames(): HTMLIFrameElement[] {
    return Array.from(container!.querySelectorAll<HTMLIFrameElement>('.slide-thumb-frame'))
  }

  function holder(index: number): HTMLElement {
    return thumbs()[index]!.querySelector<HTMLElement>('.slide-thumb-holder')!
  }

  function holdersFrames(index: number): HTMLIFrameElement[] {
    return Array.from(holder(index).querySelectorAll<HTMLIFrameElement>('.slide-thumb-frame'))
  }

  function sendFrom(frame: HTMLIFrameElement, data: Record<string, unknown>) {
    act(() => {
      window.dispatchEvent(new MessageEvent('message', { data, source: frame.contentWindow }))
    })
  }

  it('loads a sandboxed frame near the view at the deck size scaled down', () => {
    render(makeProps(BASE, 1, 0))
    const list = frames()
    expect(list.length).toBe(3)
    list.forEach((frame, i) => {
      expect(frame.getAttribute('src')).toBe(`${URL}?slide=1-${i}`)
      expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
      expect(frame.getAttribute('aria-hidden')).toBe('true')
      expect(frame.tabIndex).toBe(-1)
      expect(frame.style.width).toBe('1920px')
      expect(frame.style.height).toBe('1080px')
      expect(frame.style.transform).toBe(`scale(${112 / 1920})`)
    })
    expect(ioInstances.length).toBe(3)
    expect(ioInstances[0]!.options?.rootMargin).toBe('240px 0px')
    expect(ioInstances[0]!.options?.root).toBe(railEl())
    expect(thumbs()[0]!.querySelector('.slide-thumb-frame-shown')).not.toBeNull()
  })

  it('holds a frame only for thumbnails near the rail view', () => {
    ioAuto = false
    render(makeProps(BASE, 1, 0))
    expect(frames().length).toBe(0)
    emitIntersecting()
    expect(frames().length).toBe(3)
  })

  it('posts browse mode and the slide to a frame when it is ready', () => {
    render(makeProps(BASE, 1, 1))
    const frame = frames()[1]!
    const post = vi.spyOn(frame.contentWindow!, 'postMessage')
    sendFrom(frame, { version: 1, type: 'gx:ready', title: 'deck', docHeight: 100 })
    expect(post).toHaveBeenCalledWith({ type: 'gx:setMode', mode: 'browse' }, '*')
    expect(post).toHaveBeenCalledWith({ type: 'gx:thumbnail', slide: 1 }, '*')
  })

  it('reloads only the edited slide and keeps its old frame until the new one lands', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const before = frames()
    const srcBefore = before.map((frame) => frame.getAttribute('src'))
    const edited = BASE.replace('Two', 'Two!')
    render(makeProps(edited, 2, 0, { onPick: props.onPick, onOps: props.onOps }))

    // untouched slides keep the very same frames and sources
    expect(holdersFrames(0).length).toBe(1)
    expect(holdersFrames(0)[0]).toBe(before[0])
    expect(holdersFrames(0)[0]!.getAttribute('src')).toBe(srcBefore[0])
    expect(holdersFrames(2).length).toBe(1)
    expect(holdersFrames(2)[0]).toBe(before[2])
    expect(holdersFrames(2)[0]!.getAttribute('src')).toBe(srcBefore[2])

    // the edited slide keeps the old frame on top while the new one loads
    const mid = holdersFrames(1)
    expect(mid.length).toBe(2)
    const oldFrame = mid.find((frame) => frame.classList.contains('slide-thumb-frame-shown'))!
    const pending = mid.find((frame) => !frame.classList.contains('slide-thumb-frame-shown'))!
    expect(oldFrame).toBe(before[1])
    expect(oldFrame.getAttribute('src')).toBe('html-preview://view-1/?slide=1-1')
    expect(pending.getAttribute('src')).toBe('html-preview://view-1/?slide=2-1')

    sendFrom(pending, { version: 2, type: 'gx:landed', index: 1 })
    const after = holdersFrames(1)
    expect(after.length).toBe(1)
    expect(after[0]).toBe(pending)
    expect(after[0]!.getAttribute('src')).toBe('html-preview://view-1/?slide=2-1')
    expect(after[0]!.classList.contains('slide-thumb-frame-shown')).toBe(true)
  })

  it('replaces a pending frame after 1500 ms even without a landing message', () => {
    vi.useFakeTimers()
    const props = makeProps(BASE, 1, 0)
    render(props)
    render(makeProps(BASE.replace('One', 'One!'), 2, 0, { onPick: props.onPick }))
    expect(holdersFrames(0).length).toBe(2)
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    const after = holdersFrames(0)
    expect(after.length).toBe(1)
    expect(after[0]!.getAttribute('src')).toBe('html-preview://view-1/?slide=2-0')
  })

  it('reloads every thumbnail when something outside the slides changes', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    render(makeProps(BASE.replace('color:black', 'color:blue'), 2, 0, { onPick: props.onPick }))
    for (let i = 0; i < 3; i++) {
      const list = holdersFrames(i)
      expect(list.length).toBe(2)
      const pending = list.find((frame) => !frame.classList.contains('slide-thumb-frame-shown'))!
      expect(pending.getAttribute('src')).toBe(`html-preview://view-1/?slide=2-${i}`)
    }
  })

  it('tells a moved thumbnail its new number when it reports ready again', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const first = frames()[0]!
    const reordered = `${HEAD}${S2}\n${S1}\n${S0}`
    render(makeProps(reordered, 2, 0, { onPick: props.onPick }))
    const moved = holdersFrames(2)[0]!
    expect(moved).toBe(first)
    const post = vi.spyOn(moved.contentWindow!, 'postMessage')
    sendFrom(moved, { version: 1, type: 'gx:ready', title: 'deck', docHeight: 100 })
    expect(post).toHaveBeenCalledWith({ type: 'gx:setMode', mode: 'browse' }, '*')
    expect(post).toHaveBeenCalledWith({ type: 'gx:thumbnail', slide: 2 }, '*')
  })

  it('keeps the other thumbnails mounted and loaded after a duplicate', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const before = frames()
    const srcBefore = before.map((frame) => frame.getAttribute('src'))
    const duplicated = `${HEAD}${S0}\n${S0}\n${S1}\n${S2}`
    render(makeProps(duplicated, 2, 1, { onPick: props.onPick }))

    // the original slide, the slides after it and the new copy each hold one frame
    expect(holdersFrames(0).length).toBe(1)
    expect(holdersFrames(0)[0]).toBe(before[0])
    expect(holdersFrames(0)[0]!.getAttribute('src')).toBe(srcBefore[0])
    expect(holdersFrames(1).length).toBe(1)
    expect(holdersFrames(1)[0]!.getAttribute('src')).toBe('html-preview://view-1/?slide=2-1')
    expect(holdersFrames(2).length).toBe(1)
    expect(holdersFrames(2)[0]).toBe(before[1])
    expect(holdersFrames(2)[0]!.getAttribute('src')).toBe(srcBefore[1])
    expect(holdersFrames(3).length).toBe(1)
    expect(holdersFrames(3)[0]).toBe(before[2])
    expect(holdersFrames(3)[0]!.getAttribute('src')).toBe(srcBefore[2])
  })

  it('keeps the last thumbnail identities while the served copy is behind', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const before = frames()
    // the source was edited but the map and deck still describe the previous copy
    render(
      makeProps(BASE.replace('One', 'One!'), 2, 0, {
        onPick: props.onPick,
        map: props.map,
        deckVersion: 1,
      }),
    )
    expect(frames()).toEqual(before)
    expect(holdersFrames(0).length).toBe(1)
  })

  it('lets a thumbnail follow its slide through a reorder without a reload', () => {
    const props = makeProps(BASE, 1, 0)
    render(props)
    const before = frames()
    const srcBefore = before.map((frame) => frame.getAttribute('src'))
    const reordered = `${HEAD}${S2}\n${S1}\n${S0}`
    render(makeProps(reordered, 2, 0, { onPick: props.onPick }))

    expect(frames().length).toBe(3)
    const buttons = thumbs()
    expect(buttons[0]!.querySelector('.page-thumb-no')!.textContent).toBe('1')
    expect(buttons[0]!.querySelector('iframe')).toBe(before[2])
    expect(buttons[0]!.querySelector('iframe')!.getAttribute('src')).toBe(srcBefore[2])
    expect(buttons[1]!.querySelector('iframe')).toBe(before[1])
    expect(buttons[2]!.querySelector('iframe')).toBe(before[0])
    expect(buttons[2]!.querySelector('iframe')!.getAttribute('src')).toBe(srcBefore[0])
  })
})
