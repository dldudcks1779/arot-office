/**
 * Readers for the notations of Korean official documents: times, sums of money, dates with
 * their day of the week, the attachment list (붙임) and budget tables. Each returns what it
 * found and what is wrong with it; `audit.ts` turns that into findings. Every reader skips
 * what it cannot read with certainty rather than guess.
 */

import type { TableCell } from './profile'

// ---------------------------------------------------------------------------
// Times

export type TimeHit = { text: string; suggested: string }

const MERIDIEM_TIME_RE =
  /(오전|오후|낮|밤|저녁|새벽)\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/g
const HOUR_MINUTE_RE = /(?<![\d.:])(\d{1,2})\s*시\s*(\d{1,2})\s*분(?!\s*간)/g
/** A clock time whose hour has one digit (`9:30`), not part of a longer number or a ratio. */
const SHORT_HOUR_CLOCK_RE = /(?<![\d:.])(\d):([0-5]\d)(?![\d:])/g
const HOUR_ONLY_RE = /(?<![\d.:])(\d{1,2})\s*시(?![간대각점분])(?=\s|[,.)~부까에]|$)/g

function clock(hour: number, minute: number): string | null {
  if (hour > 24 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}

/**
 * Times written in words (`오후 2시`, `14시 30분`) where the official rule wants the 24-hour
 * clock with a colon (`14:00`, `14:30`), and clock times whose hour under ten lacks its zero
 * (`9:30` → `09:30`). Durations (`2시간`, `30분간`) are not times.
 */
export function readWordTimes(text: string): TimeHit[] {
  const hits: TimeHit[] = []
  const taken: [number, number][] = []
  const free = (start: number, end: number) => taken.every(([s, e]) => end <= s || start >= e)
  for (const m of text.matchAll(MERIDIEM_TIME_RE)) {
    const start = m.index ?? 0
    const after = text.slice(start + m[0].length)
    if (/^\s*간/.test(after)) continue
    let hour = Number(m[2])
    const minute = m[4] ? 30 : m[3] ? Number(m[3]) : 0
    if (hour > 12) continue
    const pm = m[1] === '오후' || m[1] === '저녁' || (m[1] === '밤' && hour >= 6)
    if (pm && hour < 12) hour += 12
    if (m[1] === '오전' && hour === 12) hour = 0
    const suggested = clock(hour, minute)
    if (!suggested) continue
    taken.push([start, start + m[0].length])
    hits.push({ text: m[0], suggested })
  }
  for (const m of text.matchAll(HOUR_MINUTE_RE)) {
    const start = m.index ?? 0
    if (!free(start, start + m[0].length)) continue
    const hour = Number(m[1])
    const minute = Number(m[2])
    const suggested = clock(hour, minute)
    if (!suggested) continue
    taken.push([start, start + m[0].length])
    // without 오전 or 오후, an hour up to 11 may be either half of the day
    const afternoon = hour >= 1 && hour <= 11 ? clock(hour + 12, minute) : null
    hits.push({ text: m[0], suggested: afternoon ? `${suggested} 또는 ${afternoon}` : suggested })
  }
  for (const m of text.matchAll(HOUR_ONLY_RE)) {
    const start = m.index ?? 0
    if (!free(start, start + m[0].length)) continue
    const hour = Number(m[1])
    // 1시 to 9시 alone is too often a count or a part of a name; only clock-only hours count
    if (hour < 13) continue
    const suggested = clock(hour, 0)
    if (!suggested) continue
    hits.push({ text: m[0], suggested })
  }
  // an hour under ten on the clock takes its zero: 9:30 → 09:30
  for (const m of text.matchAll(SHORT_HOUR_CLOCK_RE)) {
    const start = m.index ?? 0
    if (!free(start, start + m[0].length)) continue
    hits.push({ text: m[0], suggested: `0${m[1]}:${m[2]}` })
  }
  return hits
}

// ---------------------------------------------------------------------------
// Money

/** Four or more digits with no comma before 원 (or 천원, 만원): `1500000원`. */
const BARE_SUM_RE =
  /(?<![\d,.])(\d{4,})(?=\s*(?:천|만|백만|억)?\s*원(?!년|칙|격|래|본|인|리|형|활|장|주))/g

/** Sums written without thousands separators. Years and four-digit codes before 원 are rare. */
export function readBareSums(text: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(BARE_SUM_RE)) {
    const digits = m[1]!
    if (/^0/.test(digits)) continue
    out.push(digits)
  }
  return out
}

export function withCommas(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

const DIGIT_WORDS: Record<string, number> = {
  영: 0,
  공: 0,
  일: 1,
  이: 2,
  삼: 3,
  사: 4,
  오: 5,
  육: 6,
  륙: 6,
  칠: 7,
  팔: 8,
  구: 9,
}
const SMALL_UNITS: Record<string, number> = { 십: 10, 백: 100, 천: 1000 }
const BIG_UNITS: Record<string, number> = { 만: 1e4, 억: 1e8, 조: 1e12 }

/**
 * The value of a sum written in Sino-Korean numerals (`육십일만일천`), or null when the
 * text is not one. Both `십만` and `일십만` read as 100,000.
 */
export function koreanNumeralValue(words: string): number | null {
  const text = words.replace(/\s+/g, '')
  if (text === '') return null
  let total = 0
  let group = 0
  let digit: number | null = null
  for (const char of text) {
    if (char in DIGIT_WORDS) {
      if (digit !== null) return null
      digit = DIGIT_WORDS[char]!
    } else if (char in SMALL_UNITS) {
      group += (digit ?? 1) * SMALL_UNITS[char]!
      digit = null
    } else if (char in BIG_UNITS) {
      group += digit ?? 0
      if (group === 0) group = 1
      total += group * BIG_UNITS[char]!
      group = 0
      digit = null
    } else {
      return null
    }
  }
  return total + group + (digit ?? 0)
}

export type SumReadingHit = { figure: string; words: string; wordsValue: number }

/** `금611,000원(금육십일만일천원)`: the figure and the words in brackets after it. */
const SUM_WITH_WORDS_RE =
  /([\d,]+)\s*원\s*[(（]\s*금?\s*([영공일이삼사오육륙칠팔구십백천만억조\s]+?)\s*원?\s*정?\s*[)）]/g

/** Sums whose figure and whose reading in words in brackets after it differ. */
export function readSumReadingMismatches(text: string): SumReadingHit[] {
  const out: SumReadingHit[] = []
  for (const m of text.matchAll(SUM_WITH_WORDS_RE)) {
    const figure = m[1]!
    if (!/^\d{1,3}(,\d{3})*$|^\d+$/.test(figure)) continue
    const value = Number(figure.replace(/,/g, ''))
    const wordsValue = koreanNumeralValue(m[2]!)
    if (wordsValue === null || wordsValue === value) continue
    out.push({ figure, words: m[2]!.replace(/\s+/g, ''), wordsValue })
  }
  return out
}

// ---------------------------------------------------------------------------
// Dates with their day of the week

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

export type DateHit = {
  text: string
  /** the day the date falls on, or null when there is no such date */
  actual: (typeof WEEKDAYS)[number] | null
}

const DATE_WITH_DAY_RE =
  /(?:((?:19|20)\d{2})\s*\.\s*)?(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?\s*[(（]\s*([월화수목금토일])\s*(?:요일)?\s*[)）]/g
const FULL_DATE_RE = /((?:19|20)\d{2})\s*\.\s*\d{1,2}\s*\.\s*\d{1,2}/

/**
 * Dates written with a day (`2026. 11. 16.(월)`) whose day is wrong, or which do not exist
 * (`2. 30.`). A date without its year counts only after a full date in the same paragraph
 * (`2026. 3. 2.(월)~3. 6.(금)`), whose year it takes; with no year before it, it is skipped.
 */
export function readWrongWeekdays(text: string): DateHit[] {
  const out: DateHit[] = []
  let year: number | null = null
  const firstYear = FULL_DATE_RE.exec(text)
  for (const m of text.matchAll(DATE_WITH_DAY_RE)) {
    if (m[1]) year = Number(m[1])
    else if (year === null) {
      // a year-less date before any full one: use that one's year only when it comes first
      if (!firstYear || (firstYear.index ?? 0) > (m.index ?? 0)) continue
      year = Number(firstYear[1])
    }
    const month = Number(m[2])
    const day = Number(m[3])
    if (month < 1 || month > 12 || day < 1) continue
    const date = new Date(Date.UTC(year, month - 1, day))
    const exists = date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    if (!exists) {
      out.push({ text: m[0].trim(), actual: null })
      continue
    }
    const actual = WEEKDAYS[date.getUTCDay()]!
    if (actual !== m[4]) out.push({ text: m[0].trim(), actual })
  }
  return out
}

// ---------------------------------------------------------------------------
// The attachment list (붙임)

export type AttachmentLine = { index: number; number: number; name: string }

const LIST_HEAD_RE = /^\s*붙\s*임\s+(?:(\d+)\s*\.\s*)?(.+)$/
const LIST_NEXT_RE = /^\s*(\d+)\s*\.\s*(.+?\d+\s*부.*)$/
const HEADING_RE = /^\s*[[［<〈【]\s*붙\s*임\s*(\d*)\s*[\]］>〉】]\s*(.*)$/
const PLAIN_HEADING_RE = /^\s*붙\s*임\s*(\d+)\s*(?:[.:]\s*)?(.*)$/

function attachmentName(text: string): string {
  return text
    .replace(/\s*끝\s*\.\s*$/, '')
    .replace(/\s*\d+\s*부\s*\.?\s*$/, '')
    .replace(/\s*\(\s*별도\s*(?:파일|송부|첨부)?\s*\)\s*$/, '')
    .trim()
}

/**
 * The attachments the closing lines list (`붙임  1. 참가 신청서 1부.` and the numbered lines
 * under it), and the attachment pages later in the same file (`[붙임 1] 참가 신청서`).
 */
export function readAttachments(paragraphs: readonly { index: number; text: string }[]): {
  listed: AttachmentLine[]
  headings: AttachmentLine[]
} {
  const listed: AttachmentLine[] = []
  let listEnd = -1
  for (let i = 0; i < paragraphs.length; i++) {
    const head = LIST_HEAD_RE.exec(paragraphs[i]!.text)
    if (!head || HEADING_RE.test(paragraphs[i]!.text)) continue
    // a line that names a page heading of its own (`붙임 1 신청서` with no copies) is no list
    if (!head[1] && !/\d+\s*부/.test(head[2]!)) continue
    listed.push({
      index: paragraphs[i]!.index,
      number: head[1] ? Number(head[1]) : 1,
      name: attachmentName(head[2]!),
    })
    listEnd = i
    if (head[1]) {
      for (let j = i + 1; j < paragraphs.length; j++) {
        const next = LIST_NEXT_RE.exec(paragraphs[j]!.text)
        if (!next) break
        listed.push({
          index: paragraphs[j]!.index,
          number: Number(next[1]),
          name: attachmentName(next[2]!),
        })
        listEnd = j
      }
    }
    break
  }
  const headings: AttachmentLine[] = []
  if (listEnd >= 0) {
    for (let i = listEnd + 1; i < paragraphs.length; i++) {
      const text = paragraphs[i]!.text
      const m = HEADING_RE.exec(text) ?? PLAIN_HEADING_RE.exec(text)
      if (!m) continue
      if (/\d+\s*부\s*\.?\s*(?:끝\s*\.)?\s*$/.test(text)) continue
      headings.push({
        index: paragraphs[i]!.index,
        number: m[1] ? Number(m[1]) : 1,
        name: m[2]!.trim(),
      })
    }
  }
  return { listed, headings }
}

const squash = (text: string) => text.replace(/[\s·ㆍ.,()[\]「」『』<>〈〉]/g, '')

export type AttachmentProblem = { index: number; label: string }

/**
 * What does not match between the list and the attachment pages in the file. An attachment
 * the list names but the file lacks is a separate file, which is normal; a page in the file
 * that the list does not name, a number out of turn and a different name are not.
 */
export function attachmentProblems(
  listed: readonly AttachmentLine[],
  headings: readonly AttachmentLine[],
): AttachmentProblem[] {
  if (listed.length === 0 || headings.length === 0) return []
  const out: AttachmentProblem[] = []
  const byNumber = new Map(listed.map((line) => [line.number, line]))
  let last = 0
  const seen = new Set<number>()
  for (const heading of headings) {
    const line = byNumber.get(heading.number)
    if (!line) {
      out.push({ index: heading.index, label: `[붙임 ${heading.number}]이 붙임 목록에 없음` })
    } else if (
      heading.name &&
      line.name &&
      !squash(line.name).includes(squash(heading.name)) &&
      !squash(heading.name).includes(squash(line.name))
    ) {
      out.push({
        index: heading.index,
        label: `[붙임 ${heading.number}] 이름이 목록과 다름: ${line.name}`,
      })
    }
    if (seen.has(heading.number))
      out.push({ index: heading.index, label: `[붙임 ${heading.number}]이 두 번 나옴` })
    else if (heading.number < last)
      out.push({
        index: heading.index,
        label: `[붙임 ${heading.number}]의 차례가 앞 붙임보다 앞섬`,
      })
    seen.add(heading.number)
    last = Math.max(last, heading.number)
  }
  return out
}

// ---------------------------------------------------------------------------
// Budget tables

const QUANTITY_HEAD_RE = /수\s*량|개\s*수|인\s*원|횟\s*수|회\s*수|일\s*수/
const PRICE_HEAD_RE = /단\s*가/
const AMOUNT_HEAD_RE =
  /금\s*액|소\s*요\s*액|예\s*산\s*액|산\s*출\s*액|^\s*계\s*(?:\(|$)|합\s*계\s*\(/
const SUBTOTAL_RE = /^\s*소\s*계\s*$/
const TOTAL_RE = /^\s*(?:합\s*계|총\s*계|총\s*액|계)\s*$/

/** A plain amount in a cell (`12,000`, `12,000원`, `3명`), or null when the cell holds more. */
export function cellNumber(text: string | undefined): number | null {
  if (text === undefined) return null
  const m =
    /^\s*([\d,]+(?:\.\d+)?)\s*(?:천\s*원|만\s*원|원|명|개|회|식|부|권|매|일|박|대|set|EA|ea)?\s*$/.exec(
      text,
    )
  if (!m || !/\d/.test(m[1]!)) return null
  if (m[1]!.includes(',') && !/^\d{1,3}(,\d{3})*(\.\d+)?$/.test(m[1]!)) return null
  return Number(m[1]!.replace(/,/g, ''))
}

/** Whether `amount` is `expected` in the same unit, or in thousands or ten thousands of it. */
function sameSum(amount: number, expected: number): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5
  return near(amount, expected) || near(amount * 1000, expected) || near(amount * 10000, expected)
}

export type BudgetProblem = { row: number; label: string }

/**
 * Rows of a budget table whose amount is not quantity × unit price, and subtotal and total
 * rows that are not the sum of the rows they close. A table qualifies only when one header
 * row names a unit price and an amount column; anything not a plain number is skipped.
 */
export function budgetProblems(cells: readonly TableCell[]): BudgetProblem[] {
  const at = new Map<string, TableCell>()
  for (const cell of cells) at.set(`${cell.row}/${cell.col}`, cell)
  const rows = Math.max(0, ...cells.map((cell) => cell.row + (cell.rowSpan ?? 1)))
  let headRow = -1
  let qtyCol = -1
  let priceCol = -1
  let amountCol = -1
  for (let row = 0; row < Math.min(rows, 3) && headRow < 0; row++) {
    const inRow = cells.filter((cell) => cell.row === row)
    const price = inRow.find((cell) => PRICE_HEAD_RE.test(cell.text ?? ''))
    const amount = inRow.find((cell) => cell !== price && AMOUNT_HEAD_RE.test(cell.text ?? ''))
    if (!price || !amount) continue
    headRow = row + (price.rowSpan ?? 1) - 1
    priceCol = price.col
    amountCol = amount.col
    qtyCol = inRow.find((cell) => QUANTITY_HEAD_RE.test(cell.text ?? ''))?.col ?? -1
  }
  if (headRow < 0) return []
  const out: BudgetProblem[] = []
  let sinceSubtotal = 0
  let items = 0
  let itemCount = 0
  // a planned budget puts its 합계 first, under the head; it is checked once the items are read
  let leadingTotal: { row: number; amount: number } | null = null
  for (let row = headRow + 1; row < rows; row++) {
    const inRow = cells.filter((cell) => cell.row === row).sort((a, b) => a.col - b.col)
    const label = inRow.find((cell) => (cell.text ?? '').trim() !== '')?.text ?? ''
    const amount = cellNumber(at.get(`${row}/${amountCol}`)?.text)
    if (SUBTOTAL_RE.test(label)) {
      if (
        amount !== null &&
        itemCount > 0 &&
        !sameSum(amount, sinceSubtotal) &&
        !sameSum(sinceSubtotal, amount)
      ) {
        out.push({
          row,
          label: `${row + 1}행 소계 ${withCommas(String(amount))} ≠ ${withCommas(String(sinceSubtotal))}`,
        })
      }
      sinceSubtotal = 0
      continue
    }
    if (TOTAL_RE.test(label)) {
      if (amount !== null && itemCount === 0 && leadingTotal === null) {
        leadingTotal = { row, amount }
        continue
      }
      if (amount !== null && itemCount > 0 && !sameSum(amount, items) && !sameSum(items, amount)) {
        out.push({
          row,
          label: `${row + 1}행 합계 ${withCommas(String(amount))} ≠ ${withCommas(String(items))}`,
        })
      }
      continue
    }
    if (amount === null) continue
    sinceSubtotal += amount
    items += amount
    itemCount += 1
    if (qtyCol < 0) continue
    const qty = cellNumber(at.get(`${row}/${qtyCol}`)?.text)
    const price = cellNumber(at.get(`${row}/${priceCol}`)?.text)
    if (qty === null || price === null) continue
    const product = qty * price
    if (!sameSum(amount, product) && !sameSum(product, amount)) {
      out.push({
        row,
        label: `${row + 1}행 ${withCommas(String(qty))} × ${withCommas(String(price))} ≠ ${withCommas(String(amount))}`,
      })
    }
  }
  if (
    leadingTotal &&
    itemCount > 0 &&
    !sameSum(leadingTotal.amount, items) &&
    !sameSum(items, leadingTotal.amount)
  ) {
    out.push({
      row: leadingTotal.row,
      label: `${leadingTotal.row + 1}행 합계 ${withCommas(String(leadingTotal.amount))} ≠ ${withCommas(String(items))}`,
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// Placeholders

const PLACEHOLDER_RE = /○{2,}|◯{2,}|△{2,}/

/** Whether a line still holds a blank to fill in (`○○`, `△△`). */
export function hasPlaceholder(text: string): boolean {
  return PLACEHOLDER_RE.test(text)
}
