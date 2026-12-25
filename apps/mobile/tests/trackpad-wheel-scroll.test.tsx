import { act, createRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  WHEEL_LINE_PX,
  attachWheelPan,
  createFractionalScroller,
  createWheelTurnAccumulator,
  dominantTurnDelta,
  normalizeWheelDelta,
} from '../src/renderer/editors/wheelScroll'
import {
  computeSheetWheelOffset,
  installSheetWheelScroll,
} from '../src/renderer/editors/sheets/grid/wheelScroll'
import { useSlideGestures } from '../src/renderer/editors/readers/pptx/slideGestures'
import { HtmlPreviewFrame } from '../src/renderer/editors/html/HtmlPreviewFrame'
import { MobileLocaleProvider } from '../src/renderer/i18n'
import { ICommandService, IUniverInstanceService, UniverInstanceType } from '@univerjs/core'
import { IRenderManagerService } from '@univerjs/engine-render'
import { SetScrollRelativeCommand } from '@univerjs/sheets-ui'
import type { UniverRuntime } from '../../sheets/src/renderer/univer-state'
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const studioMock = vi.hoisted(() => ({
  surface: null as HTMLDivElement | null,
  canvas: null as HTMLCanvasElement | null,
  rhwpWheelCalls: [] as Array<{ ctrlKey: boolean; deltaY: number }>,
}))

vi.mock('@rhwp/editor', () => ({
  createStudio: vi.fn(async (container: HTMLElement) => {
    const iframe = document.createElement('iframe')
    container.appendChild(iframe)
    const doc = iframe.contentDocument!
    const surface = doc.createElement('div')
    surface.id = 'scroll-container'
    const canvas = doc.createElement('canvas')
    surface.appendChild(canvas)
    doc.body.appendChild(surface)
    // Simulate rhwp-studio's bubble-phase wheel handler that calls preventDefault().
    surface.addEventListener(
      'wheel',
      (e) => {
        studioMock.rhwpWheelCalls.push({ ctrlKey: e.ctrlKey, deltaY: e.deltaY })
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) {
          e.preventDefault()
          surface.scrollTop += e.deltaY
        }
      },
      { passive: false },
    )
    studioMock.surface = surface
    studioMock.canvas = canvas
    return {
      element: iframe,
      chrome: { set: vi.fn(async () => {}) },
      commands: {
        execute: vi.fn(async () => {}),
        context: vi.fn(async () => ({ isDirty: false })),
      },
      plugins: { load: vi.fn(async () => {}) },
      loadFile: vi.fn(async () => {}),
      exportHwp: vi.fn(async () => new Uint8Array([1])),
      exportHwpx: vi.fn(async () => new Uint8Array([1])),
      exportHwpVerify: vi.fn(async () => ({ bytes: new Uint8Array([1]), ok: true })),
      notifySaved: vi.fn(async () => {}),
      destroy: vi.fn(() => iframe.remove()),
    }
  }),
}))

vi.mock('../src/renderer/assets/fonts', () => ({
  registerMobileKoreanFonts: vi.fn(async () => {}),
}))

import {
  HwpMobileEditor,
  type HwpMobileEditorHandle,
} from '../src/renderer/editors/HwpMobileEditor'

const cleanups: Array<() => void> = []
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.()
  studioMock.surface = null
  studioMock.canvas = null
  studioMock.rhwpWheelCalls = []
})

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
  })
}

function mount(): { host: HTMLDivElement; root: Root } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  cleanups.push(() => {
    act(() => root.unmount())
    host.remove()
  })
  return { host, root }
}

describe('wheelScroll shared helpers', () => {
  it('normalizes pixel, line, and page wheel deltaModes to CSS pixels', () => {
    expect(normalizeWheelDelta({ deltaX: 2, deltaY: 3, deltaMode: 0 })).toEqual({ dx: 2, dy: 3 })
    expect(normalizeWheelDelta({ deltaX: 1, deltaY: 3, deltaMode: 1 })).toEqual({
      dx: WHEEL_LINE_PX,
      dy: 3 * WHEEL_LINE_PX,
    })
    expect(
      normalizeWheelDelta({ deltaX: 0, deltaY: 1, deltaMode: 2 }, { width: 800, height: 900 }),
    ).toEqual({ dx: 0, dy: 900 })
  })

  it('picks dominant axis and inverts horizontal direction in RTL', () => {
    expect(dominantTurnDelta(2, 5, false)).toBe(5)
    expect(dominantTurnDelta(5, 2, false)).toBe(5)
    expect(dominantTurnDelta(5, 2, true)).toBe(-5)
  })

  it('turns exactly once through a 1.5s decaying trackpad inertia tail and turns again after pausing', () => {
    const acc = createWheelTurnAccumulator()
    const turns: number[] = []

    // Initial two-finger swipe (16 x 3 px = 48 px over 240 ms) -> turns once at t = 240 ms.
    let now = 0
    for (let i = 0; i < 16; i++) {
      const step = acc.feed(3, now)
      if (step !== 0) {
        turns.push(step)
        // Simulate page/slide transition preserving cooldown.
        acc.reset({ keepCooldown: true })
      }
      now += 16
    }
    expect(turns).toEqual([1])

    // 1.5 seconds of decaying iPad trackpad inertia (94 events at 16 ms, 6 px -> 0.5 px, >250 px total).
    const inertiaTicks = 94
    for (let i = 0; i < inertiaTicks; i++) {
      const decay = 6 - (5.5 * i) / (inertiaTicks - 1)
      const step = acc.feed(decay, now)
      if (step !== 0) turns.push(step)
      now += 16
    }
    // Still exactly ONE turn across the entire 1.5s inertia tail!
    expect(turns).toEqual([1])

    // User lifts fingers; after >= 280 ms of quiet, a new swipe turns the next page.
    now += 300
    for (let i = 0; i < 16; i++) {
      const step = acc.feed(3, now)
      if (step !== 0) turns.push(step)
      now += 16
    }
    expect(turns).toEqual([1, 1])

    // Single mouse wheel notch (100 px) turns immediately after a quiet gap.
    now += 300
    expect(acc.feed(100, now)).toBe(1)
    // Immediate direction reversal before turning drops opposite residual travel.
    now += 300
    expect(acc.feed(30, now)).toBe(0)
    expect(acc.feed(-48, now + 16)).toBe(-1)
  })

  it('preserves sub-pixel fractional remainders on integer-quantized scrollers', () => {
    let rawTop = 0
    const scroller = {
      scrollLeft: 0,
      get scrollTop() {
        return rawTop
      },
      set scrollTop(v: number) {
        // Simulate WebKit integer scrollTop truncation.
        rawTop = Math.trunc(v)
      },
    }
    const acc = createFractionalScroller()
    for (let i = 0; i < 60; i++) {
      acc.scrollBy(scroller, 0, 0.4)
    }
    expect(scroller.scrollTop).toBe(24)
  })
})

describe('HWP page wheel pan', () => {
  it('scrolls the page surface itself and keeps rhwp-studio plain wheel out, while preserving Ctrl+wheel zoom', async () => {
    const { root } = mount()
    const ref = createRef<HwpMobileEditorHandle>()
    act(() => {
      root.render(
        <HwpMobileEditor
          ref={ref}
          fileName="sample.hwpx"
          documentBytes={new Uint8Array([0x50, 0x4b, 0x03, 0x04])}
          mode="view"
          canEdit={false}
          hidden={false}
          lang="ko"
          theme="light"
          onDirty={() => {}}
        />,
      )
    })
    await flushMicrotasks()

    const surface = studioMock.surface!
    const canvas = studioMock.canvas!
    expect(surface).toBeTruthy()

    // A plain trackpad/mouse wheel scrolls #scroll-container from the app, with sub-pixel
    // deltas kept, and never reaches rhwp-studio's bubble handler (which prevents default and
    // quantizes to whole pixels).
    const plainOnCanvas = new WheelEvent('wheel', {
      deltaY: 3,
      bubbles: true,
      cancelable: true,
    })
    canvas.dispatchEvent(plainOnCanvas)
    expect(plainOnCanvas.defaultPrevented).toBe(true)
    expect(studioMock.rhwpWheelCalls).toHaveLength(0)
    expect(surface.scrollTop).toBe(3)

    const plainOnSurface = new WheelEvent('wheel', {
      deltaY: 100,
      bubbles: true,
      cancelable: true,
    })
    surface.dispatchEvent(plainOnSurface)
    expect(plainOnSurface.defaultPrevented).toBe(true)
    expect(studioMock.rhwpWheelCalls).toHaveLength(0)
    expect(surface.scrollTop).toBe(103)

    // 60 x 0.4 px Magic Keyboard trackpad burst = 24 px, not 0.
    for (let i = 0; i < 60; i++) {
      canvas.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 0.4, bubbles: true, cancelable: true }),
      )
    }
    expect(surface.scrollTop).toBe(127)

    // Ctrl+wheel (trackpad pinch-zoom / desktop zoom) still reaches rhwp-studio.
    const zoomWheel = new WheelEvent('wheel', {
      deltaY: -10,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    canvas.dispatchEvent(zoomWheel)
    expect(studioMock.rhwpWheelCalls).toEqual([{ ctrlKey: true, deltaY: -10 }])
  })
})

describe('trackpad pan for the whole app (iPad Magic Keyboard)', () => {
  interface BoxSize {
    readonly clientWidth?: number
    readonly clientHeight?: number
    readonly scrollWidth?: number
    readonly scrollHeight?: number
    readonly overflowX?: string
    readonly overflowY?: string
  }

  function mountBox(size: BoxSize): {
    readonly box: HTMLDivElement
    readonly child: HTMLParagraphElement
  } {
    const box = document.createElement('div')
    box.style.overflowX = size.overflowX ?? 'hidden'
    box.style.overflowY = size.overflowY ?? 'auto'
    const measured: ReadonlyArray<readonly [string, number]> = [
      ['clientWidth', size.clientWidth ?? 400],
      ['clientHeight', size.clientHeight ?? 600],
      ['scrollWidth', size.scrollWidth ?? 400],
      ['scrollHeight', size.scrollHeight ?? 2400],
    ]
    for (const [key, value] of measured) {
      Object.defineProperty(box, key, { configurable: true, value })
    }
    const child = document.createElement('p')
    child.textContent = 'text'
    box.appendChild(child)
    document.body.appendChild(box)
    cleanups.push(() => box.remove())
    return { box, child }
  }

  /** iPadOS reports touch points even with a Magic Keyboard; a desktop has none. */
  function touchDevice(touch: boolean): void {
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: touch ? 5 : 0 })
    cleanups.push(() => {
      delete (navigator as { maxTouchPoints?: number }).maxTouchPoints
    })
  }

  function panApp(): void {
    cleanups.push(attachWheelPan(document))
  }

  it('scrolls the nearest vertical box from a vertical wheel', () => {
    touchDevice(false)
    const { box, child } = mountBox({})
    panApp()

    const event = new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true })
    child.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(box.scrollTop).toBe(120)
    expect(box.scrollLeft).toBe(0)
  })

  it('keeps sub-pixel trackpad travel instead of dropping it', () => {
    touchDevice(false)
    const { box, child } = mountBox({})
    panApp()

    for (let i = 0; i < 60; i++) {
      child.dispatchEvent(new WheelEvent('wheel', { deltaY: 0.4, bubbles: true, cancelable: true }))
    }
    expect(box.scrollTop).toBe(24)
  })

  it('leaves a gesture a surface already handled alone', () => {
    touchDevice(false)
    const { box, child } = mountBox({})
    child.addEventListener('wheel', (event) => event.preventDefault())
    panApp()

    child.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }))
    expect(box.scrollTop).toBe(0)
  })

  it('spends a sideways pan on the vertical box on a trackpad, as iPadOS does', () => {
    touchDevice(true)
    const { box, child } = mountBox({})
    panApp()

    const event = new WheelEvent('wheel', { deltaX: 100, bubbles: true, cancelable: true })
    child.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(box.scrollTop).toBe(100)
  })

  it('leaves a sideways wheel alone on a desktop', () => {
    touchDevice(false)
    const { box, child } = mountBox({})
    panApp()

    const event = new WheelEvent('wheel', { deltaX: 100, bubbles: true, cancelable: true })
    child.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(box.scrollTop).toBe(0)
  })

  it('scrolls a sideways strip with a vertical wheel', () => {
    touchDevice(false)
    const { box, child } = mountBox({
      overflowX: 'auto',
      overflowY: 'hidden',
      scrollWidth: 1200,
      scrollHeight: 80,
      clientHeight: 80,
      clientWidth: 300,
    })
    panApp()

    const event = new WheelEvent('wheel', { deltaY: 60, bubbles: true, cancelable: true })
    child.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(true)
    expect(box.scrollLeft).toBe(60)
    expect(box.scrollTop).toBe(0)
  })

  it('leaves Ctrl+wheel to zoom', () => {
    touchDevice(false)
    const { box, child } = mountBox({})
    panApp()

    const event = new WheelEvent('wheel', {
      deltaY: -100,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    child.dispatchEvent(event)

    expect(event.defaultPrevented).toBe(false)
    expect(box.scrollTop).toBe(0)
  })
})

describe('Sheets mobile grid wheel scrolling', () => {
  it('computes normalized offsets with cross-axis lock, zoom scaling, and Shift+wheel', () => {
    expect(
      computeSheetWheelOffset({ deltaX: 1, deltaY: 3, deltaMode: 0 }, { scaleX: 1, scaleY: 1 }),
    ).toEqual({
      offsetX: 0,
      offsetY: 3,
    })
    expect(
      computeSheetWheelOffset({ deltaX: 0, deltaY: 3, deltaMode: 1 }, { scaleX: 1, scaleY: 1 }),
    ).toEqual({
      offsetX: 0,
      offsetY: 3 * WHEEL_LINE_PX,
    })
    expect(
      computeSheetWheelOffset({ deltaX: 0, deltaY: 100, deltaMode: 0 }, { scaleX: 2, scaleY: 2 }),
    ).toEqual({ offsetX: 0, offsetY: 50 })
    expect(
      computeSheetWheelOffset(
        { deltaX: 0, deltaY: 100, deltaMode: 0, shiftKey: true },
        { scaleX: 1, scaleY: 1 },
      ),
    ).toEqual({ offsetX: 100, offsetY: 0 })
  })

  it('forwards trackpad, mouse, and line-mode canvas wheels via SetScrollRelativeCommand without FOCUSING_SHEET', async () => {
    const executed: Array<{ id: string; params: unknown }> = []
    let dirtyCalls = 0
    const scene = {
      scaleX: 1,
      scaleY: 1,
      makeDirty: () => {
        dirtyCalls += 1
      },
    }
    const injector = {
      get(token: unknown) {
        if (token === IUniverInstanceService) {
          return {
            getCurrentUnitOfType: (type: unknown) =>
              type === UniverInstanceType.UNIVER_SHEET ? { getUnitId: () => 'wb-1' } : null,
          }
        }
        if (token === IRenderManagerService) {
          return { getRenderById: () => ({ scene }) }
        }
        if (token === ICommandService) {
          return {
            executeCommand: (id: string, params: unknown) => {
              executed.push({ id, params })
              return Promise.resolve(true)
            },
          }
        }
        throw new Error('unexpected token')
      },
    }
    const runtime = { univer: { __getInjector: () => injector } } as unknown as UniverRuntime
    const host = document.createElement('div')
    const canvas = document.createElement('canvas')
    const input = document.createElement('input')
    host.append(canvas, input)
    document.body.appendChild(host)
    cleanups.push(() => host.remove())

    const dispose = installSheetWheelScroll(host, runtime)
    cleanups.push(dispose)

    // 60 x 3 px trackpad burst (serialized so async commands never drop deltas)
    for (let i = 0; i < 60; i++) {
      const ev = new WheelEvent('wheel', { deltaY: 3, bubbles: true, cancelable: true })
      canvas.dispatchEvent(ev)
      expect(ev.defaultPrevented).toBe(true)
    }
    await flushMicrotasks()
    const totalTrackpadY = executed.reduce(
      (sum, c) => sum + ((c.params as { offsetY: number }).offsetY ?? 0),
      0,
    )
    expect(totalTrackpadY).toBe(180)
    expect(executed[0]!.id).toBe(SetScrollRelativeCommand.id)
    expect(dirtyCalls).toBeGreaterThanOrEqual(2)

    // Line-mode wheel
    executed.length = 0
    const lineEv = new WheelEvent('wheel', {
      deltaY: 3,
      deltaMode: 1,
      bubbles: true,
      cancelable: true,
    })
    canvas.dispatchEvent(lineEv)
    await flushMicrotasks()
    expect(executed).toEqual([
      { id: SetScrollRelativeCommand.id, params: { offsetX: 0, offsetY: 120 } },
    ])

    // Ctrl+wheel zoom is not intercepted
    executed.length = 0
    const zoomEv = new WheelEvent('wheel', {
      deltaY: -10,
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    })
    canvas.dispatchEvent(zoomEv)
    expect(zoomEv.defaultPrevented).toBe(false)
    expect(executed).toHaveLength(0)

    // Non-canvas DOM elements (inputs / popups) scroll natively
    const inputEv = new WheelEvent('wheel', { deltaY: 20, bubbles: true, cancelable: true })
    input.dispatchEvent(inputEv)
    expect(inputEv.defaultPrevented).toBe(false)
    expect(executed).toHaveLength(0)
  })
})

describe('PPT slide gestures wheel support', () => {
  it('turns slides on small trackpad deltas and mouse wheel, and respects RTL', () => {
    const { host, root } = mount()
    const turns: string[] = []
    let now = 0
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => now)
    cleanups.push(() => nowSpy.mockRestore())

    function Harness({ rtl }: { readonly rtl: boolean }) {
      const [index, setIndex] = useState(0)
      const gestures = useSlideGestures({
        zoomable: true,
        tapZones: 'edges',
        rtl,
        onNext: () => {
          turns.push('next')
          setIndex((n) => n + 1)
        },
        onPrev: () => {
          turns.push('prev')
          setIndex((n) => Math.max(0, n - 1))
        },
        slideWidth: 800,
        slideHeight: 450,
        resetKey: index,
      })
      return <div ref={gestures.stageRef} data-testid="stage" {...gestures.handlers} />
    }

    act(() => root.render(<Harness rtl={false} />))
    const stage = host.querySelector('[data-testid="stage"]') as HTMLDivElement

    // Trackpad small deltas + 1.5s decaying inertia tail must turn exactly once
    for (let i = 0; i < 110; i++) {
      now = i * 16
      const dy = i < 16 ? 3 : Math.max(0.5, 5 - (4.5 * (i - 16)) / 94)
      act(() => {
        stage.dispatchEvent(
          new WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }),
        )
      })
    }
    expect(turns).toEqual(['next'])

    // After lifting fingers (> 280 ms quiet), another trackpad swipe advances to the next slide
    const resumeAt = now + 300
    for (let i = 0; i < 16; i++) {
      now = resumeAt + i * 16
      act(() => {
        stage.dispatchEvent(new WheelEvent('wheel', { deltaY: 3, bubbles: true, cancelable: true }))
      })
    }
    expect(turns).toEqual(['next', 'next'])

    // Mouse wheel single notch after quiet gap
    now += 300
    act(() => {
      stage.dispatchEvent(
        new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }),
      )
    })
    expect(turns).toEqual(['next', 'next', 'prev'])

    // RTL horizontal wheel: positive deltaX goes prev
    act(() => root.render(<Harness rtl />))
    now += 300
    act(() => {
      stage.dispatchEvent(new WheelEvent('wheel', { deltaX: 100, bubbles: true, cancelable: true }))
    })
    expect(turns).toEqual(['next', 'next', 'prev', 'prev'])
  })
})

describe('HTML edit hit-layer wheel forwarding (iOS WKWebView path)', () => {
  it('forwards trackpad sub-pixel and mouse wheel deltas to the iframe scroller', () => {
    const { host, root } = mount()
    act(() => {
      root.render(
        <MobileLocaleProvider lang="en">
          <HtmlPreviewFrame
            srcDoc="<!doctype html><html><body><p data-ieum-sid='1'>Hi</p></body></html>"
            title="HTML"
            onElementPress={() => {}}
            selectedSid={null}
            hiddenSids={[]}
          />
        </MobileLocaleProvider>,
      )
    })

    const iframe = host.querySelector('iframe') as HTMLIFrameElement
    // Create a fresh document whose event probe returns false (WebKit scriptless-sandbox path)
    // and attach it as the loaded contentDocument.
    const fakeDoc = document.implementation.createHTMLDocument('preview')
    const p = fakeDoc.createElement('p')
    p.setAttribute('data-ieum-sid', '1')
    p.textContent = 'Hi'
    fakeDoc.body.appendChild(p)
    vi.spyOn(fakeDoc, 'dispatchEvent').mockReturnValue(false)
    let top = 0
    Object.defineProperty(fakeDoc.documentElement, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (v: number) => {
        top = Math.trunc(v)
      },
    })
    Object.defineProperty(fakeDoc, 'scrollingElement', {
      configurable: true,
      value: fakeDoc.documentElement,
    })
    Object.defineProperty(iframe, 'contentDocument', {
      configurable: true,
      get: () => fakeDoc,
    })

    act(() => {
      iframe.dispatchEvent(new Event('load'))
    })

    const hitLayer = host.querySelector('[data-testid="web-html-hit-layer"]') as HTMLDivElement
    expect(hitLayer).not.toBeNull()

    // 60 x 0.4 px sub-pixel trackpad deltas -> 24 px (not truncated to 0)
    act(() => {
      for (let i = 0; i < 60; i++) {
        const ev = new WheelEvent('wheel', { deltaY: 0.4, bubbles: true, cancelable: true })
        hitLayer.dispatchEvent(ev)
        expect(ev.defaultPrevented).toBe(true)
      }
    })
    expect(top).toBe(24)

    // 60 x 3 px trackpad deltas -> +180 px
    act(() => {
      for (let i = 0; i < 60; i++) {
        hitLayer.dispatchEvent(
          new WheelEvent('wheel', { deltaY: 3, bubbles: true, cancelable: true }),
        )
      }
    })
    expect(top).toBe(204)

    // Single mouse wheel notch -> +100 px
    act(() => {
      hitLayer.dispatchEvent(
        new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }),
      )
    })
    expect(top).toBe(304)
  })
})
