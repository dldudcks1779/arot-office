/**
 * Checks an infographic request against the material the conversation was
 * allowed to read. The model's evidence is not trusted: it must be found in
 * that material, and the row's label, value, unit and period must be found
 * in it, paired the way the passage pairs them.
 */
import {
  parseInfographicRequest,
  type InfographicProblem,
  type InfographicRequest,
  type InfographicRow,
} from './request'
import { matchForm, numberTokens, occurrences, type NumberToken } from './text'

/** Text the conversation may use as evidence: the user's messages, a document read, an attachment, a search result. Hidden content is already removed by the caller. */
export interface InfographicSourceText {
  name: string
  text: string
}

export interface VerifyInfographicOptions {
  /** The caller confirmed that the user explicitly asked for example data. */
  sampleAllowed?: boolean
}

export type InfographicVerification =
  | {
      ok: true
      request: InfographicRequest
      /** Names of the material that backs at least one row, in the order given. */
      sources: string[]
      /** For each row, the names of the material its evidence was found in. */
      rowSources: string[][]
    }
  | { ok: false; problems: InfographicProblem[] }

/**
 * Parses the request (see `parseInfographicRequest`) and checks every row
 * against `sources`.
 *
 * Rules, in the form of `matchForm` (Unicode and whitespace differences only):
 * - The evidence must occur in one of the sources; the row's sources are the
 *   names of those it occurs in.
 * - A non-empty label, period and unit must occur in the evidence.
 * - Every number written in the label, text, period or unit must be stated
 *   in the row's evidence. A number in the title must be stated in some row's
 *   evidence or in a source that backs a row (a report's year in its heading,
 *   say), so a title never carries a number the material does not give. 1,234, 1234 and 1234.0 are the same number; the minus
 *   may be any common minus sign.
 * - A row with a value must have it paired in the evidence: it is the first
 *   number after the later of label and period, or it sits between the label
 *   and a following period. The passage must give no other number for the
 *   row, and a unit written right after the number must be the row's unit.
 * - A sample needs `sampleAllowed` and no evidence on any row.
 */
export function verifyInfographicRequest(
  input: unknown,
  sources: readonly InfographicSourceText[],
  options: VerifyInfographicOptions = {},
): InfographicVerification {
  const parsed = parseInfographicRequest(input)
  if (!parsed.ok) return parsed
  const { request } = parsed
  const problems: InfographicProblem[] = []

  if (request.sample) {
    if (!options.sampleAllowed)
      problems.push({
        row: null,
        reason:
          'Sample is true, but the user has not explicitly asked for example data in this conversation; use values from the provided material or ask for the missing numbers.',
      })
    request.rows.forEach((row, i) => {
      if (row.evidence !== '')
        problems.push({
          row: i,
          reason:
            'A sample diagram must not carry evidence: keep real values out of it and leave evidence empty.',
        })
    })
    if (problems.length > 0) return { ok: false, problems }
    return { ok: true, request, sources: [], rowSources: request.rows.map(() => []) }
  }

  const material = sources.map((source) => ({ name: source.name, form: matchForm(source.text) }))
  const rowSources: string[][] = []
  const stated: NumberToken[] = []
  request.rows.forEach((row, i) => {
    const evidence = matchForm(row.evidence)
    const names =
      evidence === '' ? [] : material.filter((m) => m.form.includes(evidence)).map((m) => m.name)
    rowSources.push([...new Set(names)])
    for (const reason of rowProblems(row, evidence, names.length > 0))
      problems.push({ row: i, reason })
    stated.push(...numberTokens(evidence))
  })
  const backing = new Set(rowSources.flat())
  const inBacking = material.filter((m) => backing.has(m.name)).flatMap((m) => numberTokens(m.form))
  for (const token of numberTokens(matchForm(request.title)))
    if (
      !stated.some((s) => s.value === token.value) &&
      !inBacking.some((s) => s.value === token.value)
    )
      problems.push({
        row: null,
        reason: `The title contains the number ${token.value}, which neither the rows' evidence nor the material it comes from states; take it out.`,
      })

  if (problems.length > 0) return { ok: false, problems }
  const used = new Set(rowSources.flat())
  const ordered = [...new Set(material.map((m) => m.name))].filter((name) => used.has(name))
  return { ok: true, request, sources: ordered, rowSources }
}

function rowProblems(row: InfographicRow, evidence: string, found: boolean): string[] {
  if (evidence === '')
    return [
      'The evidence is empty; quote the passage of the provided material that states this row.',
    ]
  if (!found)
    return [
      "The evidence is not found in any material of this conversation; quote it word for word from the user's messages, a document read, an attachment or a search result.",
    ]
  const out: string[] = []
  const label = matchForm(row.label)
  const period = matchForm(row.period)
  const unit = matchForm(row.unit)
  if (label && !evidence.includes(label))
    out.push(`The evidence does not contain the label "${row.label}".`)
  if (period && !evidence.includes(period))
    out.push(`The evidence does not contain the period "${row.period}".`)
  // without both anchors in the passage there is nothing to pair the value with
  const anchored = out.length === 0
  if (unit && !evidence.includes(unit))
    out.push(`The evidence does not contain the unit "${row.unit}".`)

  const statedValues = numberTokens(evidence).map((t) => t.value)
  const fields = [
    ['label', row.label],
    ['text', row.text],
    ['period', row.period],
    ['unit', row.unit],
  ] as const
  for (const [field, text] of fields)
    for (const token of numberTokens(matchForm(text)))
      if (!statedValues.includes(token.value))
        out.push(
          `The ${field} contains the number ${token.value}, which the evidence does not state.`,
        )

  if (anchored && row.value !== null) {
    const issue = pairingProblem(evidence, label, period, unit, row.value)
    if (issue) out.push(issue)
  }
  return out
}

/**
 * Whether the evidence pairs `value` with the row: see the rules on
 * `verifyInfographicRequest`. Numbers inside the label, period or unit are
 * not candidates.
 */
function pairingProblem(
  evidence: string,
  label: string,
  period: string,
  unit: string,
  value: number,
): string | null {
  let anchors = [label, period].filter((text) => text !== '')
  if (anchors.length === 2) {
    if (anchors[0]!.includes(anchors[1]!)) anchors = [anchors[0]!]
    else if (anchors[1]!.includes(anchors[0]!)) anchors = [anchors[1]!]
  }
  if (anchors.length === 0)
    return 'The row needs a label or a period to find its value in the evidence.'

  const masks = [...anchors, unit].flatMap((text) => occurrences(evidence, text))
  const tokens = numberTokens(evidence).filter(
    (token) => !masks.some(([start, end]) => token.start < end && start < token.end),
  )
  const next = (from: number) => tokens.find((token) => token.start >= from)
  const paired: NumberToken[] = []
  const take = (token: NumberToken | undefined) => {
    if (token && !paired.includes(token)) paired.push(token)
  }

  if (anchors.length === 1) {
    for (const [, end] of occurrences(evidence, anchors[0]!)) take(next(end))
  } else {
    const labels = occurrences(evidence, anchors[0]!)
    const periods = occurrences(evidence, anchors[1]!)
    // the later of the two is followed by the value
    for (const [start, end] of labels) if (periods.some(([, e]) => e <= start)) take(next(end))
    for (const [start, end] of periods) if (labels.some(([, e]) => e <= start)) take(next(end))
    // label, value, then period, with no other number in between
    for (const [, end] of labels) {
      const token = next(end)
      if (!token) continue
      const between = (s: number) => !tokens.some((t) => t.start >= token.end && t.start < s)
      if (periods.some(([s]) => s >= token.end && between(s))) take(token)
    }
  }

  const values = [...new Set(paired.map((token) => token.value))]
  if (values.length === 0)
    return 'The evidence states no number right after the label or period; quote the passage in which the value follows its label or period.'
  if (!values.includes(value))
    return `The evidence gives ${values.join(', ')} for this row, not ${value}.`
  if (values.length > 1)
    return `The evidence pairs this row with more than one number (${values.join(', ')}); quote only the passage that states this row's value.`

  for (const token of paired) {
    const rest = evidence.slice(token.end)
    if (/^\s*[~\u301C-]\s*\d/.test(rest))
      return 'The evidence gives a range, not one value; a range cannot be drawn as one number.'
    const attached = /^[\p{L}%\u2030\u2031\u00B0\p{Sc}]/u.test(rest)
    const written =
      evidence.slice(token.start, token.end) + (rest.match(/^[^\s,.;:)\]|]+/u)?.[0] ?? '')
    if (unit) {
      const squash = (text: string) => text.replace(/\s+/g, '')
      if (attached && !squash(rest).startsWith(squash(unit)))
        return `The evidence writes the value as "${written}", not with the unit "${unit}".`
    } else if (attached) {
      return `The evidence writes a unit right after the value ("${written}"); put it in unit.`
    }
  }
  return null
}
