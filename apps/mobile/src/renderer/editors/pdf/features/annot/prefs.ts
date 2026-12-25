// What the annotation feature remembers on the device (spec 3.4): the three
// highlighter pens and the line markup colors under the PC storage keys and in the PC
// format (apps/pdf/src/renderer/selection-colors.ts), and the author name the mobile
// HWP memo sheet keeps. Nothing here leaves the device.
import {
  HIGHLIGHT_PENS_KEY,
  LINE_MARKUP_COLORS_KEY,
  parseHighlightPens,
  parseLineMarkupColors,
  type LineMarkupType,
  type Rgb,
} from '../../../../../../../pdf/src/renderer/selection-colors'
import {
  defaultPenSlots,
  parseLastSlotByKind,
  parsePenSlots,
  parseSelectedSlot,
  type LastSlotByKind,
  type PenSlot,
} from './penSlots'

/** The key components/MemoSheet.tsx stores the memo author under (shared on purpose). */
export const MEMO_AUTHOR_KEY = 'ieum.mobile.memoAuthor'

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // storage full or unavailable: the value still holds for this session
  }
}

export function loadHighlightPens(): Rgb[] {
  return parseHighlightPens(read(HIGHLIGHT_PENS_KEY))
}

export function loadLineMarkupColors(): Record<LineMarkupType, Rgb> {
  return parseLineMarkupColors(read(LINE_MARKUP_COLORS_KEY))
}

/** The remembered author name; '' when none (the save then uses the PC default). */
export function loadAuthor(): string {
  return read(MEMO_AUTHOR_KEY)?.trim() ?? ''
}

export function saveAuthor(name: string): void {
  const trimmed = name.trim()
  if (trimmed) write(MEMO_AUTHOR_KEY, trimmed)
}

// ── pen slots (spec 3.2, 3.4): mobile-only keys, the PC keys above stay as they are ──

export const PEN_SLOTS_KEY = 'ieum.mobile.pdf.penSlots'
export const PEN_SLOT_SELECTED_KEY = 'ieum.mobile.pdf.penSlotSelected'
export const PEN_SLOT_LAST_BY_KIND_KEY = 'ieum.mobile.pdf.penSlotLastByKind'

/**
 * The four pen slots. Before any slots are saved, the first values apply, and the
 * first two take the remembered PC highlighter pens when those were changed.
 */
export function loadPenSlots(): PenSlot[] {
  const raw = read(PEN_SLOTS_KEY)
  const legacy = read(HIGHLIGHT_PENS_KEY) === null ? undefined : loadHighlightPens()
  return parsePenSlots(raw, defaultPenSlots(legacy))
}

export function savePenSlots(slots: readonly PenSlot[]): void {
  write(PEN_SLOTS_KEY, JSON.stringify(slots))
}

export function loadSelectedPenSlot(): number {
  return parseSelectedSlot(read(PEN_SLOT_SELECTED_KEY))
}

export function saveSelectedPenSlot(index: number): void {
  write(PEN_SLOT_SELECTED_KEY, JSON.stringify(index))
}

export function loadLastSlotByKind(): LastSlotByKind {
  return parseLastSlotByKind(read(PEN_SLOT_LAST_BY_KIND_KEY))
}

export function saveLastSlotByKind(last: LastSlotByKind): void {
  write(PEN_SLOT_LAST_BY_KIND_KEY, JSON.stringify(last))
}

/** Set once the "boxes are highlights" notice was shown for a line slot (spec 3.2). */
export const AREA_KIND_NOTICE_KEY = 'ieum.mobile.pdf.areaKindNoticeShown'

export function loadAreaKindNoticeShown(): boolean {
  return read(AREA_KIND_NOTICE_KEY) !== null
}

export function saveAreaKindNoticeShown(): void {
  write(AREA_KIND_NOTICE_KEY, '1')
}
