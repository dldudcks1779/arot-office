import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
// @ts-expect-error plain JavaScript of the build tools, without types
import { RECIPES, render } from '../../../tools/video-sounds/synth.mjs'
// @ts-expect-error plain JavaScript of the server process, without types
import { soundList } from '../host/sounds.mjs'

interface Effect {
  slug: string
  source?: { kind: string; recipe?: string; page?: string; download?: string; sha256?: string }
}

const effects: Effect[] = soundList().effects
const made = effects.filter((e) => e.source?.kind === 'made')

describe('the sound effects the app makes itself', () => {
  it('makes the same bytes every time', () => {
    for (const recipe of Object.keys(RECIPES))
      expect(render(recipe).equals(render(recipe))).toBe(true)
  })

  it('makes each listed sound from its recipe, byte for byte', () => {
    expect(made.length).toBeGreaterThan(0)
    for (const { slug, source } of made) {
      const bytes = render(source?.recipe)
      expect(createHash('sha256').update(bytes).digest('hex'), slug).toBe(source?.sha256)
    }
  })

  it('says where every other effect was recorded', () => {
    for (const { slug, source } of effects) {
      expect(['cc0', 'made'], slug).toContain(source?.kind)
      if (source?.kind !== 'cc0') continue
      expect(source.page, slug).toMatch(/^https:\/\//)
      expect(source.download, slug).toMatch(/^https:\/\//)
    }
  })
})
