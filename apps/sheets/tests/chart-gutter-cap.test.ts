import { describe, expect, it } from 'vitest'
import { chartTextUnit, valueAxisLayout } from '../src/renderer/chart-text-scale'
describe('chart text sizing when the value gutter reaches its cap', () => {
  it.each([25, 40, 100])('keeps point size with %s-character labels', (characters) => {
    const box = { width: 400, height: 320, zoom: 1 }
    const layout = valueAxisLayout(box, 320, characters * 0.54, 9)
    expect(layout.extra).toBe(300)
    expect(layout.unit).toBeCloseTo(chartTextUnit(box, 600 + layout.extra, 320), 3)
  })
  it('keeps the same point size under zoom', () => {
    const first = valueAxisLayout({ width: 400, height: 320, zoom: 1 }, 320, 30, 9)
    const zoomed = valueAxisLayout({ width: 800, height: 640, zoom: 2 }, 320, 30, 9)
    expect(zoomed).toEqual(first)
  })
})
