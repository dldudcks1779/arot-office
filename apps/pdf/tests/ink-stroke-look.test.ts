// @vitest-environment node
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import { createCanvas, Path2D } from '@napi-rs/canvas'
import { AnnotationMode, getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { addInkAnnot } from '../src/main/ink-annot'
import { DrawLayer } from '../src/renderer/DrawLayer'
import { inkRewriteOf } from '../src/renderer/ink/ink-erase'
import type { SavedInkRead } from '../src/shared/saved-annots'
import type { PageGeom } from '../src/shared/page-geom'
import {
  buildInkStroke,
  inkOutlineFromWidths,
  type InkDrawing,
  type PenSample,
} from '../src/renderer/ink/ink-stroke'

/**
 * What the fountain pen leaves on paper once the stroke is finished: pressure along straight
 * strokes, and full width where the pen goes back the way it came. Measured on the outline
 * (filled with the nonzero rule, as the page and the saved appearance fill it) and on the
 * saved annotation as a reader draws it.
 */

const geom: PageGeom = { pw: 300, ph: 400, rot: 0 }

/** A stroke through the corners at a steady 240 Hz, `pressure` by the share already drawn. */
function samples(corners: number[][], pressure: (u: number) => number): PenSample[] {
  const out: PenSample[] = []
  const perLeg = 24
  const legs = corners.length - 1
  for (let i = 0; i <= legs * perLeg; i++) {
    const leg = Math.min(Math.floor(i / perLeg), legs - 1)
    const t = i / perLeg - leg
    const [a, b] = [corners[leg]!, corners[leg + 1]!]
    const x = a[0]! + (b[0]! - a[0]!) * t
    const y = a[1]! + (b[1]! - a[1]!) * t
    out.push({ x, y, t: (i * 1000) / 240, p: pressure(i / (legs * perLeg)) })
  }
  return out
}

const written = (points: PenSample[]): InkDrawing =>
  buildInkStroke({
    tool: 'fountain',
    samples: points,
    width: 2,
    color: [0, 0, 0],
    geom,
    scale: 1,
    usePressure: true,
  })!

/** Inked length of the segment `from`–`to` (page view units) under the nonzero rule. */
function inked(outline: number[], from: number[], to: number[]): number {
  const n = 400
  let hits = 0
  for (let k = 0; k <= n; k++) {
    const x = from[0]! + ((to[0]! - from[0]!) * k) / n
    const y = geom.ph - (from[1]! + ((to[1]! - from[1]!) * k) / n)
    let winding = 0
    for (let i = 0; i < outline.length; i += 2) {
      const j = (i + 2) % outline.length
      const [ax, ay, bx, by] = [outline[i]!, outline[i + 1]!, outline[j]!, outline[j + 1]!]
      if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay))
        winding += by > ay ? 1 : -1
    }
    if (winding !== 0) hits++
  }
  return (hits / n) * Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!)
}

describe('the finished fountain stroke', () => {
  it('swells with the pressure along a straight stroke', () => {
    const swell = written(
      samples(
        [
          [100, 100],
          [130, 100],
        ],
        (u) => 0.05 + 0.95 * Math.sin(Math.PI * u),
      ),
    )
    const at = (x: number) => inked(swell.outlines![0]!, [x, 95], [x, 105])
    expect(at(115)).toBeGreaterThan(1.85)
    expect(at(107)).toBeGreaterThan(1.4)
    expect(at(101)).toBeLessThan(1.2)
    // and stays light: a handful of points, one width for each
    expect(swell.paths[0]!.length / 2).toBeLessThan(20)
    expect(swell.widths![0]).toHaveLength(swell.paths[0]!.length / 2)
  })

  it('keeps an even straight stroke at its two ends', () => {
    const even = written(
      samples(
        [
          [100, 100],
          [130, 100],
        ],
        () => 0.7,
      ),
    )
    expect(even.paths[0]).toHaveLength(4)
  })

  it('keeps its width down to the turn when the pen goes back up', () => {
    const backUp = written(
      samples(
        [
          [100, 100],
          [100, 124],
          [100.3, 100],
        ],
        () => 0.7,
      ),
    )
    // pressure 0.7 with width 2 is a line of 1.64
    for (const y of [103, 109, 115, 119, 121])
      expect(inked(backUp.outlines![0]!, [95, y], [105, y])).toBeGreaterThan(1.6)
    // the outline rebuilt from the saved widths (after a partial erase, a color change) too
    const again = inkOutlineFromWidths(backUp.paths[0]!, backUp.widths![0]!, 2)
    for (const y of [103, 115, 121]) expect(inked(again, [95, y], [105, y])).toBeGreaterThan(1.6)
  })

  it('shows strokes of one group that lie on each other without a hole', () => {
    const line = [
      [40, 100],
      [100, 100],
    ]
    const across = [
      [70, 80],
      [70, 120],
    ]
    const dot = [
      [55, 100],
      [55, 100],
    ]
    for (const rot of [0, 90, 180, 270]) {
      const pen = (corners: number[][]) =>
        buildInkStroke({
          tool: 'fountain',
          samples:
            corners === dot ? [{ x: 55, y: 100, t: 0, p: 0.7 }] : samples(corners, () => 0.7),
          width: 3,
          color: [0, 0, 0],
          geom: { ...geom, rot },
          scale: 1,
          usePressure: true,
        })!
      const fresh = [line, across, dot].map(pen)
      const joined = (parts: InkDrawing[]): InkDrawing => ({
        ...parts[0]!,
        paths: parts.flatMap((d) => d.paths),
        widths: parts.flatMap((d) => d.widths!),
        outlines: parts.flatMap((d) => d.outlines!),
      })
      const all = joined(fresh)
      // the same strokes after a partial erase: the outlines come from the saved widths
      const saved = {
        type: 'ink',
        pageIndex: 0,
        color: [0, 0, 0],
        width: 3,
        tool: 'fountain',
        ours: true,
        paths: all.paths,
        widths: all.widths,
      } as SavedInkRead
      const rebuilt = [0, 1, 2].map((i) => inkRewriteOf(saved, [i]))
      const groups = {
        written: all,
        rewritten: inkRewriteOf(saved, [0, 1, 2]),
        'written on rewritten': joined([rebuilt[0]!, fresh[1]!, fresh[2]!]),
        'rewritten on written': joined([fresh[0]!, rebuilt[1]!, rebuilt[2]!]),
      }
      for (const [name, input] of Object.entries(groups)) {
        const html = renderToStaticMarkup(
          createElement(DrawLayer, {
            geom: { ...geom, rot },
            scale: 1,
            pageWidth: geom.pw,
            pageHeight: geom.ph,
            drawings: [{ id: 'g', input }],
            savedNotes: [],
            activeNoteKey: null,
            tool: null,
            color: [0, 0, 0],
            strokeWidth: 2,
            selectedId: null,
            selectTitle: '',
            noteOpenTitle: '',
            onCommit: () => {},
            onNoteAt: () => {},
            onNoteOpen: () => {},
            onSelect: () => {},
          }),
        )
        const d = /d="([^"]*)"[^>]*fill-rule="nonzero"/.exec(html)![1]!
        const context = createCanvas(geom.ph, geom.ph).getContext('2d')
        context.scale(2, 2)
        context.translate(-20, -60)
        context.fill(new Path2D(d), 'nonzero')
        const ink = (x: number, y: number) =>
          context.getImageData((x - 20) * 2, (y - 60) * 2, 1, 1).data[3]!
        for (const [x, y] of [
          [47, 100],
          [55, 100],
          [70, 100],
          [70, 90],
        ])
          expect(ink(x!, y!), `${name}, rotation ${rot}, at ${x},${y}`).toBe(255)
        expect(ink(47, 90)).toBe(0)
      }
    }
  })

  it('ends where the pen lifted, without a hook', () => {
    for (const speed of [300, 600, 1000]) {
      // most of a "c", lifted while still moving
      const points: PenSample[] = []
      const n = Math.round(((14 * 4.7) / speed) * 240)
      for (let i = 0; i <= n; i++) {
        const a = -0.8 - (4.7 * i) / n
        points.push({ x: 100 + 14 * Math.cos(a), y: 100 + 14 * Math.sin(a), t: i * 4.1667, p: 0.7 })
      }
      const path = written(points).paths[0]!
      const [x0, y0, x1, y1, x2, y2] = path.slice(-6) as [
        number,
        number,
        number,
        number,
        number,
        number,
      ]
      expect(Math.hypot(x2 - points[n]!.x, geom.ph - y2 - points[n]!.y)).toBeLessThan(1e-6)
      const turn = Math.atan2(y2 - y1, x2 - x1) - Math.atan2(y1 - y0, x1 - x0)
      const degrees = (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180) / Math.PI
      expect(degrees, `${speed}`).toBeLessThan(35)
    }
  })

  it('is filled without holes in the saved annotation', async () => {
    // scribbling back and forth, each leg over the last one
    const scribble = written(
      samples(
        [
          [40, 40],
          [80, 40.8],
          [40, 41.6],
          [80, 42.4],
          [40, 43.2],
          [80, 44],
          [40, 44.8],
          [80, 45.6],
        ],
        () => 1,
      ).map((s) => ({ ...s, t: s.t * 4 })),
    )
    const doc = await PDFDocument.create()
    const page = doc.addPage([geom.pw, geom.ph])
    addInkAnnot(doc, page, { ...scribble, color: [0, 0, 0] }, { author: 'A' })
    const task = getDocument({ data: await doc.save(), verbosity: 0 })
    try {
      const pdf = await task.promise
      const viewport = (await pdf.getPage(1)).getViewport({ scale: 4 })
      const canvas = createCanvas(viewport.width, viewport.height)
      const context = canvas.getContext('2d')
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await (
        await pdf.getPage(1)
      ).render({
        canvasContext: context as unknown as CanvasRenderingContext2D,
        canvas: null,
        viewport,
        annotationMode: AnnotationMode.ENABLE,
      }).promise
      // between the first and the last leg everything is ink
      const { data } = context.getImageData(45 * 4, 41 * 4, 30 * 4, 4 * 4)
      let lightest = 0
      for (let i = 0; i < data.length; i += 4) lightest = Math.max(lightest, data[i]!)
      expect(lightest).toBeLessThan(40)
    } finally {
      await task.destroy()
    }
  })
})
