/**
 * Text helpers for comparing a model's quote with the material it claims to
 * quote: one normalized form, number tokens and the order of time labels.
 */

const MINUS_SIGNS = /[\u2012\u2013\u2212\uFE63\uFF0D]/g
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g
const WHITESPACE = /\s+/g

/**
 * The form in which quotes and material are compared: Unicode compatibility
 * normalization, invisible characters dropped, minus variants as `-` and
 * whitespace runs as one space. Letter case and wording are kept.
 */
export function matchForm(text: string): string {
  return text
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(MINUS_SIGNS, '-')
    .replace(WHITESPACE, ' ')
    .trim()
}

/** The form in which two rows are compared for repeating each other. */
export function sameForm(text: string): string {
  return matchForm(text).toLowerCase()
}

/** A one-line field as stored in a normalized request. */
export function cleanLine(text: string): string {
  return text.normalize('NFC').replace(WHITESPACE, ' ').trim()
}

/** A multi-line field as stored in a normalized request. */
export function cleanBlock(text: string): string {
  return text.normalize('NFC').replace(/\r\n?/g, '\n').trim()
}

export interface NumberToken {
  start: number
  end: number
  value: number
}

/*
 * A sign counts only when no letter or digit stands right before it, so the
 * hyphen of 2022-12 is not a minus. Digit groups need exactly three digits.
 */
const NUMBER = /(?:(?<![\p{L}\p{N}])([-+]))?(\d{1,3}(?:,\d{3})+(?!\d)(?:\.\d+)?|\d+(?:\.\d+)?)/gu

/** Number tokens of a text already in `matchForm`. */
export function numberTokens(text: string): NumberToken[] {
  const out: NumberToken[] = []
  for (const m of text.matchAll(NUMBER)) {
    const magnitude = Number(m[2]!.replace(/,/g, ''))
    const value = m[1] === '-' ? -magnitude : magnitude
    out.push({ start: m.index!, end: m.index! + m[0].length, value: value === 0 ? 0 : value })
  }
  return out
}

/** Start and end of every occurrence of `needle`, overlaps included. */
export function occurrences(haystack: string, needle: string): Array<[number, number]> {
  const out: Array<[number, number]> = []
  if (!needle) return out
  for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + 1))
    out.push([at, at + needle.length])
  return out
}

const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
}
const MONTH_WORD =
  /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b/g
const UNSIGNED = /\d+(?:\.\d+)?/g

/**
 * The numbers of a time label in reading order with a four-digit year moved
 * first, so `Q4 2022` sorts before `Q1 2023`. English month names count as
 * their number. Null when the label holds no number.
 */
export function periodOrderKey(period: string): number[] | null {
  const form = matchForm(period).toLowerCase()
  const parts: Array<{ at: number; value: number; year: boolean }> = []
  for (const m of form.matchAll(UNSIGNED))
    parts.push({ at: m.index!, value: Number(m[0]), year: /^\d{4}$/.test(m[0]) })
  for (const m of form.matchAll(MONTH_WORD))
    parts.push({ at: m.index!, value: MONTHS[m[1]!.slice(0, 3)]!, year: false })
  if (parts.length === 0) return null
  parts.sort((a, b) => a.at - b.at)
  const year = parts.findIndex((p) => p.year)
  if (year > 0) parts.unshift(...parts.splice(year, 1))
  return parts.map((p) => p.value)
}

/**
 * Compares two time keys: negative when `a` is earlier, positive when later,
 * zero when equal, null when one is a coarser prefix of the other.
 */
export function comparePeriodKeys(a: readonly number[], b: readonly number[]): number | null {
  const shared = Math.min(a.length, b.length)
  for (let i = 0; i < shared; i++) if (a[i] !== b[i]) return a[i]! - b[i]!
  return a.length === b.length ? 0 : null
}
