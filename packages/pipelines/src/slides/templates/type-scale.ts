/**
 * Type sizes for a projected deck.
 *
 * The style sheets of the built-in templates carry the type scale of their
 * source designs, which were made to be read on a monitor: body text of
 * 10 to 15pt and labels of 7 to 9pt on a 13.33 in (1280 px) slide. Shown on a
 * screen across a room that is too small, so the page writer gets the sheet
 * with every font size lifted onto a presentation scale. The template data
 * itself is not touched (the Design Diversity sheets are generated files), and
 * the gallery covers keep their source look.
 *
 * Data only: this folder is imported by the renderer.
 */

/** The smallest text on a page: sources, footnotes, page numbers */
export const PRESENTATION_MIN_TEXT_PT = 14
/** The smallest size for body text: bullets, descriptions, card copy */
export const PRESENTATION_MIN_BODY_PT = 20

/** The scale the page writer is told, in pt */
export const PRESENTATION_TYPE_SCALE = {
  title: [40, 56],
  subtitle: [24, 32],
  body: [PRESENTATION_MIN_BODY_PT, 28],
  label: [PRESENTATION_MIN_TEXT_PT, 18],
  hero: [72, 160],
} as const

/**
 * Starts the note `presentationStyleSheet` appends. A sheet that already holds
 * it has been lifted once (a deck style saved after generation) and is passed
 * through unchanged, so lifting never compounds.
 */
export const PRESENTATION_TYPE_NOTE_HEAD = 'Projection type scale:'

const s = PRESENTATION_TYPE_SCALE
export const PRESENTATION_TYPE_NOTE =
  `${PRESENTATION_TYPE_NOTE_HEAD} the font sizes in this style are already set for a deck projected on a screen. ` +
  `Keep them: body text ${s.body[0]}pt or more, nothing below ${PRESENTATION_MIN_TEXT_PT}pt. ` +
  'When the content does not fit at these sizes, cut it to short phrases or move part of it to another page; never shrink the type.'

/**
 * Source size → presentation size for body and display text, interpolated
 * linearly between the points and unchanged from 80pt up. Monotonic, so the
 * order of a sheet's sizes holds: body 10-15pt lands on 20-25, titles 28-48pt
 * on 40-56.
 */
const LIFT: readonly (readonly [number, number])[] = [
  [6, 14],
  [8, 14],
  [10, 20],
  [12, 22],
  [14, 24],
  [20, 30],
  [28, 40],
  [48, 56],
  [80, 80],
]

/** Below this a "pt" value in a sheet is a line width, not a font size (6pt is the builder's smallest font) */
const FONT_MIN_PT = 6

/** Small text (labels, kickers, footers, sources) stays small, inside the label range */
const SMALL_GROWTH = 1.35

export type TextRole = 'small' | 'body' | 'text'

/** The presentation size of a source font size; small text lands in the label range */
export function presentationSizePt(pt: number, role: TextRole = 'text'): number {
  if (!Number.isFinite(pt) || pt < FONT_MIN_PT) return pt
  if (role === 'small' && pt < PRESENTATION_MIN_BODY_PT) {
    const [lo, hi] = PRESENTATION_TYPE_SCALE.label
    return Math.min(hi, Math.max(lo, Math.round(pt * SMALL_GROWTH)))
  }
  if (role === 'body') return Math.max(PRESENTATION_MIN_BODY_PT, presentationSizePt(pt))
  const last = LIFT[LIFT.length - 1]!
  if (pt >= last[0]) return pt
  for (let i = 1; i < LIFT.length; i++) {
    const [x1, y1] = LIFT[i]!
    if (pt <= x1) {
      const [x0, y0] = LIFT[i - 1]!
      return Math.round(y0 + ((pt - x0) * (y1 - y0)) / (x1 - x0))
    }
  }
  return pt
}

// "12pt", "10.5pt", "13-15pt", "13–15pt", "32 to 48pt"
const SIZE_RE = /(\d+(?:\.\d+)?)(?:(\s*(?:-|–|to)\s*)(\d+(?:\.\d+)?))?(\s*)pt\b/g
// a pt value in these spans is an effect length, not a font size
const NOT_FONT_BEFORE = /(?:shadow|blur|glow|offset)[^.;:\n]{0,16}$/i
// words that name small text, looked for in the clause around a size
const SMALL_WORDS =
  /\b(?:labels?|kickers?|eyebrows?|captions?|footers?|footnotes?|notes?|sources?|chrome|metadata|meta|page numbers?|folios?|tags?|pills?|legends?|axis|ticks?|credits?|counters?|bylines?|stamps?|tracker|small)\b/i
// body text, which never goes below the body minimum
const BODY_WORDS = /\b(?:body|paragraphs?|bullets?|descriptions?|copy)\b/i
// font names that hold a small-text word
const FONT_NAMES = /\bSource (?:Serif|Sans|Code)\b/g
// a clause ends at these marks; a colon does not, so "Kicker: 12pt" stays one clause
const CLAUSE_END = /[;,.()\n]/

function clauseAround(text: string, at: number, end: number): string {
  let from = at
  while (from > 0 && !CLAUSE_END.test(text[from - 1]!)) from--
  let to = end
  // a decimal point inside the size itself is not a clause end; the size ends at `end`
  while (to < text.length && !CLAUSE_END.test(text[to]!)) to++
  return text.slice(from, at) + ' ' + text.slice(end, to)
}

/**
 * The style sheet with its font sizes lifted onto the presentation scale and
 * the note that says so appended. Sizes named as body text never go below the
 * body minimum, sizes named as labels, kickers, footers or sources go to the
 * label range, and the rest follow the lift curve. Line
 * widths (below 6pt) and effect lengths keep their values. A sheet that already
 * carries the note comes back as is.
 */
export function presentationStyleSheet(styleSheet: string): string {
  if (styleSheet.includes(PRESENTATION_TYPE_NOTE_HEAD)) return styleSheet
  const lifted = styleSheet.replace(
    SIZE_RE,
    (whole, a: string, sep: string | undefined, b: string | undefined, gap: string, at: number) => {
      const lo = Number(a)
      const hi = b === undefined ? undefined : Number(b)
      if (lo < FONT_MIN_PT && (hi === undefined || hi < FONT_MIN_PT)) return whole
      if (NOT_FONT_BEFORE.test(styleSheet.slice(Math.max(0, at - 40), at))) return whole
      const clause = clauseAround(styleSheet, at, at + whole.length).replace(FONT_NAMES, '')
      const role: TextRole = BODY_WORDS.test(clause)
        ? 'body'
        : SMALL_WORDS.test(clause)
          ? 'small'
          : 'text'
      const nlo = presentationSizePt(lo, role)
      if (hi === undefined) return `${nlo}${gap}pt`
      const nhi = presentationSizePt(hi, role)
      return nlo === nhi ? `${nlo}${gap}pt` : `${nlo}${sep}${nhi}${gap}pt`
    },
  )
  return `${lifted.trimEnd()}\n${PRESENTATION_TYPE_NOTE}`
}
