// Set Up Slide Show: the auto-advance rules (pure module), the dialog's result,
// and the show actually turning pages on its own under fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import type { RenderSlide } from '@genoffice/pptx-render'

vi.mock('react-konva', () => {
  const stub = () => null
  return { Stage: stub, Layer: stub, Rect: stub, Group: stub, Image: stub, Path: stub }
})
vi.mock('../src/renderer/components/AnimatedSlide', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/renderer/components/AnimatedSlide')>()),
  AnimatedSlideStage: () => null,
}))
vi.mock('../src/renderer/SlideThumb', () => ({ SlideThumb: () => null }))

import {
  AUTO_STEP_GAP_MS,
  DEFAULT_SHOW_SETUP,
  MIN_AUTO_DELAY_MS,
  SHOW_INTERVAL_MAX_SEC,
  SHOW_INTERVAL_MIN_SEC,
  armAutoAdvance,
  isAutoAdvance,
  parseIntervalSec,
  planAutoAdvance,
  slideAutoDelayMs,
  type ShowSetup,
} from '../src/renderer/show-auto-advance'
import { setupFromDialog } from '../src/renderer/components/SetUpShowDialog'
import { SlideShowView } from '../src/renderer/components/SlideShowView'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const interval = (sec: number, loop = false): ShowSetup => ({
  advance: 'interval',
  intervalSec: sec,
  loop,
})

describe('parseIntervalSec', () => {
  it('accepts whole seconds inside the range', () => {
    expect(parseIntervalSec('20')).toBe(20)
    expect(parseIntervalSec(' 1 ')).toBe(SHOW_INTERVAL_MIN_SEC)
    expect(parseIntervalSec(String(SHOW_INTERVAL_MAX_SEC))).toBe(SHOW_INTERVAL_MAX_SEC)
  })
  it('rejects empty, fractional, negative and out-of-range values', () => {
    for (const s of ['', '0', '-5', '2.5', '1e2', 'abc', String(SHOW_INTERVAL_MAX_SEC + 1)]) {
      expect(parseIntervalSec(s)).toBeNull()
    }
  })
})

describe('slideAutoDelayMs', () => {
  it('manual never advances', () => {
    expect(isAutoAdvance(DEFAULT_SHOW_SETUP)).toBe(false)
    expect(slideAutoDelayMs(DEFAULT_SHOW_SETUP, 5000)).toBeNull()
  })
  it('interval uses the same delay for every slide, clamped to the range', () => {
    expect(slideAutoDelayMs(interval(20), null)).toBe(20_000)
    expect(slideAutoDelayMs(interval(20), 3000)).toBe(20_000)
    expect(slideAutoDelayMs(interval(0), null)).toBe(SHOW_INTERVAL_MIN_SEC * 1000)
    expect(slideAutoDelayMs(interval(99_999), null)).toBe(SHOW_INTERVAL_MAX_SEC * 1000)
  })
  it('timings play the saved advTm and wait on slides without one', () => {
    const setup: ShowSetup = { ...DEFAULT_SHOW_SETUP, advance: 'timings' }
    expect(slideAutoDelayMs(setup, 4200)).toBe(4200)
    expect(slideAutoDelayMs(setup, null)).toBeNull()
    expect(slideAutoDelayMs(setup, undefined)).toBeNull()
    expect(slideAutoDelayMs(setup, 0)).toBe(MIN_AUTO_DELAY_MS)
  })
})

describe('planAutoAdvance', () => {
  const base = { delayMs: 2000, held: false, ended: false, playing: false, pending: false }
  it('turns the page after the delay once animations are done', () => {
    expect(planAutoAdvance(base)).toEqual({ kind: 'turn', delayMs: 2000 })
  })
  it('plays remaining click steps first', () => {
    expect(planAutoAdvance({ ...base, pending: true })).toEqual({
      kind: 'step',
      delayMs: AUTO_STEP_GAP_MS,
    })
  })
  it('does nothing while held, playing, ended or without a delay', () => {
    expect(planAutoAdvance({ ...base, held: true })).toBeNull()
    expect(planAutoAdvance({ ...base, playing: true, pending: true })).toBeNull()
    expect(planAutoAdvance({ ...base, ended: true })).toBeNull()
    expect(planAutoAdvance({ ...base, delayMs: null })).toBeNull()
  })
})

describe('armAutoAdvance', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('fires once after the delay', () => {
    const fire = vi.fn()
    armAutoAdvance({ kind: 'turn', delayMs: 1000 }, fire)
    vi.advanceTimersByTime(999)
    expect(fire).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(fire).toHaveBeenCalledWith('turn')
    vi.advanceTimersByTime(5000)
    expect(fire).toHaveBeenCalledTimes(1)
  })
  it('disarming cancels the pending fire', () => {
    const fire = vi.fn()
    const disarm = armAutoAdvance({ kind: 'step', delayMs: 500 }, fire)
    disarm()
    vi.advanceTimersByTime(1000)
    expect(fire).not.toHaveBeenCalled()
  })
  it('a null plan arms nothing', () => {
    const fire = vi.fn()
    armAutoAdvance(null, fire)()
    vi.advanceTimersByTime(10_000)
    expect(fire).not.toHaveBeenCalled()
  })
})

describe('setupFromDialog', () => {
  const prev: ShowSetup = interval(20)
  it('builds the setup from the dialog fields', () => {
    expect(setupFromDialog('interval', '30', true, prev)).toEqual(interval(30, true))
    expect(setupFromDialog('manual', '30', false, prev)).toEqual({
      advance: 'manual',
      intervalSec: 30,
      loop: false,
    })
  })
  it('refuses an invalid seconds field only in the interval mode', () => {
    expect(setupFromDialog('interval', '0', false, prev)).toBeNull()
    expect(setupFromDialog('interval', '', false, prev)).toBeNull()
    expect(setupFromDialog('timings', '', false, prev)).toEqual({
      advance: 'timings',
      intervalSec: 20,
      loop: false,
    })
  })
})

// ── The show itself ─────────────────────────────────────────────────────────

const resolved =
  <T>(v: T) =>
  () =>
    Promise.resolve(v)
let savedTimes: Array<number | null> = []
;(window as unknown as { slidesApi: unknown }).slidesApi = {
  getTransition: resolved('none'),
  getAnimations: resolved([]),
  getShapeKeys: resolved([]),
  getSlideLinks: resolved([]),
  getRunLinks: resolved([]),
  getMediaData: resolved(null),
  setShowFullScreen: resolved(undefined),
  getAdvanceTimes: () => Promise.resolve(savedTimes),
}

const slides = [0, 1, 2].map(
  () => ({ widthPx: 960, heightPx: 540, nodes: [], hidden: false }) as unknown as RenderSlide,
)

describe('slide show auto-advance', () => {
  const roots: Array<{ root: Root; container: HTMLElement }> = []
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    for (const { root, container } of roots.splice(0)) {
      act(() => root.unmount())
      container.remove()
    }
    vi.useRealTimers()
  })

  async function tick(ms: number) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })
  }

  async function mountShow(setup: ShowSetup, startAt = 0) {
    const onExit = vi.fn()
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(
        createElement(SlideShowView, { slides, images: new Map(), startAt, onExit, setup }),
      )
    })
    roots.push({ root, container })
    // the reveal waits on a requestAnimationFrame after the fullscreen IPC settles
    await tick(50)
    const show = container.querySelector('.slideshow') as HTMLElement
    expect(counter(show)).toBe(`${startAt + 1} / 3`)
    return { show, onExit }
  }

  const counter = (show: HTMLElement) => show.querySelector('.ss-counter')?.textContent ?? null
  const key = (k: string) =>
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
    })

  it('manual mode never turns the page on its own', async () => {
    const { show } = await mountShow(DEFAULT_SHOW_SETUP)
    await tick(60_000)
    expect(counter(show)).toBe('1 / 3')
  })

  it('every N seconds turns the page after N seconds', async () => {
    const { show } = await mountShow(interval(20))
    await tick(19_900)
    expect(counter(show)).toBe('1 / 3')
    await tick(100)
    expect(counter(show)).toBe('2 / 3')
    await tick(20_000)
    expect(counter(show)).toBe('3 / 3')
  })

  it('manual navigation restarts the countdown', async () => {
    const { show } = await mountShow(interval(2))
    await tick(1500)
    key('ArrowRight')
    expect(counter(show)).toBe('2 / 3')
    await tick(1500)
    expect(counter(show)).toBe('2 / 3')
    await tick(500)
    expect(counter(show)).toBe('3 / 3')
  })

  it('a blank screen holds the show until it is lifted', async () => {
    const { show } = await mountShow(interval(2))
    key('b')
    await tick(10_000)
    expect(counter(show)).toBe('1 / 3')
    key('b')
    expect(show.querySelector('.ss-black')).toBeNull()
    await tick(2000)
    expect(counter(show)).toBe('2 / 3')
  })

  it('stops on the end screen without exiting', async () => {
    const { show, onExit } = await mountShow(interval(1), 2)
    await tick(1000)
    expect(show.querySelector('.ss-end')).not.toBeNull()
    await tick(60_000)
    expect(onExit).not.toHaveBeenCalled()
  })

  it('loop wraps the last slide back to the first', async () => {
    const { show } = await mountShow(interval(1, true), 2)
    await tick(1000)
    expect(show.querySelector('.ss-end')).toBeNull()
    expect(counter(show)).toBe('1 / 3')
  })

  it('saved timings advance only the slides that have one', async () => {
    savedTimes = [1000, null, 1000]
    const { show } = await mountShow({ ...DEFAULT_SHOW_SETUP, advance: 'timings' })
    await tick(1000)
    expect(counter(show)).toBe('2 / 3')
    await tick(30_000)
    expect(counter(show)).toBe('2 / 3')
    key('ArrowRight')
    await tick(1000)
    expect(show.querySelector('.ss-end')).not.toBeNull()
  })
})
