// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest'
import { LANGS } from '@genoffice/i18n'
import { hwpSelectionLabels } from '../src/renderer/i18n/hwpSelection'
import {
  attachPageSelectionGestures,
  caretMenuAnchor,
  caretSelectionActions,
  pageSelectionActions,
  pointNearCaret,
  readStudioCaretEdge,
  selectionAutoScrollSpeed,
  selectionMenuAnchor,
  visibleSelectionEdge,
} from '../src/renderer/editors/hwpPageSelectionModel'

afterEach(() => vi.useRealTimers())

describe('HWP page selection overlay', () => {
  const layout = {
    version: 1,
    adjustable: true,
    canEditRange: true,
    start: { x: 42, top: 130, bottom: 149 },
    end: { x: 110, top: 130, bottom: 149 },
  }

  it('places the menu above the range or below when it is near the top', () => {
    expect(selectionMenuAnchor(layout, 412, 800, 48, null)).toEqual({ x: 76, top: 74 })
    const start = { x: 42, top: 4, bottom: 23 }
    const end = { x: 110, top: 4, bottom: 23 }
    expect(selectionMenuAnchor({ ...layout, start, end }, 412, 800, 48, null)).toEqual({
      x: 76,
      top: 51,
    })
    expect(visibleSelectionEdge(start, 412, 22)).toBe(false)
    expect(selectionMenuAnchor(layout, 412, 120, 48, null)).toBeNull()
  })

  it('only offers copy and select all in reading mode and has labels for every language', () => {
    expect(pageSelectionActions(false)).toEqual(['copy', 'all'])
    expect(pageSelectionActions(true)).toEqual(['copy', 'cut', 'paste', 'all'])
    expect(LANGS.every((lang) => Object.values(hwpSelectionLabels(lang)).every(Boolean))).toBe(true)
  })

  it('scrolls in either direction only near the edge, with a bounded speed', () => {
    expect(selectionAutoScrollSpeed(400, 800)).toBe(0)
    expect(selectionAutoScrollSpeed(64, 800)).toBe(0)
    expect(selectionAutoScrollSpeed(32, 800)).toBe(-240)
    expect(selectionAutoScrollSpeed(768, 800)).toBe(240)
    expect(selectionAutoScrollSpeed(820, 800)).toBe(480)
    expect(selectionAutoScrollSpeed(-20, 800)).toBe(-480)
    expect(selectionAutoScrollSpeed(10, 80)).toBe(-240)
    expect(selectionAutoScrollSpeed(0, 0)).toBe(0)
  })

  it('clears on a tap, selects on a hold, and leaves a swipe available to scroll', () => {
    vi.useFakeTimers()
    const surface = document.createElement('div')
    const handlers = { begin: vi.fn(), clear: vi.fn(() => false), motion: vi.fn() }
    const detach = attachPageSelectionGestures(surface, handlers)
    const pointer = (type: string, x: number) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: 60,
      })
      Object.defineProperties(event, {
        pointerType: { value: 'touch' },
        pointerId: { value: 1 },
      })
      surface.dispatchEvent(event)
    }
    pointer('pointerdown', 20)
    pointer('pointerup', 20)
    expect(handlers.clear).toHaveBeenCalledTimes(1)

    pointer('pointerdown', 20)
    vi.advanceTimersByTime(600)
    pointer('pointerup', 20)
    expect(handlers.begin).toHaveBeenCalledExactlyOnceWith(20, 60)
    const compat = new MouseEvent('mousedown', { cancelable: true })
    expect(surface.dispatchEvent(compat)).toBe(false)
    expect(surface.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }))).toBe(false)

    pointer('pointerdown', 20)
    pointer('pointermove', 40)
    vi.advanceTimersByTime(600)
    pointer('pointerup', 40)
    expect(handlers.motion).toHaveBeenCalledTimes(1)
    expect(handlers.clear).toHaveBeenCalledTimes(1)
    expect(handlers.begin).toHaveBeenCalledTimes(1)
    detach()
  })

  describe('long press with a finger, a pen and a mouse', () => {
    const press = (
      surface: HTMLElement,
      type: string,
      init: { x?: number; id?: number; kind?: string; primary?: boolean } = {},
    ) => {
      const event = new MouseEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: init.x ?? 20,
        clientY: 60,
      })
      Object.defineProperties(event, {
        pointerType: { value: init.kind ?? 'touch' },
        pointerId: { value: init.id ?? 1 },
        isPrimary: { value: init.primary ?? true },
      })
      return surface.dispatchEvent(event)
    }
    const setup = () => {
      vi.useFakeTimers()
      const surface = document.createElement('div')
      const handlers = { begin: vi.fn(), clear: vi.fn(() => false), motion: vi.fn() }
      const detach = attachPageSelectionGestures(surface, handlers)
      return { surface, handlers, detach }
    }

    it('selects on a pen hold just like on a finger hold', () => {
      const { surface, handlers, detach } = setup()
      press(surface, 'pointerdown', { kind: 'pen' })
      vi.advanceTimersByTime(600)
      press(surface, 'pointerup', { kind: 'pen' })
      expect(handlers.begin).toHaveBeenCalledExactlyOnceWith(20, 60)
      // the click the pen's lift makes does not reach the page editor
      expect(surface.dispatchEvent(new MouseEvent('click', { cancelable: true }))).toBe(false)
      detach()
    })

    it('leaves a held mouse button to the page editor', () => {
      const { surface, handlers, detach } = setup()
      press(surface, 'pointerdown', { kind: 'mouse' })
      vi.advanceTimersByTime(600)
      press(surface, 'pointerup', { kind: 'mouse' })
      expect(handlers.begin).not.toHaveBeenCalled()
      detach()
    })

    it('selects when the system long press comes before the app timer (cancel, then menu)', () => {
      const { surface, handlers, detach } = setup()
      press(surface, 'pointerdown', { x: 30 })
      vi.advanceTimersByTime(400)
      // Android WebView: the long press of the system cancels the pointer, then asks for a menu
      press(surface, 'pointercancel', { x: 30 })
      expect(press(surface, 'contextmenu', { x: 30 })).toBe(false)
      expect(handlers.begin).toHaveBeenCalledExactlyOnceWith(30, 60)
      expect(surface.dispatchEvent(new MouseEvent('click', { cancelable: true }))).toBe(false)
      vi.advanceTimersByTime(600)
      expect(handlers.begin).toHaveBeenCalledTimes(1)
      detach()
    })

    it('selects at once when the system menu comes while the finger is still down', () => {
      const { surface, handlers, detach } = setup()
      press(surface, 'pointerdown', { x: 30, kind: 'pen' })
      vi.advanceTimersByTime(300)
      expect(press(surface, 'contextmenu', { x: 30, kind: 'pen' })).toBe(false)
      expect(handlers.begin).toHaveBeenCalledExactlyOnceWith(30, 60)
      vi.advanceTimersByTime(600)
      press(surface, 'pointerup', { x: 30, kind: 'pen' })
      expect(handlers.begin).toHaveBeenCalledTimes(1)
      detach()
    })

    it('does not select from a menu after a swipe, a scroll cancel long ago, or a mouse', () => {
      const { surface, handlers, detach } = setup()
      press(surface, 'pointerdown', { x: 20 })
      press(surface, 'pointermove', { x: 60 })
      press(surface, 'pointercancel', { x: 60 })
      expect(press(surface, 'contextmenu', { x: 60 })).toBe(false)
      press(surface, 'pointerdown', { x: 20 })
      press(surface, 'pointercancel', { x: 20 })
      vi.advanceTimersByTime(2000)
      press(surface, 'contextmenu', { x: 20 })
      press(surface, 'contextmenu', { x: 20, kind: 'mouse' })
      expect(handlers.begin).not.toHaveBeenCalled()
      detach()
    })

    it('forgets a press whose lift it never saw', () => {
      const { surface, handlers, detach } = setup()
      press(surface, 'pointerdown', { id: 1 })
      // the lift went elsewhere; the next press is a new first finger, not a second one
      press(surface, 'pointerdown', { id: 2, x: 40 })
      vi.advanceTimersByTime(600)
      press(surface, 'pointerup', { id: 2, x: 40 })
      expect(handlers.begin).toHaveBeenCalledExactlyOnceWith(40, 60)

      // a real second finger still stops the hold
      press(surface, 'pointerdown', { id: 3 })
      press(surface, 'pointerdown', { id: 4, primary: false })
      vi.advanceTimersByTime(600)
      expect(handlers.begin).toHaveBeenCalledTimes(1)
      detach()
    })
  })

  it('consumes a dismissal outside the paper and lets an on-page tap open the caret', () => {
    const surface = document.createElement('div')
    const canvas = document.createElement('canvas')
    canvas.className = 'document-page-canvas'
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 40, 200, 400))
    surface.append(canvas)
    const detach = attachPageSelectionGestures(surface, {
      begin: vi.fn(),
      clear: () => true,
      motion: vi.fn(),
    })
    const tap = (x: number) => {
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new MouseEvent(type, { clientX: x, clientY: 60 })
        Object.defineProperties(event, {
          pointerType: { value: 'touch' },
          pointerId: { value: 1 },
        })
        surface.dispatchEvent(event)
      }
      return surface.dispatchEvent(new MouseEvent('mousedown', { cancelable: true }))
    }
    expect(tap(40)).toBe(false)
    expect(tap(150)).toBe(true)
    detach()
  })

  it('offers Paste-only actions for a collapsed caret in edit mode and anchors above or below the caret', () => {
    expect(caretSelectionActions(true)).toEqual(['paste'])
    expect(caretSelectionActions(false)).toEqual([])
    const caret = { x: 80, top: 160, bottom: 180 }
    expect(caretMenuAnchor(caret, 390, 700, 48)).toEqual({ x: 80, top: 104 })
    expect(caretMenuAnchor({ x: 80, top: 10, bottom: 30 }, 390, 700, 48)).toEqual({
      x: 80,
      top: 42,
    })
    expect(caretMenuAnchor({ x: 80, top: 750, bottom: 770 }, 390, 700, 48)).toBeNull()
    expect(pointNearCaret(100, 170, caret)).toBe(true)
    expect(pointNearCaret(120, 170, caret)).toBe(false)
    expect(pointNearCaret(80, 140, caret)).toBe(false)
  })

  it('reads the visible caret edge only when editable and not composing', () => {
    const doc = document.implementation.createHTMLDocument()
    const caret = doc.createElement('div')
    caret.className = 'caret'
    caret.style.display = 'block'
    vi.spyOn(caret, 'getBoundingClientRect').mockReturnValue(new DOMRect(50, 120, 2, 18))
    doc.body.appendChild(caret)

    expect(readStudioCaretEdge(doc)).toEqual({ x: 51, top: 120, bottom: 138 })

    doc.documentElement.setAttribute('data-ieum-readonly', 'true')
    expect(readStudioCaretEdge(doc)).toBeNull()
    doc.documentElement.removeAttribute('data-ieum-readonly')

    const comp = doc.createElement('div')
    comp.className = 'caret-composition'
    comp.style.display = 'block'
    doc.body.appendChild(comp)
    expect(readStudioCaretEdge(doc)).toBeNull()
    comp.style.display = 'none'
    expect(readStudioCaretEdge(doc)).toEqual({ x: 51, top: 120, bottom: 138 })
  })

  it('fires tapCaret on a touch tap near the caret and skips rapid double-taps', () => {
    vi.useFakeTimers()
    const surface = document.createElement('div')
    const caret = { x: 80, top: 160, bottom: 180 }
    const tapCaret = vi.fn()
    const detach = attachPageSelectionGestures(surface, {
      begin: vi.fn(),
      clear: () => false,
      motion: vi.fn(),
      caretEdge: () => caret,
      tapCaret,
    })
    const tap = (x: number, y: number) => {
      for (const type of ['pointerdown', 'pointerup']) {
        const event = new MouseEvent(type, {
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
        })
        Object.defineProperties(event, {
          pointerType: { value: 'touch' },
          pointerId: { value: 1 },
          isPrimary: { value: true },
        })
        surface.dispatchEvent(event)
      }
    }
    vi.setSystemTime(1000)
    tap(200, 170)
    expect(tapCaret).not.toHaveBeenCalled()

    // Rapid second tap (< 350ms) does not trigger caret menu.
    vi.setSystemTime(1200)
    tap(84, 170)
    expect(tapCaret).not.toHaveBeenCalled()

    // Deliberate tap on the caret (>= 350ms after last tap) opens the caret menu.
    vi.setSystemTime(1600)
    tap(84, 170)
    expect(tapCaret).toHaveBeenCalledExactlyOnceWith(caret)
    detach()
  })
})
