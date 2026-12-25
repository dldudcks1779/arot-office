/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FromInspector } from '../src/renderer/preview/inspector-protocol'
import type { DeckCanvas } from '../src/renderer/preview/deck-canvas'
import {
  LANDING_HOLD_MS,
  PreviewFrame,
  type PreviewFrameHandle,
} from '../src/renderer/preview/PreviewFrame'

let root: Root
let container: HTMLDivElement
let ref: ReturnType<typeof createRef<PreviewFrameHandle>>

interface FrameProps {
  url?: string | null
  nonce?: number
  zoom?: number
  canvas?: DeckCanvas | null
  scale?: number
  landing?: number | null
  onMessage?: (msg: FromInspector) => void
  draft?: string | null
}

async function renderFrame(props: FrameProps = {}): Promise<void> {
  const {
    url = 'html-preview://doc',
    nonce = 1,
    zoom = 100,
    canvas = null,
    scale,
    landing,
    onMessage = () => {},
    draft = null,
  } = props
  await act(async () => {
    root.render(
      createElement(PreviewFrame, {
        ref,
        url,
        nonce,
        zoom,
        canvas,
        scale,
        landing,
        onMessage,
        draft,
      }),
    )
  })
}

const host = () => document.querySelector('.preview-host') as HTMLDivElement
const live = () => document.querySelector('.preview-frame') as HTMLIFrameElement
const held = () => document.querySelector('.preview-frame-held') as HTMLIFrameElement | null
const iframes = () => Array.from(document.querySelectorAll('iframe'))

async function fromFrame(source: Window | null, data: unknown): Promise<void> {
  await act(async () => {
    window.dispatchEvent(new MessageEvent('message', { data, source }))
  })
}

const ready = (version = 1) => ({ type: 'gx:ready', title: 't', docHeight: 100, version })
const landed = (index: number, version = 1) => ({ type: 'gx:landed', index, version })

/** records blur / focus / contentWindow.focus calls in order while still moving activeElement */
function spyFrameFocus(frame: HTMLIFrameElement) {
  const order: string[] = []
  const originalBlur = frame.blur.bind(frame)
  const originalFocus = frame.focus.bind(frame)
  const blur = vi.spyOn(frame, 'blur').mockImplementation(() => {
    order.push('blur')
    originalBlur()
  })
  const focus = vi.spyOn(frame, 'focus').mockImplementation(() => {
    order.push('focus')
    originalFocus()
  })
  const windowFocus = vi.fn(() => {
    order.push('window.focus')
  })
  Object.defineProperty(frame.contentWindow!, 'focus', {
    value: windowFocus,
    configurable: true,
    writable: true,
  })
  return { order, blur, focus, windowFocus }
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.append(container)
  ref = createRef<PreviewFrameHandle>()
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('PreviewFrame canvas', () => {
  it('keeps today’s output without a canvas', async () => {
    await renderFrame({ zoom: 150 })
    expect(iframes()).toHaveLength(1)
    expect(held()).toBeNull()
    expect(host().style.zoom).toBe('1.5')
    expect(host().style.width).toBe('')
    expect(host().style.height).toBe('')
  })

  it('draws the host box at the canvas size and scales it', async () => {
    await renderFrame({ canvas: { width: 1280, height: 720 }, scale: 0.5, zoom: 100 })
    expect(host().style.width).toBe('1280px')
    expect(host().style.height).toBe('720px')
    expect(host().style.zoom).toBe('0.5')
    expect(live().className).toBe('preview-frame')
  })

  it('falls back to zoom / 100 as the scale with a canvas and no scale', async () => {
    await renderFrame({ canvas: { width: 1920, height: 1080 }, zoom: 150 })
    expect(host().style.width).toBe('1920px')
    expect(host().style.height).toBe('1080px')
    expect(host().style.zoom).toBe('1.5')
  })
})

describe('PreviewFrame plain reloads', () => {
  it('keeps the same iframe node when there is no landing hold', async () => {
    await renderFrame({ nonce: 1 })
    const node = live()
    await renderFrame({ nonce: 2 })
    expect(live()).toBe(node)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=2')
    expect(iframes()).toHaveLength(1)
  })

  it('keeps the same iframe node for landing 0 or null too', async () => {
    await renderFrame({ nonce: 1, landing: 0 })
    const node = live()
    await renderFrame({ nonce: 2, landing: 0 })
    expect(live()).toBe(node)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=2')

    await renderFrame({ nonce: 3, landing: null })
    expect(live()).toBe(node)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=3')
    expect(iframes()).toHaveLength(1)
  })
})

describe('PreviewFrame landing hold', () => {
  it('shows one iframe on first load even with a landing slide', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    expect(iframes()).toHaveLength(1)
    expect(held()).toBeNull()
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=1')
  })

  it('keeps the old frame on top, inert, while the reloaded frame loads', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    const oldFrame = live()
    await renderFrame({ nonce: 2, landing: 2 })

    expect(iframes()).toHaveLength(2)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=2')
    const old = held()!
    expect(old).toBe(oldFrame)
    expect(old.getAttribute('src')).toBe('html-preview://doc?v=1')
    expect(old.getAttribute('aria-hidden')).toBe('true')
    expect(old.hasAttribute('inert')).toBe(true)
    expect(old.tabIndex).toBe(-1)
    expect(old.style.pointerEvents).toBe('none')
    expect(old.style.zIndex).toBe('1')
    // the old one paints above the new one, which stays a real rendered frame
    expect(live().hasAttribute('inert')).toBe(false)
    expect(live().getAttribute('aria-hidden')).toBeNull()
    expect(live().style.display).not.toBe('none')
    // only the live frame carries the class apps and tests look for
    expect(document.querySelectorAll('.preview-frame')).toHaveLength(1)
  })

  it('ignores messages from the held frame and posts to the live one', async () => {
    const onMessage = vi.fn()
    await renderFrame({ nonce: 1, landing: 2, onMessage })
    await renderFrame({ nonce: 2, landing: 2, onMessage })
    const oldSource = held()!.contentWindow
    const newSource = live().contentWindow

    await fromFrame(oldSource, ready())
    expect(onMessage).not.toHaveBeenCalled()

    await fromFrame(newSource, ready())
    expect(onMessage).toHaveBeenCalledTimes(1)
    expect(onMessage.mock.calls[0][0].type).toBe('gx:ready')

    const post = vi.spyOn(newSource!, 'postMessage')
    act(() => ref.current?.post({ type: 'gx:select', sid: null }))
    expect(post).toHaveBeenCalledWith({ type: 'gx:select', sid: null }, '*')
  })

  it('drops the old frame once the new one lands on the wanted slide', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    await renderFrame({ nonce: 2, landing: 2 })
    const source = live().contentWindow

    await fromFrame(source, ready())
    await fromFrame(source, landed(1))
    expect(held()).not.toBeNull()
    await fromFrame(source, landed(2))
    expect(held()).toBeNull()
    expect(iframes()).toHaveLength(1)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=2')
  })

  it('ignores gx:landed that arrives before the replaced document is ready', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    await renderFrame({ nonce: 2, landing: 2 })
    const source = live().contentWindow
    await fromFrame(source, landed(2))
    expect(held()).not.toBeNull()
    await fromFrame(source, ready())
    await fromFrame(source, landed(2))
    expect(held()).toBeNull()
  })

  it('drops the old frame after 1500 ms even if the new one never lands', async () => {
    vi.useFakeTimers()
    await renderFrame({ nonce: 1, landing: 2 })
    await renderFrame({ nonce: 2, landing: 2 })
    expect(held()).not.toBeNull()

    act(() => {
      vi.advanceTimersByTime(LANDING_HOLD_MS - 1)
    })
    expect(held()).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(held()).toBeNull()
    expect(iframes()).toHaveLength(1)
  })

  it('drops the old frame at once when landing becomes null', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    await renderFrame({ nonce: 2, landing: 2 })
    expect(held()).not.toBeNull()
    await renderFrame({ nonce: 2, landing: null })
    expect(held()).toBeNull()
    expect(iframes()).toHaveLength(1)
  })

  it.each([
    ['0', 0],
    ['undefined', undefined],
  ] as const)('does not hold for landing %s', async (_name, landing) => {
    await renderFrame({ nonce: 1, landing })
    await renderFrame({ nonce: 2, landing })
    expect(held()).toBeNull()
    expect(iframes()).toHaveLength(1)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=2')
  })

  it('keeps the original cover and reloads the covered frame in place on another reload', async () => {
    await renderFrame({ nonce: 1, landing: 3 })
    const coverNode = live()
    await renderFrame({ nonce: 2, landing: 3 })
    const cover = held()!
    const covered = live()
    expect(cover).toBe(coverNode)
    expect(cover.getAttribute('src')).toBe('html-preview://doc?v=1')

    // the covered frame's document is ready on slide 1; before it lands, src changes again
    await fromFrame(covered.contentWindow, ready(5))
    await renderFrame({ nonce: 3, landing: 3 })

    expect(iframes()).toHaveLength(2)
    // the original cover stays; the never-landed frame is not lifted into the cover slot
    expect(held()).toBe(cover)
    expect(held()!.getAttribute('src')).toBe('html-preview://doc?v=1')
    // the covered frame keeps its node and only changes src
    expect(live()).toBe(covered)
    expect(live().getAttribute('src')).toBe('html-preview://doc?v=3')
    expect(document.querySelectorAll('.preview-frame')).toHaveLength(1)

    // a late gx:landed from the document that src change replaced must not drop the cover
    await fromFrame(covered.contentWindow, landed(3, 5))
    expect(held()).toBe(cover)

    // the new document's own ready + landed drops it
    await fromFrame(covered.contentWindow, ready(5))
    await fromFrame(covered.contentWindow, landed(3, 5))
    expect(held()).toBeNull()
    expect(iframes()).toHaveLength(1)
  })

  it('restarts the timeout on each replacement but caps it at 3000 ms from the first hold', async () => {
    vi.useFakeTimers()
    await renderFrame({ nonce: 1, landing: 2 })
    await renderFrame({ nonce: 2, landing: 2 }) // hold starts at t = 0
    expect(held()).not.toBeNull()

    act(() => {
      vi.advanceTimersByTime(1000)
    })
    await renderFrame({ nonce: 3, landing: 2 }) // t = 1000, timeout restarts
    act(() => {
      vi.advanceTimersByTime(1000)
    })
    expect(held()).not.toBeNull() // the first 1500 ms timer would already have fired

    await renderFrame({ nonce: 4, landing: 2 }) // t = 2000, only 1000 ms left of the cap
    act(() => {
      vi.advanceTimersByTime(999)
    })
    expect(held()).not.toBeNull()
    act(() => {
      vi.advanceTimersByTime(1)
    })
    expect(held()).toBeNull()
    expect(iframes()).toHaveLength(1)
  })

  it('moves the old live frame to held without detaching or reloading it', async () => {
    await renderFrame({ nonce: 1, landing: 3 })
    const first = live()
    const records: MutationRecord[] = []
    const observer = new MutationObserver((list) => records.push(...list))
    observer.observe(host(), {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    })
    await renderFrame({ nonce: 2, landing: 3 })
    records.push(...observer.takeRecords())
    observer.disconnect()

    // the element that was live is now held, still in the DOM, never removed or re-added
    expect(held()).toBe(first)
    expect(first.isConnected).toBe(true)
    expect(first.className).toBe('preview-frame-held')
    expect(document.querySelectorAll('.preview-frame')).toHaveLength(1)
    const removed = records.flatMap((r) => Array.from(r.removedNodes))
    const added = records.flatMap((r) => Array.from(r.addedNodes))
    expect(removed).not.toContain(first)
    expect(added).not.toContain(first)
    // its src attribute was left alone, so the frame did not reload
    const srcTouched = records.some((r) => r.type === 'attributes' && r.target === first)
    expect(srcTouched).toBe(false)
    expect(first.getAttribute('src')).toBe('html-preview://doc?v=1')
    // DOM order: held stays first, the new live frame is appended after it
    const frames = Array.from(host().querySelectorAll('iframe'))
    expect(frames[0]).toBe(first)
    expect(frames[1]).toBe(live())
  })

  it('hands keyboard focus from the replaced live frame to the new one', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    const oldFrame = live()
    oldFrame.focus()
    expect(document.activeElement).toBe(oldFrame)

    await renderFrame({ nonce: 2, landing: 2 })
    expect(live()).not.toBe(oldFrame)
    expect(document.activeElement).toBe(live())
    expect(document.activeElement).not.toBe(held())
  })

  it('leaves focus alone when the old frame did not have it', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    expect(document.activeElement).not.toBe(live())
    const before = document.activeElement
    await renderFrame({ nonce: 2, landing: 2 })
    expect(document.activeElement).toBe(before)
  })

  it('re-focuses the new frame when its document reports ready', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    const oldFrame = live()
    oldFrame.focus()
    await renderFrame({ nonce: 2, landing: 2 })
    const frame = live()
    expect(frame).not.toBe(oldFrame)
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(calls.order.slice(0, 3)).toEqual(['blur', 'focus', 'window.focus'])
    expect(document.activeElement).toBe(frame)
    expect(calls.blur).toHaveBeenCalledTimes(1)
    expect(calls.focus).toHaveBeenCalledTimes(1)
    expect(calls.windowFocus).toHaveBeenCalled()

    // one ready per document: a repeat does not blur and refocus again
    await fromFrame(frame.contentWindow, ready(2))
    expect(calls.blur).toHaveBeenCalledTimes(1)
  })

  it('still re-focuses when activeElement fell back to body before ready', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    live().focus()
    await renderFrame({ nonce: 2, landing: 2 })
    const frame = live()
    frame.blur()
    expect(document.activeElement).toBe(document.body)
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(calls.order.slice(0, 3)).toEqual(['blur', 'focus', 'window.focus'])
    expect(document.activeElement).toBe(frame)
  })

  it('does not take focus back from another control the user moved to', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    live().focus()
    await renderFrame({ nonce: 2, landing: 2 })
    const frame = live()
    const note = document.createElement('input')
    container.append(note)
    note.focus()
    expect(document.activeElement).toBe(note)
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(document.activeElement).toBe(note)
    expect(calls.blur).not.toHaveBeenCalled()
    expect(calls.focus).not.toHaveBeenCalled()
    expect(calls.windowFocus).not.toHaveBeenCalled()
    note.remove()
  })
})

describe('PreviewFrame plain reload focus', () => {
  it('re-focuses the same iframe when its new document reports ready', async () => {
    await renderFrame({ nonce: 1 })
    const frame = live()
    frame.focus()
    expect(document.activeElement).toBe(frame)
    await renderFrame({ nonce: 2 })
    expect(live()).toBe(frame)
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(calls.order.slice(0, 3)).toEqual(['blur', 'focus', 'window.focus'])
    expect(document.activeElement).toBe(frame)
  })

  it('re-focuses after a plain reload when activeElement fell back to body', async () => {
    await renderFrame({ nonce: 1 })
    const frame = live()
    frame.focus()
    await renderFrame({ nonce: 2 })
    frame.blur()
    expect(document.activeElement).toBe(document.body)
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(calls.order.slice(0, 3)).toEqual(['blur', 'focus', 'window.focus'])
    expect(document.activeElement).toBe(frame)
  })

  it('does not take focus back on a plain reload when the user moved away', async () => {
    await renderFrame({ nonce: 1 })
    const frame = live()
    frame.focus()
    await renderFrame({ nonce: 2 })
    const note = document.createElement('input')
    container.append(note)
    note.focus()
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(document.activeElement).toBe(note)
    expect(calls.blur).not.toHaveBeenCalled()
    expect(calls.focus).not.toHaveBeenCalled()
    expect(calls.windowFocus).not.toHaveBeenCalled()
    note.remove()
  })

  it('leaves focus alone on a plain reload when the frame did not have it', async () => {
    await renderFrame({ nonce: 1 })
    const note = document.createElement('input')
    container.append(note)
    note.focus()
    await renderFrame({ nonce: 2 })
    const frame = live()
    const calls = spyFrameFocus(frame)

    await fromFrame(frame.contentWindow, ready(2))
    expect(document.activeElement).toBe(note)
    expect(calls.blur).not.toHaveBeenCalled()
    expect(calls.windowFocus).not.toHaveBeenCalled()
    note.remove()
  })

  it('ignores ready from the held old document', async () => {
    await renderFrame({ nonce: 1, landing: 2 })
    live().focus()
    await renderFrame({ nonce: 2, landing: 2 })
    const frame = live()
    const calls = spyFrameFocus(frame)

    // the held old document saying ready must not trigger the refocus
    await fromFrame(held()!.contentWindow, ready(1))
    expect(calls.blur).not.toHaveBeenCalled()
    expect(calls.windowFocus).not.toHaveBeenCalled()

    // the live document's ready does
    await fromFrame(frame.contentWindow, ready(2))
    expect(calls.blur).toHaveBeenCalledTimes(1)
    expect(calls.windowFocus).toHaveBeenCalled()

    // once it has landed the cover goes away; the next replacement is a new iframe
    await fromFrame(frame.contentWindow, landed(2, 2))
    expect(held()).toBeNull()
    await renderFrame({ nonce: 3, landing: 2 })
    const next = live()
    expect(next).not.toBe(frame)
    expect(next).not.toBe(held())
    const nextCalls = spyFrameFocus(next)

    // a late ready from the frame that is now held is ignored
    await fromFrame(frame.contentWindow, ready(3))
    expect(nextCalls.blur).not.toHaveBeenCalled()
    expect(nextCalls.windowFocus).not.toHaveBeenCalled()

    await fromFrame(next.contentWindow, ready(3))
    expect(nextCalls.blur).toHaveBeenCalledTimes(1)
    expect(nextCalls.focus).toHaveBeenCalledTimes(1)
    expect(nextCalls.windowFocus).toHaveBeenCalled()
  })
})
