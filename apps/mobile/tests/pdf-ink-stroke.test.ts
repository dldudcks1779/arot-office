// The finished stroke of the mobile pens, without the page: what `writtenInk` makes of the
// samples, which held strokes become shapes, and which loops the lasso accepts.
import { InkSmoother } from '@genoffice/ink-engine'
import { describe, expect, it } from 'vitest'
import type { PageGeom } from '../../pdf/src/renderer/annotations'
import type { DrawingInput } from '../../pdf/src/shared/ipc'
import {
  pickLasso,
  type LassoPage,
} from '../src/renderer/editors/pdf/features/ink/lasso/lassoModel'
import { pageInkStrokes } from '../src/renderer/editors/pdf/features/ink/layer'
import {
  InkStrokeSession,
  snapStroke,
  writtenInk,
  type InkPenStyle,
} from '../src/renderer/editors/pdf/features/ink/layer/inkStroke'

const geom: PageGeom = { pw: 600, ph: 800, rot: 0 }
const fountain: InkPenStyle = { tool: 'fountain', color: [0, 0, 0], width: 2 }

/** A line through the corners, `perUnit` points on each unit of it: [x, y, …]. */
function through(corners: number[][], perUnit = 2): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < corners.length; i++) {
    const [a, b] = [corners[i]!, corners[i + 1]!]
    const n = Math.max(1, Math.round(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) * perUnit))
    for (let k = 0; k < n; k++)
      out.push(a[0]! + ((b[0]! - a[0]!) * k) / n, a[1]! + ((b[1]! - a[1]!) * k) / n)
  }
  out.push(...corners.at(-1)!)
  return out
}

const arc = (cx: number, cy: number, rx: number, ry: number, from: number, to: number) =>
  Array.from({ length: 49 }, (_, i) => {
    const a = ((from + ((to - from) * i) / 48) * Math.PI) / 180
    return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]
  })

/** Writes the path with a pen at 240 Hz and gives what the save request gets. */
function write(xy: number[], pressure: (u: number) => number) {
  const smoother = new InkSmoother('medium')
  const n = xy.length / 2
  const at = (i: number) => ({
    x: xy[i * 2]!,
    y: xy[i * 2 + 1]!,
    t: (i * 1000) / 240,
    p: pressure(i / (n - 1)),
  })
  const session = new InkStrokeSession('pen', fountain, smoother, at(0))
  for (let i = 1; i < n; i++) session.extend(at(i))
  session.finish(null)
  smoother.dispose()
  const ink = writtenInk({ style: fountain, xyp: session.xyp(), geom, usePressure: true })!
  return { ink, session }
}

/** Inked width across the stroke at height `y` (view units), nonzero rule. */
function inkedAcross(outline: number[], x0: number, x1: number, y: number): number {
  const n = 400
  const py = geom.ph - y
  let hits = 0
  for (let k = 0; k <= n; k++) {
    const x = x0 + ((x1 - x0) * k) / n
    let winding = 0
    for (let i = 0; i < outline.length; i += 2) {
      const j = (i + 2) % outline.length
      const [ax, ay, bx, by] = [outline[i]!, outline[i + 1]!, outline[j]!, outline[j + 1]!]
      if (ay > py !== by > py && x < ax + ((py - ay) * (bx - ax)) / (by - ay))
        winding += by > ay ? 1 : -1
    }
    if (winding !== 0) hits++
  }
  return (hits / n) * (x1 - x0)
}

describe('the finished fountain stroke', () => {
  it('keeps the swell of a straight stroke', () => {
    const { ink } = write(
      through([
        [100, 100],
        [100, 130],
      ]),
      (u) => 0.05 + 0.95 * Math.sin(Math.PI * u),
    )
    const at = (y: number) => inkedAcross(ink.outlines![0]!, 95, 105, y)
    expect(at(115)).toBeGreaterThan(1.85)
    expect(at(101)).toBeLessThan(1.2)
    expect(ink.paths[0]!.length / 2).toBeLessThan(20)
  })

  it('keeps the stem of an n as thick at its foot as at its top', () => {
    const { ink } = write(
      through([[100, 100], [100, 124], [101, 108], ...arc(108, 107, 7, 7, 180, 360), [115, 124]]),
      () => 0.7,
    )
    for (const y of [103, 112, 118, 122])
      expect(inkedAcross(ink.outlines![0]!, 96, 104, y)).toBeGreaterThan(1.6)
  })

  it('reaches the place where the pen lifted, however fast and lightly smoothed', () => {
    const smoother = new InkSmoother('low')
    const path = arc(0, 0, 80, 80, 0, 180)
    const at = (i: number) => ({ x: path[i]![0]!, y: path[i]![1]!, t: i * 2, p: 0.5 })
    const session = new InkStrokeSession('pen', fountain, smoother, at(0))
    for (let i = 1; i < path.length; i++) session.extend(at(i))
    session.finish(null)
    smoother.dispose()
    const end = session.xy().slice(-2)
    expect(Math.hypot(end[0]! + 80, end[1]!)).toBeLessThan(0.05)
  })

  it('ends without a hook, whether the pen lifts at once or stops first', () => {
    for (const strength of ['low', 'medium', 'high'] as const) {
      for (const speed of [300, 600, 1000]) {
        for (const resting of [0, 60]) {
          // most of a "c" of 14 px radius at 240 Hz
          const n = Math.round(((14 * 4.7) / speed) * 240)
          const at = (i: number) => {
            const a = -0.8 - (4.7 * Math.min(i, n)) / n
            return { x: 14 * Math.cos(a), y: 14 * Math.sin(a), t: (i * 1000) / 240, p: 0.7 }
          }
          const smoother = new InkSmoother(strength)
          const session = new InkStrokeSession('pen', fountain, smoother, at(0))
          const late = new InkStrokeSession('pen', fountain, null, at(0))
          for (let i = 1; i <= n + (resting * 240) / 1000; i++) {
            session.extend(at(i))
            late.extend(at(i))
          }
          session.finish(null)
          late.finish(null)
          smoother.dispose()
          const xyp = session.finalXyp(strength, 1)
          const name = `${strength} ${speed} px/s, resting ${resting} ms`
          // the engine loaded late gives the same stroke
          expect(late.finalXyp(strength, 1).length, name).toBe(xyp.length)
          const path = writtenInk({ style: fountain, xyp, geom, usePressure: true })!.paths[0]!
          const [x0, y0, x1, y1, x2, y2] = path.slice(-6) as number[]
          expect(Math.hypot(x2! - at(n).x, geom.ph - y2! - at(n).y), name).toBeLessThan(1e-6)
          const turn = Math.atan2(y2! - y1!, x2! - x1!) - Math.atan2(y1! - y0!, x1! - x0!)
          const degrees = (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180) / Math.PI
          expect(degrees, name).toBeLessThan(35)
        }
      }
    }
  })
})

describe('a stroke held at its end', () => {
  const snapped = (xy: number[]) => snapStroke(xy, geom, fountain)?.kind ?? null

  it('stays as written when it is a letter', () => {
    for (const s of [18, 24, 36, 60]) {
      const digeut = [
        [1.3 * s, 0],
        [0, 0],
        [0, 0.8 * s],
        [1.3 * s, 0.8 * s],
      ]
      expect(snapped(through(digeut)), `digeut ${s}`).toBeNull()
      const d = [[0, 0], [0, s], [0, 0], ...arc(0.1 * s, s / 2, 0.75 * s, s / 2, -90, 90), [0, s]]
      expect(snapped(through(d)), `D ${s}`).toBeNull()
      const a = [
        ...arc(0.45 * s, 0.5 * s, 0.42 * s, 0.5 * s, -45, -330),
        [0.87 * s, 0.05 * s],
        [0.87 * s, s],
        [1.05 * s, 1.05 * s],
      ]
      expect(snapped(through(a)), `a ${s}`).toBeNull()
    }
  })

  it('still becomes the shape it was meant to be', () => {
    for (const s of [30, 60, 150]) {
      const box = [
        [0, 0],
        [s, 0],
        [s, s],
        [0, s],
        [0, 0.2 * s],
      ]
      expect(snapped(through(box)), `box ${s}`).toBe('rect')
      expect(snapped(through(arc(s, s, s / 2, s / 2, -90, 300))), `circle ${s}`).toBe('ellipse')
      const line = [
        [0, 0],
        [s, 0.2 * s],
      ]
      expect(snapped(through(line)), `line ${s}`).toBe('line')
      const arrow = [
        [0, 0],
        [2 * s, 0],
        [1.6 * s, -0.3 * s],
      ]
      expect(snapped(through(arrow)), `arrow ${s}`).toBe('arrow')
    }
  })
})

describe('the lasso', () => {
  it('picks what it was drawn around, however often it went round', () => {
    const input: DrawingInput = {
      kind: 'ink',
      pageIndex: 0,
      color: [0, 0, 0],
      width: 2,
      tool: 'ballpoint',
      paths: [[280, 400, 320, 400]],
    }
    const drawings = [{ id: 'word', input }]
    const strokes = pageInkStrokes({ pageIndex: 0, drawings, saved: [], annotDeletes: [] })
    const page: LassoPage = {
      pageIndex: 0,
      geom,
      strokes,
      boxes: [],
      drawings,
      annotMoves: [],
    }
    for (const turns of [1, 1.5, 1.75, 2, 3]) {
      const loop = arc(300, 400, 80, 80, 0, turns * 360).flat()
      expect(pickLasso(page, loop), `${turns}`).toHaveLength(1)
    }
  })
})
