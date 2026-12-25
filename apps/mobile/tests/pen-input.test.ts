// Shared pen input rules (spec S4, S16 6): the pen button / eraser end signal, per-tool finger
// drawing, and the two/three-finger tap recognizer with its device switch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  attachFingerTapGestures,
  createFingerTapRecognizer,
  createPenInputRouter,
  DEFAULT_FINGER_TAP_OPTIONS,
  FINGER_TAP_PREFS_KEY,
  fingerDrawsWith,
  isPenEraserSignal,
  loadFingerTapEnabled,
  PEN_PREFS_KEY,
  saveFingerTapEnabled,
  type TapPointerSample,
} from '../src/renderer/editors/shared/penInput'

beforeEach(() => {
  window.localStorage.removeItem(FINGER_TAP_PREFS_KEY)
  window.localStorage.removeItem(PEN_PREFS_KEY)
})

describe('pen button and eraser end', () => {
  it('reads the side button and the eraser end from Pointer Events values', () => {
    // side button held while writing: buttons has bit 2
    expect(isPenEraserSignal({ pointerType: 'pen', button: 0, buttons: 3 })).toBe(true)
    expect(isPenEraserSignal({ pointerType: 'pen', button: 2, buttons: 2 })).toBe(true)
    // eraser end: button 5, buttons bit 32
    expect(isPenEraserSignal({ pointerType: 'pen', button: 5, buttons: 32 })).toBe(true)
    // a webview that reports only `button`
    expect(isPenEraserSignal({ pointerType: 'pen', button: 2, buttons: 0 })).toBe(true)
    expect(isPenEraserSignal({ pointerType: 'pen', button: 5 })).toBe(true)
    // plain pen contact, and the side button just released (move: button 2, buttons 1)
    expect(isPenEraserSignal({ pointerType: 'pen', button: 0, buttons: 1 })).toBe(false)
    expect(isPenEraserSignal({ pointerType: 'pen', button: 2, buttons: 1 })).toBe(false)
    expect(isPenEraserSignal({ pointerType: 'pen' })).toBe(false)
    // a mouse right button or a finger is never the eraser
    expect(isPenEraserSignal({ pointerType: 'mouse', button: 2, buttons: 2 })).toBe(false)
    expect(isPenEraserSignal({ pointerType: 'touch', button: 0, buttons: 32 })).toBe(false)
  })

  it('carries the eraser signal on the decision while the button is held', () => {
    const router = createPenInputRouter()
    const down = router.down(1, 'pen', { button: 0, buttons: 3 })
    expect(down).toEqual({ route: 'draw', abortLive: false, eraser: true })
    expect(router.eraser()).toBe(true)
    // still held: no change
    expect(router.move(1, { button: -1, buttons: 3 })).toEqual({ eraser: true, changed: false })
    // released mid-stroke: back to the tool
    expect(router.move(1, { button: 2, buttons: 1 })).toEqual({ eraser: false, changed: true })
    expect(router.eraser()).toBe(false)
    // pressed again mid-stroke
    expect(router.move(1, { button: 2, buttons: 3 })).toEqual({ eraser: true, changed: true })
    router.up(1)
    // lifting ends it
    expect(router.eraser()).toBe(false)
    const plain = router.down(2, 'pen', { button: 0, buttons: 1 })
    expect(plain.route).toBe('draw')
    expect(plain.eraser).toBeUndefined()
    router.up(2)
  })

  it('treats the eraser end as the eraser for the whole contact', () => {
    const router = createPenInputRouter()
    expect(router.down(7, 'pen', { button: 5, buttons: 32 }).eraser).toBe(true)
    expect(router.move(7, { button: -1, buttons: 32 })).toEqual({ eraser: true, changed: false })
    router.up(7)
    expect(router.eraser()).toBe(false)
  })

  it('ignores moves of pointers that are not drawing', () => {
    const router = createPenInputRouter({ initial: { penSeen: true, fingerDraws: false } })
    expect(router.down(1, 'touch').route).toBe('pass')
    expect(router.move(1, { buttons: 2 })).toEqual({ eraser: false, changed: false })
    expect(router.move(99, { buttons: 2 })).toEqual({ eraser: false, changed: false })
  })

  it('keeps the old two-argument down() answers unchanged', () => {
    const router = createPenInputRouter()
    expect(router.down(1, 'touch')).toEqual({ route: 'draw', abortLive: false })
    expect(router.down(2, 'pen')).toEqual({ route: 'draw', abortLive: true })
  })
})

describe('per-tool finger drawing', () => {
  it('lets a finger draw for a tool that always takes fingers, even after a pen', () => {
    const router = createPenInputRouter({ initial: { penSeen: true, fingerDraws: false } })
    expect(router.down(1, 'touch').route).toBe('pass')
    router.up(1)
    expect(router.down(2, 'touch', { fingerAlwaysDraws: true }).route).toBe('draw')
    // a second finger is still a zoom
    expect(router.down(3, 'touch', { fingerAlwaysDraws: true })).toEqual({
      route: 'pass',
      abortLive: true,
    })
    router.up(2)
    router.up(3)
    // the prefs are untouched
    expect(router.prefs()).toEqual({ penSeen: true, fingerDraws: false })
    expect(fingerDrawsWith(router.prefs())).toBe(false)
    expect(fingerDrawsWith(router.prefs(), true)).toBe(true)
  })

  it('still blocks a palm while the pen is down', () => {
    const router = createPenInputRouter({ initial: { penSeen: true, fingerDraws: false } })
    expect(router.down(1, 'pen').route).toBe('draw')
    expect(router.down(2, 'touch', { fingerAlwaysDraws: true })).toEqual({
      route: 'block',
      abortLive: false,
    })
  })
})

// ── finger taps ─────────────────────────────────────────────────────────────

const touch = (pointerId: number, x: number, y: number, timeMs: number): TapPointerSample => ({
  pointerId,
  pointerType: 'touch',
  x,
  y,
  timeMs,
})
const pen = (pointerId: number, timeMs: number): TapPointerSample => ({
  pointerId,
  pointerType: 'pen',
  x: 50,
  y: 50,
  timeMs,
})

describe('finger tap recognizer', () => {
  it('reads a two-finger tap as undo and a three-finger tap as redo', () => {
    const r = createFingerTapRecognizer()
    r.down(touch(1, 100, 100, 0))
    r.down(touch(2, 200, 100, 10))
    expect(r.up(touch(1, 101, 100, 120))).toBeNull()
    expect(r.up(touch(2, 200, 101, 130))).toBe('undo')

    r.down(touch(3, 100, 100, 1000))
    r.down(touch(4, 150, 100, 1005))
    r.down(touch(5, 200, 100, 1010))
    r.up(touch(3, 100, 100, 1100))
    r.up(touch(4, 150, 100, 1100))
    expect(r.up(touch(5, 200, 100, 1110))).toBe('redo')
  })

  it('ignores one finger and four fingers', () => {
    const r = createFingerTapRecognizer()
    r.down(touch(1, 100, 100, 0))
    expect(r.up(touch(1, 100, 100, 50))).toBeNull()
    for (let id = 10; id < 14; id += 1) r.down(touch(id, id * 10, 100, 100))
    let last: unknown = null
    for (let id = 10; id < 14; id += 1) last = r.up(touch(id, id * 10, 100, 200))
    expect(last).toBeNull()
  })

  it('takes the time and distance limits as inclusive edges', () => {
    const { maxDurationMs, maxMovePx } = DEFAULT_FINGER_TAP_OPTIONS
    expect(maxDurationMs).toBe(250)
    expect(maxMovePx).toBe(10)

    const r = createFingerTapRecognizer()
    // exactly at the edges: a tap
    r.down(touch(1, 100, 100, 0))
    r.down(touch(2, 200, 100, 0))
    r.move(touch(1, 110, 100, 100))
    r.up(touch(1, 110, 100, 200))
    expect(r.up(touch(2, 200, 100, maxDurationMs))).toBe('undo')

    // one step over the time
    r.down(touch(1, 100, 100, 1000))
    r.down(touch(2, 200, 100, 1000))
    r.up(touch(1, 100, 100, 1100))
    expect(r.up(touch(2, 200, 100, 1000 + maxDurationMs + 1))).toBeNull()

    // one finger slid past the distance (a pinch or a swipe), even if it came back
    r.down(touch(1, 100, 100, 2000))
    r.down(touch(2, 200, 100, 2000))
    r.move(touch(2, 211, 100, 2050))
    r.move(touch(2, 200, 100, 2080))
    r.up(touch(1, 100, 100, 2100))
    expect(r.up(touch(2, 200, 100, 2100))).toBeNull()

    // the distance also counts at the lift
    r.down(touch(1, 100, 100, 3000))
    r.down(touch(2, 200, 100, 3000))
    r.up(touch(1, 100, 100, 3100))
    expect(r.up(touch(2, 200, 112, 3100))).toBeNull()
  })

  it('takes adjusted limits', () => {
    const r = createFingerTapRecognizer({ maxDurationMs: 400, maxMovePx: 20 })
    r.down(touch(1, 100, 100, 0))
    r.down(touch(2, 200, 100, 0))
    r.move(touch(1, 115, 100, 100))
    r.up(touch(1, 115, 100, 350))
    expect(r.up(touch(2, 200, 100, 380))).toBe('undo')
  })

  it('is not a tap while a pen touches, and not right after the pen lifts (palm)', () => {
    const r = createFingerTapRecognizer({ palmGuardMs: 300 })
    r.down(pen(9, 0))
    r.down(touch(1, 100, 100, 10))
    r.down(touch(2, 200, 100, 10))
    r.up(touch(1, 100, 100, 50))
    expect(r.up(touch(2, 200, 100, 60))).toBeNull()
    r.up(pen(9, 100))

    // a palm lands just after the pen lifted
    r.down(touch(3, 100, 100, 200))
    r.down(touch(4, 200, 100, 210))
    r.up(touch(3, 100, 100, 260))
    expect(r.up(touch(4, 200, 100, 270))).toBeNull()

    // well after: a real tap
    r.down(touch(5, 100, 100, 1000))
    r.down(touch(6, 200, 100, 1000))
    r.up(touch(5, 100, 100, 1050))
    expect(r.up(touch(6, 200, 100, 1060))).toBe('undo')

    // a pen landing in the middle of the taps spoils them
    r.down(touch(7, 100, 100, 2000))
    r.down(touch(8, 200, 100, 2000))
    r.down(pen(10, 2010))
    r.up(touch(7, 100, 100, 2050))
    expect(r.up(touch(8, 200, 100, 2060))).toBeNull()
  })

  it('drops the session when the browser cancels a finger or the host cancels', () => {
    const r = createFingerTapRecognizer()
    r.down(touch(1, 100, 100, 0))
    r.down(touch(2, 200, 100, 0))
    r.cancel(1)
    expect(r.up(touch(2, 200, 100, 50))).toBeNull()

    r.down(touch(3, 100, 100, 1000))
    r.down(touch(4, 200, 100, 1000))
    r.cancel()
    r.up(touch(3, 100, 100, 1050))
    expect(r.up(touch(4, 200, 100, 1050))).toBeNull()
    // the next session is fresh
    r.down(touch(5, 100, 100, 2000))
    r.down(touch(6, 200, 100, 2000))
    r.up(touch(5, 100, 100, 2050))
    expect(r.up(touch(6, 200, 100, 2050))).toBe('undo')
  })

  it('ignores the mouse', () => {
    const r = createFingerTapRecognizer()
    r.down({ ...touch(1, 0, 0, 0), pointerType: 'mouse' })
    r.down({ ...touch(2, 0, 0, 0), pointerType: 'mouse' })
    expect(r.up({ ...touch(1, 0, 0, 10), pointerType: 'mouse' })).toBeNull()
    expect(r.up({ ...touch(2, 0, 0, 10), pointerType: 'mouse' })).toBeNull()
  })
})

describe('finger tap switch', () => {
  it('is on by default and remembered on the device', () => {
    expect(FINGER_TAP_PREFS_KEY).not.toBe(PEN_PREFS_KEY)
    expect(loadFingerTapEnabled(window.localStorage)).toBe(true)
    saveFingerTapEnabled(false, window.localStorage)
    expect(loadFingerTapEnabled(window.localStorage)).toBe(false)
    saveFingerTapEnabled(true, window.localStorage)
    expect(loadFingerTapEnabled(window.localStorage)).toBe(true)
    window.localStorage.setItem(FINGER_TAP_PREFS_KEY, '{broken')
    expect(loadFingerTapEnabled(window.localStorage)).toBe(true)
    expect(loadFingerTapEnabled(null)).toBe(true)
  })
})

describe('attachFingerTapGestures', () => {
  let host: HTMLDivElement
  let child: HTMLDivElement
  let clock = 0

  beforeEach(() => {
    host = document.createElement('div')
    child = document.createElement('div')
    host.appendChild(child)
    document.body.appendChild(host)
    clock = 0
  })
  afterEach(() => host.remove())

  const fire = (
    target: Element,
    type: string,
    pointerId: number,
    x: number,
    y: number,
    at: number,
    pointerType = 'touch',
  ) => {
    clock = at
    const ev = new PointerEvent(type, {
      bubbles: true,
      cancelable: true,
      pointerId,
      pointerType,
      clientX: x,
      clientY: y,
    })
    target.dispatchEvent(ev)
  }

  it('calls undo and redo from events on children, even when they stop propagation', () => {
    const onUndo = vi.fn()
    const onRedo = vi.fn()
    child.addEventListener('pointerdown', (e) => e.stopPropagation())
    child.addEventListener('pointerup', (e) => e.stopPropagation())
    const detach = attachFingerTapGestures(host, {
      onUndo,
      onRedo,
      now: () => clock,
      enabled: () => true,
    })
    fire(child, 'pointerdown', 1, 100, 100, 0)
    fire(child, 'pointerdown', 2, 200, 100, 5)
    fire(child, 'pointerup', 1, 100, 100, 80)
    fire(child, 'pointerup', 2, 200, 100, 90)
    expect(onUndo).toHaveBeenCalledTimes(1)

    fire(child, 'pointerdown', 3, 100, 100, 1000)
    fire(child, 'pointerdown', 4, 150, 100, 1000)
    fire(child, 'pointerdown', 5, 200, 100, 1000)
    fire(child, 'pointerup', 3, 100, 100, 1100)
    fire(child, 'pointerup', 4, 150, 100, 1100)
    fire(child, 'pointerup', 5, 200, 100, 1100)
    expect(onRedo).toHaveBeenCalledTimes(1)

    detach()
    fire(child, 'pointerdown', 6, 100, 100, 2000)
    fire(child, 'pointerdown', 7, 200, 100, 2000)
    fire(child, 'pointerup', 6, 100, 100, 2050)
    fire(child, 'pointerup', 7, 200, 100, 2050)
    expect(onUndo).toHaveBeenCalledTimes(1)
  })

  it('does nothing while switched off, read from the device by default', () => {
    const onUndo = vi.fn()
    const detach = attachFingerTapGestures(host, { onUndo, onRedo: vi.fn(), now: () => clock })
    saveFingerTapEnabled(false, window.localStorage)
    fire(host, 'pointerdown', 1, 100, 100, 0)
    fire(host, 'pointerdown', 2, 200, 100, 0)
    fire(host, 'pointerup', 1, 100, 100, 50)
    fire(host, 'pointerup', 2, 200, 100, 50)
    expect(onUndo).not.toHaveBeenCalled()
    saveFingerTapEnabled(true, window.localStorage)
    fire(host, 'pointerdown', 1, 100, 100, 1000)
    fire(host, 'pointerdown', 2, 200, 100, 1000)
    fire(host, 'pointerup', 1, 100, 100, 1050)
    fire(host, 'pointerup', 2, 200, 100, 1050)
    expect(onUndo).toHaveBeenCalledTimes(1)
    detach()
  })

  it('asks the shared router whether a pen is down elsewhere, and drops cancelled touches', () => {
    const onUndo = vi.fn()
    let penElsewhere = true
    const detach = attachFingerTapGestures(host, {
      onUndo,
      onRedo: vi.fn(),
      now: () => clock,
      enabled: () => true,
      isPenDown: () => penElsewhere,
    })
    fire(host, 'pointerdown', 1, 100, 100, 0)
    fire(host, 'pointerdown', 2, 200, 100, 0)
    fire(host, 'pointerup', 1, 100, 100, 50)
    fire(host, 'pointerup', 2, 200, 100, 50)
    expect(onUndo).not.toHaveBeenCalled()

    penElsewhere = false
    fire(host, 'pointerdown', 1, 100, 100, 1000)
    fire(host, 'pointerdown', 2, 200, 100, 1000)
    fire(host, 'pointercancel', 1, 100, 100, 1020)
    fire(host, 'pointerup', 2, 200, 100, 1050)
    expect(onUndo).not.toHaveBeenCalled()
    detach()
  })
})
