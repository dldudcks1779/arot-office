/**
 * Strokes the PC pen wrote one after another with the same tool, colour and width
 * go into one Ink annotation (spec S13 "groups"): the editor keeps a drawing per
 * stroke, and the save request joins them with the handwriting engine's grouping
 * plan (pause and distance limits, S19).
 *
 * Only new-format strokes this session wrote take part: an ink without a tool (the
 * old pen, AI drawings), a signature, a field-bound ink and a rewrite's drawings
 * stay one drawing each, so a request with none of them is the same list of the
 * same objects as before (spec S16 1).
 */
import { planGroups, type GroupStroke } from '@genoffice/ink-engine'
import type { DrawingInput } from '../../shared/ipc'
import type { InkDrawing } from './ink-stroke'

interface StrokeTiming {
  startMs: number
  endMs: number
}

/** Writing times by drawing object; drawings keep their object through undo and redo */
const timings = new WeakMap<object, StrokeTiming>()

/** Remember when a stroke was written (called as the stroke is committed) */
export function recordInkTiming(d: DrawingInput, startMs: number, endMs: number): void {
  timings.set(d, { startMs, endMs })
}

/** A drawing that stands for another (what an eraser left of it) keeps its writing time */
export function copyInkTiming(from: DrawingInput, to: DrawingInput): void {
  const time = timings.get(from)
  if (time) timings.set(to, { ...time })
}

const groupable = (d: DrawingInput): d is InkDrawing =>
  d.kind === 'ink' &&
  d.tool !== undefined &&
  d.replaces === undefined &&
  d.signature === undefined &&
  d.formFieldName === undefined &&
  timings.has(d)

function bounds(paths: readonly number[][]): [number, number, number, number] {
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of paths)
    for (let i = 0; i + 1 < p.length; i += 2) {
      x0 = Math.min(x0, p[i]!)
      x1 = Math.max(x1, p[i]!)
      y0 = Math.min(y0, p[i + 1]!)
      y1 = Math.max(y1, p[i + 1]!)
    }
  return Number.isFinite(x0) ? [x0, y0, x1, y1] : [0, 0, 0, 0]
}

function merge(group: readonly InkDrawing[]): InkDrawing {
  const first = group[0]!
  const out: InkDrawing = { ...first, paths: group.flatMap((d) => d.paths) }
  if (group.every((d) => d.widths?.length === d.paths.length))
    out.widths = group.flatMap((d) => d.widths!)
  else delete out.widths
  if (group.every((d) => d.outlines?.length === d.paths.length))
    out.outlines = group.flatMap((d) => d.outlines!)
  else delete out.outlines
  return out
}

/**
 * The request's drawings with grouped strokes joined; each group sits where its
 * first stroke was. `pageSize` gives a page's [width, height] in PDF points.
 */
export function groupInkForSave(
  inputs: readonly DrawingInput[],
  pageSize: (pageIndex: number) => [number, number],
): DrawingInput[] {
  const at: number[] = []
  const strokes: GroupStroke[] = []
  inputs.forEach((d, i) => {
    if (!groupable(d)) return
    const time = timings.get(d)!
    at.push(i)
    strokes.push({
      page: d.pageIndex,
      tool: d.tool!,
      color: d.color.join(','),
      width: d.width,
      startMs: time.startMs,
      endMs: time.endMs,
      rect: bounds(d.paths),
      pageSize: pageSize(d.pageIndex),
    })
  })
  if (strokes.length < 2) return [...inputs]
  const groups = planGroups(strokes).filter((g) => g.length > 1)
  if (groups.length === 0) return [...inputs]
  const replaced = new Map<number, InkDrawing | null>()
  for (const g of groups) {
    const members = g.map((k) => at[k]!).sort((a, b) => a - b)
    replaced.set(members[0]!, merge(members.map((i) => inputs[i] as InkDrawing)))
    for (const i of members.slice(1)) replaced.set(i, null)
  }
  const out: DrawingInput[] = []
  inputs.forEach((d, i) => {
    if (!replaced.has(i)) out.push(d)
    else {
      const m = replaced.get(i)
      if (m) out.push(m)
    }
  })
  return out
}
