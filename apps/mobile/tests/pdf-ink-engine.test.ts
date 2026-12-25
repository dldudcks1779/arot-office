import { initInkEngine, isInkEngineReady, recognizeShape } from '@genoffice/ink-engine'
import { describe, expect, it } from 'vitest'

describe('handwriting engine in the mobile tests', () => {
  it('is loaded by the PDF track setup and works without fetching', async () => {
    expect(isInkEngineReady()).toBe(true)
    await initInkEngine()
    expect(recognizeShape([0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 200, 0])).toBeNull()
  })
})
