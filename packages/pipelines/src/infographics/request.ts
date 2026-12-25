/**
 * The internal request for one infographic: its exact shape, the row layout
 * of each kind, and the checks that need no source material.
 */
import {
  findInfographicKind,
  INFOGRAPHIC_KINDS,
  INFOGRAPHIC_LIMITS,
  isInfographicKind,
  type InfographicKind,
  type InfographicKindSpec,
} from './catalog'
import { decimalsOf } from './math'
import { cleanBlock, cleanLine, comparePeriodKeys, periodOrderKey, sameForm } from './text'

export interface InfographicRow {
  /** Item name: metric, step, subject, level, part, axis end. */
  label: string
  /** Description; in compare rows `criterion: description`. */
  text: string
  /** A finite number, or null when the row has none. */
  value: number | null
  unit: string
  /** The time the row refers to. */
  period: string
  /** The passage of the material that states this row, quoted word for word. */
  evidence: string
}

export interface InfographicRequest {
  kind: InfographicKind
  title: string
  /** Made-up example data, allowed only on the user's explicit request. */
  sample: boolean
  rows: InfographicRow[]
}

/** One reason to send the request back; `row` is the zero-based row index, null for the whole request. */
export interface InfographicProblem {
  row: number | null
  /** An English sentence for the model to act on, not a screen text. */
  reason: string
}

export type InfographicParseResult =
  { ok: true; request: InfographicRequest } | { ok: false; problems: InfographicProblem[] }

const REQUEST_KEYS = ['kind', 'title', 'sample', 'rows'] as const
const ROW_KEYS = ['label', 'text', 'value', 'unit', 'period', 'evidence'] as const
const STRING_FIELDS = ['label', 'text', 'unit', 'period', 'evidence'] as const
const BLOCK_FIELDS: ReadonlySet<string> = new Set(['text', 'evidence'])
/** A C0 control other than tab and line breaks, or DEL. */
function hasControl(text: string): boolean {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if ((code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) || code === 0x7f)
      return true
  }
  return false
}

const PERCENT_UNITS: ReadonlySet<string> = new Set(['%', 'percent', 'per cent', '퍼센트', '프로'])

/** Whether a unit means percent, so its values are shares themselves. */
export function isPercentUnit(unit: string): boolean {
  return PERCENT_UNITS.has(sameForm(unit))
}
const TOTAL_LABELS: ReadonlySet<string> = new Set([
  'total',
  'sum',
  'overall',
  'all',
  'grand total',
  '합계',
  '총계',
  '총합',
  '전체',
  '계',
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function capitalized(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1)
}

/** Keys missing from or foreign to an object, as problems. */
function keyProblems(
  object: Record<string, unknown>,
  keys: readonly string[],
  subject: string,
  row: number | null,
): InfographicProblem[] {
  const problems: InfographicProblem[] = []
  for (const key of keys)
    if (!(key in object))
      problems.push({ row, reason: `The ${subject} is missing the key "${key}".` })
  for (const key of Object.keys(object))
    if (!keys.includes(key))
      problems.push({ row, reason: `The ${subject} has the unknown key "${key}".` })
  return problems
}

function stringProblem(value: unknown, field: string, limit: number): string | null {
  if (typeof value !== 'string') return `${capitalized(field)} must be a string.`
  if (value.length > limit) return `${capitalized(field)} is longer than ${limit} characters.`
  if (hasControl(value)) return `${capitalized(field)} contains a control character.`
  return null
}

/**
 * Checks the shape of a request and the row layout of its kind, and returns
 * it normalized: strings in NFC and trimmed, one-line fields with single
 * spaces, negative zero as zero. Accepts the parsed object or its JSON text.
 * Source material is not consulted; see `verifyInfographicRequest`.
 */
export function parseInfographicRequest(input: unknown): InfographicParseResult {
  let data = input
  if (typeof input === 'string') {
    if (input.length > INFOGRAPHIC_LIMITS.requestChars)
      return fail(null, `The request is longer than ${INFOGRAPHIC_LIMITS.requestChars} characters.`)
    try {
      data = JSON.parse(input)
    } catch {
      return fail(null, 'The request is not valid JSON.')
    }
  }
  if (!isRecord(data)) return fail(null, 'The request must be a JSON object.')

  const problems = keyProblems(data, REQUEST_KEYS, 'request', null)
  if ('kind' in data && !isInfographicKind(data.kind))
    problems.push({ row: null, reason: `Kind must be one of ${INFOGRAPHIC_KINDS.join(', ')}.` })
  if ('title' in data) {
    const issue = stringProblem(data.title, 'title', INFOGRAPHIC_LIMITS.title)
    if (issue) problems.push({ row: null, reason: issue })
    else if (cleanLine(data.title as string) === '')
      problems.push({ row: null, reason: 'Title must not be empty.' })
  }
  if ('sample' in data && typeof data.sample !== 'boolean')
    problems.push({ row: null, reason: 'Sample must be true or false.' })

  const rows: InfographicRow[] = []
  if ('rows' in data) {
    if (!Array.isArray(data.rows)) problems.push({ row: null, reason: 'Rows must be an array.' })
    else if (data.rows.length === 0) problems.push({ row: null, reason: 'Rows must not be empty.' })
    else if (data.rows.length > INFOGRAPHIC_LIMITS.rows)
      problems.push({
        row: null,
        reason: `A request holds at most ${INFOGRAPHIC_LIMITS.rows} rows.`,
      })
    else
      data.rows.forEach((raw: unknown, index: number) => {
        const parsed = parseRow(raw, index, problems)
        if (parsed) rows.push(parsed)
      })
  }
  if (problems.length > 0) return { ok: false, problems }

  const request: InfographicRequest = {
    kind: data.kind as InfographicKind,
    title: cleanLine(data.title as string),
    sample: data.sample as boolean,
    rows,
  }
  const layout = [...kindProblems(request), ...duplicateProblems(request)]
  if (layout.length > 0) return { ok: false, problems: sortProblems(layout) }
  return { ok: true, request }
}

function fail(row: number | null, reason: string): InfographicParseResult {
  return { ok: false, problems: [{ row, reason }] }
}

function parseRow(
  raw: unknown,
  index: number,
  problems: InfographicProblem[],
): InfographicRow | null {
  if (!isRecord(raw)) {
    problems.push({ row: index, reason: 'The row must be a JSON object.' })
    return null
  }
  const before = problems.length
  problems.push(...keyProblems(raw, ROW_KEYS, 'row', index))
  for (const field of STRING_FIELDS) {
    if (!(field in raw)) continue
    const issue = stringProblem(raw[field], field, INFOGRAPHIC_LIMITS[field])
    if (issue) problems.push({ row: index, reason: issue })
  }
  if (
    'value' in raw &&
    raw.value !== null &&
    !(typeof raw.value === 'number' && Number.isFinite(raw.value))
  )
    problems.push({ row: index, reason: 'Value must be a finite number or null.' })
  if (problems.length > before) return null

  const clean = (field: (typeof STRING_FIELDS)[number]) =>
    BLOCK_FIELDS.has(field) ? cleanBlock(raw[field] as string) : cleanLine(raw[field] as string)
  const value = raw.value as number | null
  return {
    label: clean('label'),
    text: clean('text'),
    value: value === 0 ? 0 : value,
    unit: clean('unit'),
    period: clean('period'),
    evidence: clean('evidence'),
  }
}

function sortProblems(problems: InfographicProblem[]): InfographicProblem[] {
  return problems
    .map((problem, order) => ({ problem, order }))
    .sort((a, b) => (a.problem.row ?? -1) - (b.problem.row ?? -1) || a.order - b.order)
    .map(({ problem }) => problem)
}

/** Splits a compare row's text into its criterion and description at the first colon. */
export function splitCompareText(text: string): { criterion: string; description: string } | null {
  const at = text.search(/[:\uFF1A]/)
  if (at < 0) return null
  const criterion = cleanLine(text.slice(0, at))
  if (!criterion) return null
  return { criterion, description: cleanBlock(text.slice(at + 1)) }
}

/** Shown in a message: the field's text in quotes. */
function quoted(text: string): string {
  return `"${text}"`
}

/** The kind's row layout and value rules. */
function kindProblems(request: InfographicRequest): InfographicProblem[] {
  const spec = findInfographicKind(request.kind)!
  const { kind, rows } = request
  const problems: InfographicProblem[] = []
  const add = (row: number | null, reason: string) => problems.push({ row, reason })

  if (spec.minRows === spec.maxRows && rows.length !== spec.minRows)
    add(null, `A ${kind} diagram needs exactly ${spec.minRows} rows: ${spec.rows}`)
  else if (rows.length < spec.minRows)
    add(null, `A ${kind} diagram needs at least ${spec.minRows} rows.`)

  const labelOptional = kind === 'timeline' || kind === 'line'
  rows.forEach((row, i) => {
    if (!labelOptional && row.label === '') add(i, 'Label must not be empty.')
    valueProblems(spec, row, i, add)
  })

  switch (kind) {
    case 'compare':
      compareProblems(rows, add)
      break
    case 'timeline':
      rows.forEach((row, i) => {
        if (row.period === '')
          add(i, 'Period must not be empty: a timeline event needs its stated time.')
        if (row.text === '') add(i, 'Text must not be empty: it holds the event.')
      })
      break
    case 'matrix':
      matrixProblems(rows, add)
      break
    case 'bar':
      sameUnitProblems(rows, add)
      samePeriodProblems(
        rows,
        add,
        ' A bar chart compares categories at one time; use line for values over time.',
      )
      break
    case 'line':
      lineProblems(rows, add)
      break
    case 'donut':
      donutProblems(rows, add)
      break
    case 'target':
      targetProblems(rows, add)
      break
    default:
      break
  }
  return problems
}

type Add = (row: number | null, reason: string) => void

function valueProblems(spec: InfographicKindSpec, row: InfographicRow, i: number, add: Add): void {
  if (row.value === null && row.unit !== '')
    add(i, 'Unit is set but value is null; leave unit empty when the row has no number.')
  if (spec.values === 'required' && row.value === null)
    add(
      i,
      `Value is missing; ${spec.kind} needs a number on every row; do not replace a missing value with 0 but ask for it.`,
    )
  if (spec.values === 'none' && row.value !== null)
    add(
      i,
      `Value must be null for ${spec.kind}; state numbers in text only when the evidence states them.`,
    )
}

function sameUnitProblems(rows: InfographicRow[], add: Add): void {
  const numeric = rows.map((row, i) => ({ row, i })).filter(({ row }) => row.value !== null)
  const first = numeric[0]
  if (!first) return
  for (const { row, i } of numeric.slice(1))
    if (sameForm(row.unit) !== sameForm(first.row.unit))
      add(
        i,
        `Unit ${quoted(row.unit)} differs from ${quoted(first.row.unit)} in rows[${first.i}]; one diagram takes one unit.`,
      )
}

function samePeriodProblems(rows: InfographicRow[], add: Add, hint = ''): void {
  const first = rows[0]
  if (!first) return
  rows.forEach((row, i) => {
    if (i > 0 && sameForm(row.period) !== sameForm(first.period))
      add(i, `Period ${quoted(row.period)} differs from ${quoted(first.period)} in rows[0].${hint}`)
  })
}

function compareProblems(rows: InfographicRow[], add: Add): void {
  if (rows.length % 2 !== 0)
    add(
      null,
      'A compare diagram needs an even number of rows: two per criterion, one for each subject.',
    )
  const [a, b] = rows
  if (a && b && sameForm(a.label) === sameForm(b.label))
    add(1, 'A compare diagram needs two different subjects; rows[0] and rows[1] name the same one.')
  rows.forEach((row, i) => {
    const expected = rows[i % 2]!
    if (i >= 2 && sameForm(row.label) !== sameForm(expected.label))
      add(
        i,
        `Label must be ${quoted(expected.label)} as in rows[${i % 2}]; the two subjects alternate in the same order.`,
      )
    const split = splitCompareText(row.text)
    if (!split) {
      add(i, 'Text must read "criterion: description", naming the shared criterion first.')
      return
    }
    if (split.description === '' && row.value === null)
      add(i, 'Text needs a description after the criterion.')
    if (i % 2 === 1) {
      const partner = rows[i - 1]!
      const other = splitCompareText(partner.text)
      if (other && sameForm(other.criterion) !== sameForm(split.criterion))
        add(
          i,
          `The criterion ${quoted(split.criterion)} differs from ${quoted(other.criterion)} in rows[${i - 1}]; both rows of a pair share one criterion.`,
        )
      if (
        row.value !== null &&
        partner.value !== null &&
        sameForm(row.unit) !== sameForm(partner.unit)
      )
        add(
          i,
          `Unit ${quoted(row.unit)} differs from ${quoted(partner.unit)} in rows[${i - 1}]; a pair takes one unit.`,
        )
    }
  })
}

function matrixProblems(rows: InfographicRow[], add: Add): void {
  const ends = [
    ['left', 'right', 'horizontal'],
    ['bottom', 'top', 'vertical'],
  ] as const
  ends.forEach(([near, far, axis], i) => {
    const row = rows[i]
    if (!row) return
    if (row.text === '')
      add(i, `Text must name the ${far} end of the ${axis} axis; label names the ${near} end.`)
    else if (sameForm(row.text) === sameForm(row.label))
      add(i, `The ${axis} axis needs two different ends; label and text say the same.`)
  })
}

function lineProblems(rows: InfographicRow[], add: Add): void {
  const numeric = rows.filter((row) => row.value !== null)
  if (numeric.length < 2)
    add(null, 'A line diagram needs at least 2 values; null rows are gaps, not values.')
  sameUnitProblems(rows, add)
  const first = rows[0]!
  let previous: { key: number[]; period: string } | null = null
  rows.forEach((row, i) => {
    if (i > 0 && sameForm(row.label) !== sameForm(first.label))
      add(i, `Label must be ${quoted(first.label)} as in rows[0]; a line diagram shows one series.`)
    if (row.period === '') {
      add(i, 'Period must not be empty: every point of a line needs its time.')
      return
    }
    const key = periodOrderKey(row.period)
    if (!key) {
      add(
        i,
        `Period ${quoted(row.period)} has no number to order it by; write the time with numbers, such as 2024-03.`,
      )
      return
    }
    if (previous) {
      const order = comparePeriodKeys(key, previous.key)
      if (order === null)
        add(
          i,
          `Period ${quoted(row.period)} cannot be ordered after ${quoted(previous.period)}; write every time at the same precision.`,
        )
      else if (order <= 0)
        add(
          i,
          `Period ${quoted(row.period)} is not later than ${quoted(previous.period)}; list the times earliest first, each once.`,
        )
    }
    previous = { key, period: row.period }
  })
}

function donutProblems(rows: InfographicRow[], add: Add): void {
  sameUnitProblems(rows, add)
  samePeriodProblems(rows, add, ' A donut shows one whole at one time.')
  let negative = false
  rows.forEach((row, i) => {
    if (row.value !== null && row.value < 0) {
      negative = true
      add(i, 'Value must not be negative: a part of a whole is zero or more.')
    }
    if (TOTAL_LABELS.has(sameForm(row.label)))
      add(
        i,
        `A part named ${quoted(row.label)} looks like the total; list only the parts, the total is computed.`,
      )
  })
  const values = rows.map((row) => row.value)
  if (negative || values.some((value) => value === null)) return
  const numbers = values as number[]
  const total = numbers.reduce((sum, value) => sum + value, 0)
  if (!(total > 0)) {
    add(null, 'The total of the parts must be positive.')
    return
  }
  if (rows[0] && isPercentUnit(rows[0].unit)) {
    // Published shares are rounded: allow half a unit of the last decimal per part.
    const decimals = Math.max(...numbers.map(decimalsOf))
    const tolerance = numbers.length * 0.5 * 10 ** -decimals + 1e-9
    if (Math.abs(total - 100) > tolerance)
      add(
        null,
        `The percentages add up to ${Number(total.toFixed(6))}, not 100; give the parts of one whole, or the counts instead of percentages.`,
      )
  }
}

function targetProblems(rows: InfographicRow[], add: Add): void {
  sameUnitProblems(rows, add)
  samePeriodProblems(rows, add, ' The target and the actual refer to the same time.')
  const [target, actual] = rows
  if (target?.value != null && target.value <= 0) add(0, 'The target must be positive.')
  if (actual?.value != null && actual.value < 0) add(1, 'The actual must not be negative.')
}

/** What makes two rows of a kind say the same thing. */
function identity(
  kind: InfographicKind,
  row: InfographicRow,
  index: number,
): { key: string; what: string } | null {
  switch (kind) {
    case 'compare':
      return {
        key: [row.label, splitCompareText(row.text)?.criterion ?? row.text, row.period]
          .map(sameForm)
          .join('\u0000'),
        what: 'subject, criterion and period',
      }
    case 'timeline':
      return {
        key: [row.period, row.label, row.text].map(sameForm).join('\u0000'),
        what: 'time and event',
      }
    case 'matrix':
      // the axis rows hold axis ends, not items
      return index < 2 ? null : { key: sameForm(row.label), what: 'quadrant label' }
    case 'line':
      return { key: sameForm(row.period), what: 'period' }
    default:
      return { key: [row.label, row.period].map(sameForm).join('\u0000'), what: 'label and period' }
  }
}

function duplicateProblems(request: InfographicRequest): InfographicProblem[] {
  const seen = new Map<string, number>()
  const problems: InfographicProblem[] = []
  request.rows.forEach((row, i) => {
    const id = identity(request.kind, row, i)
    if (!id) return
    const earlier = seen.get(id.key)
    if (earlier === undefined) seen.set(id.key, i)
    else
      problems.push({
        row: i,
        reason: `This row repeats rows[${earlier}] (same ${id.what}); merge them or remove one.`,
      })
  })
  return problems
}

/** The problems as lines for the model, rows by their zero-based index. */
export function formatInfographicProblems(problems: readonly InfographicProblem[]): string {
  return problems
    .map(
      (problem) =>
        `- ${problem.row === null ? 'request' : `rows[${problem.row}]`}: ${problem.reason}`,
    )
    .join('\n')
}
