// Where each entry of the handwriting bar sits (the approved layout, docs/plans/mobile-pdf-ink.md,
// changed 2026-12-22): a medium window (600px and wider, a tablet held upright too) has one row
// under the app bar, packed in the middle in three groups (pens and the pen menu / highlighters,
// eraser and lasso / text box, sign, shapes and zoom writing) with [⋯] at its end, where the last
// tools go when a panel leaves the row too little room (`inkTabletRow`); a phone has one
// bottom bar whose base row holds the most used entries that fit beside [More tools], and whose
// fold-out rows (inside the same bar) hold the rest. No phone row scrolls sideways
// (`inkPhoneRows`).
import type { PdfToolId } from '../../edit/types'

/**
 * One place in the bar: a pen slot, the pen menu, a tool, [Shapes] (the pen drawing a shape),
 * [Zoom writing], the bar's [⋯], or the space between two groups.
 */
export type InkBarEntry =
  | { readonly kind: 'preset'; readonly index: number }
  | { readonly kind: 'penMenu' }
  | { readonly kind: 'shapes' }
  | { readonly kind: 'zoom' }
  | { readonly kind: 'tool'; readonly tool: Exclude<PdfToolId, 'pen'> }
  | { readonly kind: 'more' }
  | { readonly kind: 'separator' }

const preset = (index: number): InkBarEntry => ({ kind: 'preset', index })
const tool = (id: Exclude<PdfToolId, 'pen'>): InkBarEntry => ({ kind: 'tool', tool: id })

/** The tablet row: the groups (the separators set them apart), then [⋯] kept at its end. */
export const INK_BAR_TABLET: {
  readonly items: readonly InkBarEntry[]
  readonly trailing: readonly InkBarEntry[]
} = {
  items: [
    preset(0),
    preset(1),
    preset(2),
    preset(3),
    { kind: 'penMenu' },
    { kind: 'separator' },
    tool('handHighlighter'),
    tool('highlighter'),
    tool('eraser'),
    tool('lasso'),
    { kind: 'separator' },
    tool('textbox'),
    tool('sign'),
    { kind: 'shapes' },
    { kind: 'zoom' },
  ],
  trailing: [{ kind: 'more' }],
}

/** Sizes of the tablet row beside its [⋯] (ds/EditBar and ink.css with the tokens), CSS px. */
const TABLET_ROW = {
  /** `--m-hit`. */
  button: 48,
  /** `--m-space-1`; the space of a separator gives way to nothing. */
  gap: 4,
  /** Edge padding (2 × 12), and [⋯] with the space before it (48 + 12), without safe areas. */
  aside: 84,
} as const

/** The room the tablet row has for its tools in `width` CSS px, where it cannot be measured. */
export const inkTabletRoom = (width: number): number => width - TABLET_ROW.aside

/**
 * The tablet row in `room` CSS px (a panel beside the document can take its share): what does not
 * fit goes into the row's [⋯], from the end. A tool that is on stays in sight.
 */
export function inkTabletRow(
  room: number,
  isOn: (entry: InkBarEntry) => boolean,
): { readonly items: readonly InkBarEntry[]; readonly folded: readonly InkBarEntry[] } {
  const items = [...INK_BAR_TABLET.items]
  const folded: InkBarEntry[] = []
  const needed = () => {
    const buttons = items.filter((entry) => entry.kind !== 'separator').length
    return buttons * TABLET_ROW.button + (items.length - 1) * TABLET_ROW.gap
  }
  while (needed() > room) {
    const at = items.map((entry) => FOLDS.has(entry.kind) && !isOn(entry)).lastIndexOf(true)
    if (at < 0) break
    folded.unshift(...items.splice(at, 1))
    if (items.at(-1)?.kind === 'separator') items.pop()
  }
  return { items, folded }
}

/** What can stand in [⋯]: the pens and their menu always show. */
const FOLDS: ReadonlySet<InkBarEntry['kind']> = new Set(['tool', 'shapes', 'zoom'])

/** The phone bar's base row (then [More tools] at its end). */
export const INK_BAR_PHONE_BASE: readonly InkBarEntry[] = [
  preset(0),
  preset(1),
  tool('handHighlighter'),
  tool('eraser'),
  tool('lasso'),
  tool('textbox'),
]

/** The phone bar's fold-out row, shown above the base row inside the same bar. */
export const INK_BAR_PHONE_EXTRA: readonly InkBarEntry[] = [
  preset(2),
  preset(3),
  { kind: 'penMenu' },
  tool('highlighter'),
  tool('sign'),
  { kind: 'shapes' },
  { kind: 'zoom' },
  { kind: 'more' },
]

/**
 * From this window width a tablet row shows names beside the tool pictures (narrower: pictures
 * only). Eight named tools need about 1280px in Korean (a tablet on its side is about 1320px);
 * longer names scroll the row rather than squeeze it.
 */
export const INK_BAR_NAMES_MIN_PX = 1280

/** Sizes of a phone bar row (ds/EditBar with the tokens): button, gap, edge padding, CSS px. */
export const INK_BAR_GEOMETRY = {
  /** `--m-hit`: one button. */
  button: 48,
  /** `--m-space-2`: between buttons, and between the scrolling part and [More tools]. */
  gap: 8,
  /** `--m-space-2` on each side of a row (safe-area insets come on top on notched phones). */
  edge: 8,
  /** `--m-space-1`: the scrolling part's end margin before [More tools]. */
  trailingMargin: 4,
} as const

/** How many buttons fit in one row of `width` CSS px, with `trailing` kept at its end. */
export function inkRowCapacity(width: number, trailing = 0): number {
  const { button, gap, edge, trailingMargin } = INK_BAR_GEOMETRY
  let room = width - 2 * edge
  if (trailing > 0) room -= trailing * button + trailing * gap + trailingMargin
  // n buttons take n * button + (n - 1) * gap
  return Math.max(0, Math.floor((room + gap) / (button + gap)))
}

export interface InkPhoneRows {
  /** The base row, before [More tools]. */
  readonly base: readonly InkBarEntry[]
  /** The fold-out rows, top to bottom; none scrolls sideways. */
  readonly extraRows: readonly (readonly InkBarEntry[])[]
}

/**
 * The phone bar for a window `width` CSS px wide: no row scrolls sideways. The base row keeps
 * as many of its entries as fit beside [More tools]; the ones that do not fit move into the
 * fold-out part from the end of the row (text box first, then lasso, ...), placed before the
 * fold-out entries in their base order. The fold-out part wraps into as few rows as it needs.
 */
export function inkPhoneRows(width: number): InkPhoneRows {
  const baseFits = Math.max(1, Math.min(INK_BAR_PHONE_BASE.length, inkRowCapacity(width, 1)))
  const base = INK_BAR_PHONE_BASE.slice(0, baseFits)
  const extra = [...INK_BAR_PHONE_BASE.slice(baseFits), ...INK_BAR_PHONE_EXTRA]
  // as few rows as fit, filled evenly (7 entries in two rows: 4 and 3, not 6 and 1)
  const capacity = Math.max(1, inkRowCapacity(width))
  const rowCount = Math.ceil(extra.length / capacity)
  const perRow = Math.ceil(extra.length / rowCount)
  const rows: InkBarEntry[][] = []
  for (let i = 0; i < extra.length; i += perRow) rows.push(extra.slice(i, i + perRow))
  return { base, extraRows: rows }
}
