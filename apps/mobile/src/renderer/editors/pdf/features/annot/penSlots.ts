// Pen slots of the highlighter bar (spec 3.2, 3.4): four slots, each a markup type
// and a PC MARKUP_PALETTE color. Pure; storage lives in prefs.ts.
import type { MarkupType } from '../../../../../../../pdf/src/shared/ipc'
import { MARKUP_COLORS, MARKUP_PALETTE } from '../../../../../../../pdf/src/renderer/annotations'
import {
  DEFAULT_HIGHLIGHT_PENS,
  sameColor,
  type Rgb,
} from '../../../../../../../pdf/src/renderer/selection-colors'

export interface PenSlot {
  readonly kind: MarkupType
  readonly color: Rgb
}

/** The last slot index chosen for each type (spec 3.4 type buttons). */
export type LastSlotByKind = Partial<Record<MarkupType, number>>

export const PEN_SLOT_COUNT = 4

const KINDS: readonly MarkupType[] = ['highlight', 'underline', 'squiggly', 'strikeout']

/** The palette color closest to `color` (squared RGB distance). */
export function closestPaletteColor(color: readonly number[]): Rgb {
  let best = MARKUP_PALETTE[0]!
  let bestDistance = Infinity
  for (const entry of MARKUP_PALETTE) {
    const d = entry.color.reduce((sum, v, i) => sum + (v - (color[i] ?? 0)) ** 2, 0)
    if (d < bestDistance) {
      best = entry
      bestDistance = d
    }
  }
  return [...best.color]
}

/** First values (tunable): yellow highlight, green highlight, red underline, blue strikeout. */
export const DEFAULT_PEN_SLOTS: readonly PenSlot[] = [
  { kind: 'highlight', color: closestPaletteColor([1, 0.87, 0.35]) },
  { kind: 'highlight', color: closestPaletteColor([0.486, 0.702, 0.259]) },
  { kind: 'underline', color: closestPaletteColor([0.86, 0.22, 0.18]) },
  { kind: 'strikeout', color: closestPaletteColor([0.169, 0.4, 1]) },
]

const copySlot = (s: PenSlot): PenSlot => ({ kind: s.kind, color: [...s.color] })

/**
 * The first slots for this device. When the remembered PC highlighter pens differ
 * from their defaults, the first two slots take the first two pen colors (snapped to
 * the palette, since slots hold palette colors only).
 */
export function defaultPenSlots(legacyPens?: readonly Rgb[]): PenSlot[] {
  const slots = DEFAULT_PEN_SLOTS.map(copySlot)
  const changed =
    legacyPens !== undefined &&
    legacyPens.length === DEFAULT_HIGHLIGHT_PENS.length &&
    legacyPens.some((pen, i) => !sameColor(pen, DEFAULT_HIGHLIGHT_PENS[i]!))
  if (changed) {
    for (let i = 0; i < 2; i++) {
      slots[i] = { kind: slots[i]!.kind, color: closestPaletteColor(legacyPens[i]!) }
    }
  }
  return slots
}

const isRgb = (v: unknown): v is Rgb =>
  Array.isArray(v) &&
  v.length === 3 &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)

const isKind = (v: unknown): v is MarkupType =>
  typeof v === 'string' && (KINDS as readonly string[]).includes(v)

const readJson = (raw: string | null): unknown => {
  if (!raw) return null
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

/** Stored slots; a malformed slot falls back to the matching slot of `fallback`. */
export function parsePenSlots(raw: string | null, fallback: readonly PenSlot[]): PenSlot[] {
  const stored = readJson(raw)
  return fallback.map((def, i) => {
    const v: unknown = Array.isArray(stored) ? stored[i] : undefined
    const o = v && typeof v === 'object' ? (v as { kind?: unknown; color?: unknown }) : null
    return o && isKind(o.kind) && isRgb(o.color)
      ? { kind: o.kind, color: [...o.color] as Rgb }
      : copySlot(def)
  })
}

const validIndex = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < PEN_SLOT_COUNT

/** The stored selected slot index; 0 when missing or out of range. */
export function parseSelectedSlot(raw: string | null): number {
  const v = readJson(raw)
  return validIndex(v) ? v : 0
}

/** The stored last slot per type; entries that are not slot indices are dropped. */
export function parseLastSlotByKind(raw: string | null): LastSlotByKind {
  const v = readJson(raw)
  const out: LastSlotByKind = {}
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out
  for (const kind of KINDS) {
    const idx = (v as Record<string, unknown>)[kind]
    if (validIndex(idx)) out[kind] = idx
  }
  return out
}

/** Remember that slot `index` was chosen (for that slot's type). */
export function rememberSlotChoice(
  last: LastSlotByKind,
  slots: readonly PenSlot[],
  index: number,
): LastSlotByKind {
  const slot = slots[index]
  return slot ? { ...last, [slot.kind]: index } : { ...last }
}

/**
 * The color a type button paints with: the slot last chosen for that type, else the
 * first slot of that type, else the PC default color of the type.
 */
export function colorForKind(
  kind: MarkupType,
  slots: readonly PenSlot[],
  last: LastSlotByKind,
): Rgb {
  const idx = last[kind]
  const remembered = idx !== undefined ? slots[idx] : undefined
  if (remembered && remembered.kind === kind) return [...remembered.color]
  const first = slots.find((s) => s.kind === kind)
  return first ? [...first.color] : [...MARKUP_COLORS[kind]]
}
