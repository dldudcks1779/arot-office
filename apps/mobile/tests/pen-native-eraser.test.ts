// The Android app reports a held pen side button as a window event (spec S4 "S Pen button"):
// the webview there gets no button bits, so the router must take the native state as the
// eraser signal for pen pointers, next to the Pointer Events values it already reads.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  createPenInputRouter,
  nativePenEraserActive,
  NATIVE_PEN_ERASER_EVENT,
  subscribeNativePenEraser,
} from '../src/renderer/editors/shared/penInput'

const sendNative = (active: unknown) =>
  window.dispatchEvent(new CustomEvent(NATIVE_PEN_ERASER_EVENT, { detail: { active } }))

afterEach(() => {
  sendNative(false)
})

describe('native pen eraser state', () => {
  it('follows the window event the Android app sends', () => {
    // the event name the Kotlin side dispatches (PenButtonEraser.kt)
    expect(NATIVE_PEN_ERASER_EVENT).toBe('ieum:pen-eraser')
    expect(nativePenEraserActive()).toBe(false)
    sendNative(true)
    expect(nativePenEraserActive()).toBe(true)
    sendNative(false)
    expect(nativePenEraserActive()).toBe(false)
    // anything but true is off
    sendNative('yes')
    expect(nativePenEraserActive()).toBe(false)
  })

  it('tells subscribers only when the state flips', () => {
    const seen = vi.fn()
    const stop = subscribeNativePenEraser(seen)
    sendNative(true)
    sendNative(true)
    sendNative(false)
    stop()
    sendNative(true)
    expect(seen.mock.calls).toEqual([[true], [false]])
  })

  it('makes a plain pen down erase while the native button is held', () => {
    const router = createPenInputRouter()
    sendNative(true)
    // what the webview sends once the app took the button bits off: a plain pen
    expect(router.down(1, 'pen', { button: 0, buttons: 1 })).toEqual({
      route: 'draw',
      abortLive: false,
      eraser: true,
    })
    expect(router.eraser()).toBe(true)
    expect(router.move(1, { button: -1, buttons: 1 })).toEqual({ eraser: true, changed: false })
    // button let go while writing: back to the tool on the next move
    sendNative(false)
    expect(router.move(1, { button: -1, buttons: 1 })).toEqual({ eraser: false, changed: true })
    router.up(1)
  })

  it('turns a stroke into erasing when the button is pressed mid-stroke', () => {
    const router = createPenInputRouter()
    expect(router.down(2, 'pen', { button: 0, buttons: 1 }).eraser).toBeUndefined()
    sendNative(true)
    expect(router.move(2, { button: -1, buttons: 1 })).toEqual({ eraser: true, changed: true })
    router.up(2)
  })

  it('never makes a finger or a mouse erase', () => {
    const router = createPenInputRouter()
    sendNative(true)
    expect(router.down(3, 'touch').eraser).toBeUndefined()
    router.up(3)
    expect(router.down(4, 'mouse', { button: 0, buttons: 1 }).eraser).toBeUndefined()
    expect(router.move(4, { button: -1, buttons: 1 })).toEqual({ eraser: false, changed: false })
    router.up(4)
  })

  it('keeps the web signal when the native state is off (other devices, iOS)', () => {
    const router = createPenInputRouter()
    expect(router.down(5, 'pen', { button: 0, buttons: 3 }).eraser).toBe(true)
    router.up(5)
  })

  it('takes an injected reader in place of the window state', () => {
    let held = true
    const router = createPenInputRouter({ nativeEraser: () => held })
    expect(router.down(6, 'pen', { button: 0, buttons: 1 }).eraser).toBe(true)
    held = false
    expect(router.move(6, { buttons: 1 })).toEqual({ eraser: false, changed: true })
    router.up(6)
  })
})
