/**
 * The closed list of infographic kinds every editor shares, what each kind
 * needs, and the short summary the AI receives to choose and fill one.
 *
 * The kinds are a selection from the purpose and data-shape classification
 * of awesome-ai-infographics (see INFOGRAPHIC_SOURCE and NOTICE), re-written
 * here. Nothing of that repository is loaded or run, and none of its example
 * figures are used. This file names no layout, file format or styling: the
 * same rules serve every output.
 */

/** The supported kinds, in the order of the specification. */
export const INFOGRAPHIC_KINDS = [
  'kpi',
  'steps',
  'compare',
  'timeline',
  'pyramid',
  'cycle',
  'radial',
  'matrix',
  'bar',
  'line',
  'donut',
  'target',
] as const

export type InfographicKind = (typeof INFOGRAPHIC_KINDS)[number]

/**
 * How a kind uses `value`:
 * - `required`: every row has a finite number.
 * - `series`: numbers in time order; `null` marks a missing time.
 * - `optional`: a row may carry a number.
 * - `none`: every value is `null`; numbers may appear only in the text.
 */
export type InfographicValuePolicy = 'required' | 'series' | 'optional' | 'none'

export interface InfographicKindSpec {
  kind: InfographicKind
  /** English name for prompts and logs; screen names come from the UI dictionaries. */
  name: string
  purpose: string
  requires: string
  limits: string
  /** How the rows of a request are laid out for this kind. */
  rows: string
  values: InfographicValuePolicy
  minRows: number
  maxRows: number
}

/** Size limits of one request; model output is untrusted. */
export const INFOGRAPHIC_LIMITS = {
  /** Length of a request given as a JSON string, checked before parsing. */
  requestChars: 200_000,
  rows: 40,
  title: 200,
  label: 200,
  text: 1_000,
  unit: 40,
  period: 80,
  evidence: 1_000,
} as const

const MAX = INFOGRAPHIC_LIMITS.rows

export const INFOGRAPHIC_CATALOG: readonly InfographicKindSpec[] = [
  {
    kind: 'kpi',
    name: 'KPI cards',
    purpose: 'Show one or more headline numbers.',
    requires: 'One or more metrics, each with a name and a value.',
    limits: 'Do not compare the size of unrelated metrics.',
    rows: 'One row per metric: label is the metric name, value its number, with unit and period when stated.',
    values: 'required',
    minRows: 1,
    maxRows: MAX,
  },
  {
    kind: 'steps',
    name: 'Steps',
    purpose: 'Show an ordered sequence.',
    requires: 'Two or more steps in a stated order.',
    limits: 'The last step does not link back to the first.',
    rows: 'One row per step, first step first: label names the step, text may explain it.',
    values: 'none',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'compare',
    name: 'Side-by-side comparison',
    purpose: 'Compare two subjects on shared criteria.',
    requires: 'Two subjects and, for each shared criterion, a description of both sides.',
    limits: 'Only the two subjects; every criterion covers both.',
    rows:
      'Two rows per criterion in a fixed subject order: label is the subject name (the same two names alternate), ' +
      'text is "criterion: description" with the same criterion in both rows of a pair.',
    values: 'optional',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'timeline',
    name: 'Timeline',
    purpose: 'Show events at stated points in time.',
    requires: 'Two or more events, each with a stated time.',
    limits: 'Keep every event with its own time.',
    rows: 'One row per event: period is the time, text the event, label an optional short name.',
    values: 'none',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'pyramid',
    name: 'Pyramid',
    purpose: 'Show the levels of a stated hierarchy.',
    requires: 'Two or more levels whose order is stated.',
    limits: 'The size of a level does not stand for a proportion.',
    rows: 'One row per level, top level first.',
    values: 'none',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'cycle',
    name: 'Cycle',
    purpose: 'Show stages that repeat.',
    requires: 'Two or more stages whose repetition is stated.',
    limits: 'The last stage links back to the first.',
    rows: 'One row per stage, in order.',
    values: 'none',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'radial',
    name: 'Radial',
    purpose: 'Show items around one central idea.',
    requires: 'One central idea and two or more related items.',
    limits: 'Every item relates to the center.',
    rows: 'The first row is the center, then one row per related item.',
    values: 'none',
    minRows: 3,
    maxRows: MAX,
  },
  {
    kind: 'matrix',
    name: '2x2 matrix',
    purpose: 'Place four stated categories on two axes.',
    requires: 'Both ends of both axes and the meaning of all four quadrants are stated.',
    limits: 'Do not invent where an item sits.',
    rows:
      'Exactly six rows: the horizontal axis (label = left end, text = right end), the vertical axis ' +
      '(label = bottom end, text = top end), then the quadrants top-left, top-right, bottom-left, ' +
      'bottom-right (label = what the quadrant means, text = optional items or detail).',
    values: 'none',
    minRows: 6,
    maxRows: 6,
  },
  {
    kind: 'bar',
    name: 'Bar chart',
    purpose: 'Compare values across categories.',
    requires: 'Two or more categories with values in one unit.',
    limits: 'Keep the zero baseline and the sign; zero and negative values are allowed.',
    rows: 'One row per category in the order to show; all rows share one unit and one period.',
    values: 'required',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'line',
    name: 'Line chart',
    purpose: 'Show how one value changes over ordered times.',
    requires: 'Two or more values in one unit at ordered times.',
    limits: 'Do not connect across a missing time.',
    rows:
      'One row per time, earliest first: period is required, label is the series name (the same on every row, ' +
      'or empty), value null marks a missing time.',
    values: 'series',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'donut',
    name: 'Donut chart',
    purpose: 'Show the parts of one whole.',
    requires: 'Two or more non-overlapping, non-negative parts with a positive total.',
    limits: 'Use percentages only when the parts total 100; no total row.',
    rows: 'One row per part; all rows share one unit and one period.',
    values: 'required',
    minRows: 2,
    maxRows: MAX,
  },
  {
    kind: 'target',
    name: 'Target vs. actual',
    purpose: 'Show an actual value against its target.',
    requires: 'One positive target and one non-negative actual in the same unit.',
    limits: 'Do not hide the part above the target.',
    rows: 'Exactly two rows: the target first, then the actual, with the same unit and period.',
    values: 'required',
    minRows: 2,
    maxRows: 2,
  },
]

const KIND_SET: ReadonlySet<string> = new Set(INFOGRAPHIC_KINDS)

export function isInfographicKind(value: unknown): value is InfographicKind {
  return typeof value === 'string' && KIND_SET.has(value)
}

export function findInfographicKind(kind: string): InfographicKindSpec | undefined {
  return INFOGRAPHIC_CATALOG.find((spec) => spec.kind === kind)
}

/** Where the classification was selected from; NOTICE carries the same facts and the license. */
export const INFOGRAPHIC_SOURCE = {
  repository: 'https://github.com/gongnyang/awesome-ai-infographics',
  commit: 'c79448441b3f1385bfa6dcc67daaff90e6b1b848',
  files: ['SKILL.md', 'references/vocabulary.md'],
  license: 'MIT',
} as const

const KIND_LINES = INFOGRAPHIC_CATALOG.map(
  (spec) =>
    `- ${spec.kind} (${spec.name}): ${spec.purpose} Needs: ${spec.requires} ${spec.limits} Rows: ${spec.rows}`,
)

/**
 * The kind summary and rules for the AI's instructions, in English. It names
 * no output format so every editor can hand it over unchanged.
 */
export const INFOGRAPHIC_GUIDE = [
  'Infographic kinds (one kind per diagram):',
  ...KIND_LINES,
  '',
  'Choosing a kind:',
  '1. When the user names a kind that fits the data, use it instead of your own pick.',
  '2. When several kinds fit, take the more specific relationship: values changing over dates are line; events at dates are timeline.',
  '3. When the meaning of the data or the relationship is unclear, do not guess: ask only for the missing part and change nothing until the answer comes.',
  '',
  'Request: {"kind", "title", "sample", "rows": [{"label", "text", "value", "unit", "period", "evidence"}]}.',
  'Every row has all six fields. "value" is a finite number or null; the others are strings, "" when they do not apply. Add no other field.',
  "Real numbers come only from the material of this conversation: the user's messages and answers, a document you read, an attachment or a search result. Never fill a missing number, never write 0 for a missing one, and never put two units on one axis.",
  '"evidence" is the passage that states the row, copied word for word from that material: it must contain the label, the value as written, the unit and the period. Quote the shortest passage in which the value follows its label or period and no other number does.',
  'Shares and achievement rates are computed from the confirmed values; do not put them in rows.',
  'A diagram that needs no numbers may still be drawn from evidence that names its items.',
  'Example data only when the user explicitly asks for it: set "sample" to true, leave every "evidence" empty and never mix real values into it. The app marks the diagram as example data in the document\'s language; do not write that notice into the title or the rows.',
].join('\n')
