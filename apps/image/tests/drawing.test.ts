import type { ImageLayer } from '@genoffice/image-engine'
import { describe, expect, it } from 'vitest'
import {
  boundsOf,
  movedBy,
  nextNumber,
  noteAt,
  noteOfLayer,
  noteToMeta,
  type LineNote,
  type Note,
} from '../src/renderer/draw/annotation'
import { boxBetween, dragCrop, fitRatio, wholePixels } from '../src/renderer/draw/crop'
import { lookCommands, PLAIN_LOOK } from '../src/renderer/draw/look'
import { firstStyle, styleOf, withStyle } from '../src/renderer/draw/note-style'
import { smooth, strokeCommand } from '../src/renderer/draw/stroke'
import { fitViewport, settle, toPicture, zoomAt } from '../src/renderer/draw/viewport'

const picture = { width: 400, height: 200 }

describe('crop frame', () => {
  const start = { x: 100, y: 50, width: 200, height: 100 }

  it('moves the dragged side only and stays in the picture', () => {
    expect(dragCrop(start, 'se', { x: 20, y: 10 }, picture, null)).toEqual({
      ...start,
      width: 220,
      height: 110,
    })
    expect(dragCrop(start, 'w', { x: -500, y: 33 }, picture, null)).toEqual({
      ...start,
      x: 0,
      width: 300,
    })
    expect(dragCrop(start, 'n', { x: 0, y: 500 }, picture, null).height).toBe(1)
    expect(dragCrop(start, 'move', { x: 999, y: -999 }, picture, null)).toEqual({
      ...start,
      x: 200,
      y: 0,
    })
  })

  it.each(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as const)(
    'keeps the ratio from the %s handle, also at the edge',
    (handle) => {
      for (const by of [-900, -30, 30, 900]) {
        const frame = dragCrop(start, handle, { x: by, y: by }, picture, 2)
        expect(frame.width / frame.height).toBeCloseTo(2)
        expect(frame.x).toBeGreaterThanOrEqual(0)
        expect(frame.y).toBeGreaterThanOrEqual(0)
        expect(frame.x + frame.width).toBeLessThanOrEqual(picture.width + 1e-6)
        expect(frame.y + frame.height).toBeLessThanOrEqual(picture.height + 1e-6)
      }
    },
  )

  it('gives the engine whole pixels it accepts', () => {
    expect(wholePixels({ x: 399.8, y: -0.4, width: 0.1, height: 500 }, picture)).toEqual({
      x: 399,
      y: 0,
      width: 1,
      height: 200,
    })
    expect(fitRatio({ x: 0, y: 0, ...picture }, 1)).toEqual({
      x: 100,
      y: 0,
      width: 200,
      height: 200,
    })
    expect(boxBetween({ x: 500, y: -9 }, { x: 300, y: 50 }, picture)).toEqual({
      x: 300,
      y: 0,
      width: 100,
      height: 50,
    })
    expect(boxBetween({ x: 500, y: 0 }, { x: 600, y: 50 }, picture)).toBeNull()
  })
})

describe('viewport', () => {
  const stage = { width: 800, height: 600 }

  it('shows the whole picture, and a small one at its own size', () => {
    expect(fitViewport({ width: 32, height: 32 }, stage)).toEqual({ scale: 1, x: 384, y: 284 })
    const large = fitViewport({ width: 8000, height: 2000 }, stage)
    expect(large.scale).toBeCloseTo(752 / 8000)
    expect(large.x).toBeCloseTo(24)
  })

  it('zooms about the pointer', () => {
    const big = { width: 4000, height: 3000 }
    const at = { x: 300, y: 200 }
    const before = { scale: 1, x: -1000, y: -900 }
    const after = zoomAt(before, 2, at, big, stage)
    expect(toPicture(after, at)).toEqual(toPicture(before, at))
    expect(zoomAt(before, 1e9, at, big, stage).scale).toBe(32)
  })

  it('never lets the picture out of the window', () => {
    const big = { width: 4000, height: 3000 }
    expect(settle({ scale: 1, x: 9999, y: -9999 }, big, stage)).toEqual({
      scale: 1,
      x: 24,
      y: -2424,
    })
  })
})

describe('notes', () => {
  const measure = (line: string) => line.length * 10
  const text: Note = {
    kind: 'text',
    at: { x: 50, y: 60 },
    text: 'one\nthree',
    size: 20,
    color: '#000000',
    bold: false,
    plate: null,
  }
  const arrow: LineNote = {
    kind: 'arrow',
    from: { x: 10, y: 10 },
    to: { x: 110, y: 10 },
    color: '#ff0000',
    width: 4,
  }
  const layerOf = (note: Note, id: number): ImageLayer => {
    const box = boundsOf(note, measure)
    return { id, name: note.kind, visible: true, opacity: 1, ...box, meta: noteToMeta(note, box) }
  }

  it('covers everything it draws', () => {
    expect(boundsOf(text, measure)).toEqual({ x: 50, y: 60, width: 60, height: 62 })
    const box = boundsOf(arrow)
    expect(box.x).toBeLessThanOrEqual(8)
    expect(box.y + box.height).toBeGreaterThanOrEqual(10 + 16 * Math.sin(Math.PI / 7))
  })

  it('comes back from its layer, also after a crop moved it', () => {
    expect(noteOfLayer(layerOf(text, 1))).toEqual(text)
    const layer = layerOf(arrow, 2)
    expect(noteOfLayer({ ...layer, x: layer.x - 5, y: layer.y - 7 })).toEqual(
      movedBy(arrow, -5, -7),
    )
    expect(noteOfLayer({ ...layer, meta: undefined })).toBeNull()
  })

  it('is picked from the top, a thin line by its stroke only', () => {
    const box: LineNote = { ...arrow, kind: 'box', from: { x: 0, y: 0 }, to: { x: 200, y: 200 } }
    const layers = [layerOf(text, 1), layerOf(box, 2)]
    expect(noteAt(layers, { x: 60, y: 70 }, 2)).toBe(1)
    expect(noteAt(layers, { x: 200, y: 120 }, 2)).toBe(2)
    expect(noteAt(layers, { x: 150, y: 150 }, 2)).toBeNull()
    expect(noteAt([{ ...layers[0], visible: false }], { x: 60, y: 70 }, 2)).toBeNull()
  })

  it('counts numbers on from the highest, and picks one up by its circle', () => {
    const three: Note = {
      kind: 'number',
      at: { x: 100, y: 80 },
      value: 3,
      size: 20,
      color: '#e03131',
    }
    expect(boundsOf(three)).toEqual({ x: 85, y: 65, width: 30, height: 30 })
    const layer = layerOf(three, 4)
    expect(noteOfLayer(layer)).toEqual(three)
    expect(noteAt([layer], { x: 90, y: 80 }, 2)).toBe(4)
    expect(nextNumber([])).toBe(1)
    expect(nextNumber([layer, layerOf({ ...three, value: 1 }, 5), layerOf(text, 6)])).toBe(4)
    expect(nextNumber([layerOf({ ...three, value: 999 }, 7)])).toBe(999)
  })

  it('takes a style and gives it back', () => {
    const style = {
      ...firstStyle({ width: 2400, height: 1600 }),
      color: '#123456',
      plate: '#ffffff',
    }
    expect(style.size).toBe(100)
    expect(styleOf(withStyle(text, style), firstStyle(picture))).toMatchObject({
      color: '#123456',
      plate: '#ffffff',
      size: 100,
    })
    expect(withStyle(arrow, style)).toEqual({ ...arrow, color: '#123456', width: style.width })
  })
})

describe('lines by hand', () => {
  it('are round where the hand was quick, and end where it did', () => {
    const corner = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 100 },
    ]
    const line = smooth(corner, 10)
    expect(line[0]).toEqual(corner[0])
    expect(line.at(-1)).toEqual(corner[2])
    expect(line.length).toBeGreaterThan(8)
    expect(Math.max(...line.map((p) => p.x - p.y))).toBeLessThan(80)
    expect(smooth(corner.slice(0, 2), 10)).toEqual(corner.slice(0, 2))
  })

  it('go to the engine in short numbers', () => {
    const points = [{ x: 1.23456, y: 2 }]
    const line = { points, color: '#ff0000', width: 4 }
    expect(strokeCommand({ ...line, opacity: 1 })).toEqual({
      op: 'stroke',
      points: [[1.2, 2]],
      width: 4,
      color: '#ff0000',
    })
    expect(strokeCommand({ ...line, opacity: 0.4 })).toMatchObject({ opacity: 0.4 })
  })
})

describe('colour sliders', () => {
  it('send only what was moved', () => {
    expect(lookCommands(PLAIN_LOOK)).toEqual([])
    expect(lookCommands({ ...PLAIN_LOOK, contrast: 20, gamma: 1.5 })).toEqual([
      { op: 'brightnessContrast', brightness: 0, contrast: 20 },
      { op: 'gamma', value: 1.5 },
    ])
  })
})
