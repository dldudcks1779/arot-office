/**
 * Page characters paired with their ink boxes, and the bridge from a character span
 * to the rectangles the native redactor accepts (spec C1 of the PII masking tool).
 *
 * `readPageChars` reads PDFium's text page once in character order and returns one JS
 * char per PDFium character index with the matching loose character box. Keeping that
 * 1:1 alignment is the whole point of this module: a detector reports a value as a
 * `[start, end)` character span, and `rectsForSpan` turns that span into areas the
 * redactor can erase without a renderer round trip.
 *
 * Coordinates are PDF user space (points, bottom-left origin), the same `[x0, y0, x1, y1]`
 * ordering `RedactionInput.rect` uses, so the output feeds `redactPdf` unchanged.
 */
import type { Pdfium } from './text-edit'

/** Rectangle in PDF user space: x0, y0, x1, y1 (points, y up) */
export type Rect4 = [number, number, number, number]

export interface PageChars {
  /** Exactly one JS char per PDFium character index i, so text[i] is PDFium char i. */
  text: string
  /** Same length as text; null when that character draws no ink (space, newline, drawing-only). */
  boxes: (Rect4 | null)[]
}

/**
 * Whether a character draws no glyph: PDFium gives a space an advance-width box and
 * a generated line break a zero-size one, but neither paints ink, so counting them
 * would only spread a redaction over blank paper. The index is kept either way.
 */
const drawsNoInk = (ch: string): boolean => ch.length === 0 || /\s/.test(ch)

/**
 * Read one page's characters and their boxes. `m` must be the loaded WASM instance and
 * `doc` a handle from `withDocument`; callers that mix this with other PDFium work
 * should serialize it through `chainPdfium` (the WASM heap is shared).
 *
 * A missing or out-of-range page, and a page without a text layer, read as empty.
 */
export function readPageChars(m: Pdfium, doc: number, pageIndex: number): PageChars {
  if (!Number.isInteger(pageIndex) || pageIndex < 0) return { text: '', boxes: [] }
  const page = m._FPDF_LoadPage(doc, pageIndex)
  if (!page) return { text: '', boxes: [] }
  let textPage = 0
  try {
    textPage = m._FPDFText_LoadPage(page)
    if (!textPage) return { text: '', boxes: [] }
    const count = m._FPDFText_CountChars(textPage)
    if (count <= 0) return { text: '', boxes: [] }
    const text = readUnitText(m, textPage, count)
    if (text.length === 0) return { text: '', boxes: [] }
    return { text, boxes: readBoxes(m, textPage, count, text) }
  } finally {
    if (textPage) m._FPDFText_ClosePage(textPage)
    m._FPDF_ClosePage(page)
  }
}

/**
 * Page text with one UTF-16 code unit per PDFium character index. FPDFText_GetText
 * writes `count` units plus a NUL terminator and reports the terminator in its return
 * value, so exactly `count` units are decoded; nothing is normalized here, because
 * any edit to the string length would break `text[i]` ↔ char `i`.
 */
function readUnitText(m: Pdfium, textPage: number, count: number): string {
  const buf = m._malloc((count + 1) * 2)
  if (!buf) return ''
  try {
    // Zero the terminator slot: a short read must not decode stale heap bytes
    m.HEAPU8.fill(0, buf, buf + (count + 1) * 2)
    const written = m._FPDFText_GetText(textPage, 0, count, buf)
    if (written <= 0) return ''
    const units = Math.min(count, written)
    const text = Buffer.from(m.HEAPU8.subarray(buf, buf + units * 2)).toString('utf16le')
    // A short read leaves the tail index-aligned but blank: nothing to erase there
    return text.length < count ? text + ' '.repeat(count - text.length) : text.slice(0, count)
  } finally {
    m._free(buf)
  }
}

/** One loose character box per character, or null where the character draws no ink */
function readBoxes(m: Pdfium, textPage: number, count: number, text: string): (Rect4 | null)[] {
  const ptr = m._malloc(16)
  const boxes: (Rect4 | null)[] = []
  if (!ptr) return Array.from({ length: count }, () => null)
  try {
    for (let i = 0; i < count; i++) {
      const ch = text[i] ?? ''
      if (drawsNoInk(ch) || !m._FPDFText_GetLooseCharBox(textPage, i, ptr)) {
        boxes.push(null)
        continue
      }
      // FS_RECTF: left, top, right, bottom — reported as [x0, y0, x1, y1]
      const left = m.HEAPF32[ptr >> 2]!
      const top = m.HEAPF32[(ptr >> 2) + 1]!
      const right = m.HEAPF32[(ptr >> 2) + 2]!
      const bottom = m.HEAPF32[(ptr >> 2) + 3]!
      boxes.push(right > left && top > bottom ? [left, bottom, right, top] : null)
    }
  } finally {
    m._free(ptr)
  }
  return boxes
}

/** Does this page draw any glyph at all? (A page of pictures has no text layer) */
export function hasInkBoxes(chars: PageChars): boolean {
  return chars.boxes.some((box) => box !== null)
}

/**
 * Rectangles covering the character span `[start, end)`, ready for `redactPdf`.
 *
 * A new rectangle starts where the line changes (same line = the vertical centres of
 * two boxes sit within half the character height), same-line boxes join by union, and
 * every box is widened by 10% of its height (at least 0.5pt) so no glyph edge
 * survives. That margin stops short of a neighbour outside the span on the same line: the
 * redactor drops every character it touches, so `하늘` in `하늘이는` would take 이 along.
 * Boxless characters keep their index but add nothing. Rectangles that
 * overlap or touch afterwards are merged. Out-of-range indices clamp; an empty span
 * yields no rectangles.
 */
export function rectsForSpan(chars: PageChars, start: number, end: number): Rect4[] {
  const total = chars.boxes.length
  const from = clamp(fromIndex(start, 0), total)
  const to = Math.max(from, clamp(toIndex(end, from), total))
  const before = nearestBox(chars, from - 1, -1)
  const after = nearestBox(chars, to, 1)
  const runs: Rect4[] = []
  let run: { rect: Rect4; last: Rect4 } | null = null
  for (let i = from; i < to; i++) {
    const box = chars.boxes[i]
    if (!box) continue
    const padded = widen(box)
    for (const other of [before, after]) {
      if (!other || !sameLine(other, box)) continue
      if (other[0] >= box[2] - SLACK) padded[2] = Math.max(box[2], Math.min(padded[2], other[0]))
      if (other[2] <= box[0] + SLACK) padded[0] = Math.min(box[0], Math.max(padded[0], other[2]))
    }
    if (run && sameLine(run.last, box)) {
      run.rect = union(run.rect, padded)
    } else {
      if (run) runs.push(run.rect)
      run = { rect: padded, last: box }
    }
    run.last = box
  }
  if (run) runs.push(run.rect)
  return mergeRects(runs)
}

const finiteOr = (value: number, fallback: number): number =>
  Number.isFinite(value) ? value : fallback

const fromIndex = (value: number, fallback: number): number => Math.floor(finiteOr(value, fallback))

const toIndex = (value: number, fallback: number): number => Math.ceil(finiteOr(value, fallback))

const clamp = (value: number, total: number): number => Math.min(Math.max(value, 0), total)

const height = (box: Rect4): number => box[3] - box[1]

/** Same line: the box centres sit within half the smaller character height */
function sameLine(a: Rect4, b: Rect4): boolean {
  const shared = Math.min(height(a), height(b))
  if (!(shared > 0)) return false
  return Math.abs((a[1] + a[3]) / 2 - (b[1] + b[3]) / 2) <= shared / 2
}

/** Advance boxes of two neighbours meet, give or take rounding. */
const SLACK = 0.05

/** The closest inked character from `index` on, a few places away at most. */
function nearestBox(chars: PageChars, index: number, step: 1 | -1): Rect4 | null {
  for (let i = index, left = 4; left > 0 && i >= 0 && i < chars.boxes.length; i += step, left--) {
    const box = chars.boxes[i]
    if (box) return box
  }
  return null
}

/** Grow a box by 10% of its height, never less than half a point on each side */
function widen(box: Rect4): Rect4 {
  const pad = Math.max(0.5, height(box) * 0.1)
  return [box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad]
}

function union(a: Rect4, b: Rect4): Rect4 {
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]
}

const touches = (a: Rect4, b: Rect4): boolean =>
  a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

/**
 * Merge rectangles that overlap or touch. Used both for the line runs of one span and
 * by callers that hold rectangles from several overlapping spans (one value selected
 * twice must not become two redactions).
 */
export function mergeRects(rects: readonly Rect4[]): Rect4[] {
  const out: Rect4[] = []
  for (const rect of rects) {
    let merged: Rect4 = [...rect]
    let absorbed = true
    while (absorbed) {
      absorbed = false
      for (let i = out.length - 1; i >= 0; i--) {
        if (!touches(out[i]!, merged)) continue
        merged = union(out[i]!, merged)
        out.splice(i, 1)
        absorbed = true
      }
    }
    out.push(merged)
  }
  return out
}
