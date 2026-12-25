// Every function through the WASM build, both ways across the JS boundary. What each one
// computes is tested in `rust/tests/ink.rs`; here the shapes of input and output matter.
import { beforeAll, describe, expect, it } from 'vitest'
import {
  DEFAULT_LASSO_RATIO,
  InkEngineError,
  InkSmoother,
  ensureInkEngineSync,
  eraseParts,
  hitTargets,
  initInkEngine,
  isInkEngineReady,
  lassoSelect,
  planGroups,
  recognizeShape,
  simplifyIndices,
  simplifyStroke,
  smoothStroke,
  straightLine,
  strokeOutline,
  type GroupStroke,
  type InkTarget,
} from '../src/node'

beforeAll(() => {
  ensureInkEngineSync()
})

function polyline(corners: number[][], perEdge: number): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < corners.length; i++) {
    const [ax, ay] = corners[i]
    const [bx, by] = corners[i + 1]
    for (let k = 0; k < perEdge; k++) {
      const t = k / perEdge
      out.push(ax + (bx - ax) * t, ay + (by - ay) * t)
    }
  }
  out.push(...corners[corners.length - 1])
  return out
}

describe('ink engine', () => {
  it('is loaded once and initInkEngine then does nothing', async () => {
    expect(isInkEngineReady()).toBe(true)
    await expect(initInkEngine()).resolves.toBeUndefined()
  })

  it('smooths a stroke while it is written and predicts ahead', () => {
    const smoother = new InkSmoother('medium')
    const first = smoother.begin(0, 0, 1000, 0.5)
    expect(Array.from(first)).toEqual([0, 0, 1000, 0.5])
    const out: number[] = []
    for (let i = 1; i < 40; i++) out.push(...smoother.extend(i * 5, 0, 1000 + i * 8, 0.5))
    expect(out.length % 4).toBe(0)
    expect(out.length).toBeGreaterThan(0)
    const predicted = smoother.predict()
    expect(predicted.length % 4).toBe(0)
    expect(predicted[predicted.length - 4]).toBeGreaterThan(out[out.length - 4])
    const { replaced, samples } = smoother.finish(200, 0, 1320, 0.5)
    expect(samples[samples.length - 4]).toBeCloseTo(200, 9)
    // together they are the stroke smoothed at once
    const raw = Array.from({ length: 40 }, (_, i) => [i * 5, 0, 1000 + i * 8, 0.5]).flat()
    const whole = [...first, ...out].slice(0, (out.length / 4 + 1 - replaced) * 4)
    expect([...whole, ...samples]).toEqual(
      Array.from(smoothStroke([...raw, 200, 0, 1320, 0.5], 'medium')),
    )
    expect(smoother.predict().length).toBe(0)
    smoother.dispose()
  })

  it('keeps a small hook at the end of a stroke', () => {
    // 20 px at 100 px/s and a 6 px hook, sampled at 240 Hz, then the pen rests for 100 ms
    const [cos, sin] = [Math.cos((165 * Math.PI) / 180), Math.sin((165 * Math.PI) / 180)]
    const smoother = new InkSmoother('high')
    const line = [...smoother.begin(0, 0, 0, 0.5)]
    const fromCorner = () => {
      let least = Infinity
      for (let i = 0; i < line.length; i += 4)
        least = Math.min(least, Math.hypot(line[i] - 20, line[i + 1]))
      return least
    }
    for (let i = 1; i < 87; i++) {
      const way = Math.min((i * 100) / 240, 26)
      const [x, y] = way <= 20 ? [way, 0] : [20 + (way - 20) * cos, (way - 20) * sin]
      line.push(...smoother.extend(x, y, (i * 25) / 6, 0.5))
    }
    const shown = fromCorner()
    const { replaced, samples } = smoother.finish(20 + 6 * cos, 6 * sin, 362.5, 0.5)
    line.length -= replaced * 4
    line.push(...samples)
    expect(fromCorner()).toBeLessThan(shown + 0.5)
    expect(line[line.length - 4]).toBeCloseTo(20 + 6 * cos, 9)
    smoother.dispose()
  })

  it('smooths a recorded stroke and rejects an unknown strength', () => {
    const samples = [0, 0, 0, 0.5, 10, 1, 8, 0.5, 20, -1, 16, 0.5, 30, 0, 24, 0.5]
    const out = smoothStroke(samples, 'high')
    expect(out.length % 4).toBe(0)
    expect(out[out.length - 4]).toBeCloseTo(30, 0)
    expect(() => smoothStroke(samples, 'extreme' as never)).toThrow(InkEngineError)
  })

  it('outlines pens and highlighters with a width per point', () => {
    const points = [0, 0, 0.2, 20, 0, 0.6, 40, 0, 1]
    const fountain = strokeOutline(points, { width: 4, tool: 'fountain' })
    expect(fountain.widths).toHaveLength(3)
    expect(fountain.widths[0]).toBeLessThan(fountain.widths[2])
    expect(fountain.polygon.length % 2).toBe(0)
    const even = strokeOutline(points, { width: 4, tool: 'fountain', usePressure: false })
    expect(Array.from(even.widths)).toEqual([4, 4, 4])
    const marker = strokeOutline(points, { width: 10, tool: 'highlighter' })
    expect(Math.min(...marker.polygon.filter((_, i) => i % 2 === 0))).toBe(0)
    expect(() => strokeOutline(points, { width: 4, tool: 'brush' as never })).toThrow(
      expect.objectContaining({ code: 'bad_input' }),
    )
  })

  it('simplifies with a stride', () => {
    const points = [0, 0, 0.5, 10, 0, 0.5, 20, 0, 0.5, 20, 10, 0.5, 20, 20, 0.5]
    expect(Array.from(simplifyIndices(points, 3, 0.5))).toEqual([0, 2, 4])
  })

  it('drops points of a pen stroke, but not where its width changes', () => {
    const points = [0, 0, 0.1, 10, 0, 1, 20, 0, 1, 30, 0, 1, 40, 0, 0.1]
    const fountain = { width: 2, tool: 'fountain' as const }
    expect(simplifyStroke(points, fountain)).toEqual([0, 0, 0.1, 10, 0, 1, 30, 0, 1, 40, 0, 0.1])
    const ends = [0, 0, 0.1, 40, 0, 0.1]
    expect(simplifyStroke(points, { ...fountain, usePressure: false })).toEqual(ends)
    expect(simplifyStroke(points, { width: 2, tool: 'ballpoint' })).toEqual(ends)
    expect(() => simplifyStroke(points, { width: 2, tool: 'brush' as never })).toThrow(
      InkEngineError,
    )
  })

  it('recognizes shapes with camel-case fields', () => {
    const rect = recognizeShape(
      polyline(
        [
          [20, 20],
          [220, 20],
          [220, 120],
          [20, 120],
          [20, 20],
        ],
        30,
      ),
    )
    expect(rect).toMatchObject({ kind: 'rectangle', angleDeg: 0 })
    if (rect?.kind !== 'rectangle') throw new Error('not a rectangle')
    expect(rect.corners).toHaveLength(4)
    expect(rect.width).toBeCloseTo(200, -1)
    const line = polyline(
      [
        [0, 0],
        [200, 50],
      ],
      40,
    )
    expect(recognizeShape(line)?.kind).toBe('line')
    expect(recognizeShape(line, { includeLine: false })).toBeNull()
    expect(recognizeShape([0, 0, 1, 1])).toBeNull()
    expect(straightLine(line)?.map(Math.round)).toEqual([0, 0, 200, 50])
    expect(straightLine([5, 5])).toBeNull()
  })

  it('erases whole targets and parts of strokes', () => {
    const targets: InkTarget[] = [
      {
        kind: 'path',
        points: [
          [0, 0],
          [100, 0],
        ],
        width: 2,
      },
      { kind: 'rect', rect: [200, 0, 260, 20] },
      {
        kind: 'polygon',
        points: [
          [300, 0],
          [340, 0],
          [320, 30],
        ],
      },
    ]
    expect(hitTargets(targets, [50, -20, 3, 50, 20, 3])).toEqual([0])
    expect(hitTargets(targets, [230, 10, 1])).toEqual([1])
    const parts = eraseParts(
      [
        {
          points: [
            [0, 0],
            [50, 0],
            [100, 0],
          ],
          width: 2,
          widths: [1, 2, 3],
        },
        {
          points: [
            [0, 80],
            [100, 80],
          ],
          width: 2,
        },
      ],
      [50, -10, 5, 50, 10, 5],
    )
    expect(parts[1]).toBeNull()
    expect(parts[0]).toHaveLength(2)
    expect(parts[0]?.[0].widths).toHaveLength(parts[0]?.[0].points.length ?? -1)
    expect(parts[0]?.[1].points.at(-1)).toEqual([100, 0])
    expect(() => hitTargets([{ kind: 'blob' } as never], [0, 0, 1])).toThrow(
      expect.objectContaining({ code: 'bad_input' }),
    )
  })

  it('selects with the lasso', () => {
    const loop = [0, 0, 100, 0, 100, 100, 0, 100]
    const targets: InkTarget[] = [
      {
        kind: 'path',
        points: [
          [10, 50],
          [90, 50],
        ],
        width: 2,
      },
      {
        kind: 'path',
        points: [
          [50, 50],
          [170, 50],
        ],
        width: 2,
      },
      { kind: 'rect', rect: [10, 10, 30, 30] },
    ]
    expect(DEFAULT_LASSO_RATIO).toBe(0.6)
    expect(lassoSelect(loop, targets)).toEqual([0, 2])
    expect(lassoSelect(loop, targets, 0.4)).toEqual([0, 1, 2])
  })

  it('plans groups with defaults and overrides', () => {
    const stroke = (startMs: number, x: number): GroupStroke => ({
      page: 0,
      tool: 'fountain',
      color: '#000000',
      width: 2,
      startMs,
      endMs: startMs + 300,
      rect: [x, 100, x + 20, 120],
      pageSize: [600, 800],
    })
    const strokes = [stroke(0, 100), stroke(500, 125), stroke(4000, 150)]
    expect(planGroups(strokes)).toEqual([[0, 1], [2]])
    expect(planGroups(strokes, { gapMs: 5000 })).toEqual([[0, 1, 2]])
  })
})
