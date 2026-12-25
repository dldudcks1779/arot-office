/**
 * Korean documents write dates and ranges with the characters Markdown reads as syntax:
 *
 *  - `2026. 3. 2.(월)` at the start of a line is an ordered list starting at 2026 holding a list
 *    starting at 3, so the year and the month turned into list numbers;
 *  - `14:00~16:00, 3~4명` is `<del>` to GFM, which takes one tilde as well as two, so the range
 *    marks disappeared and the words between them were struck through.
 *
 * These overrides for a `marked` instance read both as the text they are. Nothing in the source
 * changes, so token offsets stay those of the file. `marked` itself is not imported: the caller
 * passes its instance.
 */

const MONTH = '(?:1[0-2]|0?[1-9])'
const DAY = '(?:3[01]|[12]\\d|0?[1-9])'
/** `2026. 3.` and what follows: a year is never a list number */
const YEAR_FIRST = new RegExp(`^ {0,3}\\d{4}\\.[ \\t]+${MONTH}\\.`)
/** `26. 3. 2.`: the first number is too large for an item that holds a date of its own */
const SHORT_YEAR_FIRST = new RegExp(
  `^ {0,3}(?:1[3-9]|[2-9]\\d)\\.[ \\t]+${MONTH}\\.[ \\t]+${DAY}\\.`,
)
/** `3. 2.` (month and day), not the first two numbers of `1. 3. 2.` (item 1, then a date) */
const MONTH_DAY = new RegExp(
  `^ {0,3}${MONTH}\\.[ \\t]+${DAY}\\.(?![ \\t]+\\d{1,2}\\.)(?=$|[\\s(~\\u223c\\u301c\\uff5e,\\u2013-]|까지|부터)`,
)

/** whether the line is a date that could not be anything else, even inside an ordered list */
function isFullDateLine(line: string): boolean {
  return YEAR_FIRST.test(line) || SHORT_YEAR_FIRST.test(line)
}

/** Whether a line Markdown would open an ordered list with starts with a date instead. */
export function startsWithKoreanDate(line: string): boolean {
  return isFullDateLine(line) || MONTH_DAY.test(line)
}

const LIST_LINE = /^\s|^(?:[-+*]|\d{1,9}[.)])(?:\s|$)/

/**
 * The part of an ordered list's source before a line that starts with a full date. `src` is the
 * rest of the document, so the search ends where the list does: at a blank line followed by a line
 * that is neither indented nor an item. Reading on would make a long document quadratic.
 */
export function orderedListBeforeDate(src: string): string {
  let pos = src.indexOf('\n') + 1
  let afterBlank = false
  while (pos > 0 && pos < src.length) {
    const end = src.indexOf('\n', pos)
    const line = end < 0 ? src.slice(pos) : src.slice(pos, end)
    if (isFullDateLine(line)) return src.slice(0, pos)
    const blank = line.trim() === ''
    if (afterBlank && !blank && !LIST_LINE.test(line)) return src
    afterBlank = blank
    pos = end + 1
  }
  return src
}

interface DelToken {
  raw: string
}
interface TokenizerMethods {
  list(src: string): unknown
  del(src: string, maskedSrc: string, prevChar?: string): DelToken | undefined
}
/** what this module uses of a `marked` instance (the default export or a `Marked`) */
export interface MarkedLike {
  defaults: { tokenizer?: unknown }
  use(extension: { tokenizer: Record<string, unknown> }): unknown
}

const ORDERED_ITEM = /^ {0,3}\d{1,9}[.)](?:[ \t]|$)/
const WORD_CHARACTER = /[\p{L}\p{N}]/u
const INSTALLED = Symbol('korean dates and ranges')

/** Teach a `marked` instance to leave Korean dates and ranges alone. Safe to call again. */
export function keepKoreanDatesAndRanges(
  instance: MarkedLike,
  Tokenizer: { prototype: TokenizerMethods },
): void {
  const installed = instance.defaults.tokenizer as { [INSTALLED]?: boolean } | null | undefined
  if (installed?.[INSTALLED]) return
  const stock = Tokenizer.prototype
  instance.use({
    tokenizer: {
      // `false` hands the source to the next tokenizer, `undefined` says there is no such token
      list(this: TokenizerMethods, src: string) {
        if (!ORDERED_ITEM.test(src)) return false
        const end = src.indexOf('\n')
        if (startsWithKoreanDate(end < 0 ? src : src.slice(0, end))) return undefined
        const extent = orderedListBeforeDate(src)
        return extent === src ? false : stock.list.call(this, extent)
      },
      // one tilde strikes nothing out when it touches a letter or a number on its outer side
      del(this: TokenizerMethods, src: string, maskedSrc: string, prevChar = '') {
        if (!src.startsWith('~') || src.startsWith('~~')) return false
        if (WORD_CHARACTER.test(prevChar)) return undefined
        const token = stock.del.call(this, src, maskedSrc, prevChar)
        const next = token ? [...src.slice(token.raw.length, token.raw.length + 2)][0] : undefined
        return next && WORD_CHARACTER.test(next) ? undefined : token
      },
    },
  })
  const tokenizer = instance.defaults.tokenizer as { [INSTALLED]?: boolean } | null | undefined
  if (tokenizer) tokenizer[INSTALLED] = true
}
