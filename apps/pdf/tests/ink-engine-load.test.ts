import { initInkEngine, isInkEngineReady, strokeOutline } from '@genoffice/ink-engine'
import { describe, expect, it } from 'vitest'

describe('handwriting engine in the PDF editor tests', () => {
  it('is loaded by the test setup and works without fetching', async () => {
    expect(isInkEngineReady()).toBe(true)
    await initInkEngine()
    const { widths } = strokeOutline([0, 0, 1, 10, 0, 1], { width: 3, tool: 'ballpoint' })
    expect(Array.from(widths)).toEqual([3, 3])
  })
})
