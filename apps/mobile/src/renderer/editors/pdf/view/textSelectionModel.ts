import {
  geomDispSize,
  pdfToView,
  viewToPdf,
  type PageGeom,
} from '../../../../../../pdf/src/renderer/annotations'
import type { SelectionEdge } from '../../hwpPageSelectionModel'
import {
  caretAt,
  runLocalPoint,
  runPdfPoint,
  type TextCaret,
  type TextRun,
} from '../features/annot/textRuns'

export interface PdfTextRange {
  readonly start: TextCaret
  readonly end: TextCaret
}

export interface PdfSelectedText {
  readonly pageIndex: number
  readonly at: readonly [number, number]
  readonly text: string
  readonly quads: number[][]
}

export interface PdfSelectionAction {
  readonly id: string
  readonly label: string
  /** Listed behind the menu's [More] instead of on its first line. */
  readonly more?: boolean
  run(selection: PdfSelectedText): void | Promise<void>
}

/** Space kept between the menu and the selected text, and from the layer's edges (px). */
const MENU_GAP = 8
/** Room left under the selection for the drop-shaped handles (px). */
const HANDLE_ROOM = 28

/**
 * The menu's top edge in the layer: above the selected text when it fits there, else
 * under it (past the handles) when that fits above `bottomReserve`, else on whichever
 * side has more room. It never covers the text unless neither side has any room.
 */
export function selectionMenuTop(
  edges: { readonly top: number; readonly bottom: number },
  height: number,
  menuHeight: number,
  bottomReserve = 0,
): number {
  const floor = height - bottomReserve - MENU_GAP - menuHeight
  const above = edges.top - MENU_GAP - menuHeight
  const below = edges.bottom + HANDLE_ROOM
  if (above >= MENU_GAP) return above
  if (below <= floor) return below
  const roomAbove = edges.top - MENU_GAP
  const roomBelow = floor + menuHeight - edges.bottom
  return Math.max(MENU_GAP, Math.min(floor, roomAbove >= roomBelow ? above : below))
}

const words =
  typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'word' })
    : null
const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter() : null
const compare = (a: TextCaret, b: TextCaret) => a.run - b.run || a.offset - b.offset

export function wordAt(runs: readonly TextRun[], x: number, y: number): PdfTextRange | null {
  const caret = caretAt(runs, x, y, 0)
  if (!caret) return null
  const run = runs[caret.run]!
  const [u] = runLocalPoint(run, x, y)
  const offset = Math.max(
    0,
    Math.min(run.str.length - 1, Math.floor((u / run.width) * run.str.length)),
  )
  const word = words?.segment(run.str).containing(offset)
  if (word?.isWordLike) {
    return {
      start: { run: caret.run, offset: word.index },
      end: { run: caret.run, offset: word.index + word.segment.length },
    }
  }
  if (word && !word.segment.trim()) return null
  const token = [...run.str.matchAll(/\S+/gu)].find(
    (match) => offset >= match.index && offset < match.index + match[0].length,
  )
  if (!token) return null
  const character = word && graphemes?.segment(run.str).containing(offset)
  const start = character ? character.index : token.index
  const end = start + (character ? character.segment.length : token[0].length)
  return { start: { run: caret.run, offset: start }, end: { run: caret.run, offset: end } }
}

export function selectionCaret(runs: readonly TextRun[], x: number, y: number): TextCaret | null {
  const caret = caretAt(runs, x, y)
  if (!caret) return null
  const run = runs[caret.run]!
  const cluster = graphemes?.segment(run.str).containing(caret.offset)
  if (!cluster || caret.offset === cluster.index) return caret
  const end = cluster.index + cluster.segment.length
  return {
    run: caret.run,
    offset: caret.offset - cluster.index < end - caret.offset ? cluster.index : end,
  }
}

export function extendWord(word: PdfTextRange, caret: TextCaret): PdfTextRange {
  if (compare(caret, word.start) < 0) return { ...word, start: caret }
  if (compare(caret, word.end) > 0) return { ...word, end: caret }
  return word
}

export function moveSelectionEdge(
  range: PdfTextRange,
  edge: 'start' | 'end',
  caret: TextCaret,
): PdfTextRange {
  const other = range[edge === 'start' ? 'end' : 'start']
  const order = compare(caret, other)
  if ((edge === 'start' && order >= 0) || (edge === 'end' && order <= 0)) return range
  return { ...range, [edge]: caret }
}

export function allTextRange(runs: readonly TextRun[]): PdfTextRange | null {
  const last = runs.at(-1)
  return last
    ? { start: { run: 0, offset: 0 }, end: { run: runs.length - 1, offset: last.str.length } }
    : null
}

export function rangeText(runs: readonly TextRun[], { start, end }: PdfTextRange): string {
  let text = ''
  for (let i = start.run; i <= end.run; i++) {
    const run = runs[i]!
    text += run.str.slice(
      i === start.run ? start.offset : 0,
      i === end.run ? end.offset : undefined,
    )
    if (i < end.run && run.hasEOL) text += '\n'
  }
  return text
}

export function selectionEdge(
  runs: readonly TextRun[],
  caret: TextCaret,
  geom: PageGeom,
  box: DOMRect,
): SelectionEdge {
  const run = runs[caret.run]!
  const u = (run.width * caret.offset) / run.str.length
  const [tx, ty] = pdfToClient(geom, box, runPdfPoint(run, u, run.ascent))
  const [bx, by] = pdfToClient(geom, box, runPdfPoint(run, u, run.ascent - run.height))
  return { x: (tx + bx) / 2, top: Math.min(ty, by), bottom: Math.max(ty, by) }
}

export function clientToPdf(geom: PageGeom, box: DOMRect, x: number, y: number) {
  const scale = box.width / geomDispSize(geom).width
  return viewToPdf(geom, (x - box.left) / scale, (y - box.top) / scale)
}

function pdfToClient(geom: PageGeom, box: DOMRect, [x, y]: readonly [number, number]) {
  const scale = box.width / geomDispSize(geom).width
  const [vx, vy] = pdfToView(geom, x, y)
  return [box.left + vx * scale, box.top + vy * scale] as const
}
