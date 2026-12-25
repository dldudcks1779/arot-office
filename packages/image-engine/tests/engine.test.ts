import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { removeBackground } from '../../../apps/pdf/src/renderer/cutout'
import { ImageEngineError, ImageSession, initImageEngineSync, type Pixels } from '../src/index'

beforeAll(() => {
  initImageEngineSync(readFileSync(new URL('../pkg/image_engine_bg.wasm', import.meta.url)))
})

function picture(
  width: number,
  height: number,
  color: (x: number, y: number) => readonly number[],
): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) data.set(color(x, y), (y * width + x) * 4)
  }
  return { width, height, data }
}

function random(seed: number): () => number {
  let s = seed
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

describe('ImageSession', () => {
  // what it finds is tested in `rust/tests/faces.rs`
  it('has no faces on an empty page', () => {
    const page = ImageSession.fromPixels(picture(90, 60, () => [240, 240, 240, 255]))
    expect(page.faces()).toEqual([])
    page.dispose()
  })

  it('saves under a size, or says that it cannot', () => {
    const next = random(3)
    const noise = picture(300, 200, () => [next() * 255, next() * 255, next() * 255, 255])
    const session = ImageSession.fromPixels(noise)
    const file = session.encodeWithin('jpeg', 20_000)
    expect(file.bytes.length).toBeLessThanOrEqual(20_000)
    const back = ImageSession.open(file.bytes)
    expect(back.info()).toMatchObject({ width: file.width, height: file.height })
    expect(() => session.encodeWithin('png', 50)).toThrow(
      expect.objectContaining({ code: 'cannot_fit' }),
    )
    back.dispose()
    session.dispose()
  })

  it('edits, undoes, redoes and saves', () => {
    const start = picture(6, 4, (x, y) => [x * 40, y * 60, 10, 255])
    const session = ImageSession.fromPixels(start)
    expect(session.composite()).toEqual(start)

    session.apply('turn', [{ op: 'rotate', degrees: 90 }, { op: 'grayscale' }])
    const turned = session.composite()
    expect([turned.width, turned.height]).toEqual([4, 6])
    expect(session.info()).toMatchObject({ position: 1, history: [{ label: 'turn' }] })

    expect(session.undo()).toBe(true)
    expect(session.undo()).toBe(false)
    expect(session.info().head).toBe(0)
    expect(session.composite()).toEqual(start)
    expect(session.redo()).toBe(true)
    expect(session.composite()).toEqual(turned)

    const reopened = ImageSession.open(session.encode('png'))
    expect(reopened.composite()).toEqual(turned)
    expect(reopened.source()).toEqual({ format: 'png', animated: false, deep: false })
    reopened.dispose()
    session.dispose()
  })

  it('puts a handed-over picture on a layer', () => {
    const session = ImageSession.fromPixels(picture(4, 4, () => [0, 0, 0, 255]))
    const resource = session.addResource(picture(1, 1, () => [9, 8, 7, 255]))
    session.apply('mark', [{ op: 'addLayer', resource, x: 2, y: 1, name: 'mark', meta: 'm' }])
    expect([...session.composite().data.slice(24, 28)]).toEqual([9, 8, 7, 255])
    expect(session.info().layers[1]).toEqual({
      id: 2,
      name: 'mark',
      visible: true,
      opacity: 1,
      x: 2,
      y: 1,
      width: 1,
      height: 1,
      meta: 'm',
    })
    session.dispose()
  })

  it('previews without changing the picture', () => {
    const start = picture(80, 40, (x) => [x, 0, 0, 255])
    const session = ImageSession.fromPixels(start)
    const small = session.preview([{ op: 'invert' }], 20)
    expect([small.width, small.height]).toEqual([20, 10])
    expect(session.composite()).toEqual(start)
    session.dispose()
  })

  it('reports errors with a code and the failing command', () => {
    const session = ImageSession.fromPixels(picture(4, 4, () => [0, 0, 0, 255]))
    const fail = (call: () => unknown): ImageEngineError => {
      try {
        call()
      } catch (e) {
        if (e instanceof ImageEngineError) return e
      }
      throw new Error('expected an ImageEngineError')
    }
    expect(fail(() => ImageSession.open(new Uint8Array([1, 2, 3]))).code).toBe('unsupported_format')
    const range = fail(() => session.apply('x', [{ op: 'invert' }, { op: 'sharpen', amount: 99 }]))
    expect([range.code, range.index]).toEqual(['out_of_range', 1])
    expect(range.message).toBe('amount is 99; it goes from 0 to 10')
    expect(fail(() => session.apply('x', [{ op: 'nope' } as never])).code).toBe('invalid_command')
    expect(session.info().position).toBe(0)
    session.dispose()
  })
})

describe('removeBackground', () => {
  it('gives the same pixels as cutout.ts of the other editors', () => {
    const rnd = random(5)
    const byte = (): number => Math.floor(rnd() * 256)
    for (let n = 0; n < 60; n++) {
      const [width, height] = [1 + Math.floor(rnd() * 40), 1 + Math.floor(rnd() * 40)]
      const back = [byte(), byte(), byte()]
      const front = [byte(), byte(), byte()]
      const noise = n % 3 === 0 ? 0 : 40
      const img = picture(width, height, (x, y) => {
        const inside = Math.hypot(x - width / 2, y - height / 2) < Math.min(width, height) / 3
        const base = inside ? front : back
        const alpha = n % 5 === 0 ? byte() : 255
        return [...base.map((c) => c + (rnd() - 0.5) * noise), alpha]
      })
      const tolerance = Math.floor(rnd() * 101)
      const session = ImageSession.fromPixels(img)
      session.apply('cut', [{ op: 'removeBackground', tolerance }])
      expect(session.composite().data, `case ${n}`).toEqual(removeBackground(img, tolerance).data)
      session.dispose()
    }
  })
})
