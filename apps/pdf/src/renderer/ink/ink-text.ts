/**
 * The PC [Annotation text box] (spec S9, S14): typed text saved as a FreeText
 * annotation, apart from [Add text], which still writes page text. The box is laid
 * out upright on the screen; on a rotated page the save turns its appearance to
 * match (freetext-annot.ts).
 */
import { pdfToView, viewToPdf } from '../annotations'
import type { PageGeom } from '../annotations'
import { wrapTextMeasured } from '../text-wrap'
import { geomDispSize } from '../../shared/page-geom'
import { EDIT_FONTS, type DrawingInput, type FreeTextFontId } from '../../shared/ipc'

export type FreeTextDrawing = Extract<DrawingInput, { kind: 'freetext' }>

/** Inner padding and line height of the saved appearance (freetext-annot.ts) */
export const FREETEXT_PADDING = 2
export const FREETEXT_LINE_HEIGHT = 1.2

/** Room for the save's own font metrics, which differ a little from the browser's */
const WIDTH_SLACK = 1.08

/** Narrowest box a width drag leaves, in points */
export const MIN_FREETEXT_WIDTH = 16

/** Room a new box keeps to the right page edge, in ems: a tap nearer the edge starts it further left */
const MIN_ROOM_EM = 6

const LINE_BREAKS = /\r\n?|[\u2028\u2029]/g
const ODD_SPACES = /[\t\v\f\u1680\u2000-\u200a\u202f\u205f]/g
const ZERO_WIDTH = /[\u200b\u2060\ufeff]/g

/**
 * Text as a box keeps it: `\n` line breaks, and pasted tabs and narrow spaces as plain spaces.
 * The save draws a box only when one font has every character, and fonts leave these out; the
 * line wrapping draws any of them as one space anyway.
 */
export function plainFreeText(text: string): string {
  return text.replace(LINE_BREAKS, '\n').replace(ODD_SPACES, ' ').replace(ZERO_WIDTH, '')
}

/**
 * The box (PDF user space) for text whose top-left sits at `at` (view units at 100%),
 * given each line's measured width at `fontSize` points.
 */
export function freeTextBox({
  at,
  lineWidths,
  fontSize,
  geom,
}: {
  at: [number, number]
  lineWidths: readonly number[]
  fontSize: number
  geom: PageGeom
}): [number, number, number, number] {
  const unit = geom.userUnit ?? 1
  const widest = Math.max(fontSize, ...lineWidths)
  const w = (widest * WIDTH_SLACK + FREETEXT_PADDING * 2 + 2) * unit
  const h =
    (Math.max(1, lineWidths.length) * fontSize * FREETEXT_LINE_HEIGHT + FREETEXT_PADDING * 2) * unit
  const [ax, ay] = viewToPdf(geom, at[0], at[1])
  const [bx, by] = viewToPdf(geom, at[0] + w, at[1] + h)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
}

/** The request's text box; null when the text is only whitespace */
export function buildFreeText(d: {
  pageIndex: number
  text: string
  rect: [number, number, number, number]
  fontSize: number
  color: [number, number, number]
  bold: boolean
  font: FreeTextFontId
}): FreeTextDrawing | null {
  const text = plainFreeText(d.text).trimEnd()
  if (text.trim() === '') return null
  return {
    kind: 'freetext',
    pageIndex: d.pageIndex,
    rect: d.rect,
    text,
    fontSize: d.fontSize,
    color: d.color,
    bold: d.bold,
    font: d.font,
  }
}

/** Width of a string at the box's size, in points */
export type TextMeasure = (s: string) => number

/**
 * The lines the save lays a box's text out in: each paragraph wrapped to the inner
 * width (wrapTextMeasured, the writer's own rule), an empty paragraph kept as a line.
 */
export function freeTextLines(text: string, widthPt: number, measure: TextMeasure): string[] {
  const inner = Math.max(1, widthPt - 2 * FREETEXT_PADDING)
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .flatMap((p) => (p.trim() ? wrapTextMeasured(p, inner, measure) : ['']))
}

/** A box `width` points wide whose top-left is at `at` (view units at 100%), tall enough for `lineCount` lines */
export function freeTextBoxWithWidth({
  at,
  width,
  lineCount,
  fontSize,
  geom,
}: {
  at: [number, number]
  width: number
  lineCount: number
  fontSize: number
  geom: PageGeom
}): [number, number, number, number] {
  const unit = geom.userUnit ?? 1
  const h = (Math.max(1, lineCount) * fontSize * FREETEXT_LINE_HEIGHT + FREETEXT_PADDING * 2) * unit
  const [ax, ay] = viewToPdf(geom, at[0], at[1])
  const [bx, by] = viewToPdf(geom, at[0] + width * unit, at[1] + h)
  return [Math.min(ax, bx), Math.min(ay, by), Math.max(ax, bx), Math.max(ay, by)]
}

/** A box's upright place on screen (view units at 100%) and its width in points */
export function freeTextViewBox(
  rect: readonly number[],
  geom: PageGeom,
): { x: number; y: number; w: number; h: number; widthPt: number } {
  const [ax, ay] = pdfToView(geom, rect[0]!, rect[1]!)
  const [bx, by] = pdfToView(geom, rect[2]!, rect[3]!)
  const w = Math.abs(bx - ax)
  return {
    x: Math.min(ax, bx),
    y: Math.min(ay, by),
    w,
    h: Math.abs(by - ay),
    widthPt: w / (geom.userUnit ?? 1),
  }
}

/** Where a box asked for at `at` starts: its first line and `room` points of width fit on the page */
function freeTextStart(
  at: readonly [number, number],
  room: number,
  fontSize: number,
  geom: PageGeom,
): [number, number] {
  const unit = geom.userUnit ?? 1
  const page = geomDispSize(geom)
  const line = (fontSize * FREETEXT_LINE_HEIGHT + FREETEXT_PADDING * 2) * unit
  return [
    Math.max(0, Math.min(at[0], page.width - room * unit)),
    Math.max(0, Math.min(at[1], page.height - line)),
  ]
}

/** Widest a box starting at view `x` may be without running off the page, in points */
export function freeTextRoom(x: number, geom: PageGeom): number {
  return Math.max(MIN_FREETEXT_WIDTH, (geomDispSize(geom).width - x) / (geom.userUnit ?? 1))
}

/**
 * The box of a new text box: as wide as its longest line, up to the page's right edge, or
 * `width` points when the person set one. Text that reaches the edge wraps there (`wraps`), a
 * box started too near the edge starts further in, and one that grows past the bottom edge
 * moves up, so nothing typed ends outside the page.
 *
 * `placed`: the box is on the page already. It stays where it is as long as it fits there.
 */
export function newFreeTextBox(d: {
  at: [number, number]
  text: string
  fontSize: number
  measure: TextMeasure
  geom: PageGeom
  width?: number
  placed?: boolean
}): { rect: [number, number, number, number]; wraps: boolean } {
  const { fontSize, measure, geom } = d
  const text = plainFreeText(d.text).trimEnd()
  const lineWidths = text.split('\n').map(measure)
  const boxAt = (at: [number, number]) => freeTextBox({ at, lineWidths, fontSize, geom })
  const fitted = freeTextViewBox(boxAt(d.at), geom).widthPt
  const minRoom = fontSize * MIN_ROOM_EM
  // a placed box wider than the page (another app's) is laid out as wide as the page
  const set = d.width !== undefined && d.placed ? Math.min(d.width, freeTextRoom(0, geom)) : d.width
  const start = freeTextStart(
    d.at,
    d.placed ? (set ?? Math.min(fitted, minRoom)) : minRoom,
    fontSize,
    geom,
  )
  const width = set ?? freeTextRoom(start[0], geom)
  const wraps = set !== undefined || fitted > width + 1e-6
  const lineCount = wraps ? freeTextLines(text, width, measure).length : 0
  const layOut = wraps
    ? (at: [number, number]) => freeTextBoxWithWidth({ at, width, lineCount, fontSize, geom })
    : boxAt
  const rect = layOut(start)
  const over = start[1] + freeTextViewBox(rect, geom).h - geomDispSize(geom).height
  if (over <= 1e-6) return { rect, wraps }
  return { rect: layOut([start[0], Math.max(0, start[1] - over)]), wraps }
}

let measureCtx: CanvasRenderingContext2D | null | undefined

/** Text width in points for a box style: the browser's canvas, or a rough guess without one */
export function freeTextMeasure(
  font: FreeTextFontId,
  bold: boolean,
  fontSize: number,
): TextMeasure {
  if (measureCtx === undefined) {
    try {
      measureCtx =
        typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')
    } catch {
      measureCtx = null
    }
  }
  const ctx = measureCtx
  if (!ctx) return (s) => [...s].length * fontSize * 0.6
  const css = EDIT_FONTS.find((f) => f.id === font)?.css ?? 'sans-serif'
  const spec = `${bold ? 'bold ' : ''}${fontSize}px ${css}`
  return (s) => {
    ctx.font = spec
    return ctx.measureText(s).width
  }
}
