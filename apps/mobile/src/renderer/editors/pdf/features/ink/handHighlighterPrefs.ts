// The hand highlighter's color and width (spec S6: a color from the highlighter palette, three
// widths), kept in this device's localStorage only, never in a document or over the network.
import { MARKUP_PALETTE } from '../../../../../../../pdf/src/renderer/annotations'
import { HIGHLIGHTER_WIDTHS } from '../../../../../../../pdf/src/renderer/ink/ink-prefs'
import type { Rgb } from '../draw/drawGeometry'

/** localStorage key of the hand highlighter's color and width. */
export const HAND_HIGHLIGHTER_KEY = 'ieum-mobile-pdf-hand-highlighter'

/** The colors to choose from: the text highlighter's palette (document colors). */
export const HAND_HIGHLIGHTER_PALETTE = MARKUP_PALETTE

/** The three widths, PDF points, thin to thick (tunable, spec S19). */
export const HAND_HIGHLIGHTER_WIDTHS: readonly number[] = HIGHLIGHTER_WIDTHS

export interface HandHighlighterStyle {
  readonly color: Rgb
  /** PDF points, one of `HAND_HIGHLIGHTER_WIDTHS`. */
  readonly width: number
}

/** First values: the palette's yellow, the middle width. */
export const DEFAULT_HAND_HIGHLIGHTER: HandHighlighterStyle = {
  color: [...HAND_HIGHLIGHTER_PALETTE[0]!.color],
  width: HAND_HIGHLIGHTER_WIDTHS[1]!,
}

type PrefsStorage = Pick<Storage, 'getItem' | 'setItem'>

function deviceStorage(): PrefsStorage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null
  } catch {
    return null
  }
}

/** The palette entry of a color, or -1 for any other color. */
export function handHighlighterColorIndex(color: readonly number[]): number {
  return HAND_HIGHLIGHTER_PALETTE.findIndex((p) =>
    p.color.every((v, i) => Math.abs(v - (color[i] ?? -1)) < 1e-6),
  )
}

/** The remembered style; a value that cannot be read takes its first value. */
export function loadHandHighlighter(
  storage: PrefsStorage | null = deviceStorage(),
): HandHighlighterStyle {
  let record: Record<string, unknown> | null = null
  try {
    const raw = storage?.getItem(HAND_HIGHLIGHTER_KEY)
    const value: unknown = raw ? JSON.parse(raw) : null
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      record = value as Record<string, unknown>
    }
  } catch {
    record = null
  }
  const color = record?.color
  const colorIndex = Array.isArray(color) ? handHighlighterColorIndex(color as number[]) : -1
  const width = record?.width
  return {
    color:
      colorIndex >= 0
        ? [...HAND_HIGHLIGHTER_PALETTE[colorIndex]!.color]
        : [...DEFAULT_HAND_HIGHLIGHTER.color],
    width:
      typeof width === 'number' && HAND_HIGHLIGHTER_WIDTHS.includes(width)
        ? width
        : DEFAULT_HAND_HIGHLIGHTER.width,
  }
}

export function saveHandHighlighter(
  style: HandHighlighterStyle,
  storage: PrefsStorage | null = deviceStorage(),
): void {
  try {
    storage?.setItem(
      HAND_HIGHLIGHTER_KEY,
      JSON.stringify({ color: [...style.color], width: style.width }),
    )
  } catch {
    // not remembered: the next start uses the first values
  }
}
