import { describe, expect, it } from 'vitest'
import {
  DEFAULT_DECK_CANVAS,
  deckScale,
  nextDeckCanvas,
  type DeckCanvas,
} from '../src/renderer/preview/deck-canvas'
import type { SlideReport } from '../src/renderer/preview/inspector-protocol'

const report = (canvas: SlideReport['canvas']): SlideReport => ({
  count: 3,
  current: 0,
  width: 1920,
  height: 1080,
  sids: [1, 2, 3],
  canvas,
})

describe('nextDeckCanvas', () => {
  it('defaults a viewport deck to 16:9', () => {
    expect(DEFAULT_DECK_CANVAS).toEqual({ width: 1920, height: 1080 })
    expect(nextDeckCanvas(null, report('viewport'))).toEqual({ width: 1920, height: 1080 })
  })

  it('keeps the previous canvas for a viewport deck, the same object', () => {
    const prev: DeckCanvas = { width: 1280, height: 720 }
    expect(nextDeckCanvas(prev, report('viewport'))).toBe(prev)
  })

  it('clears the canvas when there is no report or the page scrolls', () => {
    const prev: DeckCanvas = { width: 1280, height: 720 }
    expect(nextDeckCanvas(prev, null)).toBeNull()
    expect(nextDeckCanvas(prev, report(null))).toBeNull()
  })

  it('takes a px size, returning prev itself only when it is the same size', () => {
    const prev: DeckCanvas = { width: 1280, height: 720 }
    const same = nextDeckCanvas(prev, report({ width: 1280, height: 720 }))
    expect(same).toBe(prev)

    const bigger = nextDeckCanvas(prev, report({ width: 1920, height: 1080 }))
    expect(bigger).toEqual({ width: 1920, height: 1080 })
    expect(bigger).not.toBe(prev)

    expect(nextDeckCanvas(null, report({ width: 1600, height: 900 }))).toEqual({
      width: 1600,
      height: 900,
    })
  })
})

describe('deckScale', () => {
  const stage = { width: 832, height: 632 }

  it('fits the canvas into the stage with a 16px margin each side', () => {
    // stage content box after 16px padding on both sides: 800 x 600
    expect(deckScale(stage, DEFAULT_DECK_CANVAS, 100)).toBeCloseTo(800 / 1920, 10)
    expect(deckScale(stage, DEFAULT_DECK_CANVAS, 200)).toBeCloseTo((800 / 1920) * 2, 10)
  })

  it('is limited by the tighter axis', () => {
    expect(deckScale({ width: 2000, height: 572 }, DEFAULT_DECK_CANVAS, 100)).toBeCloseTo(0.5, 10)
    expect(deckScale({ width: 800, height: 1080 }, { width: 400, height: 400 }, 100)).toBeCloseTo(
      768 / 400,
      10,
    )
  })

  it('scales with the zoom percent', () => {
    const fit = deckScale(stage, DEFAULT_DECK_CANVAS, 100)
    expect(deckScale(stage, DEFAULT_DECK_CANVAS, 50)).toBeCloseTo(fit / 2, 10)
    expect(deckScale(stage, DEFAULT_DECK_CANVAS, 400)).toBeCloseTo(fit * 4, 10)
  })

  it('never returns 0, NaN or Infinity for a collapsed or hostile stage', () => {
    for (const bad of [
      { width: 0, height: 0 },
      { width: 10, height: 10 },
      { width: -100, height: -100 },
      { width: NaN, height: NaN },
      { width: Infinity, height: Infinity },
    ]) {
      for (const zoom of [100, 0, -50, NaN, Infinity]) {
        const scale = deckScale(bad, DEFAULT_DECK_CANVAS, zoom)
        expect(Number.isFinite(scale)).toBe(true)
        expect(scale).toBeGreaterThan(0)
      }
    }
  })
})
