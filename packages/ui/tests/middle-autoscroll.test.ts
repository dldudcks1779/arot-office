/** @vitest-environment jsdom */
/**
 * Middle-button autoscroll (middle-autoscroll.ts): a middle click leaves a
 * marker and scrolls toward the pointer until the next press, key or wheel; a
 * held drag scrolls while held ('autoscroll') or grabs the page ('pan'); the
 * press never reaches the page; links, fields and Linux editable text keep it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AUTOSCROLL_DEAD_ZONE,
  autoscrollCursor,
  autoscrollSpeed,
  elementScroller,
  findScroller,
  installMiddleAutoscroll,
  isLinuxPlatform,
  keepsMiddlePress,
} from '../src/middle-autoscroll'

/** jsdom lays nothing out: give an element a scrolling box */
function scrollBox(el: HTMLElement, overflow = 'auto') {
  // jsdom does not spread the shorthand
  el.style.overflowX = overflow
  el.style.overflowY = overflow
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 200 })
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 2000 })
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: 300 })
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 300 })
  return el
}

function pointer(
  type: string,
  target: EventTarget,
  { button = 1, x = 0, y = 0, pointerType = 'mouse' } = {},
) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button,
    clientX: x,
    clientY: y,
  })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'pointerType', { value: pointerType })
  target.dispatchEvent(event)
  return event
}

describe('autoscroll decisions', () => {
  it('stays still near the marker and speeds up with distance', () => {
    expect(autoscrollSpeed(0)).toBe(0)
    expect(autoscrollSpeed(AUTOSCROLL_DEAD_ZONE)).toBe(0)
    expect(autoscrollSpeed(-AUTOSCROLL_DEAD_ZONE)).toBe(0)
    const near = autoscrollSpeed(50)
    const far = autoscrollSpeed(200)
    expect(near).toBeGreaterThan(0)
    expect(far).toBeGreaterThan(near * 4)
    expect(autoscrollSpeed(-50)).toBe(-near)
  })

  it('points the cursor the way the view moves', () => {
    const both = { x: true, y: true }
    expect(autoscrollCursor(0, 0, both)).toBe('all-scroll')
    expect(autoscrollCursor(0, 0, { x: false, y: true })).toBe('ns-resize')
    expect(autoscrollCursor(0, 80, both)).toBe('s-resize')
    expect(autoscrollCursor(-80, -80, both)).toBe('nw-resize')
    // an axis that cannot move does not turn the cursor
    expect(autoscrollCursor(80, -80, { x: false, y: true })).toBe('n-resize')
  })

  it('leaves links and fields their press, and editable text on Linux', () => {
    const host = document.createElement('div')
    host.innerHTML =
      '<a href="#x"><b>link</b></a><input><div contenteditable="true"><i>t</i></div><p>plain</p>'
    const editable = host.querySelector('i')!
    Object.defineProperty(editable, 'isContentEditable', { value: true })
    expect(keepsMiddlePress(host.querySelector('b')!, false)).toBe(true)
    expect(keepsMiddlePress(host.querySelector('input')!, false)).toBe(true)
    expect(keepsMiddlePress(host.querySelector('p')!, false)).toBe(false)
    expect(keepsMiddlePress(editable, false)).toBe(false)
    expect(keepsMiddlePress(editable, true)).toBe(true)
    expect(isLinuxPlatform({ userAgent: 'Mozilla/5.0 (X11; Linux x86_64)' })).toBe(true)
    expect(isLinuxPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' })).toBe(false)
    expect(isLinuxPlatform({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })).toBe(false)
  })

  it('finds the nearest box that scrolls, not one that only hides its overflow', () => {
    const outer = scrollBox(document.createElement('div'))
    const hidden = scrollBox(document.createElement('div'), 'hidden')
    const text = document.createElement('span')
    hidden.appendChild(text)
    outer.appendChild(hidden)
    document.body.appendChild(outer)
    const scroller = findScroller(text, window)!
    expect(scroller).not.toBeNull()
    expect([scroller.x, scroller.y]).toEqual([false, true])
    scroller.scrollBy(0, 40)
    expect(outer.scrollTop).toBe(40)
    expect(hidden.scrollTop).toBe(0)
    outer.remove()
  })

  it('keeps the fractions of a pixel until they add up', () => {
    const el = scrollBox(document.createElement('div'))
    const scroller = elementScroller(el, { x: false, y: true })
    for (let i = 0; i < 4; i++) scroller.scrollBy(0, 0.4)
    expect(el.scrollTop).toBe(1)
  })
})

describe('installMiddleAutoscroll', () => {
  let frames: FrameRequestCallback[] = []
  let now = 0
  let dispose: () => void = () => {}
  let pane: HTMLElement
  let text: HTMLElement

  const frame = (ms: number) => {
    now += ms
    const due = frames
    frames = []
    for (const cb of due) cb(now)
  }

  beforeEach(() => {
    frames = []
    now = 0
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      frames.push(cb)
      return frames.length
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {
      frames = []
    })
    vi.spyOn(window.performance, 'now').mockImplementation(() => now)
    pane = scrollBox(document.createElement('div'))
    pane.innerHTML = '<p id="text">text</p><a id="link" href="#x">link</a>'
    document.body.appendChild(pane)
    text = document.getElementById('text')!
  })

  afterEach(() => {
    dispose()
    pane.remove()
    vi.restoreAllMocks()
  })

  it('a middle click keeps scrolling toward the pointer until the next press', () => {
    dispose = installMiddleAutoscroll(window)
    let pageSaw = 0
    const count = () => pageSaw++
    for (const type of ['pointerdown', 'pointerup', 'auxclick', 'click']) {
      text.addEventListener(type, count)
    }
    expect(pointer('pointerdown', text, { x: 100, y: 100 }).defaultPrevented).toBe(true)
    expect(document.querySelector('[data-autoscroll-marker]')).not.toBeNull()
    pointer('pointerup', text, { x: 100, y: 100 })
    pointer('auxclick', text, { x: 100, y: 100 })
    expect(pageSaw).toBe(0)

    // within the dead zone nothing moves
    frame(16)
    expect(pane.scrollTop).toBe(0)
    pointer('pointermove', text, { button: 0, x: 100, y: 200 })
    frame(16)
    frame(16)
    expect(pane.scrollTop).toBeGreaterThan(0)
    // a side the view cannot move toward is ignored
    expect(pane.scrollLeft).toBe(0)

    // the left press that ends it goes no further either
    pointer('pointerdown', text, { button: 0, x: 100, y: 200 })
    pointer('pointerup', text, { button: 0, x: 100, y: 200 })
    pointer('click', text, { button: 0, x: 100, y: 200 })
    expect(pageSaw).toBe(0)
    expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
    const stopped = pane.scrollTop
    frame(16)
    expect(pane.scrollTop).toBe(stopped)
  })

  it('a held drag scrolls only while held', () => {
    dispose = installMiddleAutoscroll(window)
    pointer('pointerdown', text, { x: 100, y: 100 })
    pointer('pointermove', text, { x: 100, y: 250 })
    frame(16)
    frame(16)
    const moved = pane.scrollTop
    expect(moved).toBeGreaterThan(0)
    pointer('pointerup', text, { x: 100, y: 250 })
    frame(16)
    expect(pane.scrollTop).toBe(moved)
    expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
  })

  it("a held drag grabs the page under 'pan', and a click still autoscrolls", () => {
    dispose = installMiddleAutoscroll(window, { drag: 'pan' })
    pane.scrollTop = 500
    pointer('pointerdown', text, { x: 100, y: 100 })
    pointer('pointermove', text, { x: 100, y: 40 })
    expect(pane.scrollTop).toBe(560)
    expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
    pointer('pointerup', text, { x: 100, y: 40 })

    pointer('pointerdown', text, { x: 100, y: 100 })
    pointer('pointerup', text, { x: 100, y: 100 })
    pointer('pointermove', text, { button: 0, x: 100, y: 10 })
    frame(16)
    frame(16)
    expect(pane.scrollTop).toBeLessThan(560)
  })

  it('Esc, the wheel and leaving the window end it', () => {
    dispose = installMiddleAutoscroll(window)
    for (const end of [
      () => {
        const key = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
        document.body.dispatchEvent(key)
        expect(key.defaultPrevented).toBe(true)
      },
      () => document.body.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 100 })),
      () => window.dispatchEvent(new Event('blur')),
    ]) {
      pointer('pointerdown', text, { x: 100, y: 100 })
      pointer('pointerup', text, { x: 100, y: 100 })
      expect(document.querySelector('[data-autoscroll-marker]')).not.toBeNull()
      end()
      expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
      expect(document.querySelector('style[data-autoscroll-cursor]')).toBeNull()
    }
  })

  it('leaves links, touch and places with nothing to scroll alone', () => {
    dispose = installMiddleAutoscroll(window)
    const link = document.getElementById('link')!
    expect(pointer('pointerdown', link, { x: 5, y: 5 }).defaultPrevented).toBe(false)
    pointer('pointerup', link)
    expect(pointer('pointerdown', text, { pointerType: 'touch' }).defaultPrevented).toBe(false)
    const still = document.createElement('div')
    document.body.appendChild(still)
    expect(pointer('pointerdown', still).defaultPrevented).toBe(false)
    still.remove()
    expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
  })

  it('uses the editor-given scroller where there is no scrolling box', () => {
    const grid = document.createElement('canvas')
    document.body.appendChild(grid)
    const moves: Array<[number, number]> = []
    dispose = installMiddleAutoscroll(window, {
      scrollerAt: (target) =>
        target === grid ? { x: true, y: true, scrollBy: (dx, dy) => moves.push([dx, dy]) } : null,
    })
    pointer('pointerdown', grid, { x: 100, y: 100 })
    pointer('pointerup', grid, { x: 100, y: 100 })
    pointer('pointermove', grid, { button: 0, x: 300, y: 100 })
    frame(16)
    frame(16)
    expect(moves.length).toBeGreaterThan(0)
    expect(moves.every(([dx, dy]) => dx > 0 && dy === 0)).toBe(true)
    grid.remove()
  })

  it('reaches into same-origin frames, also ones added later', async () => {
    dispose = installMiddleAutoscroll(window)
    const frameEl = document.createElement('iframe')
    document.body.appendChild(frameEl)
    // the observer reports the new frame after the current task
    await new Promise((resolve) => setTimeout(resolve, 0))
    const child = frameEl.contentWindow!
    child.requestAnimationFrame = () => 0
    child.cancelAnimationFrame = () => {}
    const inner = scrollBox(child.document.createElement('div'))
    const p = child.document.createElement('p')
    inner.appendChild(p)
    child.document.body.appendChild(inner)
    expect(pointer('pointerdown', p, { x: 10, y: 10 }).defaultPrevented).toBe(true)
    expect(child.document.querySelector('[data-autoscroll-marker]')).not.toBeNull()
    pointer('pointerup', p, { x: 10, y: 10 })
    child.document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    )
    expect(child.document.querySelector('[data-autoscroll-marker]')).toBeNull()
    frameEl.remove()
  })

  it('installs once per document and comes off cleanly', () => {
    dispose = installMiddleAutoscroll(window)
    const again = installMiddleAutoscroll(window)
    again()
    // the second call did nothing, so the first still works
    expect(pointer('pointerdown', text, { x: 1, y: 1 }).defaultPrevented).toBe(true)
    pointer('pointerup', text, { x: 1, y: 1 })
    dispose()
    dispose = () => {}
    expect(document.querySelector('[data-autoscroll-marker]')).toBeNull()
    expect(pointer('pointerdown', text, { x: 1, y: 1 }).defaultPrevented).toBe(false)
  })
})
