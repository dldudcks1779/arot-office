import { describe, expect, it } from 'vitest'
import { printPageOf } from '../src/shared/print-page'

describe('the printed page', () => {
  it('lies the way the picture does, and holds all of it', () => {
    for (const [width, height] of [
      [4000, 3000],
      [3000, 4000],
      [9000, 300],
      [1000, 1000],
    ]) {
      const page = printPageOf({ width, height })
      expect(page.width > page.height).toBe(width > height)
      const { picture } = page
      expect(picture.width / picture.height).toBeCloseTo(width / height, 5)
      expect(picture.x).toBeGreaterThan(28)
      expect(picture.y).toBeGreaterThan(28)
      expect(picture.x * 2 + picture.width).toBeCloseTo(page.width, 5)
      expect(picture.y * 2 + picture.height).toBeCloseTo(page.height, 5)
    }
  })

  it('does not blow a small picture up', () => {
    expect(printPageOf({ width: 96, height: 48 }).picture).toMatchObject({ width: 72, height: 36 })
  })
})
