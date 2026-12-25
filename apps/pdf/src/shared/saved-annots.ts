/**
 * The read model of saved annotations the ink tools can edit (spec S12, S11, S13
 * "margins"): for each asked page, its pen (Ink), shape (Square, Circle, Line,
 * Polygon, PolyLine) and text-box (FreeText) annotations in a shape the screen
 * can redraw and edit, plus the page's margin record.
 *
 * Every coordinate is PDF user space of the page as stored (y up, /Rotate not
 * applied): the screen turns it into view space like any other annotation.
 * Only indirect annotations are listed, because deleting, moving and rewriting
 * address an annotation by its object number.
 *
 * The PC main process answers it on the `pdf:saved-annots` channel; the phone's
 * engine worker answers the same shape (`readSavedAnnots`). Both run
 * apps/pdf/src/main/read-editable-annots.ts.
 */
import type { FreeTextFontId, InkTool } from './ipc'

export { isLockedAnnot } from '@genoffice/pdf-ops/locked-annot'

export type Rgb = [number, number, number]

/** [x1, y1, x2, y2] in PDF user space */
export type PdfRect = [number, number, number, number]

/** Fields every editable saved annotation carries */
export interface SavedAnnotCommon {
  /** 0-based original page index */
  pageIndex: number
  /** PDF object number (pdf.js annotation id "123R" → 123) */
  objNum: number
  /** /Rect as stored (Ink keeps its corner order; shapes and text boxes are normalized) */
  rect: PdfRect
  /** Another annotation on the page replies to this one (/IRT): whole delete only (spec S13) */
  hasReplies: boolean
  /**
   * A signature the eraser and lasso leave alone (spec S12 "signature"):
   * /GenOfficeSignature true, or bound to a signature field (/GenOfficeFormField)
   */
  signature: boolean
  /** isLockedAnnot: the tools leave it alone, and the edit ops refuse it */
  locked?: true
  /** /T text as stored (a rewrite copies it unchanged); absent when there is none */
  authorRaw?: string
  /** /CreationDate string as stored; absent when there is none */
  creationDateRaw?: string
}

/** A saved pen stroke group (Ink). `ours` is the verdict of spec S12. */
export interface SavedInkRead extends SavedAnnotCommon {
  type: 'ink'
  /** /InkList: one flat [x1,y1,x2,y2,…] array per stroke */
  paths: number[][]
  color: Rgb
  /** Base width: /BS /W, else /Border's width, else 1 */
  width: number
  /** /GenOfficeInk /Tool when `ours`; otherwise 'ballpoint' */
  tool: InkTool
  /** Per-point widths, only when `ours` and they fit /InkList (fountain pen pressure) */
  widths?: number[][]
  /** This app's handwriting: /GenOfficeInk with a matching fingerprint */
  ours: boolean
  /** /IT /InkHighlight (a hand highlighter stroke) */
  inkHighlight: boolean
  /** /CA when it is below 1 (a highlighter's see-through stroke), else what the appearance sets */
  opacity?: number
  /** Without such a /CA: the appearance multiplies or darkens, so the text below shows through */
  blended?: true
}

export type SavedShapeSubtype = 'square' | 'circle' | 'line' | 'polygon' | 'polyline'

/** A saved shape (Square, Circle, Line, Polygon, PolyLine) */
export interface SavedShapeRead extends SavedAnnotCommon {
  type: SavedShapeSubtype
  /** /C (the stroke); null when the file has none (no stroke) */
  color: Rgb | null
  /** /IC (the fill of a square, circle, polygon or line ending); null when none */
  interiorColor: Rgb | null
  /** /BS /W, else /Border's width, else 1 */
  width: number
  /**
   * The drawn geometry:
   * - square, circle: the shape's box [x1,y1,x2,y2] (the stroke's centre line):
   *   /Rect inset by /RD when the file has it, else the path its appearance draws
   *   (exactly the box this app's writer was given, so a rewrite keeps the size),
   *   else /Rect inset by half the width
   * - line: /L [x1,y1,x2,y2]
   * - polygon, polyline: /Vertices [x1,y1,x2,y2,…]
   */
  points: number[]
  /** /LE of a line or polyline: the start and end line-ending names (e.g. 'OpenArrow') */
  lineEndings?: [string, string]
  /** /CA when it is below 1 */
  opacity?: number
  /** /Contents, when there is any (a measurement line keeps its label there) */
  contents?: string
  /** A measuring line of this app: its appearance draws `contents` as the label */
  measure?: true
}

/** Style this app's writer left in /GenOfficeText */
export interface SavedFreeTextOwnStyle {
  font: FreeTextFontId
  bold: boolean
  fontSize: number
  color: Rgb
}

/** A saved text box (FreeText) */
export interface SavedFreeTextRead extends SavedAnnotCommon {
  type: 'freetext'
  /** /Contents ('' when absent) */
  text: string
  /** A valid /GenOfficeText; null for other apps' boxes */
  ours: SavedFreeTextOwnStyle | null
  /** What /DA says (other apps' style); null where it says nothing usable */
  da: { fontSize: number | null; color: Rgb | null }
  /**
   * The page rotation its lines stand upright on, when not 0: the turn of its appearance, else
   * its /Rotate. It keeps this when its page is turned, and lies on its side there.
   */
  textRotation?: 90 | 180 | 270
}

export type SavedEditableAnnot = SavedInkRead | SavedShapeRead | SavedFreeTextRead

/**
 * The pen a rewrite of a saved annotation writes with (spec S12), shared by the PC eraser and
 * the phone's eraser and lasso. This app's ink keeps its pen; a shape that is cut becomes
 * ballpoint ink. Another app's ink is the highlighter when the file says so (/IT) or when it
 * is see-through (by opacity or by blending): the save contract has no opacity, and a solid
 * line would hide the text the stroke was laid over.
 */
export function rewriteInkTool(annot: SavedEditableAnnot): InkTool {
  if (annot.type !== 'ink') return 'ballpoint'
  if (annot.ours) return annot.tool
  const seeThrough = annot.blended || (annot.opacity !== undefined && annot.opacity < 1)
  return annot.inkHighlight || seeThrough ? 'highlighter' : 'ballpoint'
}

/** The /GenOfficeOriginalBox record of a page grown by "add margin" */
export interface SavedOriginalBox {
  /** The MediaBox before growing */
  mediaBox: PdfRect
  /** The CropBox before growing; null when the page had none */
  cropBox: PdfRect | null
  /** The MediaBox right after growing */
  expanded: PdfRect
}

/** An annotation lying (partly) in a grown page's margin, of any subtype */
export interface SavedMarginAnnot {
  /** Object number; null for an annotation stored directly in /Annots (not addressable) */
  objNum: number | null
  /** The PDF subtype name as stored, e.g. 'Ink', 'Text', 'Stamp' */
  subtype: string
  rect: PdfRect
  /** isLockedAnnot */
  locked?: true
}

/** One asked page */
export interface SavedPageAnnots {
  pageIndex: number
  /** In /Annots order */
  annots: SavedEditableAnnot[]
  /** The margin record; null when the page was never grown */
  originalBox: SavedOriginalBox | null
  /**
   * The page has a record but its MediaBox is no longer the recorded one (another
   * app resized the page): "remove margin" is not offered (spec S13 "margins")
   */
  marginBoxChanged: boolean
  /**
   * Annotations whose /Rect reaches past an edge the margin moved: what "remove margin"
   * lists first (spec S11). One that sticks out over another edge of the paper is not in it.
   * Empty when the page has no record. Popups are left out (they go with their parent).
   */
  marginAnnots: SavedMarginAnnot[]
}

/** The PC channel's request (`pdf:saved-annots`) */
export interface SavedAnnotsRequest {
  /** A file granted to the asking view */
  path: string
  /** 0-based original page indexes to read (the visible pages and their neighbours) */
  pages: number[]
  /**
   * The session's user password of a protected file (the one a save sends as
   * `decryption.userPassword`); without it a protected file answers no pages
   */
  password?: string
}
