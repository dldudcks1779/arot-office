/**
 * Settings of the PC ink tools (spec S14, S3 "kept on the device"): pen kind,
 * width and colour, the hand highlighter's colour and width, and the text box
 * style. They live in this computer's localStorage only, never in a document.
 */
import type { FreeTextFontId } from '../../shared/ipc'

/** The two pens of the [Pen ▾] button */
export type PenKind = 'fountain' | 'ballpoint'

export type Rgb = [number, number, number]

/** Pen widths in points (the four width chips of the pen menu) */
export const PEN_WIDTHS = [0.75, 1.5, 2.5, 4] as const

/** Hand highlighter widths in points (three steps, spec S6 / S19) */
export const HIGHLIGHTER_WIDTHS = [8, 12, 18] as const

/** Text box font sizes in points */
export const TEXT_SIZES = [8, 10, 12, 14, 16, 18, 24, 32] as const

/** The names of the colour chips; the chips are labelled with `inkColorNames` */
export type InkColorName = 'black' | 'blue' | 'red' | 'green' | 'yellow' | 'pink' | 'orange'

/** The UI string key of each colour name (i18n/ink) */
export const INK_COLOR_KEYS = {
  black: 'inkColorBlack',
  blue: 'inkColorBlue',
  red: 'inkColorRed',
  green: 'inkColorGreen',
  yellow: 'inkColorYellow',
  pink: 'inkColorPink',
  orange: 'inkColorOrange',
} as const satisfies Record<InkColorName, string>

export type InkColorKey = (typeof INK_COLOR_KEYS)[InkColorName]

/** Every colour chip's name in the UI language */
export function inkColorNames(t: (key: InkColorKey) => string): Record<InkColorName, string> {
  const out = {} as Record<InkColorName, string>
  for (const name of Object.keys(INK_COLOR_KEYS) as InkColorName[]) {
    out[name] = t(INK_COLOR_KEYS[name])
  }
  return out
}

/** Pen colours: document data written into the file, not themed chrome */
export const PEN_COLORS: readonly { name: InkColorName; rgb: Rgb }[] = [
  { name: 'black', rgb: [0.12, 0.12, 0.14] },
  { name: 'blue', rgb: [0.11, 0.3, 0.85] },
  { name: 'red', rgb: [0.84, 0.16, 0.16] },
  { name: 'green', rgb: [0.1, 0.55, 0.25] },
  { name: 'yellow', rgb: [0.93, 0.7, 0.05] },
]

/** Highlighter colours: light marker tones, also document data */
export const HIGHLIGHTER_COLORS: readonly { name: InkColorName; rgb: Rgb }[] = [
  { name: 'yellow', rgb: [1, 0.87, 0.2] },
  { name: 'green', rgb: [0.55, 0.88, 0.4] },
  { name: 'blue', rgb: [0.45, 0.78, 1] },
  { name: 'pink', rgb: [1, 0.55, 0.75] },
  { name: 'orange', rgb: [1, 0.66, 0.3] },
]

export interface InkPrefs {
  penKind: PenKind
  /** Index into PEN_WIDTHS */
  penWidth: number
  penColor: Rgb
  /** Index into HIGHLIGHTER_WIDTHS */
  highlighterWidth: number
  highlighterColor: Rgb
  textFont: FreeTextFontId
  textSize: number
  textBold: boolean
  textColor: Rgb
}

export const DEFAULT_INK_PREFS: Readonly<InkPrefs> = Object.freeze({
  penKind: 'fountain',
  penWidth: 1,
  penColor: PEN_COLORS[0]!.rgb,
  highlighterWidth: 1,
  highlighterColor: HIGHLIGHTER_COLORS[0]!.rgb,
  textFont: 'arial',
  textSize: 14,
  textBold: false,
  textColor: PEN_COLORS[0]!.rgb,
})

export const INK_PREFS_KEY = 'genoffice-pdf-ink-prefs'

/** The part of Storage used here (tests pass a map) */
export interface PrefsStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

const isRgb = (v: unknown): v is Rgb =>
  Array.isArray(v) &&
  v.length === 3 &&
  v.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1)

const isIndex = (v: unknown, length: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < length

const defaultStorage = (): PrefsStorage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

/** Saved settings, field by field; a missing or broken field falls back to its default */
export function loadInkPrefs(storage: PrefsStorage | null = defaultStorage()): InkPrefs {
  const out: InkPrefs = { ...DEFAULT_INK_PREFS }
  let raw: unknown
  try {
    raw = JSON.parse(storage?.getItem(INK_PREFS_KEY) ?? 'null')
  } catch {
    return out
  }
  if (!raw || typeof raw !== 'object') return out
  const r = raw as Record<string, unknown>
  if (r.penKind === 'fountain' || r.penKind === 'ballpoint') out.penKind = r.penKind
  if (isIndex(r.penWidth, PEN_WIDTHS.length)) out.penWidth = r.penWidth
  if (isRgb(r.penColor)) out.penColor = r.penColor
  if (isIndex(r.highlighterWidth, HIGHLIGHTER_WIDTHS.length))
    out.highlighterWidth = r.highlighterWidth
  if (isRgb(r.highlighterColor)) out.highlighterColor = r.highlighterColor
  if (r.textFont === 'arial' || r.textFont === 'times' || r.textFont === 'courier')
    out.textFont = r.textFont
  if ((TEXT_SIZES as readonly unknown[]).includes(r.textSize)) out.textSize = r.textSize as number
  if (typeof r.textBold === 'boolean') out.textBold = r.textBold
  if (isRgb(r.textColor)) out.textColor = r.textColor
  return out
}

export function saveInkPrefs(
  prefs: InkPrefs,
  storage: PrefsStorage | null = defaultStorage(),
): void {
  try {
    storage?.setItem(INK_PREFS_KEY, JSON.stringify(prefs))
  } catch {
    // a full or blocked storage only loses the remembered settings
  }
}

export const sameRgb = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((v, i) => Math.abs(v - b[i]!) < 1e-6)
