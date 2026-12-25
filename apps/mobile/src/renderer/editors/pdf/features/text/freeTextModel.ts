// Pure rules of the annotation text box (spec S9, S12, S13): what [Text box] writes on empty
// page area is a FreeText annotation (a `freetext` drawing), not page text. A box typed in this
// session or saved in the file can be reopened to move it, widen it and change its text and
// style; emptying it deletes it. The layout (padding, line height, wrapping) is the PC's
// (apps/pdf/src/renderer/ink/ink-text.ts), which follows the save's writer
// (apps/pdf/src/main/freetext-annot.ts); only the measuring face is the phone's app font.
// No React here; useTextFeature.tsx owns the state and TextPageLayer.tsx draws it.
import {
  pdfToView,
  viewToPdf,
  type PageGeom,
} from '../../../../../../../pdf/src/renderer/annotations'
import { hexTo255, rgb255ToHex } from '../../../../../../../pdf/src/renderer/color-presets'
import type { LocalDrawing } from '../../../../../../../pdf/src/renderer/DrawLayer'
import type {
  LocalAnnotDelete,
  LocalAnnotMove,
} from '../../../../../../../pdf/src/renderer/edit-state'
import {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  MIN_FREETEXT_WIDTH,
  buildFreeText,
  freeTextLines,
  freeTextRoom,
  freeTextViewBox,
  newFreeTextBox,
  plainFreeText,
  type FreeTextDrawing,
  type TextMeasure,
} from '../../../../../../../pdf/src/renderer/ink/ink-text'
import {
  editTextBoxOps,
  isLockedTextBox,
  moveTextBoxOps,
  textBoxEditView,
  textBoxesOnPage,
  type TextBoxEdit,
  type TextBoxItem,
  type TextBoxStyle,
} from '../../../../../../../pdf/src/renderer/ink/ink-textbox'
import type { SavedFreeTextRead } from '../../../../../../../pdf/src/shared/saved-annots'
import { DEFAULT_TEXT_FONT, fontCss, isTextFontId, type TextFontId } from './textModel'

export {
  FREETEXT_LINE_HEIGHT,
  FREETEXT_PADDING,
  MIN_FREETEXT_WIDTH,
  editTextBoxOps,
  freeTextLines,
  freeTextViewBox,
  isLockedTextBox,
  moveTextBoxOps,
  plainFreeText,
  type FreeTextDrawing,
  type TextBoxEdit,
  type TextBoxItem,
  type TextBoxStyle,
}

/** A new annotation text box, or one reopened (`target`). */
export interface FreeTextDraft {
  readonly kind: 'freetext'
  readonly pageIndex: number
  /** Top-left corner of the box, page view units at 100% (the box stands upright on screen). */
  readonly at: [number, number]
  /**
   * The page as it was when `at` was taken. The page can turn or change its size under the open
   * box (an AI change taken back); the box then goes with its place on the page.
   */
  readonly geom?: PageGeom
  readonly value: string
  readonly fontSize: number
  /** CSS hex. */
  readonly color: string
  readonly font: TextFontId
  readonly bold: boolean
  /**
   * The box width in points: set by a width drag, or a reopened box's own when it was not simply
   * as wide as its text. Without one the box fits its longest line, up to the page's edge.
   */
  readonly widthPt?: number
  /** The box being changed; absent for a new one. */
  readonly target?: TextBoxItem
  /** `widthPt` as the box opened. */
  readonly openedWidthPt?: number
  /** Object number of the saved box `target` is an unsaved rewrite of. */
  readonly rewrites?: number
}

/** The pending edits text boxes are read from. */
export interface FreeTextEdits {
  readonly drawings: readonly LocalDrawing[]
  readonly annotDeletes: readonly LocalAnnotDelete[]
  readonly annotMoves?: readonly LocalAnnotMove[]
}

export type FreeTextStyle = Pick<FreeTextDraft, 'fontSize' | 'color' | 'font' | 'bold'>

/** CSS hex → the drawing's 0..1 color. */
export const hexToUnitRgb = (hex: string): [number, number, number] => {
  const [r, g, b] = hexTo255(hex)
  return [r / 255, g / 255, b / 255]
}

/** The drawing's 0..1 color → CSS hex. */
export const unitRgbToHex = (c: readonly number[]): string =>
  rgb255ToHex([(c[0] ?? 0) * 255, (c[1] ?? 0) * 255, (c[2] ?? 0) * 255])

/** A new box whose top-left corner is the tap. */
export function freeTextDraftAt(
  pageIndex: number,
  vx: number,
  vy: number,
  style: FreeTextStyle,
  geom?: PageGeom,
): FreeTextDraft {
  return {
    kind: 'freetext',
    pageIndex,
    at: [vx, vy],
    ...(geom ? { geom } : {}),
    value: '',
    ...style,
  }
}

/** How far a box may be from the width of its text and still count as fitted to it: the PC
    measures with another cut of the same faces. Below the slack every fitted box has. */
const FITTED_WIDTH_TOLERANCE = 0.05

/**
 * Reopen a box as it shows now: its place, width, text and style (a saved box may lie on its
 * side on a turned page, textBoxEditView).
 */
export function freeTextDraftOf(
  item: TextBoxItem,
  geom: PageGeom,
  edits?: FreeTextEdits,
): FreeTextDraft {
  const box = textBoxEditView(item, geom)
  const rewrites = edits && rewrittenObjNum(item, edits)
  const fitted: FreeTextDraft = {
    kind: 'freetext',
    pageIndex: item.pageIndex,
    at: [box.x, box.y],
    geom,
    value: item.text,
    fontSize: item.style.fontSize,
    color: unitRgbToHex(item.style.color),
    font: isTextFontId(item.style.font) ? item.style.font : DEFAULT_TEXT_FONT,
    bold: item.style.bold,
    openedWidthPt: box.widthPt,
    target: item,
    ...(rewrites !== undefined ? { rewrites } : {}),
  }
  // a box nobody widened goes on fitting its text, or a longer sentence would be squeezed into
  // the width of the old one
  const off = Math.abs(freeTextFrameOf(fitted, geom).widthPt - box.widthPt)
  return off <= box.widthPt * FITTED_WIDTH_TOLERANCE ? fitted : { ...fitted, widthPt: box.widthPt }
}

/** The delete and new-box halves of an unsaved rewrite share a key (spec S13). */
function rewrittenObjNum(item: TextBoxItem, edits: FreeTextEdits): number | undefined {
  const { source } = item
  if (source.kind !== 'pending') return undefined
  const input = edits.drawings.find((d) => d.id === source.id)?.input
  const key = input?.kind === 'freetext' ? input.replaces : undefined
  if (key === undefined) return undefined
  return edits.annotDeletes.find((d) => d.replaceKey === key)?.annot.objNum
}

/**
 * The box a reopened draft changes, as the document has it now: it may have been moved,
 * rewritten or taken away since it was opened. Undefined when it is gone, and what was typed
 * then makes a new box.
 */
export function freeTextTargetNow(
  d: FreeTextDraft,
  items: readonly TextBoxItem[],
  edits: FreeTextEdits,
): TextBoxItem | undefined {
  if (!d.target) return undefined
  const { key, source } = d.target
  const same = items.find((i) => i.key === key)
  if (same) return same
  const objNum = source.kind === 'saved' ? source.annot.objNum : d.rewrites
  if (objNum === undefined) return undefined
  return items.find((i) => i.key === `S${objNum}` || rewrittenObjNum(i, edits) === objNum)
}

/** A box with replies only moves or goes as a whole (spec S12, S13): it opens to be read or deleted. */
export const freeTextLocked = (d: FreeTextDraft): boolean =>
  d.target?.source.kind === 'saved' && d.target.source.annot.hasReplies

export const freeTextStyleOf = (d: FreeTextDraft): TextBoxStyle => ({
  font: d.font,
  fontSize: d.fontSize,
  bold: d.bold,
  color: hexToUnitRgb(d.color),
})

const measureCtx: { ctx: CanvasRenderingContext2D | null } = { ctx: null }

/**
 * Text width in points for a box style, measured in the phone's app font (the face the save
 * embeds for these ids); a rough guess where there is no 2D canvas.
 */
export function freeTextMeasure(font: TextFontId, bold: boolean, fontSize: number): TextMeasure {
  if (!measureCtx.ctx && typeof document !== 'undefined') {
    try {
      measureCtx.ctx = document.createElement('canvas').getContext('2d')
    } catch {
      measureCtx.ctx = null
    }
  }
  const ctx = measureCtx.ctx
  if (!ctx) return (s) => [...s].length * fontSize * 0.6
  const spec = `${bold ? 'bold ' : ''}${fontSize}px ${fontCss(font) ?? 'sans-serif'}`
  return (s) => {
    ctx.font = spec
    return ctx.measureText(s).width
  }
}

const measureOf = (d: FreeTextDraft): TextMeasure => freeTextMeasure(d.font, d.bold, d.fontSize)

/** The box the draft commits to, and whether its text wraps inside it. */
function layoutOf(
  d: FreeTextDraft,
  geom: PageGeom,
): { rect: [number, number, number, number]; wraps: boolean } {
  const moved = d.geom !== undefined && !sameGeom(d.geom, geom)
  return newFreeTextBox({
    at: moved ? carriedCorner(d, d.geom!, geom) : d.at,
    text: d.value,
    fontSize: d.fontSize,
    measure: measureOf(d),
    geom,
    placed: moved || d.target !== undefined,
    ...(d.widthPt !== undefined ? { width: d.widthPt } : {}),
  })
}

const sameGeom = (a: PageGeom, b: PageGeom): boolean =>
  a.pw === b.pw &&
  a.ph === b.ph &&
  a.rot === b.rot &&
  (a.x0 ?? 0) === (b.x0 ?? 0) &&
  (a.y0 ?? 0) === (b.y0 ?? 0)

/** Where the box starts on the page as it is now: about the same middle, as a turn does with a
    box in the document (edit-ops rotatePages). */
function carriedCorner(d: FreeTextDraft, from: PageGeom, to: PageGeom): [number, number] {
  const { rect } = layoutOf(d, from)
  const { w, h } = freeTextViewBox(rect, from)
  const [cx, cy] = pdfToView(to, (rect[0] + rect[2]) / 2, (rect[1] + rect[3]) / 2)
  return [cx - w / 2, cy - h / 2]
}

/** The box (PDF user space) the draft commits to. */
export const freeTextRectOf = (
  d: FreeTextDraft,
  geom: PageGeom,
): [number, number, number, number] => layoutOf(d, geom).rect

/** The box being typed in as it stands on screen (view units at 100%). */
export interface FreeTextFrame {
  readonly x: number
  readonly y: number
  readonly h: number
  readonly widthPt: number
  readonly wraps: boolean
  /** Widest the box can be without running off the page, in points. */
  readonly maxWidthPt: number
}

export function freeTextFrameOf(d: FreeTextDraft, geom: PageGeom): FreeTextFrame {
  const { rect, wraps } = layoutOf(d, geom)
  const { x, y, h, widthPt } = freeTextViewBox(rect, geom)
  return { x, y, h, widthPt, wraps, maxWidthPt: freeTextRoom(x, geom) }
}

/** The draft placed on the page as it is now: what is typed next grows from where the box shows. */
export function freeTextOn(d: FreeTextDraft, geom: PageGeom): FreeTextDraft {
  if (!d.geom || sameGeom(d.geom, geom)) return d
  const { x, y } = freeTextFrameOf(d, geom)
  return { ...d, at: [x, y], geom }
}

/** The draft with a width the person set, from the corner the box is shown at. */
export function freeTextWithWidth(
  d: FreeTextDraft,
  widthPt: number,
  geom: PageGeom,
): FreeTextDraft {
  const { x, y } = freeTextFrameOf(d, geom)
  return { ...d, widthPt, at: [x, y], geom }
}

/** The `freetext` drawing of a new box; null when it holds only whitespace. */
export function newFreeTextDrawing(d: FreeTextDraft, geom: PageGeom): FreeTextDrawing | null {
  return buildFreeText({
    pageIndex: d.pageIndex,
    text: d.value,
    rect: freeTextRectOf(d, geom),
    fontSize: d.fontSize,
    color: hexToUnitRgb(d.color),
    bold: d.bold,
    font: d.font,
  })
}

const sameStyle = (a: TextBoxStyle, b: TextBoxStyle): boolean =>
  a.font === b.font &&
  a.fontSize === b.fontSize &&
  a.bold === b.bold &&
  a.color.every((v, i) => Math.abs(v - (b.color[i] ?? 0)) < 0.5 / 255)

/** A reopened box whose text, style and width are all as they were. */
export function freeTextDraftUnchanged(d: FreeTextDraft, geom: PageGeom): boolean {
  const target = d.target
  if (!target) return false
  const width = d.openedWidthPt ?? freeTextViewBox(target.rect, geom).widthPt
  return (
    d.value === target.text &&
    sameStyle(freeTextStyleOf(d), target.style) &&
    (d.widthPt === undefined || Math.abs(d.widthPt - width) < 0.01)
  )
}

/** The change a reopened box's draft makes (empty text deletes the box). */
export function freeTextEditOf(d: FreeTextDraft, geom: PageGeom): TextBoxEdit {
  return editTextBoxOps(d.target!, {
    text: d.value,
    rect: freeTextRectOf(d, geom),
    style: freeTextStyleOf(d),
  })
}

/** The text boxes of a page as they show now: pending ones and the saved ones left in place. */
export function freeTextBoxesOn(
  pageIndex: number,
  edits: FreeTextEdits,
  saved: readonly SavedFreeTextRead[],
): TextBoxItem[] {
  return textBoxesOnPage({
    pageIndex,
    drawings: edits.drawings,
    savedAnnots: saved,
    annotDeletes: edits.annotDeletes,
    annotMoves: edits.annotMoves ?? [],
  })
}

/** The PDF-space shift of a drag of (dx, dy) CSS px on a page drawn at `scale` (PC App.tsx). */
export function dragToPdf(geom: PageGeom, scale: number, dx: number, dy: number): [number, number] {
  const [ax, ay] = viewToPdf(geom, 0, 0)
  const [bx, by] = viewToPdf(geom, dx / scale, dy / scale)
  return [bx - ax, by - ay]
}
