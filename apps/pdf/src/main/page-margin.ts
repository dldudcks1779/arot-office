/**
 * Page margins (spec S11, S13 "margins"): grow a page on the side it is shown on,
 * remember the original boxes in /GenOfficeOriginalBox, and put them back later.
 *
 * Works on pdf-lib pages only, so it runs in the PC main process and in the
 * phone's engine worker alike. The save (save-pdf.ts) applies a request's page
 * rotation before calling in here: a margin that names no page-box edge goes on
 * the side shown after the final /Rotate.
 */
import {
  PDFArray,
  PDFDict,
  PDFName,
  PDFNull,
  PDFNumber,
  type PDFObject,
  type PDFPage,
  type PDFPageLeaf,
} from 'pdf-lib'
import {
  GENOFFICE_INK_KEYS,
  type PageBoxEdge,
  type PageMarginInput,
  type PageMarginSide,
} from '../shared/ipc'

/** A page box as written: [x1 y1 x2 y2], not necessarily normalized */
export type PdfBox = [number, number, number, number]

/** The /GenOfficeOriginalBox record of a grown page */
export interface OriginalPageBox {
  /** The MediaBox before growing (as it was written, inherited or not) */
  mediaBox: PdfBox
  /** The CropBox before growing; null when the page had none */
  cropBox: PdfBox | null
  /** The MediaBox right after growing: a different one means another app resized the page */
  expanded: PdfBox
}

export type RemoveMarginResult =
  | { ok: true }
  /** not-expanded: no record on the page; box-changed: the MediaBox is no longer /Expanded */
  | { ok: false; reason: 'not-expanded' | 'box-changed' }

/** Margin widths the screen offers, as a share of the shown page width, on either side */
export const MARGIN_STEPS = [0.25, 0.5, 1] as const
export type MarginStep = (typeof MARGIN_STEPS)[number]

/** Largest margin the save contract accepts (setPageMargin, the PDF user-space limit) */
const MAX_MARGIN = 14400

/** Box comparison slack: written numbers round-trip through decimal text */
const BOX_EPSILON = 0.001

/** Rect-in-box slack, so float noise on an edge does not count as "in the margin" */
const RECT_EPSILON = 0.01

const ORIGINAL_BOX = PDFName.of(GENOFFICE_INK_KEYS.originalBox)
const MEDIA_BOX = PDFName.of('MediaBox')
const CROP_BOX = PDFName.of('CropBox')
const EXPANDED = PDFName.of('Expanded')

const round2 = (v: number): number => Math.round(v * 100) / 100

/**
 * The margin in points for one of MARGIN_STEPS, right or bottom. `shownWidth` is the page
 * width as displayed (after /Rotate). Rounded to a hundredth and kept within (0, 14400].
 */
export function marginAmountForStep(step: MarginStep, shownWidth: number): number {
  return Math.min(MAX_MARGIN, Math.max(0.01, round2(shownWidth * step)))
}

function readBoxValue(page: PDFPage, value: PDFObject | undefined): PdfBox | null {
  if (value === undefined) return null
  const arr = page.doc.context.lookup(value)
  if (!(arr instanceof PDFArray) || arr.size() !== 4) return null
  const nums: number[] = []
  for (let i = 0; i < 4; i++) {
    const n = arr.lookup(i)
    if (!(n instanceof PDFNumber)) return null
    nums.push(n.asNumber())
  }
  return nums as PdfBox
}

/** The value a page would inherit for `name` from its /Pages ancestors (not its own) */
function inheritedValue(leaf: PDFPageLeaf, name: PDFName): PDFObject | undefined {
  let found: PDFObject | undefined
  let self = true
  leaf.ascend((node) => {
    if (self) {
      self = false
      return
    }
    if (found === undefined) found = node.get(name)
  })
  return found
}

const sameBox = (a: PdfBox | null, b: PdfBox | null): boolean =>
  a !== null && b !== null && a.every((v, i) => Math.abs(v - b[i]!) <= BOX_EPSILON)

const normalized = ([x1, y1, x2, y2]: PdfBox): PdfBox => [
  Math.min(x1, x2),
  Math.min(y1, y2),
  Math.max(x1, x2),
  Math.max(y1, y2),
]

/** /Rotate as one of 0, 90, 180, 270 (clockwise, as shown) */
function shownRotation(page: PDFPage): 0 | 90 | 180 | 270 {
  const angle = page.getRotation().angle
  const quarter = (((Math.round(angle / 90) % 4) + 4) % 4) as 0 | 1 | 2 | 3
  return ([0, 90, 180, 270] as const)[quarter]
}

/**
 * Index into a normalized box of the edge shown on `side`, and the direction it
 * moves to grow: +1 for x2/y2, -1 for x1/y1. /Rotate turns the page clockwise.
 */
function grownEdge(rotation: 0 | 90 | 180 | 270, side: PageMarginSide): [number, 1 | -1] {
  const right: Record<typeof rotation, [number, 1 | -1]> = {
    0: [2, 1], // right edge
    90: [3, 1], // the top edge is shown on the right
    180: [0, -1], // the left edge
    270: [1, -1], // the bottom edge
  }
  const bottom: Record<typeof rotation, [number, 1 | -1]> = {
    0: [1, -1], // bottom edge
    90: [2, 1], // the right edge is shown at the bottom
    180: [3, 1], // the top edge
    270: [0, -1], // the left edge
  }
  return (side === 'right' ? right : bottom)[rotation]
}

/** The same for an edge named in the request */
const NAMED_EDGE: Readonly<Record<PageBoxEdge, [number, 1 | -1]>> = {
  x1: [0, -1],
  y1: [1, -1],
  x2: [2, 1],
  y2: [3, 1],
}

function grow(box: PdfBox, edge: [number, 1 | -1], amount: number): PdfBox {
  const out = normalized(box)
  out[edge[0]] = round2(out[edge[0]]! + edge[1] * amount)
  return out
}

/** The part of a page viewers show: its CropBox, as far as the MediaBox reaches */
function visiblePart(media: PdfBox, crop: PdfBox | null): PdfBox {
  const m = normalized(media)
  if (!crop) return m
  const c = normalized(crop)
  const both: PdfBox = [
    Math.max(m[0], c[0]),
    Math.max(m[1], c[1]),
    Math.min(m[2], c[2]),
    Math.min(m[3], c[3]),
  ]
  return both[0] < both[2] && both[1] < both[3] ? both : m
}

/** The box of the page viewers show now, normalized; null without a readable MediaBox */
export function visibleBoxOf(page: PDFPage): PdfBox | null {
  const media = readBoxValue(page, page.node.getInheritableAttribute(MEDIA_BOX))
  const crop = readBoxValue(page, page.node.getInheritableAttribute(CROP_BOX))
  return media && visiblePart(media, crop)
}

/**
 * What a margin added to the page, as a test for a rectangle that reaches into it. Only the
 * edges that moved count: what sticks out over another edge of the paper was cut off before
 * the margin came, and removing the margin takes nothing from it.
 */
export function marginTest(page: PDFPage, original: OriginalPageBox): (rect: PdfBox) => boolean {
  const before = visiblePart(original.mediaBox, original.cropBox)
  const now = visibleBoxOf(page) ?? before
  const open = before.map((v, i) => {
    const out = i < 2 ? -1 : 1
    return (now[i]! - v) * out > BOX_EPSILON ? v : out * Infinity
  }) as PdfBox
  return (rect) => rectOutsideBox(rect, open)
}

/** The /GenOfficeOriginalBox record of a page; null when there is none or it is malformed */
export function readOriginalBox(page: PDFPage): OriginalPageBox | null {
  const record = page.node.lookup(ORIGINAL_BOX)
  if (!(record instanceof PDFDict)) return null
  const mediaBox = readBoxValue(page, record.get(MEDIA_BOX))
  const expanded = readBoxValue(page, record.get(EXPANDED))
  if (!mediaBox || !expanded) return null
  const crop = record.get(CROP_BOX)
  const cropBox = crop === undefined || crop === PDFNull ? null : readBoxValue(page, crop)
  if (crop !== undefined && crop !== PDFNull && cropBox === null) return null
  return { mediaBox, cropBox, expanded }
}

/** True when the page carries a record but its MediaBox is no longer the recorded /Expanded */
export function marginBoxChanged(page: PDFPage): boolean {
  const original = readOriginalBox(page)
  if (!original) return false
  return !sameBox(readBoxValue(page, page.node.MediaBox()), original.expanded)
}

/** True when "remove margin" can be offered: a record whose /Expanded still matches */
export function canRemoveMargin(page: PDFPage): boolean {
  return readOriginalBox(page) !== null && !marginBoxChanged(page)
}

/**
 * Grow the page by `amount` points on the side shown as `side` (after /Rotate), or
 * on `named`, the page-box edge the margin was added at, whatever the rotation is now.
 * The MediaBox grows, and the CropBox too when the page has one (its own or
 * inherited; either way the grown one is written on the page). An inherited
 * MediaBox is written on the page first, so other pages stay as they are.
 * Growing an already grown page keeps the first original; if another app
 * changed the box since, the current boxes become the new original.
 */
export function growPageMargin(
  page: PDFPage,
  side: PageMarginSide,
  amount: number,
  named?: PageBoxEdge,
): void {
  if (!(Number.isFinite(amount) && amount > 0)) throw new Error('Margin needs a positive amount')
  if (side !== 'right' && side !== 'bottom') throw new Error(`Unknown margin side ${String(side)}`)
  if (named !== undefined && !Object.hasOwn(NAMED_EDGE, named))
    throw new Error(`Unknown page edge ${String(named)}`)
  const leaf = page.node
  const context = page.doc.context
  const media = readBoxValue(page, leaf.MediaBox())
  if (!media) throw new Error('Page has no readable MediaBox')
  const crop = readBoxValue(page, leaf.getInheritableAttribute(CROP_BOX))

  const kept = canRemoveMargin(page) ? readOriginalBox(page) : null
  const edge = named ? NAMED_EDGE[named] : grownEdge(shownRotation(page), side)
  const grownMedia = grow(media, edge, amount)
  leaf.set(MEDIA_BOX, context.obj(grownMedia))
  if (crop) leaf.set(CROP_BOX, context.obj(grow(crop, edge, amount)))

  const original = kept ?? { mediaBox: media, cropBox: crop }
  leaf.set(
    ORIGINAL_BOX,
    context.obj({
      MediaBox: original.mediaBox,
      CropBox: original.cropBox ?? PDFNull,
      Expanded: grownMedia,
    }),
  )
}

/**
 * Put back the boxes of /GenOfficeOriginalBox and drop the key. A box the page
 * inherits with the same value is not written on the page (the inherited
 * MediaBox the grow wrote there goes away again). Refused when there is no
 * record or another app changed the MediaBox since the grow.
 */
export function removePageMargin(page: PDFPage): RemoveMarginResult {
  const original = readOriginalBox(page)
  if (!original) return { ok: false, reason: 'not-expanded' }
  if (marginBoxChanged(page)) return { ok: false, reason: 'box-changed' }
  const leaf = page.node
  const context = page.doc.context

  const restore = (name: PDFName, box: PdfBox | null): void => {
    const inherited = readBoxValue(page, inheritedValue(leaf, name))
    if (box === null) {
      leaf.delete(name)
      return
    }
    if (sameBox(inherited, box)) leaf.delete(name)
    else leaf.set(name, context.obj(box))
  }
  restore(MEDIA_BOX, original.mediaBox)
  restore(CROP_BOX, original.cropBox)
  leaf.delete(ORIGINAL_BOX)
  return { ok: true }
}

/**
 * Apply one PageMarginInput to its page: grow, or remove (with its refusal). A grow with
 * `removeSaved` takes the saved margin away first; when that is refused nothing changes.
 */
export function applyPageMargin(page: PDFPage, input: PageMarginInput): RemoveMarginResult {
  if ('remove' in input) return removePageMargin(page)
  if (input.removeSaved) {
    const removed = removePageMargin(page)
    if (!removed.ok) return removed
  }
  growPageMargin(page, input.side, input.amount, input.edge)
  return { ok: true }
}

/**
 * True when any part of `rect` lies outside `box` (both in page space, either
 * corner order): what "remove margin" lists for the user to delete first.
 */
export function rectOutsideBox(rect: PdfBox, box: PdfBox): boolean {
  const [rx1, ry1, rx2, ry2] = normalized(rect)
  const [bx1, by1, bx2, by2] = normalized(box)
  return (
    rx1 < bx1 - RECT_EPSILON ||
    ry1 < by1 - RECT_EPSILON ||
    rx2 > bx2 + RECT_EPSILON ||
    ry2 > by2 + RECT_EPSILON
  )
}
