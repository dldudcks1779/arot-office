import type { Face } from '@genoffice/image-engine'
import { describe, expect, it, vi } from 'vitest'
import type { ImagePhotosApi, PhotoWrite } from '../src/shared/photos-api'
import {
  blockOf,
  coverEdit,
  markAt,
  marksOf,
  stickerBox,
  toggled,
  withMark,
} from '../src/renderer/faces/face-marks'
import { FacePhotos } from '../src/renderer/faces/face-photos'

const PICTURE = { width: 400, height: 300 }
const face = (x: number, y: number, size: number, score = 0.9): Face => ({
  x,
  y,
  width: size,
  height: size * 1.3,
  score,
})

describe('marks', () => {
  it('cover more than the find, stay inside the picture, and read from top to bottom', () => {
    const marks = marksOf([face(200, 200, 40), face(-5, 10, 50, 0.6)], PICTURE)
    expect(marks.map((mark) => [mark.id, mark.sure, mark.covered])).toEqual([
      [1, false, true],
      [2, true, true],
    ])
    expect(marks[0].box).toMatchObject({ x: 0, y: 0 })
    const { x, y, width, height } = marks[1].box
    expect([x < 200, y < 200, x + width > 240, y + height > 252]).toEqual([true, true, true, true])
    for (const { box } of marks) expect(Object.values(box).every(Number.isInteger)).toBe(true)
  })

  it('leaves out a find that lies outside the picture', () => {
    expect(marksOf([face(500, 10, 40)], PICTURE)).toEqual([])
  })

  it('takes the smaller of two under the pointer, and opens and covers it again', () => {
    const big = withMark([], { x: 0, y: 0, width: 200, height: 200 }, PICTURE)
    const marks = withMark(big, { x: 50, y: 50, width: 40, height: 40 }, PICTURE)
    expect(markAt(marks, { x: 60, y: 60 })?.id).toBe(2)
    expect(markAt(marks, { x: 10, y: 10 })?.id).toBe(1)
    expect(markAt(marks, { x: 300, y: 10 })).toBeUndefined()
    const open = toggled(marks, 2)
    expect(open.map((mark) => mark.covered)).toEqual([true, false])
    expect(toggled(open, 2)).toEqual(marks)
  })
})

describe('covers', () => {
  const marks = marksOf([face(40, 40, 60), face(200, 100, 12)], PICTURE)

  it('leave at most six blocks of a face, whatever its size', () => {
    for (const { box } of marks) {
      expect(Math.max(box.width, box.height) / blockOf(box)).toBeLessThanOrEqual(6)
    }
  })

  it('only touch what is covered, and blur on top of blocks', () => {
    const edit = coverEdit(toggled(marks, 2), { kind: 'blur' })
    expect(edit.commands.map((c) => c.op)).toEqual(['mosaic', 'blur'])
    expect(edit.commands[0]).toMatchObject({ region: marks[0].box })
    expect(coverEdit([], { kind: 'mosaic' }).commands).toEqual([])
  })

  it('a sticker reaches over the whole height and width of its mark', () => {
    for (const { box } of marks) {
      const sticker = stickerBox(box)
      const radius = (sticker.width * 0.75) / 2
      expect(radius).toBeGreaterThanOrEqual(Math.max(box.width, box.height) / 2)
      const middle = (b: typeof box) => [b.x + b.width / 2, b.y + b.height / 2]
      middle(sticker).forEach((v, i) => expect(Math.abs(v - middle(box)[i])).toBeLessThan(1.1))
    }
  })
})

/** Files in memory, and an engine that finds one face in each. */
function setUp(names: string[], source = { format: 'jpeg', animated: false, deep: false }) {
  const versions = new Map(names.map((name) => [name, '1']))
  const written: PhotoWrite[] = []
  const files = {
    read: async (id) =>
      versions.has(id) ? { bytes: new Uint8Array([1]), version: versions.get(id)! } : null,
    write: async (photo) => {
      written.push(photo)
      return true
    },
  } as Partial<ImagePhotosApi> as ImagePhotosApi
  const call = vi.fn(async (name: string, ..._args: unknown[]) =>
    name === 'scan'
      ? { ...PICTURE, source, faces: [face(40, 40, 60)], frame: { close() {} } }
      : new Uint8Array([2]),
  )
  const batch = new FacePhotos({ call } as never, files)
  batch.add(names.map((name) => ({ id: name, name })))
  const settled = () =>
    vi.waitFor(() => {
      const states = batch.getPhotos().map((photo) => photo.state)
      if (states.some((s) => s === 'waiting' || s === 'reading')) throw new Error('not yet')
    })
  return { batch, versions, written, call, settled }
}

describe('many photos', () => {
  it('are looked through once each, also when one is added again', async () => {
    const { batch, call, settled } = setUp(['a.jpg', 'b.jpg'])
    batch.add([{ id: 'a.jpg', name: 'a.jpg' }])
    await settled()
    expect(call).toHaveBeenCalledTimes(2)
    expect(batch.getPhotos().map((photo) => photo.marks.length)).toEqual([1, 1])
  })

  it('are written with their covers, and one that changed on disk is not', async () => {
    const { batch, versions, written, settled } = setUp(['a.jpg', 'b.jpg'])
    await settled()
    versions.set('b.jpg', '2')
    const outcome = await batch.save({ kind: 'mosaic' }, false, () => true)
    expect(outcome).toEqual({ saved: 1, failed: ['b.jpg'] })
    expect(written).toEqual([
      { id: 'a.jpg', version: '1', format: 'jpeg', bytes: new Uint8Array([2]) },
    ])
  })

  it('keep their bytes when there is nothing to cover and nothing to leave out', async () => {
    const { batch, written, settled } = setUp(['a.jpg'])
    await settled()
    batch.setMarks('a.jpg', [])
    await batch.save({ kind: 'mosaic' }, true, () => true)
    expect(written[0].bytes).toBeNull()
  })

  it('leave out a moving picture: its other frames would still show the faces', async () => {
    const { batch, written, settled } = setUp(['a.gif'], {
      format: 'gif',
      animated: true,
      deep: false,
    })
    await settled()
    expect(batch.getPhotos()[0].state).toBe('moving')
    expect(await batch.save({ kind: 'mosaic' }, false, () => true)).toEqual({
      saved: 0,
      failed: [],
    })
    expect(written).toEqual([])
  })

  it('stop when asked to', async () => {
    const { batch, settled } = setUp(['a.jpg', 'b.jpg', 'c.jpg'])
    await settled()
    const outcome = await batch.save({ kind: 'mosaic' }, false, (done) => done < 1)
    expect(outcome.saved).toBe(1)
  })
})
