import { describe, expect, it } from 'vitest'
import {
  canFastScroll,
  computePageLayout,
  fastScrollFraction,
  fastScrollPage,
} from '../src/renderer/editors/pdf/view/layout'

function layoutOf(...heights: number[]) {
  return computePageLayout(
    heights.map((height) => ({ width: 300, height })),
    1,
    320,
  )
}

describe('PDF fast scrollbar', () => {
  it('appears from three screens of multiple pages', () => {
    expect(canFastScroll(layoutOf(), 400)).toBe(false)
    expect(canFastScroll(layoutOf(2000), 400)).toBe(false)
    expect(canFastScroll(layoutOf(580, 595), 400)).toBe(false)
    expect(canFastScroll(layoutOf(580, 596), 400)).toBe(true)
    expect(canFastScroll(layoutOf(580, 596), 0)).toBe(false)
  })

  it('maps the thumb to unequal page heights and clamps both ends', () => {
    const layout = layoutOf(100, 880, 140, 80)
    const height = 260
    const range = layout.contentHeight - height
    expect(fastScrollFraction(-50, 400)).toBe(0)
    expect(fastScrollFraction(200, 400)).toBe(0.5)
    expect(fastScrollFraction(450, 400)).toBe(1)
    expect(fastScrollFraction(5, 0)).toBe(0)
    expect(fastScrollPage(layout, 0, height, range)).toBe(0)
    expect(fastScrollPage(layout, range * 0.5, height, range)).toBe(1)
    expect(fastScrollPage(layout, range, height, range)).toBe(3)
  })
})
