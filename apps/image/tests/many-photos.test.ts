import { describe, expect, it } from 'vitest'
import { PLAIN_SAVE } from '../src/renderer/engine/protocol'
import { conversionOf, sizeAfter, type Conversion } from '../src/renderer/photos/convert'
import { PhotoList, type Photo } from '../src/renderer/photos/photo-list'
import { stitchLayout } from '../src/renderer/photos/stitch'
import type { ImagePhotosApi } from '../src/shared/photos-api'

const photo = (width: number, height: number, format: 'jpeg' | 'gif' = 'jpeg'): Photo => ({
  id: 'a',
  name: 'a',
  state: 'ready',
  version: '1',
  width,
  height,
  source: { format, animated: false, deep: false },
  thumb: null,
  marks: [],
  seen: false,
})

describe('another size and format', () => {
  const plan: Conversion = { ...PLAIN_SAVE, size: { kind: 'longest', pixels: 1000 }, format: 'own' }

  it('makes the longer side fit, and blows nothing up', () => {
    expect(sizeAfter({ width: 4000, height: 3000 }, plan.size)).toEqual({
      width: 1000,
      height: 750,
    })
    expect(sizeAfter({ width: 300, height: 800 }, plan.size)).toEqual({ width: 300, height: 800 })
    expect(sizeAfter({ width: 3, height: 800 }, { kind: 'percent', percent: 10 })).toEqual({
      width: 1,
      height: 80,
    })
  })

  it('leaves a photo alone that is already as asked for', () => {
    expect(conversionOf(photo(800, 600), plan)).toBeNull()
    expect(conversionOf(photo(2000, 600), plan)).toMatchObject({
      commands: [{ op: 'resize', width: 1000, height: 300 }],
      choice: { format: 'jpeg', quality: 92 },
    })
    // what cannot be written in its own format becomes a PNG
    expect(conversionOf(photo(800, 600, 'gif'), plan)).toMatchObject({
      commands: [],
      choice: { format: 'png' },
    })
    expect(conversionOf(photo(800, 600), { ...plan, keepMetadata: false })).not.toBeNull()
    expect(conversionOf(photo(800, 600), { ...plan, maxBytes: 5000 })).not.toBeNull()
  })
})

describe('joining', () => {
  it('gives all the width of the widest, with the gap in between only', () => {
    const photos = [
      { width: 400, height: 300 },
      { width: 800, height: 100 },
    ]
    expect(stitchLayout(photos, { down: true, gap: 20 })).toEqual({
      width: 800,
      height: 720,
      places: [
        { x: 0, y: 0, width: 800, height: 600 },
        { x: 0, y: 620, width: 800, height: 100 },
      ],
    })
    expect(stitchLayout(photos, { down: false, gap: 0 })).toMatchObject({
      width: 400 + 2400,
      height: 300,
    })
  })

  it('never grows beyond what the editor can open', () => {
    const many = Array.from({ length: 40 }, () => ({ width: 4000, height: 3000 }))
    for (const down of [true, false]) {
      for (const photos of [many, many.slice(0, 5)]) {
        const { width, height, places } = stitchLayout(photos, { down, gap: 200 })
        expect(Math.max(width, height)).toBeLessThanOrEqual(16_384)
        expect(width * height).toBeLessThanOrEqual(50_000_000)
        const { width: w, height: h } = places[0]
        expect(w / h).toBeCloseTo(4 / 3, 1)
      }
    }
  })
})

describe('the list', () => {
  it('can be put in another order, within its ends', () => {
    const files = { read: async () => null } as unknown as ImagePhotosApi
    const list = new PhotoList({ call: async () => null as never }, files)
    list.add(['a', 'b', 'c'].map((id) => ({ id, name: id })))
    const order = () =>
      list
        .getPhotos()
        .map((p) => p.id)
        .join('')
    list.move('c', 0)
    expect(order()).toBe('cab')
    list.move('c', 1)
    expect(order()).toBe('acb')
    list.move('a', -1)
    list.move('b', 3)
    list.move('x', 0)
    expect(order()).toBe('acb')
  })
})
